import { Injectable, Logger } from '@nestjs/common';
import { buildRepairUserPrompt } from '../llm/parsers/structured-repair-prompt';
import { ConfigService } from '@nestjs/config';
import { ArtifactType } from 'src/database/schemas';
import type { ZodType } from 'zod';
import {
  ArtifactContent,
  dedupePollOptions,
  DocumentDraft,
  documentDraftSchemaFor,
  documentPatchRepairSchema,
  documentRepairSchema,
  generationSchemaFor,
} from '../artifact/schemas';
import { type IntEnvOptions, readIntEnv } from '../common/env';
import { LLMProvider, MessageRole } from '../llm/interfaces';
import type {
  CompletionOptions,
  LLMMessage,
  ReasoningEffort,
  ToolCall,
  ToolDefinition,
  Usage,
} from '../llm/interfaces';
import { toAnthropicModelId } from '../llm/anthropic-model';
import { readLlmProvider } from '../llm/llm-provider';
import { LLMService } from '../llm/llm.service';
import { ResponseParserService } from '../llm/parsers/responseParser.service';
import {
  ContentValidationError,
  DocumentTruncatedError,
} from './agent-runner.error';
import type {
  AgentHooks,
  ArtifactGenerationResult,
  AgentRunConfig,
  AgentRunResult,
  AgentRunner,
  AgentStep,
  DocumentDraftResult,
  DocumentModelCall,
  DocumentGenerateInput,
  DocumentPatchRepairResult,
  DocumentRepairFallbackInput,
  DocumentRepairInput,
  DocumentRepairResult,
  GenerateInput,
  ResearchInput,
  ResearchMode,
  ResearchResult,
  ResearchSource,
  Tool,
} from './agent-runner.interface';
import { readBoolEnv } from '../common/env';
import { extractStringField } from './extract-string-field';
import {
  resolveTextGenerationModels,
  type TextGenerationModels,
} from './generation-model';
import { readReasoningEffort } from './reasoning-effort';
import { buildNativeResearch } from './research-native';
import {
  buildSnippetResearch,
  cleanSnippetQueries,
  DEFAULT_RESEARCH_MAX_SNIPPETS,
  DEFAULT_RESEARCH_SNIPPET_CHARS,
  readResearchMode,
  type SnippetLimits,
  type SnippetSearch,
  snippetQueriesAnswerSchema,
  snippetQueriesSchema,
} from './research-snippets';
import {
  buildDocumentGenerationUserPrompt,
  buildDocumentPatchRepairUserPrompt,
  buildDocumentRepairFallbackUserPrompt,
  buildDocumentRepairUserPrompt,
  buildGenerationUserPrompt,
  documentGenerationSystemPrompt,
  generationSystemPrompt,
  nativeResearchSystemPrompt,
  researchSystemPrompt,
  researchUserPrompt,
  snippetQueriesSystemPrompt,
  snippetQueriesUserPrompt,
} from './prompts';
import {
  createSearchWebTool,
  resolveSearchWebOptions,
  type SearchWebOutput,
  type WebSearchResult,
} from './tools';

const DEFAULT_RESEARCH_MAX_STEPS = 5;
const DEFAULT_RESEARCH_MAX_SUCCESSFUL_SEARCHES = 5;
const DEFAULT_MAX_OUTPUT_TOKENS = 8192;
const DEFAULT_DOCUMENT_MAX_OUTPUT_TOKENS = 16384;
/**
 * A research turn is short (a tool choice, or the synthesis), so a hung one
 * ends long before the provider's per-try timeout would end it.
 */
const RESEARCH_TURN_TIMEOUT_MS = 45_000;
/**
 * A native research call runs several server-side searches before it
 * answers, so its per-try timeout is longer than a research turn's.
 */
const NATIVE_RESEARCH_TIMEOUT_MS = 120_000;

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const emptyUsage = (): Usage => ({
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  cost: 0,
});

// The loop accumulates one running total across every turn, including the repair
// and cap-finalization turns, so the caller sees the true cost of the whole run.
const addUsage = (into: Usage, turn: Usage): void => {
  into.promptTokens += turn.promptTokens;
  into.completionTokens += turn.completionTokens;
  into.totalTokens += turn.totalTokens;
  into.cost += turn.cost;
  for (const key of OPTIONAL_USAGE_KEYS) {
    const value = turn[key];
    if (value !== undefined) into[key] = (into[key] ?? 0) + value;
  }
};

// Reported only by some providers and calls, so summed only when present.
const OPTIONAL_USAGE_KEYS = [
  'reasoningTokens',
  'cachedTokens',
  'cacheWriteTokens',
  'latencyMs',
] as const satisfies ReadonlyArray<keyof Usage>;

