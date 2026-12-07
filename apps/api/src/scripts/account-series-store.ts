import { Model, Types } from 'mongoose';
import type { Artifact } from '../database/schemas/artifact.schema';
import type { StoredMemoryEntry } from '../database/schemas/memory-entry.schema';
import type { Series } from '../database/schemas/series.schema';
import type { AccountPurgeStore } from './account-storage-purge';

/** The Series part of the account purge (docs/series-spec.md, section 3). */
export function accountSeriesStore({
  artifacts,
  series,
  entries,
}: {
  artifacts: Model<Artifact>;
  series: Model<Series>;
  entries: Model<StoredMemoryEntry>;
}): Pick<AccountPurgeStore, 'countSeries' | 'deleteSeries'> {
  return {
    countSeries: async (userId) => {
      const user = new Types.ObjectId(userId);
      return {
        series: await series.countDocuments({ user }),
        memoryEntries: await entries.countDocuments({ user }),
      };
    },
    // The Series go first: from then on nothing can add an entry, so the
    // sweep cannot write one again for a Post that is still published.
    deleteSeries: async (userId) => {
      const user = new Types.ObjectId(userId);
      await series.deleteMany({ user });
      await artifacts.updateMany(
        { user, series: { $exists: true } },
        { $unset: { series: '' }, $inc: { seriesRevision: 1 } },
        { timestamps: false },
      );
      await entries.deleteMany({ user });
    },
  };
}
