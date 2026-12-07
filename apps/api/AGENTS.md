# AGENTS.md — apps/api

The NestJS backend (`@marquill/api`). Read the root [AGENTS.md](../../AGENTS.md) first; it has the repo map, the cross-app contracts, and the working rules. This file covers only the api.

## Docs

- `docs/` holds this app's architecture and product decision documents (workflow engine, artifact schema, credit system, document generation, and more). Search it by filename for the area you're changing, and read only what applies.
- `docs/api/` is the client-facing API reference that `apps/web` builds against. Update it in the same change as any endpoint change.
- `CONTEXT.md` is the domain glossary.

## Commands

Run these from `apps/api`, or from the root with `bun run --filter @marquill/api <script>`:

```bash
docker compose up -d     # from the repo root: MongoDB (27017), Redis (6379), BullMQ dashboard (8080),
                         # MinIO (S3 9000, console http://localhost:9001), Browserless (3002)

bun run dev              # HTTP server in watch mode (nest start --watch), port 3500
bun run build            # nest build -> dist/
bun run start:worker     # the worker process (node dist/workflow/workers/workflow.worker.js); build first

bun run seed:tiers:temp -- --dev  # upsert the Tiers with Paddle sandbox price IDs; `--prod` for production (must match PADDLE_ENVIRONMENT)
bun run seed:design-systems  # seed Design Systems from assets/design-systems; the API and worker refuse to boot without it
bun run db:backfill:storage  # report each user's stored bytes against their storage counter; `-- --apply` measures and corrects (Mongo + R2)
bun run db:purge:account-storage -- --user <id or email>  # account-deletion request: report what one user's purge would delete; add `--apply` to delete it (Mongo + R2)
bun run typecheck        # tsc against tsconfig.build.json, i.e. exactly what ships
bun run eval:text         # POST/POLL model comparison: latency and tokens per model (spends OpenRouter budget; docs/text-eval-runbook.md)
bun run eval:research     # agent vs snippet research A/B on fixed briefs (spends OpenRouter and Tavily credit; `--modes ...,native` adds Anthropic; RESEARCH_MODE below)
bun run test             # Jest: all *.spec.ts under src/
bunx jest src/auth/auth.service.spec.ts   # a single file
bun run test:e2e         # end-to-end (test/jest-e2e.json)
CHROME_PATH=<chrome> bun run test:render  # real-browser document render (*.render-spec.ts); not in `check`, required before merging renderer or judge changes
bun run test:render                       # same, against the compose Browserless when BROWSERLESS_URL/BROWSERLESS_TOKEN are set (see .env.example)
bun run test:redis                        # Lua scripts against the compose Redis (*.redis-spec.ts, REDIS_URL from .env); not in `check`
bun run test:mongo                        # transactions against the compose Mongo (*.mongo-spec.ts, MONGO_URI from .env), in a throwaway database; not in `check`

bun run lint             # ESLint, report only (large existing backlog)
bun run lint:fix         # ESLint --fix; only on files you are changing
bun run format           # Prettier
```

Spec files are not covered by `typecheck` (ts-jest compiles them), and some carry stale type literals. Don't treat those errors as caused by your change.

## Architecture

This is a NestJS v11 backend that generates and schedules LinkedIn posts using AI. All HTTP routes are prefixed `api/v1`.

### Two processes

The application runs as **two separate processes**:

1. **HTTP server** (`src/main.ts`) — handles REST API requests
2. **Worker** (`src/workflow/workers/workflow.worker.ts`) — a standalone BullMQ worker that bootstraps a full NestJS `ApplicationContext` (not `NestFactory.create`) to get access to injected services. It processes these queues:
   - `workflow` — POST and POLL artifact runs (and DOCUMENT jobs enqueued before the queues split)
   - `workflow-document` — DOCUMENT artifact runs, on their own queue so a burst of documents can't hold up text runs. `WorkflowQueue.addArtifactRunJob` picks the queue with `queueNameFor(type)`; one `ArtifactRunProcessor` serves both
   - `post-schedule` — publishes LinkedIn posts at scheduled times
   - `memory-entry` — writes the Memory Entry of a published Artifact or a pasted post. The API and scheduled publisher can enqueue a write. The worker makes five attempts with exponential backoff from 30 seconds, and Marquill pays for the LLM calls
   - `linkedin-avatar-refresh` — refreshes expiring LinkedIn profile photos
   - `email` — transactional email via Resend
   - `media-upload` — uploads post media to LinkedIn
   - `storage-maintenance` — the daily storage jobs (see Storage accounting). The worker registers its BullMQ job schedulers at boot and is its only producer
   - `billing-maintenance` — every 10 minutes, `PaymentService.applyDueDowngrades` switches the Paddle price of each pending downgrade whose renewal is within the hour (`do_not_bill`), so the renewal bills the cheaper plan (`docs/plan-changes-design.md`). The worker registers the scheduler at boot and is its only producer; global concurrency 1
   - `series-maintenance` — hourly at :25, `SeriesMemorySweepService.sweep` repairs Memory Entries (see Series memory). The worker registers the scheduler at boot and is its only producer; global concurrency 1

   **Deploy order:** a release that adds or renames a queue ships the worker first, then the API, so nothing is enqueued on a queue no worker consumes. The release that adds `memory-entry` and `series-maintenance` is one of these: the API enqueues on `memory-entry`. `series-maintenance` alone needs no order, since only the worker uses it. The release that adds `storage-maintenance` follows it too. Only the worker enqueues there, but its first purge, at 03:00 UTC after it deploys, permanently deletes every Artifact already soft-deleted more than `TRASH_RETENTION_DAYS` ago.

