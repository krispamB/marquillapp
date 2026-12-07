import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { Artifact } from '../database/schemas/artifact.schema';
import {
  MemoryEntryStatus,
  StoredMemoryEntry,
} from '../database/schemas/memory-entry.schema';
import { Post, PostStatus } from '../database/schemas/post.schema';
import { Series } from '../database/schemas/series.schema';
import {
  MemoryEntryJob,
  MemoryEntryQueue,
} from '../workflow/memory-entry.queue';
import {
  changesMemory,
  decideMemorySync,
  type MemoryPublication,
} from './decide-memory-sync';
import type { SeriesRef } from './series-ref';

/** What memory needs to know about an Artifact. */
export interface MemoryArtifact {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  series?: Types.ObjectId;
}

@Injectable()
export class SeriesMemoryService {
  constructor(
    @InjectModel(Artifact.name) private readonly artifacts: Model<Artifact>,
    @InjectModel(Series.name) private readonly series: Model<Series>,
    @InjectModel(Post.name) private readonly posts: Model<Post>,
    @InjectModel(StoredMemoryEntry.name)
    private readonly entries: Model<StoredMemoryEntry>,
    @InjectConnection() private readonly connection: Connection,
    private readonly queue: MemoryEntryQueue,
  ) {}

  async sync(artifactId: Types.ObjectId): Promise<void>;
  async sync(
    artifactId: Types.ObjectId,
    session: ClientSession,
  ): Promise<MemoryEntryJob | undefined>;
  async sync(
    artifactId: Types.ObjectId,
    session?: ClientSession,
  ): Promise<MemoryEntryJob | undefined | void> {
    if (session) return this.syncInTransaction(artifactId, session);
    // Return the job from the successful callback. Mongo may replay it.
    const job = await this.connection.transaction((tx) =>
      this.syncInTransaction(artifactId, tx),
    );
    if (job) await this.queue.enqueue(job);
  }

  /** Whether taking the Artifact out would lose an entry. A marker is none. */
  async hasEntry(
    artifactId: Types.ObjectId,
    session: ClientSession,
  ): Promise<boolean> {
    const entry = await this.entries
      .exists({
        artifact: { $eq: artifactId, $type: 'objectId' },
        status: { $ne: MemoryEntryStatus.DELETED },
      })
      .session(session);
    return entry !== null;
  }

  /** Those of the given Artifacts whose entry a `sync` would change. Reads only. */
  async findOutOfStep(
    artifacts: readonly MemoryArtifact[],
  ): Promise<Types.ObjectId[]> {
    const plans = await this.plan(artifacts);
    return plans
      .filter(({ action, entry }) => changesMemory(action, entry))
      .map(({ artifact }) => artifact);
  }

  /**
   * The Series that loses an entry if this Post is deleted: it is its
   * Artifact's last published Post, and the Artifact has an entry. A marker is
   * none.
   */
  async seriesLosingEntryWith(post: {
    _id: Types.ObjectId;
    user: Types.ObjectId;
    status: PostStatus;
    artifacts: readonly { artifact: Types.ObjectId }[];
  }): Promise<SeriesRef | undefined> {
    if (post.status !== PostStatus.PUBLISHED) return;
    for (const { artifact } of post.artifacts) {
      const entry = await this.entries
        .findOne(
          {
            user: post.user,
            artifact: { $eq: artifact, $type: 'objectId' },
            status: { $ne: MemoryEntryStatus.DELETED },
          },
          { series: 1 },
        )
        .lean();
      if (!entry) continue;
      const [series, anotherPost] = await Promise.all([
        this.series
          .findOne({ _id: entry.series, user: post.user }, { name: 1 })
          .lean(),
        this.posts.exists({
          ...this.published([artifact]),
          _id: { $ne: post._id },
          user: post.user,
        }),
      ]);
      if (series && !anotherPost)
        return { id: series._id.toString(), name: series.name };
    }
  }

