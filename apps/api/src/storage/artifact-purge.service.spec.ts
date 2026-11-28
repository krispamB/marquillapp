import { Types } from 'mongoose';
import { VersionStatus } from '../database/schemas/artifact.schema';
import { ArtifactObjectsService } from './artifact-objects.service';
import { ArtifactPurgeService } from './artifact-purge.service';

interface FakeVersion {
  status: VersionStatus;
  sizeBytes?: number;
  contentDeletedAt?: Date;
  freePendingAt?: Date;
}

/**
 * Artifacts in memory. The claim and the tombstone apply only while an
 * Artifact has no `purgedAt`, as the real conditional updates do.
 */
const makeService = () => {
  const userId = new Types.ObjectId();
  const artifact = () => ({
    _id: new Types.ObjectId(),
    user: userId,
    purgedAt: undefined as Date | undefined,
    versions: [
      { status: VersionStatus.READY, sizeBytes: 100 },
      { status: VersionStatus.READY, sizeBytes: 40 },
      { status: VersionStatus.FAILED },
    ] as FakeVersion[],
  });
  const rows = [artifact(), artifact()];
  const unpurged = (id: Types.ObjectId) =>
    rows.find((row) => row._id.equals(id) && !row.purgedAt);

  const artifactModel = {
    find: jest.fn(() => ({
      lean: () =>
        Promise.resolve(
          rows.filter((row) => !row.purgedAt).map(({ _id }) => ({ _id })),
        ),
    })),
    updateOne: jest.fn((filter: { _id: Types.ObjectId }) =>
      Promise.resolve({ matchedCount: unpurged(filter._id) ? 1 : 0 }),
    ),
    findOneAndUpdate: jest.fn((filter: { _id: Types.ObjectId }) => ({
      lean: () => {
        const row = unpurged(filter._id);
        if (!row) return Promise.resolve(null);
        const before = {
          user: row.user,
          versions: row.versions.map((version) => ({ ...version })),
        };
        row.purgedAt = new Date();
        // Tombstones keep their size, pending, until the counter took it.
        for (const version of row.versions) {
          if (version.status !== VersionStatus.READY) continue;
          if (version.contentDeletedAt) continue;
          version.contentDeletedAt = row.purgedAt;
          version.freePendingAt = row.purgedAt;
        }
        return Promise.resolve(before);
      },
    })),
  };
  const bucket = {
    listFiles: jest.fn((prefix: string) =>
      Promise.resolve([`${prefix}1/document.pdf`]),
    ),
    deleteFiles: jest.fn().mockResolvedValue(undefined),
  };
  const storage = {
    add: jest.fn().mockResolvedValue(undefined),
    clearPendingFree: jest.fn().mockResolvedValue(undefined),
  };
  const service = new ArtifactPurgeService(
    artifactModel as never,
    storage as never,
    new ArtifactObjectsService(artifactModel as never, bucket),
  );
  return {
    service,
    rows,
    mocks: { artifactModel, bucket, storage },
    userId: userId.toString(),
  };
};

const cutoff = new Date('2026-10-29T00:00:00.000Z');

describe('ArtifactPurgeService', () => {
  describe('purgeExpiredTrash', () => {
    it('should claim only expired Artifacts, delete their prefixes and give back their bytes', async () => {
      const { service, rows, mocks, userId } = makeService();

      await expect(service.purgeExpiredTrash(cutoff)).resolves.toEqual({
        purged: 2,
        failed: 0,
        freedBytes: 280,
      });

      expect(mocks.artifactModel.find).toHaveBeenCalledWith(
        { deletedAt: { $lte: cutoff }, purgedAt: { $exists: false } },
        { _id: 1 },
      );
      expect(mocks.artifactModel.updateOne).toHaveBeenCalledWith(
        expect.objectContaining({ deletedAt: { $lte: cutoff } }),
        expect.anything(),
        expect.anything(),
      );
      expect(mocks.bucket.listFiles).toHaveBeenCalledWith(
        `artifacts/${rows[0]._id.toString()}/`,
      );
      expect(mocks.storage.add.mock.calls).toEqual([
        [userId, -140],
        [userId, -140],
      ]);
    });

    it('should subtract nothing again when it is re-run', async () => {
      const { service, mocks } = makeService();

      await service.purgeExpiredTrash(cutoff);
      await expect(service.purgeExpiredTrash(cutoff)).resolves.toEqual({
        purged: 0,
        failed: 0,
        freedBytes: 0,
      });

      expect(mocks.storage.add).toHaveBeenCalledTimes(2);
    });

    it('should keep an Artifact whose objects survive, purge the rest, and finish it next time', async () => {
      const { service, rows, mocks } = makeService();
      mocks.bucket.deleteFiles.mockRejectedValueOnce(new Error('R2 is down'));

      await expect(service.purgeExpiredTrash(cutoff)).resolves.toEqual({
        purged: 1,
        failed: 1,
        freedBytes: 140,
      });
      expect(rows[0].purgedAt).toBeUndefined();

      await expect(service.purgeExpiredTrash(cutoff)).resolves.toEqual({
        purged: 1,
        failed: 0,
        freedBytes: 140,
      });
      expect(mocks.storage.add).toHaveBeenCalledTimes(2);
    });

    it('should subtract once when two purges run over the same Artifact', async () => {
      const { service, mocks } = makeService();

      await Promise.all([
        service.purgeExpiredTrash(cutoff),
        service.purgeExpiredTrash(cutoff),
      ]);

      expect(mocks.storage.add).toHaveBeenCalledTimes(2);
    });
  });
});
