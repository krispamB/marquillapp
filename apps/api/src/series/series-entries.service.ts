import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, PipelineStage, Types } from 'mongoose';
import { Artifact, ArtifactType } from '../database/schemas/artifact.schema';
import { ConnectedAccount } from '../database/schemas/connected-account.schema';
import {
  MemoryEntryStatus,
  StoredMemoryEntry,
} from '../database/schemas/memory-entry.schema';
import { Post, PostStatus } from '../database/schemas/post.schema';
import { Series } from '../database/schemas/series.schema';
import { linkedinPostUrl } from '../post/linkedin-post-url';
import { findFile, uploadFile } from '../s3';
import { createDocumentObjectStore } from '../storage/document-object-store';
import { MemoryEntryQueue } from '../workflow/memory-entry.queue';
import { PasteMemoryEntryDto } from './dto/paste-memory-entry.dto';
import { UpdateMemoryEntryDto } from './dto/update-memory-entry.dto';
import { memoryEntryInput, readMemoryEntryText } from './memory-entry-source';
import { pastedLink, pastedPublishedAt } from './pasted-post';
import { ownedSeries } from './series-ref';
import { SeriesPastedLimitReachedException } from './series-pasted-limit-reached.exception';
import { MAX_PASTED_POSTS_PER_SERIES } from './series.constants';

export interface MemoryEntry {
  id: string;
  status: 'WRITING' | 'FAILED' | 'WRITTEN' | 'DELETED';
  publishedAt: string;
  whatItSaid?: string;
  howItWasTold?: string;
  canRetry: boolean;
  artifact?: {
    id: string;
    type: ArtifactType;
    title?: string;
    deleted: boolean;
  };
  publications: {
    postId: string;
    accountName: string;
    publishedAt: string;
    url?: string;
  }[];
  pasted?: { link?: string };
}

type PublishedPost = Pick<
  Post,
  '_id' | 'status' | 'artifacts' | 'media' | 'publishedAt' | 'channelPostId'
> & {
  connectedAccount: Types.ObjectId;
};

interface EntryCounts {
  _id: Types.ObjectId;
  postCount: number;
  lastPublishedAt: Date | null;
  failedCount: number;
  entryCount: number;
  pastedCount: number;
  writtenCount: number;
  writingCount: number;
}

interface TimelinePage {
  data: MemoryEntry[];
  page: number;
  pages: number;
}

const ENTRY_PAGE_SIZE = 20;
const ENTRY_ORDER = { publishedAt: -1, _id: -1 } as const;
const entryNotFound = () => new NotFoundException('Memory Entry not found');
const entryNotFailed = () =>
  new ConflictException({
    code: 'series.entry_not_failed',
    message: 'Only a failed Memory Entry can be retried.',
  });
const whatItSaidRequired = () =>
  new BadRequestException({
    code: 'series.what_it_said_required',
    message: 'Say what the post said to save this entry.',
  });
const sourceUnavailable = () =>
  new ConflictException({
    code: 'series.source_unavailable',
    message: 'The source for this Memory Entry is no longer available.',
  });

@Injectable()
export class SeriesEntriesService {
  private readonly logger = new Logger(SeriesEntriesService.name);
  private readonly objects = createDocumentObjectStore({
    upload: uploadFile,
    find: findFile,
  });

