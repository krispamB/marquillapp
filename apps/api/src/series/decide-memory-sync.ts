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

type ExistingEntry = Pick<
  StoredMemoryEntry,
  'series' | 'status' | 'whatItSaid' | 'source' | 'publishedAt'
>;

export type MemorySyncAction =
  | { kind: 'remove' }
  // `source` is set when an entry without text must read another Post,
  // because the one it was to be written from is no longer published.
  | { kind: 'keep'; publishedAt?: Date; source?: MemoryPublication }
  | { kind: 'move'; publishedAt: Date; source?: MemoryPublication }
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
  if (entry && (sameSeries || !deleted)) {
    const { source } = entry;
    const lostSource =
      !deleted &&
      entry.whatItSaid === undefined &&
      !posts.some(({ post }) => source?.post.equals(post));
    return {
      kind: sameSeries ? 'keep' : 'move',
      publishedAt: first.publishedAt,
      ...(lostSource ? { source: first } : {}),
    };
  }
  return { kind: 'create', first };
}

/** Whether the action would write anything. False means it is in step. */
export function changesMemory(
  action: MemorySyncAction,
  entry: ExistingEntry | null,
): boolean {
  switch (action.kind) {
    case 'remove':
      return entry !== null;
    case 'keep':
      return (
        action.source !== undefined ||
        entry?.publishedAt?.getTime() !== action.publishedAt?.getTime()
      );
    default:
      return true;
  }
}
