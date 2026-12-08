import { Job, QueueEvents, Worker } from 'bullmq';
import {
  BILLING_MAINTENANCE_QUEUE_NAME,
  EMAIL_QUEUE_NAME,
  LINKEDIN_AVATAR_REFRESH_QUEUE_NAME,
  DOCUMENT_QUEUE_NAME,
  MEDIA_UPLOAD_QUEUE_NAME,
  MEMORY_ENTRY_QUEUE_NAME,
  QUEUE_NAME,
  SCHEDULE_QUEUE_NAME,
  SERIES_MAINTENANCE_QUEUE_NAME,
  STORAGE_MAINTENANCE_QUEUE_NAME,
} from '../workflow.constants';
import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module';
import { PostService } from '../../post/post.service';
import { linkedinPostUrl } from '../../post/linkedin-post-url';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User } from '../../database/schemas';
import { AuthService } from '../../auth/auth.service';
import { MailService } from '../../mail';
import { EmailQueue } from '../email.queue';
import { WorkflowQueue } from '../workflow.queue';
import { processEmailJob } from './email.worker.handler';
import { ArtifactRunProcessor } from './artifact-run.worker.handler';
import { AgentRunnerService } from '../../agent/agent-runner.service';
import { ArtifactService } from '../../artifact/artifact.service';
import { SeriesContextService } from '../../series/series-context.service';
import { DocumentRendererService } from '../../document-render/document-renderer.service';
import { FontInlinerService } from '../../document-render/font-inliner.service';
import { DesignSystemsService } from '../../design-system/design-systems.service';
import { findFile, uploadFile } from '../../s3';
import { createDocumentObjectStore } from '../../storage/document-object-store';
import { CreditMeterService } from '../../feature-gating/credit-meter.service';
import { FeatureGatingService } from '../../feature-gating/feature-gating.service';
import { InflightRunLimiter } from '../inflight-run-limiter';
import { RedisService } from '../../redis/redis.service';
import { WorkflowRunService } from '../workflow-run.service';
import { BuildInput } from '../engine/workflow.types';
import { LinkedinMediaService } from '../../post/linkedin-media.service';
import { MediaUploadJobData } from '../media-upload.queue';
import {
  handleMediaUploadJobExhausted,
  processMediaUploadJob,
} from './media-upload.worker.handler';
import { handleStalledFailure } from './stalled-failure';
import {
  installWorkerShutdown,
  readWorkerShutdownTimeoutMs,
} from './worker-shutdown';
import { workflowWorkerOptions } from './workflow-worker-options';
import { ArtifactObjectsService } from '../../storage/artifact-objects.service';
import { StorageService } from '../../storage/storage.service';
import { ArtifactPurgeService } from '../../storage/artifact-purge.service';
import { readTrashRetentionDays } from '../../storage/trash-retention';
import { StorageMaintenanceQueue } from '../storage-maintenance.queue';
import { processStorageMaintenanceJob } from './storage-maintenance.worker.handler';
import { BillingMaintenanceQueue } from '../billing-maintenance.queue';
import { processBillingMaintenanceJob } from './billing-maintenance.worker.handler';
import { SeriesMaintenanceQueue } from '../series-maintenance.queue';
import { processSeriesMaintenanceJob } from './series-maintenance.worker.handler';
import { SeriesMemorySweepService } from '../../series/series-memory-sweep.service';
import { PaymentService } from '../../payment/payment.service';
import { ConfigService } from '@nestjs/config';
import { Artifact } from '../../database/schemas/artifact.schema';
import { StoredMemoryEntry } from '../../database/schemas/memory-entry.schema';
import { Post } from '../../database/schemas/post.schema';
import { Series } from '../../database/schemas/series.schema';
import { LLMService } from '../../llm/llm.service';
import { ResponseParserService } from '../../llm/parsers/responseParser.service';
import type { MemoryEntryJob } from '../memory-entry.queue';
import { MemoryEntryProcessor } from './memory-entry.worker.handler';

