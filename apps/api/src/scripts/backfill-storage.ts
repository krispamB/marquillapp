import 'dotenv/config';
import mongoose from 'mongoose';
import {
  Artifact,
  ArtifactSchema,
  ArtifactType,
} from '../database/schemas/artifact.schema';
import {
  StorageUsage,
  StorageUsageSchema,
} from '../database/schemas/storage-usage.schema';
import { headObjectSizer } from '../storage/storage.module';
import { StorageService } from '../storage/storage.service';
import { backfillStorage } from './storage-backfill';

/**
 * `bun run db:backfill:storage` reports what each user stores against their
 * counter; `-- --apply` writes the measured sizes and corrects the counters.
 * Needs MONGO_URI and the R2 keys (it measures objects with HeadObject).
 */
async function run(): Promise<void> {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error('MONGO_URI is missing. Please set it in your environment.');
  }

  const apply = process.argv.slice(2).includes('--apply');
  await mongoose.connect(mongoUri, { autoIndex: false });
  console.log('[storage-backfill] Connected using MONGO_URI.');

  try {
    const artifacts = mongoose.model<Artifact>(Artifact.name, ArtifactSchema);
    const usages = mongoose.model<StorageUsage>(
      StorageUsage.name,
      StorageUsageSchema,
    );
    if (apply) {
      // The counter's unique index must exist before any counter is written.
      await usages.createIndexes();
    }
    const storage = new StorageService(usages, artifacts, headObjectSizer);

    await backfillStorage(
      {
        listUserIds: async () => {
          const [owners, counted]: unknown[][] = await Promise.all([
            artifacts.distinct('user', { type: ArtifactType.DOCUMENT }),
            usages.distinct('userId'),
          ]);
          return [...new Set([...owners, ...counted].map(String))];
        },
        reconcileUser: (userId, options) =>
          storage.reconcileUser(userId, options),
      },
      { apply, log: (message) => console.log(`[storage-backfill] ${message}`) },
    );
    if (!apply) {
      console.log(
        '[storage-backfill] No changes applied. Re-run with --apply after reviewing the report.',
      );
    }
  } finally {
    await mongoose.disconnect();
    console.log('[storage-backfill] Disconnected.');
  }
}

run().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[storage-backfill] Failed: ${message}`);
  process.exit(1);
});
