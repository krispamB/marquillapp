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
import { decideMemorySync } from './decide-memory-sync';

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
      .lean<{ user: Types.ObjectId; series?: Types.ObjectId }>();
    if (!artifact) return;

    const target = artifact.series
      ? await this.series
          .exists({ _id: artifact.series, user: artifact.user })
          .session(session)
      : null;
    const entry = await this.entries
      .findOne({ artifact: { $eq: artifactId, $type: 'objectId' } })
      .session(session)
      .lean();
    const posts = target
      ? await this.posts
          .find(
            {
              user: artifact.user,
              status: PostStatus.PUBLISHED,
              'artifacts.artifact': artifactId,
              publishedAt: { $type: 'date' },
            },
            { artifacts: 1, publishedAt: 1 },
          )
          .sort({ _id: 1 })
          .session(session)
          .lean()
      : [];
    const action = decideMemorySync(
      target?._id,
      posts.flatMap((post) => {
        const pin = post.artifacts.find(({ artifact }) =>
          artifact.equals(artifactId),
        );
        return pin && post.publishedAt
          ? [
              {
                post: post._id,
                version: pin.version,
                publishedAt: post.publishedAt,
              },
            ]
          : [];
      }),
      entry,
    );

    if (action.kind === 'remove') {
      if (entry) await this.entries.deleteOne({ _id: entry._id }, { session });
      return;
    }
    if (action.kind === 'keep') {
      if (
        entry &&
        entry.publishedAt?.getTime() !== action.publishedAt?.getTime()
      ) {
        await this.entries.updateOne(
          { _id: entry._id },
          action.publishedAt
            ? { $set: { publishedAt: action.publishedAt } }
            : { $unset: { publishedAt: '' } },
          { session },
        );
      }
      return;
    }

    // Additions contend with a Series delete (and, later, with a paste).
    await this.series.updateOne(
      { _id: target!._id },
      { $inc: { revision: 1 } },
      { session, timestamps: false },
    );
    if (action.kind === 'move') {
      await this.entries.updateOne(
        { _id: entry!._id },
        { $set: { series: target!._id, publishedAt: action.publishedAt } },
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
          series: target!._id,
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
}