### AI Workflow engine

The workflow system in `src/workflow/` is a pipeline executor:

- **`buildWorkflow`** (`engine/workflow.builder.ts`) composes an ordered `WorkflowStep` list from artifact type, run kind, and the `withResearch` toggle
- **`runWorkflow`** (`engine/workflow.engine.ts`) iterates those steps and merges each handler's patch into shared typed run state
- **Step handlers** live in `src/workflow/steps/` and receive `(state, ctx)`, where `ctx` exposes narrow roles for the agent runner, artifact writer, Series reader, renderer, credit meter, run record, logger, and event emitter
- Workflows are named `artifact:<type>` and contain `RESOLVE_INPUT`, optional `RESEARCH`, `GENERATE`, optional `RENDER_PDF`, and `PERSIST_VERSION`
- **Series.** `RESOLVE_INPUT` reads what Mark is told of the Artifact's Series through `ctx.series` (`SeriesContextService`) into the `series` slot, on INITIAL and REFINE runs of every type. It reads the Artifact's current `series`, takes the newest 50 `WRITTEN` entries without the Artifact's own, and keeps `howItWasTold` on the newest 10. No Series, or a deleted one, leaves the slot empty; a failed read is retryable. Only `GENERATE`'s draft uses it, as the SERIES section of the user message (`src/agent/prompts/series.prompt.ts`, wording in `docs/series-spec.md` section 5). Never pass it to `RESEARCH` or a Repair, and never save it on the run. `SeriesEntriesService.counts` must count the entries this reads, because the Studio shows `reads` as what Mark will read

Queue producers (`WorkflowQueue`, `ScheduleQueue`, etc.) live in `src/workflow/` and are imported by feature modules. The worker consumes from the same queues.

### LLM abstraction

`src/llm/` provides a strategy pattern:
- `LLMService.complete(...)` and `completeWithTools(...)` dispatch through the configured provider strategy
- Two providers: `LLMProvider.OPENROUTER` (`strategies/openrouter.strategy.ts`, the default) and `LLMProvider.ANTHROPIC` (`strategies/anthropic.strategy.ts`, raw `fetch` to the Messages API, priced from `anthropic-pricing.ts`). `LLM_PROVIDER` picks one for every `AgentRunnerService` call; both share the retry loop in `strategies/llm-retry.ts`. Decisions: `docs/anthropic-provider-design.md`
- Prompts are defined as named constants in `src/agent/prompts/`
- `AgentRunnerService` owns research tool calls and structured artifact generation; `ResponseParserService` validates generated content against the per-artifact Zod schema

### Feature gating

