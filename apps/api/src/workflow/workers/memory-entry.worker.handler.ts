import type { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { type Job, UnrecoverableError } from 'bullmq';
import { type Model, Types } from 'mongoose';
import { z } from 'zod';
import { buildRepairUserPrompt } from '../../llm/parsers/structured-repair-prompt';
import { Artifact } from '../../database/schemas/artifact.schema';
import {
  MemoryEntryStatus,
  StoredMemoryEntry,
} from '../../database/schemas/memory-entry.schema';
import { Post, PostStatus } from '../../database/schemas/post.schema';
import { Series } from '../../database/schemas/series.schema';
import { toAnthropicModelId } from '../../llm/anthropic-model';
import {
  LLMProvider,
  MessageRole,
  type LLMMessage,
} from '../../llm/interfaces';
import { readLlmProvider } from '../../llm/llm-provider';
import type { LLMService } from '../../llm/llm.service';
import type { ResponseParserService } from '../../llm/parsers/responseParser.service';
import { MEMORY_ENTRY_SYSTEM_PROMPT } from '../../agent/prompts/memory-entry.prompt';
import {
  HOW_IT_WAS_TOLD_MAX_LENGTH,
  WHAT_IT_SAID_MAX_LENGTH,
} from '../../series/series.constants';
import {
  memoryEntryInput,
  readMemoryEntryText,
} from '../../series/memory-entry-source';
import { describeError } from '../engine/workflow.error';
import type { DocumentObjectStore } from '../engine/workflow.types';
import type { MemoryEntryJob } from '../memory-entry.queue';

const schema = z.object({
  whatItSaid: z.string().trim().min(1).max(WHAT_IT_SAID_MAX_LENGTH),
  howItWasTold: z
    .string()
    .trim()
    .min(1)
    .max(HOW_IT_WAS_TOLD_MAX_LENGTH)
    .optional(),
});

interface MemoryEntryProcessorDeps {
  entries: Model<StoredMemoryEntry>;
  artifacts: Model<Artifact>;
  posts: Model<Post>;
  series: Model<Series>;
  objects: Pick<DocumentObjectStore, 'get'>;
  llm: Pick<LLMService, 'complete'>;
  parser: Pick<ResponseParserService, 'parseWithSchema'>;
  config: Pick<ConfigService, 'get' | 'getOrThrow'>;
  logger: Pick<Logger, 'log' | 'warn'>;
}

export class MemoryEntryProcessor {
  private readonly model: string;
  private readonly provider: LLMProvider;

  constructor(private readonly deps: MemoryEntryProcessorDeps) {
    this.provider = readLlmProvider(deps.config.get<string>('LLM_PROVIDER'));
    this.model =
      deps.config.get<string>('MEMORY_ENTRY_MODEL')?.trim() ||
      deps.config.getOrThrow<string>('RESEARCH_MODEL');
    if (this.provider === LLMProvider.ANTHROPIC) toAnthropicModelId(this.model);
  }

  async process({ data }: Pick<Job<MemoryEntryJob>, 'data'>): Promise<void> {
    const { entries, artifacts, posts, series, objects } = this.deps;
    const filter = this.activeWrite(data);
    const entry = await entries.findOne(filter).lean();
    if (
      !entry ||
      !(await series.exists({ _id: entry.series, user: entry.user }))
    )
      return;

    const [artifact, post] = await Promise.all([
      entry.artifact &&
        artifacts.findOne({ _id: entry.artifact, user: entry.user }).lean(),
      entry.source &&
        posts
          .findOne({
            _id: entry.source.post,
            user: entry.user,
            status: PostStatus.PUBLISHED,
          })
          .lean(),
    ]);
    const text = await readMemoryEntryText(
      memoryEntryInput(entry, artifact, post),
      objects,
    );
    if (!text) {
      const { matchedCount } = await entries.updateOne(
        {
          ...filter,
          ...(entry.source ? { 'source.post': entry.source.post } : {}),
        },
        { $set: { status: MemoryEntryStatus.FAILED, sourceUnavailable: true } },
      );
      // Its source Post was deleted while this job was reading, and `sync`
      // pointed the entry at another. The next attempt reads that one.
      if (!matchedCount && (await entries.exists(filter)))
        throw new Error('The Memory Entry has a new source');
      return;
    }

    const written = await this.write(text, data);
    await entries.updateOne(filter, {
      $set: { ...written, status: MemoryEntryStatus.WRITTEN },
      $unset: { 'pasted.text': '', sourceUnavailable: '' },
    });
  }

  /** BullMQ also calls this on the worker that receives a terminal stalled job. */
  async onFailed(
    {
      data,
      attemptsMade,
      opts,
    }: Pick<Job<MemoryEntryJob>, 'data' | 'attemptsMade' | 'opts'>,
    error: Error,
  ): Promise<void> {
    this.deps.logger.warn({
      event: 'series.memory_write_failed',
      ...data,
      attemptsMade,
      error: error.name,
    });
    if (
      error instanceof UnrecoverableError ||
      attemptsMade >= (opts.attempts ?? 1)
    ) {
      await this.deps.entries.updateOne(this.activeWrite(data), {
        $set: { status: MemoryEntryStatus.FAILED },
      });
    }
  }

  private activeWrite({ entryId, writeId }: MemoryEntryJob) {
    return {
      _id: new Types.ObjectId(entryId),
      status: MemoryEntryStatus.WRITING,
      writeId,
    };
  }

  private async write(text: string, job: MemoryEntryJob) {
    const messages: LLMMessage[] = [
      { role: MessageRole.System, content: MEMORY_ENTRY_SYSTEM_PROMPT },
      { role: MessageRole.User, content: text },
    ];
    const draft = await this.complete(messages, job);
    try {
      return this.deps.parser.parseWithSchema(draft, schema, {
        stripNullObjectValues: true,
      });
    } catch (error) {
      const repaired = await this.complete(
        [
          ...messages,
          { role: MessageRole.Assistant, content: draft },
          {
            role: MessageRole.User,
            content: buildRepairUserPrompt(describeError(error)),
          },
        ],
        job,
      );
      return this.deps.parser.parseWithSchema(repaired, schema, {
        stripNullObjectValues: true,
      });
    }
  }

  private async complete(
    messages: LLMMessage[],
    job: MemoryEntryJob,
  ): Promise<string> {
    const { text, usage, model } = await this.deps.llm.complete(
      this.provider,
      messages,
      {
        model: this.model,
        responseSchema: { name: 'memory_entry', schema },
      },
    );
    this.deps.logger.log({
      event: 'series.memory_model_usage',
      ...job,
      model: model ?? this.model,
      ...usage,
    });
    return text;
  }
}
