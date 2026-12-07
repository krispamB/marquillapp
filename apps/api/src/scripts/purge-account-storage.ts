import 'dotenv/config';
import mongoose, { Types } from 'mongoose';
import { Artifact, ArtifactSchema } from '../database/schemas/artifact.schema';
import {
  MemoryEntrySchema,
  StoredMemoryEntry,
} from '../database/schemas/memory-entry.schema';
import { Series, SeriesSchema } from '../database/schemas/series.schema';
import {
  StorageUsage,
  StorageUsageSchema,
} from '../database/schemas/storage-usage.schema';
import { listFiles } from '../s3';
import { ArtifactObjectsService } from '../storage/artifact-objects.service';
import { ArtifactPurgeService } from '../storage/artifact-purge.service';
import { artifactObjectPrefix } from '../storage/object-keys';
import { headObjectSizer, s3ObjectBucket } from '../storage/storage.module';
import { StorageService } from '../storage/storage.service';
import { sumSizes } from '../storage/stored-size';
import { accountSeriesStore } from './account-series-store';
import {
  parseAccountPurgeArgs,
  purgeAccountStorage,
  type AccountPurgeStore,
} from './account-storage-purge';

// Mongoose's default collection for the `User` model, read raw: only its id
// and email are needed.
const USERS = 'users';

const OBJECT_ID = /^[0-9a-f]{24}$/i;

/**
 * `bun run db:purge:account-storage -- --user <id or email>` reports what an
 * account-deletion request would delete; add `--apply` to delete it. Needs
 * MONGO_URI and the R2 keys.
 */
async function run(): Promise<void> {
  const args = parseAccountPurgeArgs(process.argv.slice(2));
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error('MONGO_URI is missing. Please set it in your environment.');
  }

  await mongoose.connect(mongoUri, { autoIndex: false });
  console.log('[account-storage-purge] Connected using MONGO_URI.');

  try {
    const artifacts = mongoose.model<Artifact>(Artifact.name, ArtifactSchema);
    const usages = mongoose.model<StorageUsage>(
      StorageUsage.name,
      StorageUsageSchema,
    );
    const storage = new StorageService(usages, artifacts, headObjectSizer);
    const objects = new ArtifactObjectsService(artifacts, s3ObjectBucket);
    const purger = new ArtifactPurgeService(artifacts, storage, objects);

    const store: AccountPurgeStore = {
      findUserId: async (idOrEmail) => {
        const user = await mongoose.connection
          .collection(USERS)
          .findOne(
            OBJECT_ID.test(idOrEmail)
              ? { _id: new Types.ObjectId(idOrEmail) }
              : { email: idOrEmail },
            { projection: { _id: 1 } },
          );
        return user ? String(user._id) : undefined;
      },
      listArtifacts: async (userId) => {
        const rows = await artifacts
          .find(
            { user: new Types.ObjectId(userId) },
            { type: 1, deletedAt: 1, purgedAt: 1, 'versions.sizeBytes': 1 },
          )
          .lean();
        return rows.map((row) => ({
          id: row._id.toString(),
          type: row.type,
          deleted: Boolean(row.deletedAt),
          purged: Boolean(row.purgedAt),
          bytes: sumSizes(
            row.versions.map((version) => ({
              sizeBytes: version.sizeBytes ?? 0,
            })),
          ),
        }));
      },
      countObjects: async (artifactId) =>
        (await listFiles(artifactObjectPrefix(artifactId))).length,
      purge: async (userId, artifactId) => {
        await purger.purge(new Types.ObjectId(artifactId), {
          user: new Types.ObjectId(userId),
        });
      },
      deleteObjects: (artifactId) => objects.deleteArtifactObjects(artifactId),
      usedBytes: async (userId) => (await storage.usage(userId)).usedBytes,
      resetCounter: async (userId) => {
        await storage.reset(userId);
      },
      ...accountSeriesStore({
        artifacts,
        series: mongoose.model<Series>(Series.name, SeriesSchema),
        entries: mongoose.model<StoredMemoryEntry>(
          StoredMemoryEntry.name,
          MemoryEntrySchema,
        ),
      }),
    };

    const result = await purgeAccountStorage(store, args, (message) =>
      console.log(`[account-storage-purge] ${message}`),
    );
    if (!args.apply) {
      console.log(
        '[account-storage-purge] Dry run: nothing was deleted. Re-run with --apply to delete it.',
      );
    }
    if (result.failedArtifactIds.length > 0) {
      throw new Error('Some artifacts were not purged. Run the script again.');
    }
  } finally {
    await mongoose.disconnect();
    console.log('[account-storage-purge] Disconnected.');
  }
}

run().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[account-storage-purge] Failed: ${message}`);
  process.exit(1);
});