const hasResults = (
  output: unknown,
): output is { results: WebSearchResult[] } =>
  typeof output === 'object' &&
  output !== null &&
  Array.isArray((output as { results?: unknown }).results);

// A tool that failed reports `{ error }` rather than throwing (the never-throw
// contract). Such a call did no useful work, so it is not billed.
const isToolError = (output: unknown): boolean =>
  typeof output === 'object' && output !== null && 'error' in output;

/**
 * The per-call options a call site may add. Each is included only when set,
 * so with nothing configured a request is exactly what it was before them.
 */
const callOptions = (
  reasoningEffort: ReasoningEffort | undefined,
  sessionId: string | undefined,
): Pick<CompletionOptions, 'reasoningEffort' | 'sessionId'> => ({
  ...(reasoningEffort ? { reasoningEffort } : {}),
  ...(sessionId ? { sessionId } : {}),
});

/** A DOCUMENT call, as its errors and logs name it. */
type DocumentCall = 'draft' | 'Repair' | 'Repair fallback';

/** How each DOCUMENT call's first turn is tagged for usage. */
const DOCUMENT_MODEL_CALLS: Record<DocumentCall, DocumentModelCall> = {
  draft: 'draft',
  Repair: 'repair',
  'Repair fallback': 'fallback',
};

interface DocumentCallOptions<T> {
  schema: ZodType<T>;
  maxEnvelopeRepairs: number;
  sessionId?: string;
  timeLeftMs?: number;
}

const toToolDefinition = (tool: Tool): ToolDefinition => ({
  name: tool.name,
  description: tool.description,
  parameters: tool.parameters,
});

/**
 * Layer 2 of the agent stack: provider-agnostic, and the only place that knows
 * which prompt an artifact type takes.
 *
 * It never touches the meter. Usage leaves through `hooks.onUsage`, which the
 * `GENERATE` and `RESEARCH` steps bridge to `ctx.meter.record`.
 */
@Injectable()
export class AgentRunnerService implements AgentRunner {
  private readonly logger = new Logger(AgentRunnerService.name);
  /** `LLM_PROVIDER`: where every model call goes. */
  private readonly provider: LLMProvider;
  private readonly generationModel: string;
  // POST and POLL generation (and its Zod repair); DOCUMENT keeps generationModel.
  private readonly textModels: TextGenerationModels;
  private readonly researchModel: string;
  private readonly researchMaxSteps: number;
  private readonly researchMaxSuccessfulSearches: number;
  private readonly researchMaxOutputTokens: number;
  private readonly researchMode: ResearchMode;
  private readonly snippetLimits: SnippetLimits;
  private readonly generationMaxOutputTokens: number;
  private readonly documentMaxOutputTokens: number;
  // Each effort applies to its own call sites only; unset sends none.
  private readonly researchReasoningEffort?: ReasoningEffort;
  private readonly generationReasoningEffort?: ReasoningEffort;
  private readonly documentDraftReasoningEffort?: ReasoningEffort;
  private readonly documentRepairReasoningEffort?: ReasoningEffort;
  /** `STREAM_POST_COMMENTARY`: stream POST and POLL commentary as it is written. */
  private readonly streamPostCommentary: boolean;
  private readonly searchWebTool: Tool;

