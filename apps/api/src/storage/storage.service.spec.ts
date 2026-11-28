import { Types } from 'mongoose';
import {
  ArtifactType,
  VersionStatus,
} from '../database/schemas/artifact.schema';
import { StorageService } from './storage.service';

const documentContent = (prefix: string, withCover = true) => ({
  document: {
    candidateKey: `${prefix}/candidate.html`,
    sourceKey: `${prefix}/source.html`,
    pdfKey: `${prefix}/document.pdf`,
    ...(withCover ? { coverKey: `${prefix}/cover.png` } : {}),
  },
});

const makeService = () => {
  const lean = (value: unknown) => ({
    lean: jest.fn().mockResolvedValue(value),
  });
  const storageUsageModel = {
    findOne: jest.fn().mockReturnValue(lean(null)),
    updateOne: jest
      .fn()
      .mockResolvedValue({ matchedCount: 1, modifiedCount: 0 }),
    findOneAndUpdate: jest.fn().mockReturnValue(lean(null)),
  };
  const artifactModel = {
    find: jest.fn().mockReturnValue(lean([])),
    updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }),
  };
  const objects = { sizeOf: jest.fn() };
  const service = new StorageService(
    storageUsageModel as never,
    artifactModel as never,
    objects,
  );
  const userId = new Types.ObjectId().toString();
  return {
    service,
    mocks: { storageUsageModel, artifactModel, objects, lean },
    userId,
  };
};

let service: StorageService;
let mocks: ReturnType<typeof makeService>['mocks'];
let userId: string;

beforeEach(() => {
  jest.clearAllMocks();
  ({ service, mocks, userId } = makeService());
});