  constructor(
    @InjectModel(StoredMemoryEntry.name)
    private readonly entries: Model<StoredMemoryEntry>,
    @InjectModel(Series.name) private readonly series: Model<Series>,
    @InjectModel(Artifact.name) private readonly artifacts: Model<Artifact>,
    @InjectModel(Post.name) private readonly posts: Model<Post>,
    @InjectModel(ConnectedAccount.name)
    private readonly accounts: Model<ConnectedAccount>,
    private readonly queue: MemoryEntryQueue,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  async list(
    userId: string,
    seriesId: string,
    page = 1,
  ): Promise<TimelinePage> {
    const scope = await this.entryScope(userId, seriesId);
    const [result] = await this.entries.aggregate<{
      rows: StoredMemoryEntry[];
      count: { total: number }[];
    }>([
      { $match: scope },
      { $sort: ENTRY_ORDER },
      ...this.visibleEntries(scope.user),
      {
        $facet: {
          rows: [
            { $skip: (page - 1) * ENTRY_PAGE_SIZE },
            { $limit: ENTRY_PAGE_SIZE },
          ],
          count: [{ $count: 'total' }],
        },
      },
    ]);
    return {
      data: await this.toResponses(scope.user, result?.rows ?? []),
      page,
      pages: Math.ceil((result?.count[0]?.total ?? 0) / ENTRY_PAGE_SIZE),
    };
  }

  async get(
    userId: string,
    seriesId: string,
    entryId: string,
  ): Promise<MemoryEntry> {
    const scope = await this.entryScope(userId, seriesId, entryId);
    const [entry] = await this.entries.aggregate<StoredMemoryEntry>([
      { $match: scope },
      ...this.visibleEntries(scope.user),
    ]);
    if (!entry) throw entryNotFound();
    const [response] = await this.toResponses(scope.user, [entry]);
    return response;
  }

  /**
   * Adds a post published outside Marquill and queues its write. The
   * transaction first increments the Series' `revision`, so it conflicts with
   * a Series delete and with another paste at the cap; Mongo retries the loser,
   * which then sees the Series gone or the cap reached. Every pasted entry
   * counts toward the cap, whatever its status.
   */
  async paste(
    userId: string,
    seriesId: string,
    { text, publishedOn, link }: PasteMemoryEntryDto,
  ): Promise<MemoryEntry> {
    const { filter, notFound } = ownedSeries(userId, seriesId);
    const publishedAt = pastedPublishedAt(publishedOn);
    const pastedUrl = link ? pastedLink(link) : undefined;
    // The DTO validated both; this guards a caller that skipped it.
    if (!publishedAt || (link && !pastedUrl))
      throw new BadRequestException('Invalid pasted post');

    const writeId = randomUUID();
    const entry = await this.connection.transaction(async (session) => {
      const series = await this.series
        .findOneAndUpdate(
          filter,
          { $inc: { revision: 1 } },
          { session, timestamps: false, projection: { _id: 1 } },
        )
        .lean();
      if (!series) throw notFound();
      const pasted = await this.entries.countDocuments(
        { series: filter._id, pasted: { $exists: true } },
        { session },
      );
      if (pasted >= MAX_PASTED_POSTS_PER_SERIES)
        throw new SeriesPastedLimitReachedException(
          MAX_PASTED_POSTS_PER_SERIES,
        );
      // Built here, not taken from create(), so a replayed callback starts
      // from a fresh document.
      const created: StoredMemoryEntry = {
        _id: new Types.ObjectId(),
        user: filter.user,
        series: filter._id,
        status: MemoryEntryStatus.WRITING,
        publishedAt,
        pasted: { text, ...(pastedUrl ? { link: pastedUrl } : {}) },
        writeId,
        writeStartedAt: new Date(),
      };
      await this.entries.create([created], { session });
      return created;
    });

    const job = { entryId: entry._id.toString(), writeId };
    try {
      await this.queue.enqueue(job);
    } catch (error: unknown) {
      // The entry has committed. The sweep re-queues a stale WRITING entry.
      this.logger.error({
        event: 'series.memory_enqueue_failed',
        ...job,
        error,
      });
    }
    const [response] = await this.toResponses(filter.user, [entry]);
    return response;
  }

  async retry(
    userId: string,
    seriesId: string,
    entryId: string,
  ): Promise<MemoryEntry> {
    const scope = await this.entryScope(userId, seriesId, entryId);
    const entry = await this.entries.findOne(scope).lean();
    if (!entry) throw entryNotFound();
    if (
      entry.status !== MemoryEntryStatus.FAILED ||
      entry.whatItSaid !== undefined
    )
      throw entryNotFailed();

    const { artifacts, posts } = await this.readSources(scope.user, [entry]);
    const input = memoryEntryInput(
      entry,
      entry.artifact && artifacts.get(entry.artifact.toString()),
      entry.source && posts.get(entry.source.post.toString()),
    );
    if (!(await readMemoryEntryText(input, this.objects)))
      throw sourceUnavailable();

    const writeId = randomUUID();
    const writing = await this.entries
      .findOneAndUpdate(
        {
          ...scope,
          status: MemoryEntryStatus.FAILED,
          writeId: entry.writeId,
          whatItSaid: { $exists: false },
        },
        {
          $set: {
            status: MemoryEntryStatus.WRITING,
            writeId,
            writeStartedAt: new Date(),
          },
          $unset: { sourceUnavailable: '', writeRequeues: '' },
        },
        { returnDocument: 'after' },
      )
      .lean();
    if (!writing) {
      if (!(await this.entries.exists(scope))) throw entryNotFound();
      throw entryNotFailed();
    }
    try {
      await this.queue.enqueue({ entryId, writeId });
    } catch (error) {
      // Allow another retry if Redis rejected the add. A job already in
      // progress can only win while it still owns this writeId and status.
      await this.entries.updateOne(
        { ...scope, status: MemoryEntryStatus.WRITING, writeId },
        { $set: { status: MemoryEntryStatus.FAILED } },
      );
      throw error;
    }
    const [response] = await this.toResponses(scope.user, [writing]);
    return response;
  }

  /**
   * Writes the entry by hand. It wins over a job in progress, because the job
   * only writes while the entry is still WRITING with its writeId. One
   * conditional update: an edit without `whatItSaid` applies only to an entry
   * that already has it, so the result is never WRITTEN without it.
   */
  async edit(
    userId: string,
    seriesId: string,
    entryId: string,
    { whatItSaid, howItWasTold }: UpdateMemoryEntryDto,
  ): Promise<MemoryEntry> {
    const scope = await this.entryScope(userId, seriesId, entryId);
    const editable = {
      ...scope,
      status: { $ne: MemoryEntryStatus.DELETED },
    };
    if (whatItSaid === undefined && howItWasTold === undefined) {
      const entry = await this.entries.findOne(editable).lean();
      if (!entry) throw entryNotFound();
      const [response] = await this.toResponses(scope.user, [entry]);
      return response;
    }

    const update = {
      $set: {
        status: MemoryEntryStatus.WRITTEN,
        editedAt: new Date(),
        ...(whatItSaid !== undefined ? { whatItSaid } : {}),
        ...(howItWasTold ? { howItWasTold } : {}),
      },
      $unset: {
        'pasted.text': '',
        sourceUnavailable: '',
        ...(howItWasTold === '' ? { howItWasTold: '' } : {}),
      },
    };
    const filter =
      whatItSaid === undefined
        ? { ...editable, whatItSaid: { $exists: true } }
        : editable;
    // A second try covers a job that wrote `whatItSaid` between the update
    // and the read that explains why it matched nothing.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const edited = await this.entries
        .findOneAndUpdate(filter, update, { returnDocument: 'after' })
        .lean();
      if (edited) {
        const [response] = await this.toResponses(scope.user, [edited]);
        return response;
      }
      const current = await this.entries
        .findOne(editable, { whatItSaid: 1 })
        .lean();
      if (!current) throw entryNotFound();
      if (current.whatItSaid === undefined) throw whatItSaidRequired();
    }
    throw entryNotFound();
  }

