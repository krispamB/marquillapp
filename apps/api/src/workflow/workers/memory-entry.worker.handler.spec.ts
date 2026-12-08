import { UnrecoverableError } from 'bullmq';
import { Types } from 'mongoose';
import {
  ArtifactType,
  VersionStatus,
} from '../../database/schemas/artifact.schema';
import {
  MemoryEntryStatus,
  StoredMemoryEntry,
} from '../../database/schemas/memory-entry.schema';
import { PostStatus } from '../../database/schemas/post.schema';
import {
  LLMProvider,
  MessageRole,
  type CompletionResult,
} from '../../llm/interfaces';
import type { LLMService } from '../../llm/llm.service';
import { ResponseParserService } from '../../llm/parsers/responseParser.service';
import { STALLED_FAILURE_REASON } from './stalled-failure';
import { MemoryEntryProcessor } from './memory-entry.worker.handler';

const text = {
  whatItSaid: 'The release shipped.',
  howItWasTold: 'Opened with a question.',
};
const usage = {
  promptTokens: 10,
  completionTokens: 20,
  totalTokens: 30,
  cost: 0.0002,
};

function makeProcessor(env: Record<string, string> = {}) {
  const user = new Types.ObjectId();
  const series = new Types.ObjectId();
  const artifactId = new Types.ObjectId();
  const postId = new Types.ObjectId();
  const entryId = new Types.ObjectId();
  const data = { entryId: entryId.toString(), writeId: 'first-write' };
  let entry: StoredMemoryEntry | undefined = {
    _id: entryId,
    user,
    series,
    artifact: artifactId,
    source: { post: postId, version: 1 },
    status: MemoryEntryStatus.WRITING,
    writeId: data.writeId,
    writeStartedAt: new Date(),
  };
  const artifact = {
    _id: artifactId,
    type: ArtifactType.POST,
    versions: [
      {
        version: 2,
        status: VersionStatus.READY,
        content: { commentary: 'Later edit' },
      },
      {
        version: 1,
        status: VersionStatus.READY,
        content: { commentary: 'Release shipped' },
      },
    ],
  };
  const post = {
    _id: postId,
    status: PostStatus.PUBLISHED,
    artifacts: [{ artifact: artifactId, version: 1 }],
    media: [{ altText: 'Two people', title: 'The team' }],
  };
  const exists = jest.fn().mockResolvedValue({ _id: series });
  const get = jest
    .fn()
    .mockResolvedValue(
      Buffer.from(
        '<main><section class="page"><p>We <strong>shipped</strong>.</p><style>.ignored {}</style></section>' +
          '<section class="page"><p>Next &amp; final</p></section></main>',
      ),
    );
  const complete = jest
    .fn<Promise<CompletionResult>, Parameters<LLMService['complete']>>()
    .mockResolvedValue({
      text: JSON.stringify(text),
      usage,
      model: 'reported-model',
    });
  const log = jest.fn();
  const updateOne = jest.fn(
    (
      filter: {
        _id: Types.ObjectId;
        writeId: string;
        status: MemoryEntryStatus;
        'source.post'?: Types.ObjectId;
      },
      update: { $set: Partial<StoredMemoryEntry> },
    ) => {
      if (
        entry?._id.equals(filter._id) &&
        entry.writeId === filter.writeId &&
        entry.status === filter.status &&
        (!filter['source.post'] ||
          entry.source?.post.equals(filter['source.post']))
      ) {
        Object.assign(entry, update.$set);
        return Promise.resolve({ matchedCount: 1 });
      }
      return Promise.resolve({ matchedCount: 0 });
    },
  );
  const processor = new MemoryEntryProcessor({
    entries: {
      findOne: () => ({ lean: () => Promise.resolve(entry && { ...entry }) }),
      exists: () =>
        Promise.resolve(entry?.status === MemoryEntryStatus.WRITING),
      updateOne,
    } as never,
    artifacts: {
      findOne: () => ({ lean: () => Promise.resolve(artifact) }),
    } as never,
    posts: { findOne: () => ({ lean: () => Promise.resolve(post) }) } as never,
    series: { exists } as never,
    llm: { complete },
    objects: { get },
    config: {
      get: jest.fn((key: string) => env[key]),
      getOrThrow: jest.fn().mockReturnValue('research-model'),
    },
    parser: new ResponseParserService(),
    logger: { log, warn: jest.fn() },
  });
  return {
    processor,
    data,
    artifact,
    get,
    complete,
    exists,
    log,
    updateOne,
    readEntry: () => entry,
    deleteEntry: () => {
      entry = undefined;
    },
  };
}

