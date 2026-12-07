import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { MEMORY_ENTRY_QUEUE_NAME } from './workflow.constants';

export interface MemoryEntryJob {
  entryId: string;
  writeId: string;
}

@Injectable()
export class MemoryEntryQueue implements OnModuleInit, OnModuleDestroy {
  private queue: Queue<MemoryEntryJob>;

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    this.queue = new Queue(MEMORY_ENTRY_QUEUE_NAME, {
      connection: { url: this.config.getOrThrow<string>('REDIS_URL') },
    });
  }

  async onModuleDestroy() {
    await this.queue.close();
  }

  async enqueue(job: MemoryEntryJob): Promise<void> {
    await this.queue.add('write', job, {
      jobId: job.writeId,
      attempts: 5,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: true,
      removeOnFail: true,
    });
  }
}