  /**
   * An Artifact's entry becomes a DELETED marker, so publishing it again
   * does not bring it back. A pasted entry has nothing to recreate it, so it is
   * removed. The Post and Artifact are untouched. A job in progress writes
   * nothing afterwards, because the entry is no longer WRITING.
   */
  async delete(
    userId: string,
    seriesId: string,
    entryId: string,
  ): Promise<{ id: string }> {
    const scope = await this.entryScope(userId, seriesId, entryId);
    const { matchedCount } = await this.entries.updateOne(
      {
        ...scope,
        artifact: { $type: 'objectId' },
        status: { $ne: MemoryEntryStatus.DELETED },
      },
      {
        $set: { status: MemoryEntryStatus.DELETED },
        $unset: {
          whatItSaid: '',
          howItWasTold: '',
          editedAt: '',
          source: '',
          pasted: '',
          sourceUnavailable: '',
        },
      },
    );
    if (matchedCount) return { id: entryId };
    const { deletedCount } = await this.entries.deleteOne({
      ...scope,
      artifact: { $exists: false },
    });
    if (!deletedCount) throw entryNotFound();
    return { id: entryId };
  }

  async counts(
    userId: string,
    seriesIds: Types.ObjectId[],
  ): Promise<Map<string, EntryCounts>> {
    if (!seriesIds.length) return new Map();
    const user = new Types.ObjectId(userId);
    const counts = await this.entries.aggregate<EntryCounts>([
      { $match: { user, series: { $in: seriesIds } } },
      ...this.visibleEntries(user),
      {
        $group: {
          _id: '$series',
          postCount: { $sum: 1 },
          lastPublishedAt: { $max: '$publishedAt' },
          failedCount: {
            $sum: {
              $cond: [{ $eq: ['$status', MemoryEntryStatus.FAILED] }, 1, 0],
            },
          },
          entryCount: {
            $sum: {
              $cond: [{ $ne: ['$status', MemoryEntryStatus.DELETED] }, 1, 0],
            },
          },
          pastedCount: {
            $sum: { $cond: [{ $ne: [{ $type: '$pasted' }, 'missing'] }, 1, 0] },
          },
          writtenCount: {
            $sum: {
              $cond: [{ $eq: ['$status', MemoryEntryStatus.WRITTEN] }, 1, 0],
            },
          },
          writingCount: {
            $sum: {
              $cond: [{ $eq: ['$status', MemoryEntryStatus.WRITING] }, 1, 0],
            },
          },
        },
      },
    ]);
    return new Map(counts.map((count) => [count._id.toString(), count]));
  }