  constructor(
    private readonly llmService: LLMService,
    private readonly parser: ResponseParserService,
    private readonly configService: ConfigService,
  ) {
    this.generationModel =
      this.configService.getOrThrow<string>('GENERATION_MODEL');
    this.textModels = resolveTextGenerationModels(this.generationModel, (key) =>
      this.configService.get<string | number>(key),
    );
    this.researchModel =
      this.configService.getOrThrow<string>('RESEARCH_MODEL');
    // A bad value throws here, failing worker boot.
    this.provider = readLlmProvider(
      this.configService.get<string>('LLM_PROVIDER'),
    );
    if (this.provider === LLMProvider.ANTHROPIC) this.assertAnthropicReady();
    this.researchMaxSteps = this.readMaxSteps();
    this.researchMaxSuccessfulSearches = Math.min(
      this.readPositiveInteger(
        'RESEARCH_MAX_SUCCESSFUL_SEARCHES',
        DEFAULT_RESEARCH_MAX_SUCCESSFUL_SEARCHES,
      ),
      DEFAULT_RESEARCH_MAX_SUCCESSFUL_SEARCHES,
    );
    this.researchMaxOutputTokens = this.readPositiveInteger(
      'RESEARCH_MAX_OUTPUT_TOKENS',
      DEFAULT_MAX_OUTPUT_TOKENS,
    );
    // A bad value throws here, failing worker boot like an unknown effort.
    this.researchMode = readResearchMode(
      this.configService.get<string>('RESEARCH_MODE'),
    );
    if (
      this.researchMode === 'native' &&
      this.provider !== LLMProvider.ANTHROPIC
    ) {
      throw new Error(
        'RESEARCH_MODE=native needs LLM_PROVIDER=anthropic: only the Anthropic provider runs the model web search',
      );
    }
    this.snippetLimits = {
      maxSnippets: this.readInt('RESEARCH_MAX_SNIPPETS', {
        default: DEFAULT_RESEARCH_MAX_SNIPPETS,
        min: 1,
      }),
      snippetChars: this.readInt('RESEARCH_SNIPPET_CHARS', {
        default: DEFAULT_RESEARCH_SNIPPET_CHARS,
        min: 1,
      }),
    };
    this.generationMaxOutputTokens = this.readPositiveInteger(
      'GENERATION_MAX_OUTPUT_TOKENS',
      DEFAULT_MAX_OUTPUT_TOKENS,
    );
    this.documentMaxOutputTokens = this.readPositiveInteger(
      'DOCUMENT_GENERATION_MAX_OUTPUT_TOKENS',
      DEFAULT_DOCUMENT_MAX_OUTPUT_TOKENS,
    );
    // An unknown effort throws here, which fails worker boot (the API never builds this service).
    this.researchReasoningEffort = this.readEffort('RESEARCH_REASONING_EFFORT');
    this.generationReasoningEffort = this.readEffort(
      'GENERATION_REASONING_EFFORT',
    );
    this.documentDraftReasoningEffort = this.readEffort(
      'DOCUMENT_DRAFT_REASONING_EFFORT',
    );
    this.documentRepairReasoningEffort = this.readEffort(
      'DOCUMENT_REPAIR_REASONING_EFFORT',
    );
    if (
      this.researchMode === 'snippets' &&
      this.researchReasoningEffort === undefined
    ) {
      this.logger.warn(
        'RESEARCH_MODE is snippets but RESEARCH_REASONING_EFFORT is unset; the query call runs at the model default effort, not its lowest',
      );
    }
    this.streamPostCommentary = readBoolEnv(
      {
        STREAM_POST_COMMENTARY: this.configService.get<string>(
          'STREAM_POST_COMMENTARY',
        ),
      },
      'STREAM_POST_COMMENTARY',
      false,
    );
    this.searchWebTool = createSearchWebTool(
      this.configService.getOrThrow<string>('TAVILY_API_KEY'),
      resolveSearchWebOptions(
        this.configService.get<string | number>('TAVILY_TIMEOUT_S'),
        this.configService.get<string>('TAVILY_SEARCH_DEPTH'),
      ),
    );
  }

  /**
   * Research in the configured `RESEARCH_MODE`. Both modes return the same
   * shape, so the run record, refine reuse and GENERATE take either; the
   * whole result is persisted on the run record so a later refine reuses it
   * with zero re-search.
   *
   * `agent` (the default): one tool (`searchWeb`), fully autonomous. The
   * model self-directs its queries across turns and, when done, answers in
   * prose. `findings` is that final synthesis, not a dump of raw search
   * bodies, keeping the generation prompt tight. `sources` is deduped across
   * every search the loop made.
   *
   * `snippets`: see `researchSnippets`.
   */
  async research(
    input: ResearchInput,
    hooks?: AgentHooks,
  ): Promise<ResearchResult> {
    if (this.researchMode === 'snippets') {
      return this.researchSnippets(input, hooks);
    }
    if (this.researchMode === 'native') {
      return this.researchNative(input, hooks);
    }

    const result = await this.run(
      {
        system: researchSystemPrompt(),
        messages: [
          { role: MessageRole.User, content: researchUserPrompt(input) },
        ],
        tools: [this.searchWebTool],
        maxSteps: this.researchMaxSteps,
        maxSuccessfulToolCalls: this.researchMaxSuccessfulSearches,
        model: this.researchModel,
        reasoningEffort: this.researchReasoningEffort,
        sessionId: input.sessionId,
        turnTimeoutMs: RESEARCH_TURN_TIMEOUT_MS,
      },
      hooks,
    );

    return {
      findings: result.text,
      sources: this.collectSources(result.steps),
    };
  }

  /**
   * Snippet research (plan M7.2): one research-model call plans 1–4 queries,
   * they are searched in parallel, and the raw excerpts are returned as
   * numbered `[n] Title (url)` blocks, with no synthesis turn.
   *
   * The query call runs at `RESEARCH_REASONING_EFFORT`, which a deployment
   * using this mode sets to the model's lowest (`none` on Luna). Each search
   * that returns charges `web_search` through `onToolCall`, exactly as in
   * the agent loop; a failed search charges nothing. An answer that is not
   * the asked-for JSON is not repaired: the brief itself is searched.
   */
  private async researchSnippets(
    input: ResearchInput,
    hooks?: AgentHooks,
  ): Promise<ResearchResult> {
    const queries = await this.planSnippetQueries(input, hooks);
    const outputs = await Promise.all(
      queries.map((query, i) =>
        this.executeTool(
          [this.searchWebTool],
          {
            id: `snippet-${i + 1}`,
            name: this.searchWebTool.name,
            input: { query },
          },
          hooks,
        ),
      ),
    );
    const searches = outputs.filter((output): output is SnippetSearch =>
      hasResults(output),
    );
    return buildSnippetResearch(searches, this.snippetLimits);
  }

