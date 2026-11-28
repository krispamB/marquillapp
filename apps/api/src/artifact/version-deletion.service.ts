import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
// The schema files, not the barrel, which most specs mock.
import { Artifact, VersionStatus } from '../database/schemas/artifact.schema';
import { Post, PostStatus } from '../database/schemas/post.schema';
import { ArtifactObjectsService } from '../storage/artifact-objects.service';
import { StorageService } from '../storage/storage.service';
import { VersionProtectedException } from './version-deletion.errors';

export interface VersionDeletionResult {
  artifactId: string;
  version: number;
  freedBytes: number;
}

/** How often a delete re-checks an Artifact that changed under it. */
const DELETE_ATTEMPTS = 3;

/**
 * Permanently deletes one version's content (docs/api/storage.md): the version
 * becomes a content-less tombstone, its bytes stop counting, and its objects
 * are removed. The Current Version, a `GENERATING` Attempt and a version a
 * Post uses are protected.
 */
@Injectable()
export class VersionDeletionService {
  private readonly logger = new Logger(VersionDeletionService.name);

  constructor(
    @InjectModel(Artifact.name) private readonly artifactModel: Model<Artifact>,
    @InjectModel(Post.name) private readonly postModel: Model<Post>,
    private readonly storage: StorageService,
    private readonly objects: ArtifactObjectsService,
  ) {}

  async deleteVersion(
    userId: string,
    artifactId: string,
    version: number,
  ): Promise<VersionDeletionResult> {
    if (!Types.ObjectId.isValid(artifactId)) {
      throw new NotFoundException(`Artifact ${artifactId} not found`);
    }
    const _id = new Types.ObjectId(artifactId);
    const user = new Types.ObjectId(userId);

    for (let attempt = 1; attempt <= DELETE_ATTEMPTS; attempt += 1) {
      const artifact = await this.artifactModel
        .findOne({ _id, user, deletedAt: { $exists: false } })
        .lean();
      if (!artifact) {
        throw new NotFoundException(`Artifact ${artifactId} not found`);
      }
      const target = artifact.versions.find((item) => item.version === version);
      // A FAILED Attempt never had content, so there is nothing to delete.
      if (
        !target ||
        target.status === VersionStatus.FAILED ||
        target.contentDeletedAt
      ) {
        throw new NotFoundException(
          `Version ${version} of artifact ${artifactId} has no content to delete`,
        );
      }
      if (target.status === VersionStatus.GENERATING) {
        throw new VersionProtectedException('generating');
      }
      if (artifact.currentVersion === version) {
        throw new VersionProtectedException('current');
      }
      const now = new Date();
      if (
        target.pinHolds?.some((hold) => hold.until > now) ||
        (await this.isPosted(user, _id, version))
      ) {
        throw new VersionProtectedException('post');
      }

      // The claim. It matches only if nothing the checks relied on has moved:
      // only one delete can tombstone the version, no publish or schedule is
      // holding it (a live `pinHolds` entry, checked by this write itself),
      // and none has started or ended since the read (each bumps
      // `pinRevision`). The pre-image says exactly what this delete stops
      // counting. The version keeps `sizeBytes`, marked `freePendingAt`, until
      // the counter has been decreased, so a reconcile in between still
      // counts it and the decrease is the only subtraction.
      const claimed = await this.artifactModel
        .findOneAndUpdate(
          {
            _id,
            user,
            deletedAt: { $exists: false },
            currentVersion: { $ne: version },
            ...(artifact.pinRevision
              ? { pinRevision: artifact.pinRevision }
              : {
                  $or: [
                    { pinRevision: 0 },
                    { pinRevision: { $exists: false } },
                  ],
                }),
            versions: {
              $elemMatch: {
                version,
                status: VersionStatus.READY,
                contentDeletedAt: { $exists: false },
                pinHolds: { $not: { $elemMatch: { until: { $gt: now } } } },
              },
            },
          },
          {
            $set: {
              'versions.$.contentDeletedAt': now,
              'versions.$.freePendingAt': now,
            },
            $unset: {
              'versions.$.content': '',
              'versions.$.storedObjects': '',
              // Only expired holds are left.
              'versions.$.pinHolds': '',
            },
          },
          { returnDocument: 'before', timestamps: false },
        )
        .lean();
      if (!claimed) continue;

      const before = claimed.versions.find((item) => item.version === version);
      const freedBytes = before?.sizeBytes ?? 0;
      await this.release(userId, _id, version, freedBytes, now);
      await this.objects.deleteVersionObjects(
        _id,
        version,
        before?.storedObjects?.map(({ key }) => key),
      );
      return { artifactId, version, freedBytes };
    }

    throw new ConflictException(
      `Artifact ${artifactId} changed while the version was being deleted; try again`,
    );
  }

  /**
   * A scheduled or published Post uses it. A publish or schedule in flight
   * shows as a live hold on the version instead.
   */
  private async isPosted(
    user: Types.ObjectId,
    artifact: Types.ObjectId,
    version: number,
  ): Promise<boolean> {
    const post = await this.postModel.exists({
      user,
      artifacts: { $elemMatch: { artifact, version } },
      status: { $in: [PostStatus.SCHEDULED, PostStatus.PUBLISHED] },
    });
    return Boolean(post);
  }

  /**
   * Decreases the counter, then drops the pending free. Best-effort: the
   * version is already deleted, so a failure is not a failed request. A free
   * left pending is finished by the nightly reconcile job.
   */
  private async release(
    userId: string,
    artifactId: Types.ObjectId,
    version: number,
    bytes: number,
    pendingAt: Date,
  ): Promise<void> {
    try {
      await this.storage.add(userId, -bytes);
      await this.storage.clearPendingFree(artifactId, pendingAt);
    } catch (error: unknown) {
      this.logger.error(
        `storage.free_failed artifact=${artifactId.toString()} v${version} bytes=${bytes}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
