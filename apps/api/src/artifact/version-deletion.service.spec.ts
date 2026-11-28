import { NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { VersionStatus } from '../database/schemas/artifact.schema';
import { VersionDeletionService } from './version-deletion.service';

interface FakeVersion {
  version: number;
  status: VersionStatus;
  content?: Record<string, unknown>;
  sizeBytes?: number;
  storedObjects?: { key: string; sizeBytes: number }[];
  contentDeletedAt?: Date;
  freePendingAt?: Date;
  pinHolds?: { id: string; until: Date }[];
}

interface ClaimFilter {
  pinRevision?: number;
  versions: {
    $elemMatch: {
      version: number;
      pinHolds?: { $not: { $elemMatch: { until: { $gt: Date } } } };
    };
  };
}

/**
 * One stored Artifact. `findOneAndUpdate` applies the claim the way Mongo
 * would: only while the version is untombstoned, holds no pin hold live at
 * the claim's `now`, and `pinRevision` has not moved, in one step.
 */
const makeService = () => {
  const userId = new Types.ObjectId().toString();
  const artifactId = new Types.ObjectId().toString();
  const stored = (version: number): FakeVersion => ({
    version,
    status: VersionStatus.READY,
    content: { commentary: `v${version}` },
    sizeBytes: 300,
    storedObjects: [
      {
        key: `artifacts/${artifactId}/${version}/document.pdf`,
        sizeBytes: 300,
      },
    ],
  });
  const state = {
    currentVersion: 3,
    pinRevision: 0,
    versions: [stored(1), stored(2), stored(3)] as FakeVersion[],
  };
  const lean = <T>(value: () => T) => ({
    lean: jest.fn(() => Promise.resolve(value())),
  });

  const artifactModel = {
    findOne: jest.fn(() => lean(() => structuredClone(state))),
    findOneAndUpdate: jest.fn(
      (filter: ClaimFilter, update: { $set: Record<string, Date> }) =>
        lean(() => {
          const match = filter.versions.$elemMatch;
          const target = state.versions.find(
            (v) => v.version === match.version,
          );
          const liveAt = match.pinHolds?.$not.$elemMatch.until.$gt;
          if (
            !target ||
            target.contentDeletedAt ||
            (filter.pinRevision ?? 0) !== state.pinRevision ||
            !liveAt ||
            target.pinHolds?.some((hold) => hold.until > liveAt)
          ) {
            return null;
          }
          const before = structuredClone(state);
          target.contentDeletedAt = update.$set['versions.$.contentDeletedAt'];
          target.freePendingAt = update.$set['versions.$.freePendingAt'];
          delete target.content;
          delete target.storedObjects;
          delete target.pinHolds;
          return before;
        }),
    ),
  };
  const postModel = { exists: jest.fn().mockResolvedValue(null) };
  const storage = {
    add: jest.fn().mockResolvedValue(undefined),
    clearPendingFree: jest.fn().mockResolvedValue(undefined),
  };
  const objects = { deleteVersionObjects: jest.fn().mockResolvedValue(true) };
  const service = new VersionDeletionService(
    artifactModel as never,
    postModel as never,
    storage as never,
    objects as never,
  );
  return {
    service,
    state,
    mocks: { artifactModel, postModel, storage, objects },
    userId,
    artifactId,
  };
};

let service: VersionDeletionService;
let state: ReturnType<typeof makeService>['state'];
let mocks: ReturnType<typeof makeService>['mocks'];
let userId: string;
let artifactId: string;

beforeEach(() => {
  ({ service, state, mocks, userId, artifactId } = makeService());
});

const expectNothingDeleted = () => {
  expect(mocks.artifactModel.findOneAndUpdate).not.toHaveBeenCalled();
  expect(mocks.storage.add).not.toHaveBeenCalled();
  expect(mocks.objects.deleteVersionObjects).not.toHaveBeenCalled();
};

describe('VersionDeletionService', () => {
  describe('deleteVersion', () => {
    it('should tombstone the version, subtract its recorded bytes and delete its objects', async () => {
      await expect(
        service.deleteVersion(userId, artifactId, 2),
      ).resolves.toEqual({ artifactId, version: 2, freedBytes: 300 });

      expect(state.versions[1].contentDeletedAt).toBeInstanceOf(Date);
      expect(mocks.storage.add).toHaveBeenCalledWith(userId, -300);
      // The size stays pending until the counter took it, then is cleared.
      expect(mocks.storage.clearPendingFree).toHaveBeenCalledWith(
        new Types.ObjectId(artifactId),
        state.versions[1].freePendingAt,
      );
      expect(mocks.storage.add.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.storage.clearPendingFree.mock.invocationCallOrder[0],
      );
      expect(mocks.objects.deleteVersionObjects).toHaveBeenCalledWith(
        new Types.ObjectId(artifactId),
        2,
        [`artifacts/${artifactId}/2/document.pdf`],
      );
    });

    it('should subtract the bytes once when two deletes race', async () => {
      const results = await Promise.allSettled([
        service.deleteVersion(userId, artifactId, 2),
        service.deleteVersion(userId, artifactId, 2),
      ]);

      expect(results.map(({ status }) => status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      const lost = results.find((result) => result.status === 'rejected');
      expect(lost?.reason).toBeInstanceOf(NotFoundException);
      expect(mocks.storage.add).toHaveBeenCalledTimes(1);
    });

    it('should answer 404 when the version was already deleted', async () => {
      state.versions[1].contentDeletedAt = new Date();

      await expect(
        service.deleteVersion(userId, artifactId, 2),
      ).rejects.toBeInstanceOf(NotFoundException);
      expectNothingDeleted();
    });

    it('should protect the Current Version', async () => {
      await expect(
        service.deleteVersion(userId, artifactId, 3),
      ).rejects.toMatchObject({
        response: { code: 'storage.version_protected', reason: 'current' },
      });
      expectNothingDeleted();
    });

    it('should protect a GENERATING Attempt', async () => {
      state.versions.push({ version: 4, status: VersionStatus.GENERATING });

      await expect(
        service.deleteVersion(userId, artifactId, 4),
      ).rejects.toMatchObject({ response: { reason: 'generating' } });
      expectNothingDeleted();
    });

    it('should protect a version a scheduled or published Post uses', async () => {
      mocks.postModel.exists.mockResolvedValue({ _id: new Types.ObjectId() });

      await expect(
        service.deleteVersion(userId, artifactId, 2),
      ).rejects.toMatchObject({ response: { reason: 'post' } });
      expect(mocks.postModel.exists).toHaveBeenCalledWith({
        user: new Types.ObjectId(userId),
        artifacts: {
          $elemMatch: {
            artifact: new Types.ObjectId(artifactId),
            version: 2,
          },
        },
        status: { $in: ['SCHEDULED', 'PUBLISHED'] },
      });
      expectNothingDeleted();
    });

    it('should check the Posts again when a Post pins the version between the check and the claim', async () => {
      mocks.postModel.exists
        .mockImplementationOnce(() => {
          // A schedule starts after this check: it marks its Post and pins.
          state.pinRevision += 1;
          return Promise.resolve(null);
        })
        .mockResolvedValue({ _id: new Types.ObjectId() });

      await expect(
        service.deleteVersion(userId, artifactId, 2),
      ).rejects.toMatchObject({ response: { reason: 'post' } });
      expect(mocks.postModel.exists).toHaveBeenCalledTimes(2);
      expect(state.versions[1].contentDeletedAt).toBeUndefined();
      expect(mocks.storage.add).not.toHaveBeenCalled();
    });

    it('should protect a version a publish or schedule is holding', async () => {
      state.versions[1].pinHolds = [
        { id: 'publish', until: new Date(Date.now() + 60_000) },
      ];

      await expect(
        service.deleteVersion(userId, artifactId, 2),
      ).rejects.toMatchObject({ response: { reason: 'post' } });
      expectNothingDeleted();
    });

    it('should have the claim itself refuse a version a hold took after the checks', async () => {
      mocks.postModel.exists.mockImplementationOnce(() => {
        // A publish takes its hold after the read, and this fake leaves
        // `pinRevision` alone: only the claim's own hold condition can stop it.
        state.versions[1].pinHolds = [
          { id: 'publish', until: new Date(Date.now() + 60_000) },
        ];
        return Promise.resolve(null);
      });

      await expect(
        service.deleteVersion(userId, artifactId, 2),
      ).rejects.toMatchObject({ response: { reason: 'post' } });
      expect(mocks.artifactModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
      expect(state.versions[1].contentDeletedAt).toBeUndefined();
      expect(mocks.storage.add).not.toHaveBeenCalled();
      expect(mocks.objects.deleteVersionObjects).not.toHaveBeenCalled();
    });

    it('should delete a version whose hold expired, as after a crashed publish', async () => {
      state.versions[1].pinHolds = [
        { id: 'crashed', until: new Date(Date.now() - 1) },
      ];

      await expect(
        service.deleteVersion(userId, artifactId, 2),
      ).resolves.toMatchObject({ freedBytes: 300 });
      expect(state.versions[1].contentDeletedAt).toBeInstanceOf(Date);
      expect(state.versions[1].pinHolds).toBeUndefined();
    });

    it('should still succeed when the counter update fails', async () => {
      mocks.storage.add.mockRejectedValue(new Error('mongo down'));

      await expect(
        service.deleteVersion(userId, artifactId, 2),
      ).resolves.toMatchObject({ freedBytes: 300 });
      // Left pending for the nightly reconcile job to finish.
      expect(mocks.storage.clearPendingFree).not.toHaveBeenCalled();
      expect(mocks.objects.deleteVersionObjects).toHaveBeenCalled();
    });
  });
});
