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
}

/**
 * One stored Artifact. `findOneAndUpdate` applies the claim the way Mongo
 * would: only while the version is untombstoned and `pinRevision` has not
 * moved, in one step.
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
      (filter: {
        pinRevision?: number;
        versions: { $elemMatch: { version: number } };
      }) =>
        lean(() => {
          const wanted = filter.versions.$elemMatch.version;
          const target = state.versions.find((v) => v.version === wanted);
          if (
            !target ||
            target.contentDeletedAt ||
            (filter.pinRevision ?? 0) !== state.pinRevision
          ) {
            return null;
          }
          const before = structuredClone(state);
          target.contentDeletedAt = new Date();
          delete target.content;
          delete target.sizeBytes;
          delete target.storedObjects;
          return before;
        }),
    ),
  };
  const postModel = { exists: jest.fn().mockResolvedValue(null) };
  const storage = { add: jest.fn().mockResolvedValue(undefined) };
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

    it('should protect a version a scheduled, published or in-flight Post uses', async () => {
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
        $or: [
          { status: { $in: ['SCHEDULED', 'PUBLISHED'] } },
          { pinHoldUntil: { $gt: expect.any(Date) as Date } },
        ],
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

    it('should still succeed when the counter update fails', async () => {
      mocks.storage.add.mockRejectedValue(new Error('mongo down'));

      await expect(
        service.deleteVersion(userId, artifactId, 2),
      ).resolves.toMatchObject({ freedBytes: 300 });
      expect(mocks.objects.deleteVersionObjects).toHaveBeenCalled();
    });
  });
});
