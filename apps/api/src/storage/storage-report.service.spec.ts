jest.mock(
  '../feature-gating/feature-gating.service',
  () => ({ FeatureGatingService: class FeatureGatingService {} }),
  { virtual: true },
);
jest.mock(
  './storage.service',
  () => ({ StorageService: class StorageService {} }),
  { virtual: true },
);

import { Types } from 'mongoose';
import { ArtifactType } from '../database/schemas/artifact.schema';
import { PostStatus } from '../database/schemas/post.schema';
import {
  StorageReportService,
  deletableVersionCount,
} from './storage-report.service';

const MB = 1024 ** 2;

const makeService = () => {
  const artifactModel = { aggregate: jest.fn() };
  const postModel = {
    find: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }),
  };
  const tier = { _id: new Types.ObjectId(), name: 'Free' };
  const featureGating = {
    resolveEntitlementTier: jest.fn().mockResolvedValue(tier),
    getStorageLimit: jest.fn().mockReturnValue(50 * MB),
  };
  const storage = {
    usage: jest.fn().mockResolvedValue({ usedBytes: 0, reservedBytes: 0 }),
  };
  const service = new StorageReportService(
    artifactModel as never,
    postModel as never,
    featureGating as never,
    storage as never,
  );
  return {
    service,
    mocks: { artifactModel, postModel, featureGating, storage },
    userId: new Types.ObjectId().toString(),
  };
};

let service: StorageReportService;
let mocks: ReturnType<typeof makeService>['mocks'];
let userId: string;

beforeEach(() => {
  jest.clearAllMocks();
  ({ service, mocks, userId } = makeService());
});

describe('deletableVersionCount', () => {
  it('should exclude the Current Version and every version a protecting Post uses', () => {
    expect(deletableVersionCount([1, 2, 3, 5], 5, new Set([2]))).toBe(2);
  });

  it('should count every stored version when there is no Current Version and no Post', () => {
    expect(deletableVersionCount([1, 2], undefined, new Set())).toBe(2);
  });
});

describe('StorageReportService', () => {
  describe('overview', () => {
    const deck = new Types.ObjectId();
    const memo = new Types.ObjectId();

    beforeEach(() => {
      mocks.artifactModel.aggregate.mockResolvedValue([
        {
          trash: [{ bytes: 2 * MB }],
          live: [
            {
              _id: deck,
              title: 'Q3 hiring one-pager',
              type: ArtifactType.DOCUMENT,
              currentVersion: 4,
              bytes: 9 * MB,
              // v3 was a failed Attempt and stores nothing; v5 is GENERATING.
              storedVersions: [1, 2, 4],
            },
            {
              _id: memo,
              type: ArtifactType.DOCUMENT,
              currentVersion: 1,
              bytes: MB,
              storedVersions: [1],
            },
          ],
        },
      ]);
    });

    it('should report usage, allowance, Trash and each Artifact with its deletable versions', async () => {
      mocks.storage.usage.mockResolvedValue({
        usedBytes: 12 * MB,
        reservedBytes: 0,
      });
      mocks.postModel.find.mockReturnValue({
        lean: jest
          .fn()
          .mockResolvedValue([{ artifacts: [{ artifact: deck, version: 2 }] }]),
      });

      await expect(service.overview(userId)).resolves.toEqual({
        usedBytes: 12 * MB,
        limitBytes: 50 * MB,
        trashBytes: 2 * MB,
        overQuota: false,
        artifacts: [
          {
            id: deck.toString(),
            title: 'Q3 hiring one-pager',
            type: ArtifactType.DOCUMENT,
            bytes: 9 * MB,
            versionCount: 3,
            // v1 only: v4 is current, v2 is used by a scheduled Post.
            deletableVersionCount: 1,
          },
          {
            id: memo.toString(),
            type: ArtifactType.DOCUMENT,
            bytes: MB,
            versionCount: 1,
            deletableVersionCount: 0,
          },
        ],
      });
      expect(mocks.postModel.find).toHaveBeenCalledWith(
        {
          user: new Types.ObjectId(userId),
          'artifacts.artifact': { $in: [deck, memo] },
          status: { $in: [PostStatus.SCHEDULED, PostStatus.PUBLISHED] },
        },
        { artifacts: 1 },
      );
    });

    it('should be over quota when used bytes reach the limit', async () => {
      mocks.storage.usage.mockResolvedValue({
        usedBytes: 50 * MB,
        reservedBytes: 0,
      });

      await expect(service.overview(userId)).resolves.toMatchObject({
        overQuota: true,
      });
    });

    it('should never be over quota when the plan is unlimited', async () => {
      mocks.featureGating.getStorageLimit.mockReturnValue(-1);
      mocks.storage.usage.mockResolvedValue({
        usedBytes: 80 * MB,
        reservedBytes: 0,
      });

      await expect(service.overview(userId)).resolves.toMatchObject({
        limitBytes: -1,
        overQuota: false,
      });
    });

    it('should report zeros and query no Posts when nothing is stored', async () => {
      mocks.artifactModel.aggregate.mockResolvedValue([
        { trash: [], live: [] },
      ]);

      await expect(service.overview(userId)).resolves.toMatchObject({
        usedBytes: 0,
        trashBytes: 0,
        artifacts: [],
      });
      expect(mocks.postModel.find).not.toHaveBeenCalled();
    });
  });
});
