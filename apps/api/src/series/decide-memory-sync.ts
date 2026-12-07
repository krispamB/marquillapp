import type { Types } from 'mongoose';
import {
  MemoryEntryStatus,
  StoredMemoryEntry,
} from '../database/schemas/memory-entry.schema';

export interface MemoryPublication {
  post: Types.ObjectId;
  version: number;
  publishedAt: Date;
}

type ExistingEntry = Pick<StoredMemoryEntry, 'series' | 'status'>;

type MemorySyncAction =
  | { kind: 'remove' }
  | { kind: 'keep'; publishedAt?: Date }
  | { kind: 'move'; publishedAt: Date }
  | { kind: 'create'; first: MemoryPublication };

/** Series spec §3. The caller supplies publications in Post id order for ties. */
export function decideMemorySync(
  series: Types.ObjectId | undefined,
  posts: readonly MemoryPublication[],
  entry: ExistingEntry | null,
): MemorySyncAction {
  if (!series) return { kind: 'remove' };
  const sameSeries = entry?.series.equals(series);
  const deleted = entry?.status === MemoryEntryStatus.DELETED;
  const first = posts.reduce<MemoryPublication | undefined>(
    (earliest, post) =>
      !earliest || post.publishedAt < earliest.publishedAt ? post : earliest,
    undefined,
  );

  if (!first) {
    return sameSeries && deleted ? { kind: 'keep' } : { kind: 'remove' };
  }
  if (sameSeries) return { kind: 'keep', publishedAt: first.publishedAt };
  if (entry && !deleted)
    return { kind: 'move', publishedAt: first.publishedAt };
  return { kind: 'create', first };
}