async function bootstrapWorker() {
  const logger = new Logger(
    bootstrapWorker.name.charAt(0).toUpperCase() +
      bootstrapWorker.name.slice(1),
  );
  // Read before the app boots, so a bad value fails fast.
  const shutdownTimeoutMs = readWorkerShutdownTimeoutMs(process.env);
  const runWorkerOptions = workflowWorkerOptions(process.env);
  const trashRetentionDays = readTrashRetentionDays(process.env);
  logger.log('Bootstrapping workflow context...');
  const app = await NestFactory.createApplicationContext(WorkerModule);

  const postService = app.get(PostService);
  const authService = app.get(AuthService);
  const mailService = app.get(MailService);
  const emailQueue = app.get(EmailQueue);
  const userModel = app.get<Model<User>>(getModelToken(User.name));
  const linkedinMediaService = app.get(LinkedinMediaService);

  logger.log('NestJs context ready');

  // Every `StepContext` role, resolved once. `RunEventEmitter` and
  // `RunCreditMeter` are per-run, so the processor builds those itself.
  const artifactRuns = new ArtifactRunProcessor({
    agent: app.get(AgentRunnerService),
    artifacts: app.get(ArtifactService),
    series: app.get(SeriesContextService),
    designSystems: app.get(DesignSystemsService),
    renderer: app.get(DocumentRendererService),
    fonts: app.get(FontInlinerService),
    // HTML is stored gzipped and read back inflated.
    objects: createDocumentObjectStore({ upload: uploadFile, find: findFile }),
    creditMeter: app.get(CreditMeterService),
    featureGating: app.get(FeatureGatingService),
    runs: app.get(WorkflowRunService),
    inflight: app.get(InflightRunLimiter),
    redis: app.get(RedisService).getClient(),
    logger,
  });

  // Two workers on the same processor: `workflow` (POST, POLL, and DOCUMENT
  // jobs enqueued before the split; the processor is type-agnostic) and
  // `workflow-document`, each with its own concurrency.
  const workflowQueues = app.get(WorkflowQueue);
  const runConnection = {
    url: process.env.REDIS_URL!,
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  };
  const runWorkers: Worker[] = [];
  const runEvents: QueueEvents[] = [];
  for (const queueName of [QUEUE_NAME, DOCUMENT_QUEUE_NAME] as const) {
    const options = runWorkerOptions[queueName];
    const worker = new Worker(
      queueName,
      (job: Job<BuildInput>) => artifactRuns.process(job),
      { connection: runConnection, ...options },
    );
    logger.log(
      `Worker on ${queueName}: concurrency ${options.concurrency}, lock ${options.lockDuration} ms`,
    );

    // Fires on every failed attempt; the processor decides which one ends the run.
    worker.on('failed', (job, error) => {
      if (!job) return;
      artifactRuns.onFailed(job, error).catch((err) => logger.error(err));
    });

    // Queue-wide: a job that stalled out ends its run even when no worker in
    // this process reports it. `onFailed` ends a run at most once.
    const queue = workflowQueues.queueFor(queueName);
    const events = new QueueEvents(queueName, { connection: runConnection });
    events.on('failed', (event) => {
      handleStalledFailure(event, {
        getJob: (jobId) => queue.getJob(jobId),
        onFailed: (job, error) => artifactRuns.onFailed(job, error),
        logger,
      }).catch((err) => logger.error(err));
    });

    runWorkers.push(worker);
    runEvents.push(events);
  }

  const memoryEntries = new MemoryEntryProcessor({
    entries: app.get(getModelToken(StoredMemoryEntry.name)),
    artifacts: app.get(getModelToken(Artifact.name)),
    posts: app.get(getModelToken(Post.name)),
    series: app.get(getModelToken(Series.name)),
    objects: createDocumentObjectStore({ upload: uploadFile, find: findFile }),
    llm: app.get(LLMService),
    parser: app.get(ResponseParserService),
    config: app.get(ConfigService),
    logger,
  });
  const memoryWorker = new Worker(
    MEMORY_ENTRY_QUEUE_NAME,
    (job: Job<MemoryEntryJob>) => memoryEntries.process(job),
    { connection: runConnection },
  );
  const memoryFailures = new Set<Promise<void>>();
  // The local failed event carries job data even though removeOnFail removed
  // the Redis record, including when BullMQ fails an exhausted stalled job.
  memoryWorker.on('failed', (job, error) => {
    if (!job) return;
    const failure = memoryEntries
      .onFailed(job, error)
      .catch((err) => logger.error(err))
      .finally(() => memoryFailures.delete(failure));
    memoryFailures.add(failure);
  });
  memoryWorker.on('error', (error) => logger.error(error));
  logger.log(`Worker on ${MEMORY_ENTRY_QUEUE_NAME}`);

  const scheduleWorker = new Worker(
    SCHEDULE_QUEUE_NAME,
    async (job: Job) => {
      try {
        const { postId, userId } = job.data;
        const user = await userModel.findById(userId);
        if (!user) {
          logger.error(`User not found for schedule job ${job.id}`);
          return;
        }

        const post = await postService.publishPost(postId);
        try {
          await emailQueue.addScheduledPostPublishedEmailJob(
            user.email,
            user.name,
            postId,
            linkedinPostUrl(post.channelPostId),
          );
        } catch (error) {
          logger.warn(
            `Failed to enqueue scheduled post published email for post ${postId}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      } catch (error) {
        logger.error(error);
        throw error;
      }
    },
    {
      connection: {
        url: process.env.REDIS_URL!,
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      },
    },
  );

  const avatarRefreshWorker = new Worker(
    LINKEDIN_AVATAR_REFRESH_QUEUE_NAME,
    async (job: Job) => {
      try {
        const connectedAccountId = job.data?.connectedAccountId;
        if (!connectedAccountId) {
          logger.warn(
            `Skipping avatar refresh job ${job.id}; missing account id`,
          );
          return;
        }

        logger.log(
          `Processing LinkedIn avatar refresh for ${connectedAccountId}`,
        );
        await authService.refreshLinkedinAvatarForAccount(connectedAccountId);
      } catch (error) {
        logger.error(error);
        throw error;
      }
    },
    {
      connection: {
        url: process.env.REDIS_URL!,
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      },
    },
  );

  const emailWorker = new Worker(
    EMAIL_QUEUE_NAME,
    async (job: Job) => {
      try {
        await processEmailJob(job, logger, mailService);
      } catch (error) {
        logger.error(error);
        throw error;
      }
    },
    {
      connection: {
        url: process.env.REDIS_URL!,
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      },
    },
  );

  const mediaUploadWorker = new Worker(
    MEDIA_UPLOAD_QUEUE_NAME,
    async (job: Job<MediaUploadJobData>) => {
      try {
        await processMediaUploadJob(job, logger, linkedinMediaService);
      } catch (error) {
        logger.error(error);
        throw error;
      }
    },
    {
      connection: {
        url: process.env.REDIS_URL!,
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      },
    },
  );

  mediaUploadWorker.on('failed', (job, error) => {
    if (!job) return;
    if (job.attemptsMade >= (job.opts.attempts ?? 1)) {
      handleMediaUploadJobExhausted(job, logger, linkedinMediaService).catch(
        (failure) => logger.error(failure),
      );
      return;
    }
    logger.warn(
      `Media upload job ${job.id} failed (attempt ${job.attemptsMade}/${job.opts.attempts ?? 1}): ${error.message}`,
    );
  });

  // One job at a time in this process, so its purge and reconcile don't overlap.
  const storageMaintenanceWorker = new Worker(
    STORAGE_MAINTENANCE_QUEUE_NAME,
    async (job: Job) => {
      try {
        await processStorageMaintenanceJob(job, {
          purge: app.get(ArtifactPurgeService),
          objects: app.get(ArtifactObjectsService),
          storage: app.get(StorageService),
          retentionDays: trashRetentionDays,
          logger,
        });
      } catch (error) {
        logger.error(error);
        throw error;
      }
    },
    {
      connection: {
        url: process.env.REDIS_URL!,
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      },
    },
  );
  // A failure here must not stop the worker taking the other queues' jobs; the
  // next boot registers the schedules again.
  app
    .get(StorageMaintenanceQueue)
    .upsertSchedules()
    .catch((error) => logger.error(error));

  const billingMaintenanceWorker = new Worker(
    BILLING_MAINTENANCE_QUEUE_NAME,
    async (job: Job) => {
      try {
        await processBillingMaintenanceJob(job, {
          payments: app.get(PaymentService),
          logger,
        });
      } catch (error) {
        logger.error(error);
        throw error;
      }
    },
    {
      connection: {
        url: process.env.REDIS_URL!,
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      },
    },
  );
  app
    .get(BillingMaintenanceQueue)
    .upsertSchedules()
    .catch((error) => logger.error(error));

  const seriesMaintenanceWorker = new Worker(
    SERIES_MAINTENANCE_QUEUE_NAME,
    async (job: Job) => {
      try {
        await processSeriesMaintenanceJob(job, {
          sweep: app.get(SeriesMemorySweepService),
          logger,
        });
      } catch (error) {
        logger.error(error);
        throw error;
      }
    },
    { connection: runConnection },
  );
  seriesMaintenanceWorker.on('error', (error) => logger.error(error));
  app
    .get(SeriesMaintenanceQueue)
    .upsertSchedules()
    .catch((error) => logger.error(error));

  installWorkerShutdown({
    signals: process,
    closables: [
      ...runWorkers,
      scheduleWorker,
      memoryWorker,
      avatarRefreshWorker,
      emailWorker,
      mediaUploadWorker,
      storageMaintenanceWorker,
      billingMaintenanceWorker,
      seriesMaintenanceWorker,
    ],
    listeners: runEvents,
    idle: async () => {
      await Promise.all([artifactRuns.idle(), ...memoryFailures]);
    },
    app,
    exit: (code) => process.exit(code),
    timeoutMs: shutdownTimeoutMs,
    timers: {
      setTimeout: (callback, ms) => setTimeout(callback, ms),
      clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
    },
    logger,
  });
}
bootstrapWorker();