  /**
   * Native research: one `RESEARCH_MODEL` call in which the model runs up to
   * `RESEARCH_MAX_SUCCESSFUL_SEARCHES` web searches server-side and writes
   * the synthesis; the pages it cites become `sources`. Its usage carries
   * the searches' price in `cost` and their count in `webSearchRequests`,
   * and `onToolCall` never fires, so no `web_search` surcharge is charged on
   * top of what the provider billed.
   */
  private async researchNative(
    input: ResearchInput,
    hooks?: AgentHooks,
  ): Promise<ResearchResult> {
    const { text, usage, citations, model } = await this.llmService.complete(
      this.provider,
      [
        { role: MessageRole.System, content: nativeResearchSystemPrompt() },
        { role: MessageRole.User, content: researchUserPrompt(input) },
      ],
      {
        model: this.researchModel,
        max_tokens: this.researchMaxOutputTokens,
        ...callOptions(this.researchReasoningEffort, input.sessionId),
        timeoutMs: NATIVE_RESEARCH_TIMEOUT_MS,
        webSearch: { maxUses: this.researchMaxSuccessfulSearches },
      },
    );
    hooks?.onUsage?.({ ...usage, model: model ?? this.researchModel });
    return buildNativeResearch(text, citations ?? []);
  }

  private async planSnippetQueries(
    input: ResearchInput,
    hooks?: AgentHooks,
  ): Promise<string[]> {
    const { text } = await this.complete(
      [
        { role: MessageRole.System, content: snippetQueriesSystemPrompt() },
        { role: MessageRole.User, content: snippetQueriesUserPrompt(input) },
      ],
      hooks,
      snippetQueriesSchema,
      {
        model: this.researchModel,
        maxTokens: this.researchMaxOutputTokens,
        reasoningEffort: this.researchReasoningEffort,
        sessionId: input.sessionId,
        timeoutMs: RESEARCH_TURN_TIMEOUT_MS,
        schemaName: 'research_queries',
      },
    );

    let planned: string[] = [];
    try {
      planned = this.parser.parseWithSchema(text, snippetQueriesAnswerSchema, {
        stripNullObjectValues: true,
      }).queries;
    } catch (error: unknown) {
      this.logger.warn(
        `Snippet research query plan failed validation; searching the brief: ${describeError(error)}`,
      );
    }
    return cleanSnippetQueries(planned, input.prompt);
  }

