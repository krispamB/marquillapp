import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
// The schema files, not the barrel, which most specs mock.
import { Series } from '../database/schemas/series.schema';
import {
  StoredMemoryEntry,
  MemoryEntryStatus,
} from '../database/schemas/memory-entry.schema';
import { SeriesEntriesService } from './series-entries.service';
import { User } from '../database/schemas/user.schema';
import { CreateSeriesDto, UpdateSeriesDto } from './dto';
import { SeriesMembershipService } from './series-membership.service';
import { ownedSeries, type ArtifactSeriesRef } from './series-ref';
import {
  SeriesUpcomingService,
  UpcomingArtifact,
} from './series-upcoming.service';
import {
  MAX_MEMORY_ENTRIES_READ,
  MAX_SERIES_PER_USER,
} from './series.constants';
import { SeriesLimitReachedException } from './series-limit-reached.exception';

export type { ArtifactSeriesRef } from './series-ref';

/** One row of `GET /series`. */
export interface SeriesSummary {
  id: string;
  name: string;
  postCount: number;
  lastPublishedAt?: Date;
  failedCount: number;
}

/** `GET /series/:id`, and what a create or an edit returns. */
export interface SeriesDetail {
  id: string;
  name: string;
  brief?: string;
  entryCount: number;
  pastedCount: number;
  /** What Mark would read for the next Artifact in the Series. */
  reads: { read: number; skipped: number; scheduled: number };
}

type StoredSeries = Pick<Series, 'name' | 'brief'> & { _id: Types.ObjectId };

/** A user's Series: the name and the brief (docs/api/series.md). */
@Injectable()
export class SeriesService {
  constructor(
    @InjectModel(Series.name) private readonly seriesModel: Model<Series>,
    @InjectModel(User.name) private readonly userModel: Model<User>,
    @InjectConnection() private readonly connection: Connection,
    private readonly membership: SeriesMembershipService,
    private readonly upcoming: SeriesUpcomingService,
    private readonly entries: SeriesEntriesService,
    @InjectModel(StoredMemoryEntry.name)
    private readonly entryModel: Model<StoredMemoryEntry>,
  ) {}

  /** Every Series the user has, by last publish or creation date. */
  async list(userId: string): Promise<SeriesSummary[]> {
    const series = await this.seriesModel
      .find({ user: new Types.ObjectId(userId) }, { name: 1, createdAt: 1 })
      .sort({ createdAt: -1, _id: -1 })
      .lean();
    const counts = await this.entries.counts(
      userId,
      series.map(({ _id }) => _id),
    );
    return series
      .map(({ _id, name, createdAt }) => {
        const id = _id.toString();
        const count = counts.get(id);
        const lastPublishedAt = count?.lastPublishedAt;
        return {
          order: (lastPublishedAt ?? createdAt)?.getTime() ?? 0,
          data: {
            id,
            name,
            postCount: count?.postCount ?? 0,
            failedCount: count?.failedCount ?? 0,
            ...(lastPublishedAt ? { lastPublishedAt } : {}),
          },
        };
      })
      .sort((left, right) => right.order - left.order)
      .map(({ data }) => data);
  }

  /**
   * The count and the insert share a transaction that first writes to the
   * user, so two creates racing for the last place conflict. Mongo retries one
   * of them, and it then counts the other's Series.
   */
  async create(userId: string, dto: CreateSeriesDto): Promise<SeriesDetail> {
    const user = new Types.ObjectId(userId);
    const series = await this.connection.transaction(async (session) => {
      await this.userModel.updateOne(
        { _id: user },
        { $inc: { seriesRevision: 1 } },
        { session, timestamps: false },
      );
      const owned = await this.seriesModel.countDocuments(
        { user },
        { session },
      );
      if (owned >= MAX_SERIES_PER_USER) {
        throw new SeriesLimitReachedException(MAX_SERIES_PER_USER);
      }
      const [created] = await this.seriesModel.create(
        [{ user, name: dto.name, ...(dto.brief ? { brief: dto.brief } : {}) }],
        { session },
      );
      return created;
    });
    return this.toDetail(userId, series);
  }

  async get(userId: string, seriesId: string): Promise<SeriesDetail> {
    const { filter, notFound } = ownedSeries(userId, seriesId);
    const series = await this.seriesModel.findOne(filter).lean();
    if (!series) throw notFound();
    return this.toDetail(userId, series);
  }