  private async entryScope(userId: string, seriesId: string, entryId?: string) {
    const { filter, notFound } = ownedSeries(userId, seriesId);
    if (!(await this.series.exists(filter))) throw notFound();
    if (entryId !== undefined && !Types.ObjectId.isValid(entryId))
      throw entryNotFound();
    return {
      user: filter.user,
      series: filter._id,
      ...(entryId !== undefined ? { _id: new Types.ObjectId(entryId) } : {}),
    };
  }

  /** Markers are visible only for a live Artifact with a published Post. */
  private visibleEntries(user: Types.ObjectId): PipelineStage[] {
    return [
      {
        $set: {
          markerArtifact: {
            $cond: [
              { $eq: ['$status', MemoryEntryStatus.DELETED] },
              ['$artifact'],
              [],
            ],
          },
        },
      },
      {
        $lookup: {
          from: this.artifacts.collection.name,
          localField: 'markerArtifact',
          foreignField: '_id',
          pipeline: [
            { $match: { user, deletedAt: { $exists: false } } },
            { $project: { _id: 1 } },
          ],
          as: 'liveMarkerArtifact',
        },
      },
      {
        $lookup: {
          from: this.posts.collection.name,
          localField: 'liveMarkerArtifact._id',
          foreignField: 'artifacts.artifact',
          pipeline: [
            {
              $match: {
                user,
                status: PostStatus.PUBLISHED,
                publishedAt: { $type: 'date' },
              },
            },
            { $limit: 1 },
            { $project: { _id: 1 } },
          ],
          as: 'markerPublication',
        },
      },
      {
        $match: {
          publishedAt: { $type: 'date' },
          $or: [
            { status: { $ne: MemoryEntryStatus.DELETED } },
            { 'markerPublication.0': { $exists: true } },
          ],
        },
      },
      { $unset: ['markerArtifact', 'liveMarkerArtifact', 'markerPublication'] },
    ];
  }