  /**
   * The from-scratch, provider-agnostic tool loop.
   *
   * Append the seed → `completeWithTools` → if no tool calls, return the text;
   * else run the called tools **in parallel** (`Promise.all`), append their
   * outputs as `role: 'tool'` messages, and repeat.
   *
   * **Cap — graceful finalization.** At `maxSteps` with the model still wanting
   * tools, make one final completion with the tools removed ("budget spent,
   * answer now"). This guarantees usable text instead of a dangling tool call
   * and bounds worst-case spend at `maxSteps + 1` LLM calls; a hard throw would
   * turn a thorough run into a failure the engine only retries into the same cap.
   */
  async run(
    config: AgentRunConfig,
    hooks?: AgentHooks,
  ): Promise<AgentRunResult> {
    const {
      system,
      messages,
      tools,
      maxSteps,
      maxSuccessfulToolCalls,
      model,
      reasoningEffort,
      sessionId,
      turnTimeoutMs,
    } = config;
    // A label for the usage tag when the provider does not name the model that
    // answered; the request itself passes `model` through as-is, letting the
    // strategy fall back to its default when it is undefined.
    const usageModel = model ?? 'default';
    const options: CompletionOptions = {
      model,
      max_tokens: this.researchMaxOutputTokens,
      ...callOptions(reasoningEffort, sessionId),
      ...(turnTimeoutMs !== undefined ? { timeoutMs: turnTimeoutMs } : {}),
    };
    const toolDefinitions = tools.map(toToolDefinition);

    const conversation: LLMMessage[] = [
      { role: MessageRole.System, content: system },
      ...messages,
    ];
    const steps: AgentStep[] = [];
    const usage = emptyUsage();
    let successfulToolCalls = 0;

    for (let step = 0; step < maxSteps; step++) {
      const turn = await this.llmService.completeWithTools(
        this.provider,
        conversation,
        toolDefinitions,
        options,
      );
      addUsage(usage, turn.usage);
      hooks?.onUsage?.({ ...turn.usage, model: turn.model ?? usageModel });

      if (turn.toolCalls.length === 0) {
        return { text: turn.text ?? '', steps, usage };
      }

      conversation.push({
        role: MessageRole.Assistant,
        content: turn.text,
        toolCalls: turn.toolCalls,
        // Anthropic needs the turn's own blocks (thinking included) back verbatim.
        ...(turn.providerContent
          ? { providerContent: turn.providerContent }
          : {}),
      });

      const toolResults: unknown[] = [];
      if (maxSuccessfulToolCalls === undefined) {
        toolResults.push(
          ...(await Promise.all(
            turn.toolCalls.map((call) => this.executeTool(tools, call, hooks)),
          )),
        );
      } else {
        // Execute bounded parallel waves. A wave can contain at most the
        // remaining success budget, so it cannot race beyond the cap. Failures
        // leave vacancies that the next wave fills from later calls.
        const pending = [...turn.toolCalls];
        while (
          pending.length > 0 &&
          successfulToolCalls < maxSuccessfulToolCalls
        ) {
          const available = maxSuccessfulToolCalls - successfulToolCalls;
          const batch = pending.splice(0, available);
          const batchResults = await Promise.all(
            batch.map((call) => this.executeTool(tools, call, hooks)),
          );
          toolResults.push(...batchResults);
          successfulToolCalls += batchResults.filter(
            (output) => !isToolError(output),
          ).length;
        }
        toolResults.push(
          ...pending.map(() => ({
            error: `Successful tool-call limit of ${maxSuccessfulToolCalls} reached`,
          })),
        );
      }

      turn.toolCalls.forEach((call, i) => {
        conversation.push({
          role: MessageRole.Tool,
          content: JSON.stringify(toolResults[i]),
          toolCallId: call.id,
        });
      });

      steps.push({ toolCalls: turn.toolCalls, toolResults, usage: turn.usage });
    }

    // Budget spent, model still reaching for tools: one tools-free completion so
    // the run yields usable text rather than a stranded tool call.
    const final = await this.llmService.complete(
      this.provider,
      conversation,
      options,
    );
    addUsage(usage, final.usage);
    hooks?.onUsage?.({ ...final.usage, model: final.model ?? usageModel });

    return { text: final.text, steps, usage };
  }

  /**
   * Generation is not a loop: every input is already in hand, so this is one
   * `complete` call with no tools, plus at most one repair.
   *
   * The repair re-prompts with the exact validation error. A failure that
   * survives it is a `ContentValidationError` — terminal, per R2.
   *
   * With `STREAM_POST_COMMENTARY` on and an `onCommentary` hook, both calls
   * stream, and the hook gets the commentary written so far as it grows
   * (`commentary` is the schema's first key, so it arrives first). The repair
   * rewrites it, so `onRewrite` fires before the repair call.
   */
  async generate(
    input: GenerateInput,
    hooks?: AgentHooks,
  ): Promise<ArtifactGenerationResult> {
    const includeTitle = input.refine === undefined;
    const schema = generationSchemaFor(input.type, includeTitle);
    const messages: LLMMessage[] = [
      {
        role: MessageRole.System,
        content: generationSystemPrompt(input.type, includeTitle),
      },
      { role: MessageRole.User, content: buildGenerationUserPrompt(input) },
    ];

    // A repeated POLL option is fixed in place rather than spending a repair
    // turn on it (plan M1.9); every other miss goes to the repair below.
    const parseOptions = {
      stripNullObjectValues: true,
      ...(input.type === ArtifactType.POLL
        ? { prepare: (value: unknown) => this.dropRepeatedPollOptions(value) }
        : {}),
    };

    const onCommentary = this.streamPostCommentary
      ? hooks?.onCommentary
      : undefined;
    const options = {
      model:
        input.type === ArtifactType.POLL || input.type === ArtifactType.POST
          ? this.textModels[input.type]
          : this.generationModel,
      ...callOptions(this.generationReasoningEffort, input.sessionId),
      ...(onCommentary
        ? {
            onTextDelta: (_delta: string, text: string) => {
              const commentary = extractStringField(text, 'commentary');
              if (commentary !== undefined) onCommentary(commentary);
            },
          }
        : {}),
    };

    const { text: draft } = await this.complete(
      messages,
      hooks,
      schema,
      options,
    );

    let validationError: unknown;
    try {
      return this.toGenerationResult(
        this.parser.parseWithSchema(draft, schema, parseOptions),
        includeTitle,
      );
    } catch (error: unknown) {
      validationError = error;
    }

    this.logger.warn(
      `Generated ${input.type} first draft failed validation; attempting one repair: ${describeError(validationError)}`,
    );
    if (onCommentary) hooks?.onRewrite?.();

    const { text: repaired } = await this.complete(
      [
        ...messages,
        { role: MessageRole.Assistant, content: draft },
        {
          role: MessageRole.User,
          content: buildRepairUserPrompt(describeError(validationError)),
        },
      ],
      hooks,
      schema,
      options,
    );

    try {
      return this.toGenerationResult(
        this.parser.parseWithSchema(repaired, schema, parseOptions),
        includeTitle,
      );
    } catch (error: unknown) {
      throw new ContentValidationError(
        `Generated ${input.type} content failed validation after one repair retry: ${describeError(error)}`,
        { cause: error },
      );
    }
  }