  /** Throws the `404` unless the user has this Series. */
  async assertOwned(userId: string, seriesId: string): Promise<void> {
    const { filter, notFound } = ownedSeries(userId, seriesId);
    if (!(await this.seriesModel.exists(filter))) throw notFound();
  }

  /** Series references for the given Artifacts, keyed by Artifact id. */
  async findArtifactRefs(
    userId: string,
    artifacts: readonly {
      _id: Types.ObjectId | string;
      series?: Types.ObjectId | null;
    }[],
  ): Promise<Map<string, ArtifactSeriesRef>> {
    const members = artifacts.flatMap(({ _id, series }) =>
      series ? [{ id: _id, series }] : [],
    );
    if (!members.length) return new Map();
    const user = new Types.ObjectId(userId);
    const [series, entries] = await Promise.all([
      this.seriesModel
        .find(
          { _id: { $in: members.map(({ series }) => series) }, user },
          { name: 1 },
        )
        .lean(),
      this.entryModel
        .find(
          {
            user,
            artifact: { $in: members.map(({ id }) => id), $type: 'objectId' },
            status: { $ne: MemoryEntryStatus.DELETED },
          },
          { artifact: 1, series: 1 },
        )
        .lean(),
    ]);
    const byId = new Map(series.map(({ _id, name }) => [_id.toString(), name]));
    const entrySeries = new Map(
      entries.map((entry) => [
        entry.artifact?.toString(),
        entry.series.toString(),
      ]),
    );
    const refs = new Map<string, ArtifactSeriesRef>();
    for (const member of members) {
      const artifactId = member.id.toString();
      const id = member.series.toString();
      const name = byId.get(id);
      if (name !== undefined)
        refs.set(artifactId, {
          id,
          name,
          hasEntry: entrySeries.get(artifactId) === id,
        });
    }
    return refs;
  }

  /** Its scheduled Artifacts by date, then its drafts, oldest first. */
  async listUpcoming(
    userId: string,
    seriesId: string,
    page = 1,
  ): Promise<{ data: UpcomingArtifact[]; page: number; pages: number }> {
    await this.assertOwned(userId, seriesId);
    return this.upcoming.list(userId, seriesId, page);
  }

  async update(
    userId: string,
    seriesId: string,
    { name, brief }: UpdateSeriesDto,
  ): Promise<SeriesDetail> {
    const { filter, notFound } = ownedSeries(userId, seriesId);
    const set = {
      ...(name !== undefined ? { name } : {}),
      ...(brief ? { brief } : {}),
    };
    const series = await this.seriesModel
      .findOneAndUpdate(
        filter,
        { $set: set, ...(brief === '' ? { $unset: { brief: '' } } : {}) },
        { returnDocument: 'after' },
      )
      .lean();
    if (!series) throw notFound();
    return this.toDetail(userId, series);
  }

  /**
   * Permanent: a Series has no Trash. Its Artifacts stay, and leave it in the
   * same transaction, so none is ever left half out of a Series that survived.
   */
  async delete(userId: string, seriesId: string): Promise<{ id: string }> {
    const { filter, notFound } = ownedSeries(userId, seriesId);
    await this.connection.transaction(async (session) => {
      const { deletedCount } = await this.seriesModel.deleteOne(filter, {
        session,
      });
      if (deletedCount !== 1) throw notFound();
      await this.membership.clear(filter._id, session);
      await this.entryModel.deleteMany({ series: filter._id }, { session });
    });
    return { id: seriesId };
  }

  private async toDetail(
    userId: string,
    { _id, name, brief }: StoredSeries,
  ): Promise<SeriesDetail> {
    const id = _id.toString();
    const [counts, scheduled] = await Promise.all([
      this.entries.counts(userId, [_id]),
      this.upcoming.countScheduled(userId, id),
    ]);
    const count = counts.get(id);
    return {
      id,
      name,
      ...(brief ? { brief } : {}),
      entryCount: count?.entryCount ?? 0,
      pastedCount: count?.pastedCount ?? 0,
      reads: {
        read: Math.min(count?.writtenCount ?? 0, MAX_MEMORY_ENTRIES_READ),
        skipped: (count?.writingCount ?? 0) + (count?.failedCount ?? 0),
        scheduled,
      },
    };
  }
}