describe('MemoryEntryProcessor', () => {
  describe('process', () => {
    it.each([
      [ArtifactType.POST, {}, 'Release shipped\n\nTwo people\n\nThe team'],
      [
        ArtifactType.POLL,
        { poll: { question: 'Which?', options: ['One', 'Two'] } },
        'Release shipped\n\nWhich?\n\nOne\n\nTwo',
      ],
      [
        ArtifactType.DOCUMENT,
        { document: { candidateKey: 'candidate.html' } },
        'Release shipped\n\nWe shipped.\n\nNext & final',
      ],
    ])(
      'should write the pinned %s without a credit meter',
      async (type, content, expectedText) => {
        const { processor, data, artifact, complete, get, log, readEntry } =
          makeProcessor();
        artifact.type = type;
        Object.assign(artifact.versions[1].content, content);

        await processor.process({ data });

        expect(complete).toHaveBeenCalledTimes(1);
        const [provider, messages, options] = complete.mock.calls[0];
        expect(provider).toBe(LLMProvider.OPENROUTER);
        expect(messages[1]).toEqual({
          role: MessageRole.User,
          content: expectedText,
        });
        expect(options?.model).toBe('research-model');
        expect(options?.responseSchema?.name).toBe('memory_entry');
        if (type === ArtifactType.DOCUMENT)
          expect(get).toHaveBeenCalledWith('candidate.html');
        else expect(get).not.toHaveBeenCalled();
        expect(readEntry()).toMatchObject({
          ...text,
          status: MemoryEntryStatus.WRITTEN,
        });
        expect(log).toHaveBeenCalledWith(
          expect.objectContaining({ ...usage, model: 'reported-model' }),
        );
      },
    );

    it('should repair an overlong response once and log both calls', async () => {
      const { processor, data, complete, log, readEntry } = makeProcessor({
        MEMORY_ENTRY_MODEL: 'fast-model',
      });
      complete.mockResolvedValueOnce({
        text: JSON.stringify({
          whatItSaid: 'x'.repeat(601),
          howItWasTold: 'y'.repeat(401),
        }),
        usage,
      });

      await processor.process({ data });

      expect(complete).toHaveBeenCalledTimes(2);
      const repair = complete.mock.calls[1][1];
      expect(repair.map(({ role }) => role)).toEqual([
        MessageRole.System,
        MessageRole.User,
        MessageRole.Assistant,
        MessageRole.User,
      ]);
      expect(repair[3].content).toContain('600');
      expect(log).toHaveBeenCalledTimes(2);
      expect(log).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ model: 'fast-model' }),
      );
      expect(readEntry()).toMatchObject({
        ...text,
        status: MemoryEntryStatus.WRITTEN,
      });
    });

    it('should fail a missing Candidate Source without calling the model', async () => {
      const { processor, data, artifact, get, complete, readEntry } =
        makeProcessor();
      artifact.type = ArtifactType.DOCUMENT;
      Object.assign(artifact.versions[1].content, {
        document: { candidateKey: 'gone.html' },
      });
      get.mockResolvedValueOnce(null);

      await processor.process({ data });

      expect(complete).not.toHaveBeenCalled();
      expect(readEntry()).toMatchObject({
        status: MemoryEntryStatus.FAILED,
        sourceUnavailable: true,
      });
    });

    it('should skip a job whose Series has already gone', async () => {
      const { processor, data, exists, complete, updateOne } = makeProcessor();
      exists.mockResolvedValueOnce(null);

      await processor.process({ data });

      expect(complete).not.toHaveBeenCalled();
      expect(updateOne).not.toHaveBeenCalled();
    });

    it('should preserve a user edit made during the call', async () => {
      const { processor, data, complete, readEntry } = makeProcessor();
      complete.mockImplementationOnce(() => {
        Object.assign(readEntry()!, {
          status: MemoryEntryStatus.WRITTEN,
          whatItSaid: 'User text',
        });
        return Promise.resolve({ text: JSON.stringify(text), usage });
      });
      await processor.process({ data });
      expect(readEntry()?.whatItSaid).toBe('User text');
    });

    it('should try again when the entry gets a new source during the call', async () => {
      const { processor, data, complete, readEntry } = makeProcessor();
      complete.mockImplementationOnce(() => {
        readEntry()!.source = { post: new Types.ObjectId(), version: 2 };
        return Promise.resolve({ text: JSON.stringify(text), usage });
      });
      await expect(processor.process({ data })).rejects.toThrow('new source');
      expect(readEntry()?.status).toBe(MemoryEntryStatus.WRITING);
      expect(readEntry()?.whatItSaid).toBeUndefined();
    });

    it('should leave the entry gone when the Series is deleted during the call', async () => {
      const { processor, data, complete, readEntry, deleteEntry } =
        makeProcessor();
      complete.mockImplementationOnce(() => {
        deleteEntry();
        return Promise.resolve({ text: JSON.stringify(text), usage });
      });
      await processor.process({ data });
      expect(readEntry()).toBeUndefined();
    });
  });

  describe('onFailed', () => {
    it('should leave the entry writing until the last attempt fails', async () => {
      const { processor, data, readEntry } = makeProcessor();
      const job = { data, opts: { attempts: 5 }, attemptsMade: 4 };

      await processor.onFailed(job, new Error('Model error'));
      expect(readEntry()?.status).toBe(MemoryEntryStatus.WRITING);
      await processor.onFailed(
        { ...job, attemptsMade: 5 },
        new Error('Model error'),
      );
      expect(readEntry()?.status).toBe(MemoryEntryStatus.FAILED);
    });

    it('should fail a terminal stall before attempt five', async () => {
      const { processor, data, readEntry } = makeProcessor();
      await processor.onFailed(
        { data, opts: { attempts: 5 }, attemptsMade: 1 },
        new UnrecoverableError(STALLED_FAILURE_REASON),
      );
      expect(readEntry()?.status).toBe(MemoryEntryStatus.FAILED);
    });
  });
});