  /**
   * One DOCUMENT draft (spec §7.5): a structured completion whose `html` is the
   * Candidate Source. The system message is the generation prompt plus the
   * pinned fragment; a refinement's user message also carries its base.
   * Checking the Candidate Source is the caller's job.
   */
  async generateDocument(
    input: DocumentGenerateInput,
    hooks?: AgentHooks,
  ): Promise<DocumentDraftResult> {
    const { parsed, envelopeRepairs } = await this.completeDocument(
      'draft',
      [
        {
          role: MessageRole.System,
          content: documentGenerationSystemPrompt(
            input.fragment,
            input.includeTitle,
          ),
        },
        {
          role: MessageRole.User,
          content: buildDocumentGenerationUserPrompt(input),
        },
      ],
      {
        schema: documentDraftSchemaFor(input.includeTitle),
        maxEnvelopeRepairs: input.maxEnvelopeRepairs,
        sessionId: input.sessionId,
        timeLeftMs: input.timeLeftMs,
      },
      hooks,
    );

    return {
      ...this.toDocumentDraft(parsed, input.includeTitle),
      envelopeRepairs,
    };
  }

  /**
   * One `full`-mode Repair (spec §7.2): a fresh two-message call whose system
   * message is byte-identical to the draft's, and whose user message is the
   * Candidate Source and its bounded violations. The model answers with
   * `{ html }` only: a Repair's title and commentary would be thrown away.
   */
  async repairDocument(
    input: DocumentRepairInput,
    hooks?: AgentHooks,
  ): Promise<DocumentRepairResult> {
    const { parsed, envelopeRepairs } = await this.completeDocument(
      'Repair',
      [
        this.repairSystemMessage(input),
        {
          role: MessageRole.User,
          content: buildDocumentRepairUserPrompt(
            input.candidate,
            input.violations,
          ),
        },
      ],
      this.repairOptions(input, documentRepairSchema),
      hooks,
    );

    return { html: parsed.html, envelopeRepairs };
  }

  /**
   * One `patch`-mode Repair (spec §7.2): the same fresh two-message call,
   * answered with edits, or with the whole Candidate Source for structural
   * codes. Whether the edits apply is the caller's question.
   */
  async repairDocumentPatch(
    input: DocumentRepairInput,
    hooks?: AgentHooks,
  ): Promise<DocumentPatchRepairResult> {
    const { parsed, envelopeRepairs } = await this.completeDocument(
      'Repair',
      this.patchRepairMessages(input),
      this.repairOptions(input, documentPatchRepairSchema),
      hooks,
    );

    // The schema lets exactly one through.
    return parsed.edits !== undefined
      ? { edits: parsed.edits, envelopeRepairs }
      : { html: parsed.html!, envelopeRepairs };
  }

  /**
   * The warm follow-up to a `patch`-mode Repair whose edits did not apply
   * (spec §7.2): the Repair's own messages, its edits as the assistant turn,
   * and the problems as the user turn, answered with `{ html }`. Its own call,
   * so it is billed and checked for truncation like any other.
   */
  async repairDocumentFallback(
    input: DocumentRepairFallbackInput,
    hooks?: AgentHooks,
  ): Promise<DocumentRepairResult> {
    const { parsed, envelopeRepairs } = await this.completeDocument(
      'Repair fallback',
      [
        ...this.patchRepairMessages(input),
        {
          role: MessageRole.Assistant,
          content: JSON.stringify({ edits: input.edits, html: null }),
        },
        {
          role: MessageRole.User,
          content: buildDocumentRepairFallbackUserPrompt(input.problems),
        },
      ],
      this.repairOptions(input, documentRepairSchema),
      hooks,
    );

    return { html: parsed.html, envelopeRepairs };
  }

  /** The draft's system message, byte for byte (spec §7.2). */
  private repairSystemMessage(input: DocumentRepairInput): LLMMessage {
    return {
      role: MessageRole.System,
      content: documentGenerationSystemPrompt(
        input.fragment,
        input.includeTitle,
      ),
    };
  }

