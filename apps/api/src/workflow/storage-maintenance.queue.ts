import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import {
  STORAGE_MAINTENANCE_QUEUE_NAME,
  STORAGE_MAINTENANCE_SCHEDULES,
} from './workflow.constants';

/**
 * The daily storage jobs. Only the worker uses it: it registers the schedules
 * at boot and consumes the jobs BullMQ then creates, so nothing else enqueues
 * on this queue.
 */
@Injectable()
export class StorageMaintenanceQueue implements OnModuleInit, OnModuleDestroy {
  public queue: Queue;

  constructor(private config: ConfigService) {}

  onModuleInit() {
    this.queue = new Queue(STORAGE_MAINTENANCE_QUEUE_NAME, {
      connection: {
        url: this.config.get<string>('REDIS_URL')!,
      },
    });
  }

  async onModuleDestroy() {
    await this.queue.close();
  }

  /**
   * Creates or updates one BullMQ job scheduler per daily job, and limits the
   * queue to one job at a time across every worker replica, so a purge and a
   * reconcile never overlap. Both are idempotent, so every worker boot and
   * every replica may call it.
   */
  async upsertSchedules(): Promise<void> {
    await this.queue.setGlobalConcurrency(1);
    for (const { jobName, pattern } of STORAGE_MAINTENANCE_SCHEDULES) {
      await this.queue.upsertJobScheduler(
        jobName,
        { pattern, tz: 'UTC' },
        {
          name: jobName,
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
}