  private async syncInTransaction(
    artifactId: Types.ObjectId,
    session: ClientSession,
  ): Promise<MemoryEntryJob | undefined> {
    const artifact = await this.artifacts
      .findOneAndUpdate(
        { _id: artifactId },
        { $inc: { seriesRevision: 1 } },
        { session, timestamps: false, projection: { user: 1, series: 1 } },
      )
      .lean<MemoryArtifact>();
    if (!artifact) {
      // Not Trash or a purge, which keep the record. With no Artifact there is
      // no Series either.
      await this.entries.deleteOne(
        { artifact: { $eq: artifactId, $type: 'objectId' } },
        { session },
      );
      return;
    }

    const [{ target, entry, action }] = await this.plan([artifact], session);
    if (!changesMemory(action, entry)) return;
    if (action.kind === 'remove') {
      await this.entries.deleteOne({ _id: entry!._id }, { session });
      return;
    }
    if (action.kind === 'keep') {
      await this.entries.updateOne(
        { _id: entry!._id },
        this.follow(action.publishedAt, action.source),
        { session },
      );
      return;
    }

    // Additions contend with a Series delete (and, later, with a paste).
    await this.series.updateOne(
      { _id: target },
      { $inc: { revision: 1 } },
      { session, timestamps: false },
    );
    if (action.kind === 'move') {
      const update = this.follow(action.publishedAt, action.source);
      await this.entries.updateOne(
        { _id: entry!._id },
        { ...update, $set: { ...update.$set, series: target } },
        { session },
      );
      return;
    }

    if (entry) await this.entries.deleteOne({ _id: entry._id }, { session });
    const writeId = randomUUID();
    const { post, version, publishedAt } = action.first;
    const [created] = await this.entries.create(
      [
        {
          user: artifact.user,
          series: target,
          artifact: artifactId,
          status: MemoryEntryStatus.WRITING,
          source: { post, version },
          publishedAt,
          writeId,
          writeStartedAt: new Date(),
        },
      ],
      { session },
    );
    return { entryId: created._id.toString(), writeId };
  }

  /**
   * What the table in the spec's section 3 says about each Artifact, from what
   * is stored now. `target` is its Series, if that still exists.
   */
  private async plan(
    artifacts: readonly MemoryArtifact[],
    session: ClientSession | null = null,
  ) {
    // One at a time: a transaction cannot run operations in parallel.
    const ids = artifacts.map(({ _id }) => _id);
    const seriesIds = artifacts.flatMap(({ series }) => series ?? []);
    const series = seriesIds.length
      ? await this.series
          .find({ _id: { $in: seriesIds } }, { user: 1 })
          .session(session)
          .lean<{ _id: Types.ObjectId; user: Types.ObjectId }[]>()
      : [];
    const owners = new Map(
      series.map(({ _id, user }) => [_id.toString(), user]),
    );
    const entries = await this.entries
      .find({ artifact: { $in: ids, $type: 'objectId' } })
      .session(session)
      .lean();
    const entryOf = new Map(
      entries.map((entry) => [entry.artifact?.toString(), entry]),
    );
    const members = artifacts.filter(
      ({ user, series }) =>
        series && owners.get(series.toString())?.equals(user),
    );
    const posts = members.length
      ? await this.posts
          .find(
            {
              ...this.published(members.map(({ _id }) => _id)),
              user: { $in: members.map(({ user }) => user) },
            },
            { user: 1, artifacts: 1, publishedAt: 1 },
          )
          .session(session)
          .lean<
            (Pick<Post, '_id' | 'artifacts' | 'publishedAt'> & {
              user: Types.ObjectId;
            })[]
          >()
      : [];
    // Id order breaks ties. Not a Mongo sort, which could make it walk every
    // Post by `_id` instead of these users' published ones.
    posts.sort((left, right) =>
      left._id.toString() < right._id.toString() ? -1 : 1,
    );
    const publications = new Map<string, MemoryPublication[]>(
      members.map(({ _id }) => [_id.toString(), []]),
    );
    const memberOwners = new Map(
      members.map(({ _id, user }) => [_id.toString(), user]),
    );
    for (const { _id: post, user, artifacts: pins, publishedAt } of posts) {
      const seen = new Set<string>();
      for (const { artifact, version } of pins) {
        const id = artifact.toString();
        if (seen.has(id) || !memberOwners.get(id)?.equals(user)) continue;
        seen.add(id);
        publications
          .get(id)!
          .push({ post, version, publishedAt: publishedAt! });
      }
    }

    return artifacts.map((artifact) => {
      const id = artifact._id.toString();
      const entry = entryOf.get(id) ?? null;
      const published = publications.get(id);
      const target = published ? artifact.series : undefined;
      return {
        artifact: artifact._id,
        target,
        entry,
        action: decideMemorySync(target, published ?? [], entry),
      };
    });
  }

  private published(artifacts: Types.ObjectId[]) {
    return {
      status: PostStatus.PUBLISHED,
      'artifacts.artifact': { $in: artifacts },
      publishedAt: { $type: 'date' as const },
    };
  }

  /** Follows the Posts. The status and `writeId` stay the write's own. */
  private follow(
    publishedAt: Date | undefined,
    source: MemoryPublication | undefined,
  ) {
    const $unset = {
      ...(publishedAt ? {} : { publishedAt: '' }),
      ...(source ? { sourceUnavailable: '' } : {}),
    };
    return {
      $set: {
        ...(publishedAt ? { publishedAt } : {}),
        ...(source
          ? { source: { post: source.post, version: source.version } }
          : {}),
      },
      $unset,
    };
  }
}