  private patchRepairMessages(input: DocumentRepairInput): LLMMessage[] {
    return [
      this.repairSystemMessage(input),
      {
        role: MessageRole.User,
        content: buildDocumentPatchRepairUserPrompt(
          input.candidate,
          input.violations,
        ),
      },
    ];
  }

  private repairOptions<T>(
    input: DocumentRepairInput,
    schema: ZodType<T>,
  ): DocumentCallOptions<T> {
    return {
      schema,
      maxEnvelopeRepairs: input.maxEnvelopeRepairs,
      sessionId: input.sessionId,
      timeLeftMs: input.timeLeftMs,
    };
  }

  /**
   * The JSON envelope every DOCUMENT model call shares. Truncation is checked
   * before any parse, because a cut-off envelope would otherwise read as a
   * validation failure and spend a repair turn it cannot use.
   *
   * An invalid envelope gets one Zod repair turn when the caller's Repair
   * budget allows it, and is final when it does not. That repair turn is
   * part of the call it repairs, so it carries the same effort, session and
   * deadline.
   */
  private async completeDocument<T>(
    call: DocumentCall,
    messages: LLMMessage[],
    {
      schema,
      maxEnvelopeRepairs,
      sessionId,
      timeLeftMs,
    }: DocumentCallOptions<T>,
    hooks?: AgentHooks,
  ): Promise<{ parsed: T; envelopeRepairs: number }> {
    const options = {
      model: this.generationModel,
      maxTokens: this.documentMaxOutputTokens,
      ...callOptions(
        call === 'draft'
          ? this.documentDraftReasoningEffort
          : this.documentRepairReasoningEffort,
        sessionId,
      ),
      // Fixed once: the strategy cuts each try to min(timeout, time left).
      ...(timeLeftMs !== undefined
        ? { deadlineAt: Date.now() + timeLeftMs }
        : {}),
    };
    const parse = (text: string): T =>
      this.parser.parseWithSchema(text, schema, {
        stripNullObjectValues: true,
      });

    const first = await this.complete(messages, hooks, schema, {
      ...options,
      call: DOCUMENT_MODEL_CALLS[call],
    });
    this.assertNotTruncated(call, first.finishReason);

    let validationError: unknown;
    try {
      return { parsed: parse(first.text), envelopeRepairs: 0 };
    } catch (error: unknown) {
      validationError = error;
    }

    if (maxEnvelopeRepairs < 1) {
      throw new ContentValidationError(
        `Generated DOCUMENT ${call} failed envelope validation with no repair turn left: ${describeError(validationError)}`,
        { cause: validationError },
      );
    }

    // The validation error can quote the model's output, a Candidate Source,
    // which is never logged (spec §11.6).
    this.logger.warn(
      `Generated DOCUMENT ${call} failed envelope validation; attempting one repair`,
    );

    const repaired = await this.complete(
      [
        ...messages,
        { role: MessageRole.Assistant, content: first.text },
        {
          role: MessageRole.User,
          content: buildRepairUserPrompt(describeError(validationError)),
        },
      ],
      hooks,
      schema,
      { ...options, call: 'envelope' },
    );
    this.assertNotTruncated(call, repaired.finishReason);

    try {
      return { parsed: parse(repaired.text), envelopeRepairs: 1 };
    } catch (error: unknown) {
      throw new ContentValidationError(
        `Generated DOCUMENT ${call} failed validation after one repair retry: ${describeError(error)}`,
        { cause: error },
      );
    }
  }

  private assertNotTruncated(
    call: DocumentCall,
    finishReason: string | undefined,
  ): void {
    if (finishReason === 'length') {
      throw new DocumentTruncatedError(
        `The DOCUMENT ${call} hit the output token cap`,
      );
    }
  }

  private toDocumentDraft(
    parsed: DocumentDraft,
    includeTitle: boolean,
  ): Omit<DocumentDraftResult, 'envelopeRepairs'> {
    return {
      ...(includeTitle && parsed.title !== undefined
        ? { title: parsed.title }
        : {}),
      commentary: parsed.commentary,
      html: parsed.html,
    };
  }

  private dropRepeatedPollOptions(value: unknown): unknown {
    const { value: deduped, removed } = dedupePollOptions(value);
    if (removed > 0) {
      this.logger.log(
        `Dropped ${removed} repeated POLL option(s) before validation`,
      );
    }
    return deduped;
  }

  private toGenerationResult(
    parsed: ArtifactContent & { title?: string },
    includeTitle: boolean,
  ): ArtifactGenerationResult {
    const { title, ...content } = parsed;
    return {
      ...(includeTitle && title !== undefined ? { title } : {}),
      content: content as ArtifactContent,
    };
  }

