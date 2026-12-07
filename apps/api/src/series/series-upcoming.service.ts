import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Artifact,
  ArtifactType,
  VersionStatus,
} from '../database/schemas/artifact.schema';
import { Post, PostStatus } from '../database/schemas/post.schema';
import { deriveArtifactStatus } from '../artifact/attempt-reporting';

/** One row of `GET /series/:id/upcoming`. */
export interface UpcomingArtifact {
  id: string;
  type: ArtifactType;
  /** Absent until its first version is ready. */
  title?: string;
  /** The Artifact's derived status, as in `GET /artifacts`. */
  status: VersionStatus;
  /** Its earliest scheduled Post; absent for a draft. */
  scheduledAt?: Date;
  createdAt: Date;
}

interface Waiting {
  artifact: Types.ObjectId;
  scheduledAt?: Date;
}

const UPCOMING_PAGE_SIZE = 20;

/**
 * The Artifacts still to come in a Series: live, with no published Post.
 * Scheduled ones by date, then drafts in the order given (oldest first).
 */
export function orderUpcoming(
  artifacts: readonly Types.ObjectId[],
  posts: readonly Pick<Post, 'status' | 'scheduledAt' | 'artifacts'>[],
): Waiting[] {
  const published = new Set<string>();
  const scheduled = new Map<string, Date>();
  for (const post of posts) {
    for (const { artifact } of post.artifacts) {
      const id = artifact.toString();
      if (post.status === PostStatus.PUBLISHED) published.add(id);
      if (post.status !== PostStatus.SCHEDULED || !post.scheduledAt) continue;
      const earliest = scheduled.get(id);
      if (!earliest || post.scheduledAt < earliest) {
        scheduled.set(id, post.scheduledAt);
      }
    }
  }
  return artifacts
    .filter((artifact) => !published.has(artifact.toString()))
    .map((artifact) => {
      const scheduledAt = scheduled.get(artifact.toString());
      return { artifact, ...(scheduledAt ? { scheduledAt } : {}) };
    })
    .sort((left, right) => {
      // The sort is stable, so drafts keep their order.
      if (!left.scheduledAt && !right.scheduledAt) return 0;
      if (!left.scheduledAt) return 1;
      if (!right.scheduledAt) return -1;
      return left.scheduledAt.getTime() - right.scheduledAt.getTime();
    });
}

/** The part of a Series' story that is not published yet. */
@Injectable()
export class SeriesUpcomingService {
  constructor(
    @InjectModel(Artifact.name) private readonly artifactModel: Model<Artifact>,
    @InjectModel(Post.name) private readonly postModel: Model<Post>,
  ) {}

  /** The caller has checked that the user owns the Series. */
  async list(
    userId: string,
    seriesId: string,
    page: number,
  ): Promise<{ data: UpcomingArtifact[]; page: number; pages: number }> {
    const waiting = await this.waiting(userId, seriesId);
    const shown = waiting.slice(
      (page - 1) * UPCOMING_PAGE_SIZE,
      page * UPCOMING_PAGE_SIZE,
    );
    const artifacts = await this.artifactModel
      .find(
        { _id: { $in: shown.map(({ artifact }) => artifact) } },
        {
          type: 1,
          title: 1,
          currentVersion: 1,
          createdAt: 1,
          'versions.status': 1,
        },
      )
      .lean<(Artifact & { createdAt: Date })[]>();
    const byId = new Map(
      artifacts.map((artifact) => [artifact._id.toString(), artifact]),
    );

    return {
      data: shown.flatMap(({ artifact: id, scheduledAt }) => {
        const artifact = byId.get(id.toString());
        if (!artifact) return [];
        return {
          id: id.toString(),
          type: artifact.type,
          ...(artifact.title !== undefined ? { title: artifact.title } : {}),
          status: deriveArtifactStatus(
            artifact.versions.some(
              ({ status }) => status === VersionStatus.GENERATING,
            ),
            artifact.currentVersion,
          ),
          ...(scheduledAt ? { scheduledAt } : {}),
          createdAt: artifact.createdAt,
        };
      }),
      page,
      pages: Math.ceil(waiting.length / UPCOMING_PAGE_SIZE),
    };
  }

  /** The live Artifacts with a scheduled Post and no published one. */
  async countScheduled(userId: string, seriesId: string): Promise<number> {
    const waiting = await this.waiting(userId, seriesId);
    return waiting.filter(({ scheduledAt }) => scheduledAt).length;
  }

  private async waiting(userId: string, seriesId: string): Promise<Waiting[]> {
    const user = new Types.ObjectId(userId);
    const artifacts = await this.artifactModel
      .find(
        {
          series: new Types.ObjectId(seriesId),
          user,
          deletedAt: { $exists: false },
        },
        { _id: 1 },
      )
      .sort({ createdAt: 1, _id: 1 })
      .lean();
    const ids = artifacts.map(({ _id }) => _id);
    if (!ids.length) return [];

    const posts = await this.postModel
      .find(
        {
          user,
          status: { $in: [PostStatus.SCHEDULED, PostStatus.PUBLISHED] },
          'artifacts.artifact': { $in: ids },
        },
        { status: 1, scheduledAt: 1, artifacts: 1 },
      )
      .lean();
    return orderUpcoming(ids, posts);
  }
}