`src/feature-gating/FeatureGatingService` enforces tier-based limits on `credits`, `connected_accounts`, and `storage_bytes` (scheduling posts is not limited by plan). `resolveEntitlement` reads `Subscription` (Paddle-managed) once and returns the tier, with fallback to the default `Tier`, and the usage period from the same decision; tiers are cached in process (`FEATURE_TIER_CACHE_TTL_MS`). Callers that already resolved an entitlement pass it on: a launch gates through `assertLaunch` (research, balance, and, for a `DOCUMENT` launch or refine only, `assertStorage`: `usedBytes + reservedBytes >= storage_bytes` is the `storage_bytes` feature-gate `403`; a refine reads the artifact's type first with `ArtifactService.readOwnedType`; a tier without `storage_bytes` is unlimited until the next tier seed), and the worker resolves it once per job attempt for the research check and `RunCreditMeter`. Usage is tracked in the `Usage` collection keyed by `(user_id, feature, periodStart)`, and artifact runs settle LLM and web-search cost through `CreditMeterService`.

`SubscriptionAccessGuard` runs on protected routes to attach `entitlementTier`, `entitlementSource`, and `subscriptionStatus` to the request object.

### Storage accounting

`src/storage/StorageService` (`StorageModule`) keeps each user's stored bytes in `storage_usages` (`StorageUsage`, one row per user: `usedBytes`, `reservedBytes`), changed only by atomic `$inc` and conditional updates. Design: `../../docs/storage-quotas.md`; client contract: `docs/api/storage.md`.

- **Counting.** `RENDER_PDF` keeps each object's stored size (what `DocumentObjectStore.put` returns) as `storedObjects` in run state, and `ArtifactService.promoteVersion` writes `storedObjects` and their total `sizeBytes` onto the version in the promotion update, then `add`s the total for the owner, only when that update made the version READY. A replay or a failed Attempt counts nothing, even if its objects are in R2. The count is best-effort: a failed `add` is logged as `storage.count_failed` and never fails the run.
- **Compression.** The worker's `DocumentObjectStore` (`createDocumentObjectStore`, `src/storage/document-object-store.ts`) stores `candidate.html` and `source.html` gzipped with `Content-Encoding: gzip`, and `get` inflates anything that starts with the gzip magic bytes, so objects stored before compression read unchanged and the frozen `sha256` hashes stay over the uncompressed text. Storage counts the compressed bytes. Read version HTML only through that store, never with `getFile`/`findFile` directly.
- **`GET /storage`.** `StorageController` and `StorageReportService` live in `StorageApiModule`, apart from `StorageModule` because they need `FeatureGatingModule`, which imports `StorageModule`. `usedBytes` is the counter; `trashBytes`, each Artifact's `bytes` and its version counts come from the versions' `sizeBytes` (READY, without `contentDeletedAt`); `deletableVersionCount` leaves out the Current Version and versions a `SCHEDULED` or `PUBLISHED` Post uses (`Post.artifacts[].{artifact, version}`).
- **Version delete.** `VersionDeletionService` (`src/artifact/`) serves `DELETE /artifacts/:id/versions/:version`. One conditional `findOneAndUpdate` tombstones the version (`contentDeletedAt`; `content` and `storedObjects` unset; `sizeBytes` kept and marked `freePendingAt`), so only one delete subtracts the pre-image's `sizeBytes`; once that `add` lands, `StorageService.clearPendingFree` unsets `sizeBytes` and `freePendingAt`. It matches only the `pinRevision` read before the Post check and only while the version has no live `pinHolds` entry, so the claim itself refuses a version a publish or schedule is using. `PostService.holdingPin` pins and holds in one write (`$inc pinRevision`, `$push versions.$.pinHolds { id, until }`, 10-minute lease), renews the hold every minute while it works, and once more as a fence right before it creates the LinkedIn post and again right before it saves `PUBLISHED` or `SCHEDULED` (the lease is wall-clock, so a process paused past it must not save against a version deleted meanwhile; a schedule whose fence fails withdraws its job), and a renewal still running when the work ends never takes a new hold, and pulls it (bumping `pinRevision` again) when it ends either way, so a delete that read the Post before it became `SCHEDULED` or `PUBLISHED` misses and re-reads. A crashed process's hold expires. The document publish's LinkedIn calls are bounded (`AbortSignal.timeout`: 60 s JSON calls, 5 min PUT) so a stalled upload can't keep its hold renewed. A tombstoned version cannot be pinned (`409 storage.version_deleted`), and a publish whose fence finds one fails the Post with the same error.
- **Deleting objects.** `ArtifactObjectsService` (`StorageModule`, over an injected `ObjectBucket`) deletes a version's recorded keys and everything under its prefix (`src/storage/object-keys.ts`), then stamps the version `objectsDeletedAt`. It is best-effort: a failure logs `storage.object_delete_failed` and leaves the stamp off.
- **Trash.** `TrashService` (`src/artifact/`) serves `GET /artifacts/trash` and `POST /artifacts/:id/restore`. Both cover only Artifacts deleted less than `TRASH_RETENTION_DAYS` ago and not yet claimed by a purge (`purgeStartedAt`), and restore is one conditional update. `ArtifactController` declares `GET trash` before `GET :id`.
- **Daily maintenance.** The worker runs one job at a time from the `storage-maintenance` queue (`processStorageMaintenanceJob`), on the UTC cron patterns in `STORAGE_MAINTENANCE_SCHEDULES`, registered with `upsertJobScheduler` at every boot (removing a schedule also needs `removeJobScheduler`). A job with failed items throws and is retried; all are safe to repeat.
  - `purge-expired-trash` (03:00): `ArtifactPurgeService` takes every Artifact deleted at least `TRASH_RETENTION_DAYS` ago and not yet `purgedAt`, claims it (`purgeStartedAt`), deletes everything under `artifacts/{id}/`, then in one update tombstones its READY versions (keeping `sizeBytes`, marked `freePendingAt`) and sets `purgedAt`, subtracts the sizes of the versions that update tombstoned, and clears the pending frees. This is irreversible and covers `POST` and `POLL` content too.
  - `delete-leftover-objects` (03:20): `ArtifactObjectsService.sweepLeftoverObjects` deletes the objects of `FAILED` and content-deleted DOCUMENT versions that have no `objectsDeletedAt`, which retries failed cleanups. The first run also clears the objects of Attempts that failed before cleanup existed.
  - `reconcile-storage` (03:40): first `StorageService.finishPendingFrees` takes every free pending for over an hour (`PENDING_FREE_GRACE_MS`; a crashed or failed delete or purge), unsets its `sizeBytes` and `freePendingAt` and subtracts the size; then `reconcileAll` runs `reconcileUser(userId, { apply: true })` for every user in `listUserIds` (DOCUMENT owners and counted users), 10 at a time. It corrects drift from a lost `add` and logs `storage.drift`. A promotion landing between its version write and its `add` can over-count that version until the next night.
  - The queue's global concurrency is 1 (`setGlobalConcurrency`, set in `upsertSchedules` at every worker boot), so a purge and a reconcile never run at once across replicas.
- **Failed Attempts.** After a run's verdict is written, `handleTerminalFailure` calls `ArtifactService.discardFailedAttempt` (a deleted-mid-run Artifact included), which deletes the objects under the version's prefix only if the stored version is `FAILED`. They were never counted, so the counter is untouched.
- **Backfill and reconcile.** `bun run db:backfill:storage` (`src/scripts/backfill-storage.ts`, logic in `storage-backfill.ts`) runs `reconcileUser` for every owner of a DOCUMENT Artifact and every user with a counter: a dry-run report by default, `-- --apply` to write `storedObjects`/`sizeBytes` onto unmeasured versions and correct the counters. It is safe to repeat, and must run with `--apply` before the storage gate matters, since versions stored before accounting count nothing until measured.
- **Account deletion.** `bun run db:purge:account-storage -- --user <id or email>` (`src/scripts/purge-account-storage.ts`, logic in `account-storage-purge.ts`) is a dry run; `--apply` purges every Artifact of that user with `ArtifactPurgeService` (no Trash window), deletes anything left under each prefix, and zeroes the counter once all succeeded. It also deletes the user's Series and Memory Entries (`account-series-store.ts`), which the dry run counts, and takes their Artifacts out of those Series. It deletes no User or other record, and not the user's pending Post media uploads (`media-uploads/{postId}/`).
- **Interface.** `add(userId, deltaBytes)` (negative to free space; clamps at 0 with a `storage.drift` warning), `usage(userId)`, `reset(userId)` (zero the counter, for the account purge and the eval account), `reserve(userId, bytes, limitBytes)` / `release(userId, bytes)` for future direct uploads, `reconcileUser(userId, { apply })`, which recomputes `usedBytes` from the READY DOCUMENT versions in Mongo (Trash included) plus tombstones whose free is still pending, measures unmeasured versions with `HeadObject`, and sets the counter only if it did not move meanwhile, and `clearPendingFree` / `finishPendingFrees` (above).

### Series memory

`SeriesMemoryService.sync(artifactId)` brings an Artifact's Memory Entry in step with its Series and its `PUBLISHED` Posts (the table in `docs/series-spec.md`, section 3). It runs after a publish, after a published Post is deleted, and inside every membership change. Errors from the first two are logged as `series.memory_sync_failed` and swallowed. Any new code that deletes a published Post, or makes one stop being published, must call it too.

- **Lost source.** When an entry without text loses the Post it was to be written from and others remain, `sync` points `source` at the first remaining one. A job that was reading or writing from the old Post then fails its attempt without saving, and the next one reads the new Post.
- **Sweep.** `SeriesMemorySweepService` (`series-maintenance` queue) repairs what those callers missed. It reads every Artifact in a Series and every Artifact's entry in batches, and calls `sync` only where `findOutOfStep` says something would change, so a quiet hour writes nothing. It queues entries `WRITING` for over 30 minutes again with the same `writeId`, moving `writeStartedAt` and counting in `writeRequeues`; after 24 the entry becomes `FAILED`, so the user can try again. A failed item is logged as `series.memory_repair_failed`, the rest go on, and the job throws at the end so BullMQ retries it.

### Auth flow

- **Clerk** is the only auth. `ClerkAuthGuard` (`src/auth/clerk/`) verifies the Clerk session token (the `__session` cookie, or a Bearer header) without a network call and attaches the local Mongo `User`, provisioning it on first sight (`UserProvisioningService`). A missing or invalid token is a `401`. The legacy Google OAuth login and its `access_token` JWT cookie have been removed.
- **LinkedIn OAuth2** → `AuthService.createLinkedinOath` issues a random, single-use `state` nonce stored in Redis (`auth:linkedin:oauth-state:*`, 10-minute TTL) and mapped to the user; `AuthService.linkedinCallback` consumes it with `GETDEL` and rejects unknown or reused states. Never put a user id in `state`. The callback stores encrypted access tokens in `ConnectedAccount` documents and supports both `PERSON` and `ORGANIZATION` account types. LinkedIn access tokens are encrypted at rest using AES-256-GCM (`EncryptionService`), requiring `ENCRYPTION_KEY` in the environment.
- The `@GetUser()` decorator extracts the authenticated user from the request.
- **Rate limiting:** every authenticated route uses `@UseGuards(ClerkAuthGuard, UserThrottlerGuard)`, in that order, so limits are counted per user (the web app's proxy makes every browser request share one IP). Counters live in Redis via `ThrottlerModule` in `app.module.ts`. Tighten expensive routes with `@Throttle(...)` and list them in `docs/api/README.md`.

### Database schemas (MongoDB via Mongoose)

Key schemas in `src/database/schemas/`:
- `User` — references a `Tier`
- `ConnectedAccount` — stores encrypted LinkedIn tokens; supports `PERSON` and `ORGANIZATION` account types with an `impersonatorUrn` linking org accounts back to the personal account
- `Artifact` — owns versioned generated content for `POST`, `POLL`, and `DOCUMENT` artifacts
- `WorkflowRun` — records asynchronous artifact generation/refinement progress, research context, and credits used; a DOCUMENT run also keeps its check results and `documentDiagnostics`
- `RunCandidateSource` — the Candidate Source text a DOCUMENT run keeps (its `acceptedCandidate` checkpoint and a failed run's last candidate), held apart from the run so a TTL index expires it after 90 days
- `Post` — a mutable `DRAFT` composition that pins an artifact version to an immutable connected account, owns uploaded image/video media, and moves through `DRAFT`, `SCHEDULED`, `PUBLISHED`, or `FAILED`
- `Subscription` — Paddle subscription state; `currentPeriodStart`/`currentPeriodEnd` drives usage period calculation
- `Tier` — holds feature `limits` map (keyed by `FeatureKey`); one tier has `isDefault: true`
- `Usage` — metered usage counters per `(user_id, feature, periodStart)`
- `StorageUsage` — one storage counter per user (`storage_usages`), written only by `StorageService`
- `Series` — a user's named run of Artifacts, with an optional brief; at most 50 per user (`docs/series-spec.md`). `SeriesService` owns the Series itself. `Artifact.series` is set at launch and changed only by `SeriesMembershipService`, in a transaction that leaves the Artifact's `updatedAt` alone
- `StoredMemoryEntry` — one Memory Entry per published Artifact in a Series, plus entries for pasted Posts, in `memory_entries`. `SeriesMemoryService.sync` keeps the entry in step with membership and publication; the worker writes text only while it owns the current `writeId`
- `DesignSystem` — one immutable Design System Version per `(id, version)` in `design_systems`, written only by `seed:design-systems`; only `status` changes after insert

## Conventions

- **Language:** TypeScript 5, target ES2023, `module`/`moduleResolution` NodeNext. Global route prefix `api/v1`; entry `src/main.ts`.
- **Structure:** feature modules under `src/`. DTOs go in `dto/`, Mongoose schemas in `src/database/schemas/`, and shared interfaces in the module root or `interfaces/`. Every folder exposes an `index.ts` barrel.
- **Imports:** absolute `src/...` imports resolve through `baseUrl`. `nest build` rewrites them to relative paths, but only when it runs under Node (see Production below).
- **Naming:** files are kebab-case (`agent.controller.ts`). Classes and interfaces are PascalCase, and interfaces have **no** `I` prefix. Variables and functions are camelCase.
- **Validation:** `class-validator` DTOs for HTTP requests (with a global `ValidationPipe`), and Zod for LLM response parsing.
- **Config:** use `@nestjs/config` and `.env` for everything. Never hardcode secrets or config values.
- **DI:** use Nest's dependency injection; avoid manual instantiation where DI is possible.
- **Types:** avoid `any`; define interfaces for complex structures.
- **Async:** `async`/`await` throughout.

## Environment variables

Copy `.env.example` and fill in real values. Required keys not in the example:
- `ENCRYPTION_KEY` — arbitrary secret used to derive the AES-256 key for LinkedIn tokens
- `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `LINKEDIN_REDIRECT_URI`
- `APIFY_API_TOKEN` — for web research via `ActorsService`
- `OPENROUTER_API_KEY` — LLM calls (read at boot even when `LLM_PROVIDER=anthropic`)
- `TAVILY_API_KEY` — autonomous web research tool
- `GENERATION_MODEL`, `RESEARCH_MODEL` — model identifiers used by `AgentRunnerService`: OpenRouter slugs, or, with `LLM_PROVIDER=anthropic`, Claude slugs (`anthropic/claude-haiku-5.5` becomes `claude-haiku-5-5`) or Anthropic API ids

Optional keys in the example (worker):
- `MEMORY_ENTRY_MODEL` (default `RESEARCH_MODEL`; unset or blank falls back) — the model for writing a Memory Entry and its inline validation repair. The worker checks the selected model at boot when `LLM_PROVIDER=anthropic`.
- `POST_GENERATION_MODEL`, `POLL_GENERATION_MODEL` (default `GENERATION_MODEL`; unset or blank falls back) — the model (on the `LLM_PROVIDER` provider) for POST or POLL generation and its Zod repair turn (`resolveTextGenerationModels`, `src/agent/generation-model.ts`). DOCUMENT always uses `GENERATION_MODEL`. Pick them with `bun run eval:text` (`docs/text-eval-runbook.md`).
- `STREAM_POST_COMMENTARY` (default `false`; `true`/`1` or `false`/`0`, anything else fails boot) — POST and POLL `generate` streams the model's answer (`CompletionOptions.onTextDelta`, same per-try timeout and retry loop), `extractStringField` reads the partial `commentary` out of the JSON so far, and `GENERATE` emits it as `step.progress { phase: 'writing', partial: { commentary } }` at most every 250 ms (`commentaryPreview`, `src/workflow/steps/commentary-preview.ts`), with `phase: 'rewrite'` before a Zod repair. Off changes nothing.
- `LLM_PROVIDER` (default `openrouter`, or `anthropic`; anything else fails worker boot) — the provider every `AgentRunnerService` call goes to (`readLlmProvider`, `src/llm/llm-provider.ts`). With `anthropic`, the worker also fails boot without `ANTHROPIC_API_KEY` or when `GENERATION_MODEL`, `POST_GENERATION_MODEL`, `POLL_GENERATION_MODEL`, `RESEARCH_MODEL` or `MEMORY_ENTRY_MODEL` is not a Claude model. Unset changes nothing.
- `ANTHROPIC_API_KEY` (needed only with `LLM_PROVIDER=anthropic`; `AnthropicStrategy` never fails boot without it), `ANTHROPIC_BASE_URL` (default `https://api.anthropic.com`), `ANTHROPIC_VERSION` (default `2026-10-21`; `temperature` is never sent) — `AnthropicStrategy` (`src/llm/strategies/anthropic.strategy.ts`). `ANTHROPIC_PROMPT_CACHE` (default `false`; `true`/`1` or `false`/`0`, anything else fails boot) turns on prompt caching for every Anthropic request: a 5-minute breakpoint closes the system prompt, and top-level automatic caching covers the rest (see "Prompt caching" in `docs/anthropic-provider-design.md`). It computes `Usage.cost` from `src/llm/anthropic-pricing.ts` (cache reads and writes, Haiku's over-100K-token rates, $0.01 per web search); a model missing from that table costs `0` and logs a warning once, so the meter's token fallback applies. See `docs/anthropic-provider-design.md`.
- `TAVILY_TIMEOUT_S` (default `10`) — per-search Tavily timeout in seconds
- `TAVILY_SEARCH_DEPTH` (default `advanced`, or `basic`) — Tavily search depth
- `RESEARCH_REASONING_EFFORT`, `GENERATION_REASONING_EFFORT`, `DOCUMENT_DRAFT_REASONING_EFFORT`, `DOCUMENT_REPAIR_REASONING_EFFORT` (default unset: no effort sent) — reasoning effort for each call site of `AgentRunnerService`; an unknown value fails worker boot. Which efforts a model accepts differs per model, so check the model before setting one (see `.env.example`).
- `RESEARCH_MODE` (default `agent`, `snippets`, or `native`; anything else fails worker boot) — how `AgentRunnerService.research()` works. `agent` is the autonomous tool loop. `snippets` (`src/agent/research-snippets.ts`) is one `RESEARCH_MODEL` call at `RESEARCH_REASONING_EFFORT` (set it to the model's lowest, `none` on Luna) that returns 1–4 queries as structured output; the searches run in parallel, each that returns charges `web_search` as in the loop, and the excerpts are deduped by normalised URL, interleaved by query and capped at `RESEARCH_MAX_SNIPPETS` (default `10`) × `RESEARCH_SNIPPET_CHARS` (default `600`, both `readIntEnv`, min 1), as numbered `[n] Title (url)` findings with `mode: 'snippets'`. GENERATE labels them as raw web excerpts. `native` (`src/agent/research-native.ts`; needs `LLM_PROVIDER=anthropic`, else worker boot fails) is one `RESEARCH_MODEL` call with the model's own server-side web search tool (`max_uses` = `RESEARCH_MAX_SUCCESSFUL_SEARCHES`, 120 s per try): `findings` is its synthesis and `sources` the pages it cited, `mode: 'native'`. Its searches are priced inside the LLM usage's cost, so no `web_search` surcharge is charged for them; the count is kept as `webSearchRequests` on the usage detail and the run's `llmUsage`. `bun run eval:research` (`src/scripts/research-ab.ts`) researches fixed POST and DOCUMENT briefs in `agent` and `snippets` (add `native` with `--modes`) and reports latency, calls, searches and findings size; it needs only `.env`, not Mongo, Redis or the worker, and spends real OpenRouter and Tavily credit.

Optional integer settings are read with `readIntEnv` (`src/common/env.ts`): unset or blank gives the default, and anything that is not a base-10 integer within bounds fails boot, naming the key.
- `MONGO_MAX_POOL_SIZE` (default `10`, min 1), `MONGO_MIN_POOL_SIZE` (default `2`, must not exceed max) — Mongo connection pool, per process (`mongoOptionsFrom` in `src/database/mongo-options.ts`). **Sizing rule:** the worker's pool must be at least its total worker concurrency + 10.
- `FEATURE_TIER_CACHE_TTL_MS` (default `60000`; `0` disables) — API and worker. How long `FeatureGatingService` caches a tier document in process. Tiers change only through the seed script, so a re-seed applies within this window; the subscription is never cached.
- `OPENROUTER_TIMEOUT_MS` (default `240000`, min 1), `OPENROUTER_MAX_ATTEMPTS` (default `3`, min 1), `OPENROUTER_RETRY_BASE_MS` (default `1000`), `OPENROUTER_RETRY_MAX_DELAY_MS` (default `15000`), `OPENROUTER_RETRY_BUDGET_MS` (default `45000`) — the app-owned retry loop in `OpenRouterStrategy` (`sendWithRetries`, `src/llm/strategies/llm-retry.ts`); the SDK's retries are off. `ANTHROPIC_TIMEOUT_MS`, `ANTHROPIC_MAX_ATTEMPTS`, `ANTHROPIC_RETRY_BASE_MS`, `ANTHROPIC_RETRY_MAX_DELAY_MS` and `ANTHROPIC_RETRY_BUDGET_MS` (same defaults and bounds) drive the same loop for `AnthropicStrategy`, where a 529 overloaded is a retryable 5xx. Per try: a timeout of `min(<PREFIX>_TIMEOUT_MS, the call's timeoutMs, time left before its deadlineAt)` (`<PREFIX>` is `OPENROUTER` or `ANTHROPIC`; research turns ask 45 s; DOCUMENT drafts and Repairs pass the run deadline). Retryable failures (`toLLMError`: 408, 429, 5xx, transport and timeout errors, provider errors after `200 OK`) sleep `Retry-After` or full jitter; a call stops when tries run out, when its total sleep would pass the budget, or when the next try would start past its deadline. A caller's abort is never retried. `OPENROUTER_MAX_ATTEMPTS=1` restores single-try behaviour. Read by both processes, so a bad value fails either boot.
- `WORKFLOW_TEXT_CONCURRENCY`, `WORKFLOW_DOCUMENT_CONCURRENCY` (default `1`, min 1; worker only) — how many jobs the `workflow` and `workflow-document` workers run at once (`workflowWorkerOptions` in `src/workflow/workers/workflow-worker-options.ts`). Production starts at 10 and 2; 2 matches the Browserless Free plan's concurrent browsers. Count both in the Mongo pool sizing rule.
- `WORKFLOW_LOCK_DURATION_MS` (default `30000`, min 1000; worker only) — the BullMQ job lock on both artifact-run queues.
- `MAX_INFLIGHT_RUNS_PER_USER` (default `0` = off, min 0; API and worker), `RUN_INFLIGHT_LEASE_SECONDS` (default `1800`, min 1) — per-user cap on artifact runs in flight (`InflightRunLimiter`, `src/workflow/inflight-run-limiter.ts`). A Redis ZSET `workflow:inflight:{userId}` holds run ids scored by lease expiry; `ArtifactGenerationService` reserves a slot (atomic Lua, Redis `TIME`) after `assertLaunch` and before any write, under the run's pre-generated `_id`. Over the cap is a `429 run.too_many_in_flight`. The slot is released on enqueue failure, run success, and terminal failure (stalled jobs included, via `onFailed`), and the worker refreshes the lease each job attempt; a run still queued when its lease runs out has lost its slot (the refresh does not re-add it), so keep the lease well above the longest queue wait. Off means no Redis calls; a Redis error never fails a run (reserve fails open).
- `BROWSERLESS_MAX_CONCURRENT_SESSIONS` (default `0`: off), `BROWSERLESS_SLOT_WAIT_MAX_MS` (default `120000`) — the Browserless slot semaphore (`RenderSlots` in `src/document-render/render-slots.ts`). Each render session holds a lease in the Redis sorted set `browserless:slots` from just before it connects until it ends, so renders across every worker stay within the plan's concurrent-browser limit and wait instead of being refused. A lease lives `RENDER_SESSION_DEADLINE_MS + BROWSERLESS_SESSION_GRACE_MS + 5 s` (75 s), so a crashed worker's slot frees itself. A render waits up to `min(BROWSERLESS_SLOT_WAIT_MAX_MS, run deadline left − 20 s)`, then fails as transient `render.unavailable` with no render attempt recorded and nothing billed; each render attempt records its `slotWaitMs`. `0` makes no Redis calls; Redis errors fail open (a warning, and the render goes ahead). **Production on Browserless Free: `BROWSERLESS_MAX_CONCURRENT_SESSIONS=2`.** Only the worker renders, but both processes read the keys at boot. `bun run test:redis` (`*.redis-spec.ts`, not in `check`) runs the acquire script against the compose Redis.
- `TRASH_RETENTION_DAYS` (default `30`, min 1; API and worker, same value on both) — how long a deleted Artifact can be restored from Trash before the worker purges it for good.
- `WORKER_SHUTDOWN_TIMEOUT_MS` (default `120000`; worker only) — on the first `SIGTERM` or `SIGINT` the worker stops taking jobs, lets running ones finish, waits for their failure handlers, closes the app and exits 0; past this timeout it exits 1, and the unfinished job stalls and resumes on the next worker (`worker-shutdown.ts`). The host's drain window must be longer: on Railway, `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=130` (see `docs/monorepo.md`). Start the worker with `node` directly; a package-manager wrapper can swallow `SIGTERM`.

## Production

- The same build runs two processes: `node dist/main.js` (HTTP) and `node dist/workflow/workers/workflow.worker.js` (worker).
- The working directory must be `apps/api`. Mail templates and Design Systems are read from `process.cwd()/assets`.
- `nest build` must run under Node, not Bun. Under Bun, `require.resolve` honours tsconfig's `baseUrl`, so Nest's path-rewrite hook leaves `src/...` imports bare, and `dist/` then fails with `Cannot find module 'src/...'`.
- `Dockerfile` builds the image from the repository root: `docker build -f apps/api/Dockerfile -t marquill-api .`. `docker compose --profile app up -d` (run from the root) runs the API and worker against the local infrastructure.
- Storage is S3-compatible. With `R2_ENDPOINT` set (local MinIO), the client uses path-style URLs and `R2_ACCOUNT_ID` is unused; production leaves it unset and uses Cloudflare R2. Presigned URLs point at the endpoint, so the `--profile app` value `http://minio:9000` is unreachable from the browser. Run the api on the host for flows that touch presigned URLs.

## Writing Tests

**Every new service must have a corresponding `<name>.spec.ts` file.** When creating a service, write tests for all public methods before considering the task complete. Tests live alongside the source file.

Test files are colocated with their source files as `<name>.spec.ts`. Run a single file with:

```bash
bunx jest src/auth/auth.service.spec.ts
```

### Structure

- One outer `describe('<ClassName>')` per file.
- Nest a `describe('<methodName>')` for each public method under test.
- Name `it` blocks: `"should <expected behavior> when <condition>"`.

### Service construction

Prefer manual construction over `Test.createTestingModule` for unit tests — it is faster and gives finer control:

```typescript
const service = new MyService(depA as any, depB as any, depC as any);
// or for private-constructor patterns:
const service = Object.create(MyService.prototype) as MyService;
```

Only use `Test.createTestingModule` when testing NestJS lifecycle hooks or module wiring itself.

### Factory pattern

Wrap setup in a `makeService()` factory and call it in `beforeEach`. Return `{ service, mocks, fixtures }`:

```typescript
const makeService = () => {
  const userModel = { findOne: jest.fn(), create: jest.fn() };
  const configService = { get: jest.fn((key) => envValues[key]) };
  const service = new MyService(userModel as any, configService as any);
  const fixtures = { user: { _id: new Types.ObjectId(), email: 'a@b.com' } };
  return { service, mocks: { userModel, configService }, fixtures };
};

let service: MyService;
let mocks: ReturnType<typeof makeService>['mocks'];
let fixtures: ReturnType<typeof makeService>['fixtures'];

beforeEach(() => {
  jest.clearAllMocks();
  ({ service, mocks, fixtures } = makeService());
});
```

### Mocking modules

Mock relative paths and installed packages with a plain `jest.mock`. Pass `{ virtual: true }` only for `src/...` paths, which Jest cannot resolve (it does not read tsconfig's `baseUrl`):

```typescript
jest.mock('@clerk/backend', () => ({ verifyToken: jest.fn() }));
jest.mock('../common/HelperFn', () => ({ apiFetch: jest.fn() }));

jest.mock('src/database/schemas', () => ({
  PostStatus: { SCHEDULED: 'SCHEDULED', PUBLISHED: 'PUBLISHED', FAILED: 'FAILED' },
  AccountProvider: { LINKEDIN: 'LINKEDIN' },
}), { virtual: true });
```

Never make a mock virtual when Jest can resolve the module. A virtual mock gets a different module ID from the real file, and Jest caches IDs per importing file for the life of a worker. If an earlier suite in that worker loaded the same importer without the mock, the importer silently gets the real module, so the suite fails only in some full runs and can make real network calls. ESLint enforces this in spec files.

### Mongoose query chains

Mock chained Mongoose queries by composing `jest.fn()` return values:

```typescript
const exec = jest.fn().mockResolvedValue(results);
const sort = jest.fn().mockReturnValue({ exec });
const select = jest.fn().mockReturnValue({ sort });
const find = jest.fn().mockReturnValue({ select });
// Simulates: Model.find().select().sort().exec()

// For lean() pattern:
model.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(doc) });
```

### Assertions

```typescript
// Success
await expect(service.method()).resolves.toEqual(expected);

// Errors
await expect(service.method()).rejects.toThrow('message');
await expect(service.method()).rejects.toBeInstanceOf(ConflictException);
await expect(service.method()).rejects.toMatchObject({ response: { code: 'ERROR_CODE' } });

// Call verification
expect(mocks.model.save).toHaveBeenCalledTimes(1);
expect(mocks.model.updateOne).toHaveBeenCalledWith(filter, update, { upsert: true });
```

### Time-dependent tests

```typescript
const now = new Date('2026-01-01T00:00:00Z');
beforeEach(() => jest.useFakeTimers().setSystemTime(now));
afterEach(() => jest.useRealTimers());
```