  /**
   * Runs one called tool. Errors are **absorbed**, not thrown: a Tavily outage or
   * malformed model arguments come back as `{ error }` so the loop keeps going and
   * the model adapts, rather than failing the whole run on a transient fault.
   *
   * `onToolCall` fires **only for a call that actually produced a result** — the
   * step bridges it to the `web_search` surcharge, so an absorbed outage or an
   * unknown tool (both `{ error }`) must not bill the user for a search that
   * returned nothing.
   */
  private async executeTool(
    tools: Tool[],
    call: ToolCall,
    hooks?: AgentHooks,
  ): Promise<unknown> {
    const tool = tools.find((t) => t.name === call.name);
    if (!tool) {
      return { error: `Unknown tool "${call.name}"` };
    }

    try {
      const input = tool.parameters.parse(call.input);
      const output = await tool.execute(input);
      if (!isToolError(output)) hooks?.onToolCall?.({ name: call.name });
      return output;
    } catch (error: unknown) {
      return { error: describeError(error) };
    }
  }

  /**
   * `findings` deliberately drops the raw search bodies, so `sources` is the only
   * place the searched URLs survive. Deduped by URL across every turn, keeping the
   * first title seen for each.
   */
  private collectSources(steps: AgentStep[]): ResearchSource[] {
    const byUrl = new Map<string, ResearchSource>();

    for (const step of steps) {
      for (const output of step.toolResults as SearchWebOutput[]) {
        if (!hasResults(output)) continue;
        for (const result of output.results) {
          if (!byUrl.has(result.url)) {
            byUrl.set(result.url, { title: result.title, url: result.url });
          }
        }
      }
    }

    return [...byUrl.values()];
  }

  /**
   * A repair turn is real spend, so it is announced like any other, tagged
   * with the model the provider says answered (or the requested one, when it
   * does not say). Transport errors are left alone: `src/llm` already
   * classified them as retryable or not, and this layer would only be guessing.
   */
  private async complete(
    messages: LLMMessage[],
    hooks: AgentHooks | undefined,
    responseSchema: ZodType | undefined,
    options: {
      model: string;
      maxTokens?: number;
      call?: DocumentModelCall;
      /** The structured-output name; artifact generation unless set. */
      schemaName?: string;
    } & Pick<
      CompletionOptions,
      | 'reasoningEffort'
      | 'sessionId'
      | 'deadlineAt'
      | 'timeoutMs'
      | 'onTextDelta'
    >,
  ): Promise<{ text: string; finishReason?: string }> {
    const {
      text,
      usage,
      finishReason,
      model: answeredBy,
    } = await this.llmService.complete(this.provider, messages, {
      model: options.model,
      max_tokens: options.maxTokens ?? this.generationMaxOutputTokens,
      ...callOptions(options.reasoningEffort, options.sessionId),
      ...(options.timeoutMs !== undefined
        ? { timeoutMs: options.timeoutMs }
        : {}),
      ...(options.deadlineAt !== undefined
        ? { deadlineAt: options.deadlineAt }
        : {}),
      ...(options.onTextDelta ? { onTextDelta: options.onTextDelta } : {}),
      ...(responseSchema
        ? {
            responseSchema: {
              name: options.schemaName ?? 'artifact_generation',
              schema: responseSchema,
            },
          }
        : {}),
    });

    hooks?.onUsage?.({
      ...usage,
      model: answeredBy ?? options.model,
      ...(finishReason ? { finishReason } : {}),
      ...(options.call ? { call: options.call } : {}),
    });

    return { text, ...(finishReason ? { finishReason } : {}) };
  }

  /**
   * `LLM_PROVIDER=anthropic` fails worker boot without a key, or with a
   * configured model that is not a Claude model, instead of failing each run.
   */
  private assertAnthropicReady(): void {
    if (!this.configService.get<string>('ANTHROPIC_API_KEY')) {
      throw new Error(
        'LLM_PROVIDER is anthropic but ANTHROPIC_API_KEY is unset',
      );
    }
    for (const model of new Set([
      this.generationModel,
      this.textModels.POST,
      this.textModels.POLL,
      this.researchModel,
    ])) {
      toAnthropicModelId(model);
    }
  }

  private readEffort(key: string): ReasoningEffort | undefined {
    return readReasoningEffort(
      this.configService.get<string | number>(key),
      key,
    );
  }

  private readInt(key: string, options: IntEnvOptions): number {
    const raw = this.configService.get<string | number>(key);
    return readIntEnv(
      { [key]: raw === undefined || raw === null ? undefined : String(raw) },
      key,
      options,
    );
  }

  private readMaxSteps(): number {
    return this.readPositiveInteger(
      'RESEARCH_MAX_STEPS',
      DEFAULT_RESEARCH_MAX_STEPS,
    );
  }

  private readPositiveInteger(key: string, fallback: number): number {
    const raw = this.configService.get<string | number>(key);
    if (raw === undefined || raw === null || raw === '') {
      return fallback;
    }
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
  }
}
