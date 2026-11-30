import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import {
  APPLY_PENDING_DOWNGRADES_JOB_NAME,
  APPLY_PENDING_DOWNGRADES_PATTERN,
  BILLING_MAINTENANCE_QUEUE_NAME,
} from './workflow.constants';

/**
 * The worker's recurring billing job. Only the worker uses it: it registers
 * the schedule at boot and consumes the jobs BullMQ creates.
 */
@Injectable()
export class BillingMaintenanceQueue implements OnModuleInit, OnModuleDestroy {
  public queue: Queue;

  constructor(private config: ConfigService) {}

  onModuleInit() {
    this.queue = new Queue(BILLING_MAINTENANCE_QUEUE_NAME, {
      connection: {
        url: this.config.get<string>('REDIS_URL')!,
      },
    });
  }

  async onModuleDestroy() {
    await this.queue.close();
  }

  /**
   * Creates or updates the job scheduler, and runs one job at a time across
   * every worker replica so two passes never switch the same price. Both
   * calls are idempotent, so every worker boot may make them.
   */
  async upsertSchedules(): Promise<void> {
    await this.queue.setGlobalConcurrency(1);
    await this.queue.upsertJobScheduler(
      APPLY_PENDING_DOWNGRADES_JOB_NAME,
      { pattern: APPLY_PENDING_DOWNGRADES_PATTERN, tz: 'UTC' },
      {
        name: APPLY_PENDING_DOWNGRADES_JOB_NAME,
        opts: {
          // The next pass is 10 minutes away; it is the retry.
          attempts: 1,
          removeOnComplete: { count: 30 },
          removeOnFail: { count: 100 },
        },
      },
    );
  }
}
