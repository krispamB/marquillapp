import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import {
  SERIES_MAINTENANCE_QUEUE_NAME,
  SERIES_MEMORY_SWEEP_JOB_NAME,
  SERIES_MEMORY_SWEEP_PATTERN,
} from './workflow.constants';

/**
 * The worker's hourly Series job. Only the worker uses it: it registers the
 * schedule at boot and consumes the jobs BullMQ creates.
 */
@Injectable()
export class SeriesMaintenanceQueue implements OnModuleInit, OnModuleDestroy {
  public queue: Queue;

  constructor(private config: ConfigService) {}

  onModuleInit() {
    this.queue = new Queue(SERIES_MAINTENANCE_QUEUE_NAME, {
      connection: { url: this.config.getOrThrow<string>('REDIS_URL') },
    });
  }

  async onModuleDestroy() {
    await this.queue.close();
  }

  /**
   * Creates or updates the job scheduler, and runs one sweep at a time across
   * every worker replica. Both calls are idempotent, so every boot may make
   * them.
   */
  async upsertSchedules(): Promise<void> {
    await this.queue.setGlobalConcurrency(1);
    await this.queue.upsertJobScheduler(
      SERIES_MEMORY_SWEEP_JOB_NAME,
      { pattern: SERIES_MEMORY_SWEEP_PATTERN, tz: 'UTC' },
      {
        name: SERIES_MEMORY_SWEEP_JOB_NAME,
        opts: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 60_000 },
          removeOnComplete: { count: 30 },
          removeOnFail: { count: 30 },
        },
      },
    );
  }
}