  private async readSources(
    user: Types.ObjectId,
    entries: StoredMemoryEntry[],
  ) {
    const ids = entries.flatMap(({ artifact }) => artifact ?? []);
    const [artifacts, posts] = ids.length
      ? await Promise.all([
          this.artifacts
            .find(
              { _id: { $in: ids }, user },
              {
                type: 1,
                title: 1,
                deletedAt: 1,
                purgedAt: 1,
                'versions.version': 1,
                'versions.status': 1,
                'versions.contentDeletedAt': 1,
                'versions.content.commentary': 1,
                'versions.content.poll': 1,
                'versions.content.document.candidateKey': 1,
              },
            )
            .lean(),
          this.posts
            .find(
              {
                user,
                status: PostStatus.PUBLISHED,
                'artifacts.artifact': { $in: ids },
              },
              {
                artifacts: 1,
                status: 1,
                connectedAccount: 1,
                publishedAt: 1,
                channelPostId: 1,
                'media.altText': 1,
                'media.title': 1,
              },
            )
            .sort({ publishedAt: 1, _id: 1 })
            .lean<PublishedPost[]>(),
        ])
      : [[], []];

    return {
      artifacts: new Map(
        artifacts.map((artifact) => [artifact._id.toString(), artifact]),
      ),
      posts: new Map(posts.map((post) => [post._id.toString(), post])),
    };
  }

  private async toResponses(
    user: Types.ObjectId,
    entries: StoredMemoryEntry[],
  ): Promise<MemoryEntry[]> {
    const { artifacts, posts } = await this.readSources(user, entries);
    const accountIds = [...posts.values()].map((post) => post.connectedAccount);
    const accounts = accountIds.length
      ? await this.accounts
          .find({ _id: { $in: accountIds }, user }, { displayName: 1 })
          .lean()
      : [];
    const accountNames = new Map(
      accounts.map(({ _id, displayName }) => [_id.toString(), displayName]),
    );
    const byArtifact = new Map<string, MemoryEntry['publications']>();
    for (const post of posts.values()) {
      if (!post.publishedAt) continue;
      const url = linkedinPostUrl(post.channelPostId);
      const publication = {
        postId: post._id.toString(),
        accountName:
          accountNames.get(post.connectedAccount.toString()) ||
          'LinkedIn account',
        publishedAt: post.publishedAt.toISOString(),
        ...(url ? { url } : {}),
      };
      for (const id of new Set(
        post.artifacts.map(({ artifact }) => artifact.toString()),
      )) {
        const publications = byArtifact.get(id);
        if (publications) publications.push(publication);
        else byArtifact.set(id, [publication]);
      }
    }

    return entries.map((entry) => {
      const id = entry.artifact?.toString();
      const artifact = id ? artifacts.get(id) : undefined;
      const source = entry.source && posts.get(entry.source.post.toString());
      return {
        id: entry._id.toString(),
        status: entry.status,
        publishedAt: entry.publishedAt!.toISOString(),
        ...(entry.whatItSaid !== undefined
          ? { whatItSaid: entry.whatItSaid }
          : {}),
        ...(entry.howItWasTold !== undefined
          ? { howItWasTold: entry.howItWasTold }
          : {}),
        canRetry:
          entry.status === MemoryEntryStatus.FAILED &&
          entry.whatItSaid === undefined &&
          !entry.sourceUnavailable &&
          !!memoryEntryInput(entry, artifact, source),
        ...(artifact && id
          ? {
              artifact: {
                id,
                type: artifact.type,
                ...(artifact.title !== undefined
                  ? { title: artifact.title }
                  : {}),
                deleted: !!(artifact.deletedAt || artifact.purgedAt),
              },
            }
          : {}),
        publications: (id && byArtifact.get(id)) || [],
        ...(entry.pasted
          ? {
              pasted: {
                ...(entry.pasted.link ? { link: entry.pasted.link } : {}),
              },
            }
          : {}),
      };
    });
  }
}
