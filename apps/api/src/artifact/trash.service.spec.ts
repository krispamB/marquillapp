import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Types } from 'mongoose';
import {
  ArtifactType,
  VersionStatus,
} from '../database/schemas/artifact.schema';
import { TrashService } from './trash.service';

const NOW = new Date('2026-11-28T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS);

const makeService = (env: Record<string, string> = {}) => {
  const lean = jest.fn().mockResolvedValue([]);
  const sort = jest.fn().mockReturnValue({ lean });
  const artifactModel = {
    find: jest.fn().mockReturnValue({ sort }),
    updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }),
  };
  const config = { get: (key: string) => env[key] };
  Object.setPrototypeOf(config, ConfigService.prototype);
  const service = new TrashService(
    artifactModel as never,
    config as unknown as ConfigService,
  );
  const userId = new Types.ObjectId().toString();
  const artifactId = new Types.ObjectId().toString();
  return { service, mocks: { artifactModel, sort, lean }, userId, artifactId };
};

beforeEach(() => jest.useFakeTimers().setSystemTime(NOW));
afterEach(() => jest.useRealTimers());

describe('TrashService', () => {
  describe('list', () => {
    it('should report the bytes a purge frees and when it is due', async () => {
      const { service, mocks, userId, artifactId } = makeService();
      mocks.lean.mockResolvedValue([
        {
          _id: new Types.ObjectId(artifactId),
          title: 'Old carousel',
          type: ArtifactType.DOCUMENT,
          deletedAt: daysAgo(8),
          versions: [
            { status: VersionStatus.READY, sizeBytes: 100 },
            { status: VersionStatus.READY, contentDeletedAt: daysAgo(9) },
            { status: VersionStatus.FAILED },
            { status: VersionStatus.READY, sizeBytes: 20 },
          ],
        },
      ]);

      await expect(service.list(userId)).resolves.toEqual([
        {
          id: artifactId,
          title: 'Old carousel',
          type: ArtifactType.DOCUMENT,
          bytes: 120,
          deletedAt: daysAgo(8),
          purgeAt: new Date(daysAgo(8).getTime() + 30 * DAY_MS),
        },
      ]);
      expect(mocks.sort).toHaveBeenCalledWith({ deletedAt: -1, _id: -1 });
    });
  });

  describe('restore', () => {
    it('should restore only inside the window and only before a purge claims it', async () => {
      const { service, mocks, userId, artifactId } = makeService();

      await expect(service.restore(userId, artifactId)).resolves.toEqual({
        id: artifactId,
        restoredAt: NOW,
      });

      expect(mocks.artifactModel.updateOne).toHaveBeenCalledWith(
        {
          _id: new Types.ObjectId(artifactId),
          user: new Types.ObjectId(userId),
          deletedAt: { $gt: daysAgo(30) },
          purgeStartedAt: { $exists: false },
        },
        { $unset: { deletedAt: '' } },
      );
    });

    it('should use TRASH_RETENTION_DAYS as the window', async () => {
      const { service, mocks, userId, artifactId } = makeService({
        TRASH_RETENTION_DAYS: '7',
      });

      await service.restore(userId, artifactId);

      expect(mocks.artifactModel.updateOne).toHaveBeenCalledWith(
        expect.objectContaining({ deletedAt: { $gt: daysAgo(7) } }),
        expect.anything(),
      );
    });

    it('should answer 404 when nothing restorable matches', async () => {
      const { service, mocks, userId, artifactId } = makeService();
      mocks.artifactModel.updateOne.mockResolvedValue({ matchedCount: 0 });

      await expect(service.restore(userId, artifactId)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});