describe('StorageService', () => {
  describe('add', () => {
    it('should $inc usedBytes with an upsert when given a positive delta', async () => {
      await service.add(userId, 1_000);

      expect(mocks.storageUsageModel.updateOne).toHaveBeenCalledTimes(1);
      expect(mocks.storageUsageModel.updateOne).toHaveBeenCalledWith(
        { userId: new Types.ObjectId(userId) },
        { $inc: { usedBytes: 1_000 }, $setOnInsert: { reservedBytes: 0 } },
        { upsert: true },
      );
    });

    it('should subtract and clamp at 0 in one pipeline write when given a negative delta', async () => {
      mocks.storageUsageModel.findOneAndUpdate.mockReturnValue(
        mocks.lean({ usedBytes: 2_000 }),
      );

      await service.add(userId, -5_000);

      expect(mocks.storageUsageModel.updateOne).not.toHaveBeenCalled();
      expect(mocks.storageUsageModel.findOneAndUpdate).toHaveBeenCalledWith(
        { userId: new Types.ObjectId(userId) },
        [
          {
            $set: {
              usedBytes: {
                $max: [0, { $add: [{ $ifNull: ['$usedBytes', 0] }, -5_000] }],
              },
            },
          },
        ],
        { returnDocument: 'before', updatePipeline: true },
      );
    });

    it('should reject a size that is not a whole number of bytes', async () => {
      await expect(service.add(userId, 1.5)).rejects.toThrow('whole number');
      expect(mocks.storageUsageModel.updateOne).not.toHaveBeenCalled();
    });
  });

  describe('reserve', () => {
    it('should hold the bytes only while used + reserved + bytes fits the limit', async () => {
      await expect(service.reserve(userId, 500, 10_000)).resolves.toBe(true);

      expect(mocks.storageUsageModel.updateOne).toHaveBeenLastCalledWith(
        {
          userId: new Types.ObjectId(userId),
          $expr: {
            $lte: [{ $add: ['$usedBytes', '$reservedBytes', 500] }, 10_000],
          },
        },
        { $inc: { reservedBytes: 500 } },
      );
    });

    it('should refuse when the conditional update matches nothing', async () => {
      mocks.storageUsageModel.updateOne
        .mockResolvedValueOnce({ matchedCount: 1 })
        .mockResolvedValueOnce({ matchedCount: 0 });

      await expect(service.reserve(userId, 500, 10_000)).resolves.toBe(false);
    });

    it('should hold without a condition when the limit is unlimited', async () => {
      await expect(service.reserve(userId, 500, -1)).resolves.toBe(true);

      expect(mocks.storageUsageModel.updateOne).toHaveBeenLastCalledWith(
        { userId: new Types.ObjectId(userId) },
        { $inc: { reservedBytes: 500 } },
      );
    });
  });

  describe('reconcileUser', () => {
    const artifactId = new Types.ObjectId();

    beforeEach(() => {
      mocks.artifactModel.find.mockReturnValue(
        mocks.lean([
          {
            _id: artifactId,
            versions: [
              // Counted from its recorded size.
              {
                version: 1,
                status: VersionStatus.READY,
                content: documentContent('a/1'),
                sizeBytes: 3_000,
              },
              // A failed Attempt counts nothing, whatever it left in R2.
              { version: 2, status: VersionStatus.FAILED },
              // Stored before accounting: measured.
              {
                version: 3,
                status: VersionStatus.READY,
                content: documentContent('a/3', false),
              },
              // A tombstone stores nothing.
              { version: 4, status: VersionStatus.READY, content: {} },
            ],
          },
        ]),
      );
      mocks.objects.sizeOf.mockImplementation((key: string) =>
        Promise.resolve(key.endsWith('document.pdf') ? null : 100),
      );
    });

    it('should total READY DOCUMENT versions, Trash included, measuring the unmeasured', async () => {
      mocks.storageUsageModel.findOne.mockReturnValue(
        mocks.lean({ usedBytes: 3_000, reservedBytes: 0 }),
      );

      await expect(service.reconcileUser(userId)).resolves.toEqual({
        userId,
        previousUsedBytes: 3_000,
        usedBytes: 3_200,
        driftBytes: 200,
        versionsMeasured: 1,
        applied: false,
      });
      // Deleted Artifacts are not filtered out: their bytes count until purge.
      expect(mocks.artifactModel.find).toHaveBeenCalledWith(
        { user: new Types.ObjectId(userId), type: ArtifactType.DOCUMENT },
        { versions: 1 },
      );
      // Each key is measured; the missing PDF is left out, never counted.
      expect(mocks.objects.sizeOf).toHaveBeenCalledTimes(3);
      expect(mocks.artifactModel.updateOne).not.toHaveBeenCalled();
      expect(mocks.storageUsageModel.updateOne).not.toHaveBeenCalled();
    });

    it('should write the measured sizes and set the counter only if it did not move when applying', async () => {
      mocks.storageUsageModel.findOne.mockReturnValue(
        mocks.lean({ usedBytes: 3_000, reservedBytes: 0 }),
      );

      await service.reconcileUser(userId, { apply: true });

      expect(mocks.artifactModel.updateOne).toHaveBeenCalledWith(
        {
          _id: artifactId,
          versions: {
            $elemMatch: {
              version: 3,
              status: VersionStatus.READY,
              sizeBytes: { $exists: false },
              contentDeletedAt: { $exists: false },
            },
          },
        },
        {
          $set: {
            'versions.$.storedObjects': [
              { key: 'a/3/candidate.html', sizeBytes: 100 },
              { key: 'a/3/source.html', sizeBytes: 100 },
            ],
            'versions.$.sizeBytes': 200,
          },
        },
      );
      expect(mocks.storageUsageModel.updateOne).toHaveBeenCalledWith(
        { userId: new Types.ObjectId(userId), usedBytes: 3_000 },
        { $set: { usedBytes: 3_200 } },
      );
    });

    it('should write nothing on a repeat run once every version is measured and the counter matches', async () => {
      mocks.artifactModel.find.mockReturnValue(
        mocks.lean([
          {
            _id: artifactId,
            versions: [
              {
                version: 1,
                status: VersionStatus.READY,
                content: documentContent('a/1'),
                sizeBytes: 3_000,
              },
            ],
          },
        ]),
      );
      mocks.storageUsageModel.findOne.mockReturnValue(
        mocks.lean({ usedBytes: 3_000, reservedBytes: 0 }),
      );

      await expect(
        service.reconcileUser(userId, { apply: true }),
      ).resolves.toMatchObject({ driftBytes: 0, versionsMeasured: 0 });
      expect(mocks.objects.sizeOf).not.toHaveBeenCalled();
      expect(mocks.artifactModel.updateOne).not.toHaveBeenCalled();
      expect(mocks.storageUsageModel.updateOne).not.toHaveBeenCalled();
    });

    it('should recompute when a promotion moved the counter meanwhile', async () => {
      mocks.storageUsageModel.findOne
        .mockReturnValueOnce(mocks.lean({ usedBytes: 3_000 }))
        .mockReturnValueOnce(mocks.lean({ usedBytes: 3_000 }));
      mocks.storageUsageModel.updateOne
        .mockResolvedValueOnce({ matchedCount: 0 })
        .mockResolvedValueOnce({ matchedCount: 1 });

      await service.reconcileUser(userId, { apply: true });

      expect(mocks.storageUsageModel.findOne).toHaveBeenCalledTimes(2);
      expect(mocks.storageUsageModel.updateOne).toHaveBeenCalledTimes(2);
    });

    it('should create the counter when the user has none', async () => {
      mocks.storageUsageModel.updateOne.mockResolvedValueOnce({
        upsertedCount: 1,
      });

      await expect(
        service.reconcileUser(userId, { apply: true }),
      ).resolves.toMatchObject({ previousUsedBytes: null, usedBytes: 3_200 });
      expect(mocks.storageUsageModel.updateOne).toHaveBeenCalledWith(
        { userId: new Types.ObjectId(userId) },
        { $setOnInsert: { usedBytes: 3_200, reservedBytes: 0 } },
        { upsert: true },
      );
    });

    it('should keep counting a pending free so the delete that follows subtracts it only once', async () => {
      // One counter row, written the way Mongo would: the reconcile's CAS
      // `$set` and the clamped subtract pipeline.
      let usedBytes = 800;
      mocks.storageUsageModel.findOne.mockImplementation(() =>
        mocks.lean({ usedBytes, reservedBytes: 0 }),
      );
      mocks.storageUsageModel.updateOne.mockImplementation(
        (
          filter: { usedBytes?: number },
          update: { $set?: { usedBytes: number } },
        ) => {
          const matches =
            filter.usedBytes === undefined || filter.usedBytes === usedBytes;
          if (matches && update.$set) usedBytes = update.$set.usedBytes;
          return Promise.resolve({ matchedCount: matches ? 1 : 0 });
        },
      );
      mocks.storageUsageModel.findOneAndUpdate.mockImplementation(
        (
          _filter: unknown,
          pipeline: { $set: { usedBytes: { $max: [number, unknown] } } }[],
        ) => {
          const before = { usedBytes };
          const add = pipeline[0].$set.usedBytes.$max[1] as {
            $add: [unknown, number];
          };
          usedBytes = Math.max(0, usedBytes + add.$add[1]);
          return mocks.lean(before);
        },
      );
      // v2 was just tombstoned by a version delete whose `add` has not landed.
      mocks.artifactModel.find.mockReturnValue(
        mocks.lean([
          {
            _id: artifactId,
            versions: [
              {
                version: 1,
                status: VersionStatus.READY,
                content: documentContent('a/1'),
                sizeBytes: 300,
              },
              {
                version: 2,
                status: VersionStatus.READY,
                contentDeletedAt: new Date(),
                freePendingAt: new Date(),
                sizeBytes: 500,
              },
            ],
          },
        ]),
      );

      await expect(
        service.reconcileUser(userId, { apply: true }),
      ).resolves.toMatchObject({ usedBytes: 800, driftBytes: 0 });
      await service.add(userId, -500);

      expect(usedBytes).toBe(300);
      expect(mocks.objects.sizeOf).not.toHaveBeenCalled();
    });
  });
});
