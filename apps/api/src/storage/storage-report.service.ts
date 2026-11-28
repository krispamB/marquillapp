import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, type PipelineStage } from 'mongoose';
import {
  Artifact,
  ArtifactType,
  VersionStatus,
} from '../database/schemas/artifact.schema';
import { Post, PostStatus } from '../database/schemas/post.schema';
import { FeatureGatingService } from '../feature-gating/feature-gating.service';
import type { StorageArtifactUsageDto, StorageOverviewDto } from './dto';
import { StorageService } from './storage.service';

/** The most Artifacts `GET /storage` lists. */
export const STORAGE_ARTIFACT_LIMIT = 100;

/** The Post statuses that make the version they use undeletable. */
const PROTECTING_POST_STATUSES = [PostStatus.SCHEDULED, PostStatus.PUBLISHED];

interface StoredArtifactRow {
  _id: Types.ObjectId;
  title?: string;
  type: ArtifactType;
  currentVersion?: number | null;
  bytes: number;
  /** The versions that still have stored objects. */
  storedVersions: number[];
}

interface StorageAggregate {
  trash: Array<{ bytes: number }>;
  live: StoredArtifactRow[];
}

/**
 * How many of an Artifact's stored versions a version delete would accept:
 * every one except the Current Version and those a `SCHEDULED` or
 * `PUBLISHED` Post uses. Only READY versions store objects, so a
 * `GENERATING` Attempt is never among them.
 */
export function deletableVersionCount(
  storedVersions: readonly number[],
  currentVersion: number | null | undefined,
  postedVersions: ReadonlySet<number>,
): number {
  return storedVersions.filter(
    (version) => version !== currentVersion && !postedVersions.has(version),
  ).length;
}

/**
 * `GET /storage` (docs/api/storage.md): the counter the gate reads, the
 * plan's allowance, and a per-Artifact breakdown computed from the versions'
 * recorded `sizeBytes`.
 */
@Injectable()
export class StorageReportService {
  constructor(
    @InjectModel(Artifact.name)
    private readonly artifactModel: Model<Artifact>,
    @InjectModel(Post.name) private readonly postModel: Model<Post>,
    private readonly featureGating: FeatureGatingService,
    private readonly storage: StorageService,
  ) {}

  async overview(userId: string): Promise<StorageOverviewDto> {
    const [tier, usage, [aggregate]] = await Promise.all([
      this.featureGating.resolveEntitlementTier(userId),
      this.storage.usage(userId),
      this.artifactModel.aggregate<StorageAggregate>(
        this.pipeline(new Types.ObjectId(userId)),
      ),
    ]);
    const limitBytes = this.featureGating.getStorageLimit(tier);
    const live = aggregate?.live ?? [];
    const posted = await this.postedVersions(
      new Types.ObjectId(userId),
      live.map(({ _id }) => _id),
    );

    const artifacts: StorageArtifactUsageDto[] = live.map((row) => {
      const id = row._id.toString();
      return {
        id,
        ...(row.title !== undefined ? { title: row.title } : {}),
        type: row.type,
        bytes: row.bytes,
        versionCount: row.storedVersions.length,
        deletableVersionCount: deletableVersionCount(
          row.storedVersions,
          row.currentVersion,
          posted.get(id) ?? new Set(),
        ),
      };
    });

    return {
      usedBytes: usage.usedBytes,
      limitBytes,
      trashBytes: aggregate?.trash[0]?.bytes ?? 0,
      overQuota: limitBytes !== -1 && usage.usedBytes >= limitBytes,
      artifacts,
    };
  }

  /**
   * Per DOCUMENT Artifact (only those store objects): the bytes and versions
   * its READY, not content-deleted versions store. Trash is totalled; live
   * Artifacts holding anything are listed largest first.
   */
  private pipeline(user: Types.ObjectId): PipelineStage[] {
    return [
      { $match: { user, type: ArtifactType.DOCUMENT } },
      {
        $project: {
          title: 1,
          type: 1,
          currentVersion: 1,
          deletedAt: 1,
          stored: {
            $filter: {
              input: { $ifNull: ['$versions', []] },
              as: 'version',
              cond: {
                $and: [
                  { $eq: ['$$version.status', VersionStatus.READY] },
                  {
                    $not: [{ $ifNull: ['$$version.contentDeletedAt', false] }],
                  },
                ],
              },
            },
          },
        },
      },
      {
        $project: {
          title: 1,
          type: 1,
          currentVersion: 1,
          deletedAt: 1,
          bytes: {
            $sum: {
              $map: {
                input: '$stored',
                as: 'version',
                in: { $ifNull: ['$$version.sizeBytes', 0] },
              },
            },
          },
          storedVersions: '$stored.version',
        },
      },
      {
        $facet: {
          trash: [
            { $match: { deletedAt: { $ne: null } } },
            { $group: { _id: null, bytes: { $sum: '$bytes' } } },
          ],
          live: [
            { $match: { deletedAt: null, bytes: { $gt: 0 } } },
            { $sort: { bytes: -1, _id: -1 } },
            { $limit: STORAGE_ARTIFACT_LIMIT },
            { $project: { deletedAt: 0 } },
          ],
        },
      },
    ];
  }

  /** Per Artifact id, the versions a `SCHEDULED` or `PUBLISHED` Post uses. */
  private async postedVersions(
    userId: Types.ObjectId,
    artifactIds: Types.ObjectId[],
  ): Promise<Map<string, Set<number>>> {
    const posted = new Map<string, Set<number>>();
    if (artifactIds.length === 0) return posted;

    const posts = await this.postModel
      .find(
        {
          user: userId,
          status: { $in: PROTECTING_POST_STATUSES },
          'artifacts.artifact': { $in: artifactIds },
        },
        { artifacts: 1 },
      )
      .lean();
    for (const post of posts) {
      for (const { artifact, version } of post.artifacts ?? []) {
        const id = artifact.toString();
        const versions = posted.get(id) ?? new Set<number>();
        versions.add(version);
        posted.set(id, versions);
      }
    }
    return posted;
  }
}
