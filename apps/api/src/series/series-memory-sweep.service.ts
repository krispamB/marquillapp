import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
// The schema files, not the barrel, which most specs mock.
import { Artifact } from '../database/schemas/artifact.schema';
import {
  MemoryEntryStatus,
  StoredMemoryEntry,
} from '../database/schemas/memory-entry.schema';
import { MemoryEntryQueue } from '../workflow/memory-entry.queue';
import {
  SeriesMemoryService,
  type MemoryArtifact,
} from './series-memory.service';

/** A write takes minutes, retries included. Past this its job was lost. */
export const STUCK_WRITE_MS = 30 * 60 * 1000;
/** Hourly, so about a day. Then the entry becomes FAILED, and can be retried. */
export const MAX_WRITE_REQUEUES = 24;

const BATCH_SIZE = 200;

export interface MemorySweepSummary {
  /** Artifacts whose entry did not match what is published. */
  synced: number;
  /** Writes queued again. */
  requeued: number;
  /** Writes given up on, now FAILED. */
  abandoned: number;
  /** Items that could not be repaired; the next sweep tries them again. */
  failed: number;
}

/**
 * Repairs what a crash or a swallowed error left behind (docs/series-spec.md,
 * section 3). It reads in batches through indexes and writes only where
 * something is wrong. Safe to repeat.
 */
@Injectable()
export class SeriesMemorySweepService {
  private readonly logger = new Logger(SeriesMemorySweepService.name);

  constructor(
    @InjectModel(Artifact.name) private readonly artifacts: Model<Artifact>,
    @InjectModel(StoredMemoryEntry.name)
    private readonly entries: Model<StoredMemoryEntry>,
    private readonly memory: SeriesMemoryService,
    private readonly queue: MemoryEntryQueue,
  ) {}

  async sweep(): Promise<MemorySweepSummary> {
    const summary = { synced: 0, requeued: 0, abandoned: 0, failed: 0 };
    await this.requeueStuckWrites(summary);
    await this.syncMembers(summary);
    await this.syncLeftovers(summary);
    return summary;
  }

  /** Includes pasted entries, which no sync covers. */
  private async requeueStuckWrites(summary: MemorySweepSummary) {
    const now = new Date();
    const stuck = this.entries
      .find(
        {
          status: MemoryEntryStatus.WRITING,
          writeStartedAt: { $lt: new Date(now.getTime() - STUCK_WRITE_MS) },
        },
        { writeId: 1, writeRequeues: 1 },
      )
      .lean()
      .cursor({ batchSize: BATCH_SIZE });
    for await (const { _id, writeId, writeRequeues = 0 } of stuck) {
      await this.repair(summary, { entryId: _id.toString() }, async () => {
        const write = { _id, writeId, status: MemoryEntryStatus.WRITING };
        if (writeRequeues >= MAX_WRITE_REQUEUES) {
          await this.entries.updateOne(write, {
            $set: { status: MemoryEntryStatus.FAILED },
          });
          summary.abandoned += 1;
          return;
        }
        // The same write, so a job that is still queued is not added twice.
        // Queue first: if that fails, the entry still reads as stuck.
        await this.queue.enqueue({ entryId: _id.toString(), writeId });
        await this.entries.updateOne(write, {
          $set: { writeStartedAt: now },
          $inc: { writeRequeues: 1 },
        });
        summary.requeued += 1;
      });
    }
  }

  /** Artifacts in a Series: a missed publish, Post delete or move. */
  private async syncMembers(summary: MemorySweepSummary) {
    const members = this.artifacts
      .find({ series: { $exists: true } }, { user: 1, series: 1 })
      // In Series order, so one user's Artifacts share a batch.
      .sort({ series: 1 })
      .lean<MemoryArtifact[]>()
      .cursor({ batchSize: BATCH_SIZE });
    for await (const batch of inBatches(members)) {
      await this.syncAll(summary, await this.memory.findOutOfStep(batch));
    }
  }

  /** Entries whose Artifact is no longer in any Series, or is gone. */
  private async syncLeftovers(summary: MemorySweepSummary) {
    const entries = this.entries
      .find({ artifact: { $type: 'objectId' } }, { artifact: 1 })
      .sort({ artifact: 1 })
      .lean()
      .cursor({ batchSize: BATCH_SIZE });
    for await (const batch of inBatches(entries)) {
      const ids = batch.flatMap(({ artifact }) => artifact ?? []);
      const members = await this.artifacts
        .find({ _id: { $in: ids }, series: { $type: 'objectId' } }, { _id: 1 })
        .lean();
      const inSeries = new Set(members.map(({ _id }) => _id.toString()));
      await this.syncAll(
        summary,
        ids.filter((id) => !inSeries.has(id.toString())),
      );
    }
  }

  private async syncAll(summary: MemorySweepSummary, ids: Types.ObjectId[]) {
    for (const id of ids) {
      await this.repair(summary, { artifactId: id.toString() }, async () => {
        await this.memory.sync(id);
        summary.synced += 1;
      });
    }
  }

  /** One item that fails does not stop the others. */
  private async repair(
    summary: MemorySweepSummary,
    item: Record<string, string>,
    work: () => Promise<void>,
  ) {
    try {
      await work();
    } catch (error: unknown) {
      summary.failed += 1;
      this.logger.error({
        event: 'series.memory_repair_failed',
        ...item,
        error,
      });
    }
  }
}

async function* inBatches<T>(rows: AsyncIterable<T>): AsyncGenerator<T[]> {
  let batch: T[] = [];
  for await (const row of rows) {
    batch.push(row);
    if (batch.length < BATCH_SIZE) continue;
    yield batch;
    batch = [];
  }
  if (batch.length) yield batch;
}
