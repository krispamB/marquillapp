import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
// The schema files, not the barrel, which most specs mock.
import { Series } from '../database/schemas/series.schema';
import { User } from '../database/schemas/user.schema';
import { CreateSeriesDto, UpdateSeriesDto } from './dto';
import { MAX_SERIES_PER_USER } from './series.constants';
import { SeriesLimitReachedException } from './series-limit-reached.exception';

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
  ) {}

  /** Every Series the user has, newest first. At most 50, so never paged. */
  async list(userId: string): Promise<SeriesSummary[]> {
    const series = await this.seriesModel
      .find({ user: new Types.ObjectId(userId) }, { name: 1 })
      .sort({ createdAt: -1, _id: -1 })
      .lean();
    return series.map(({ _id, name }) => ({
      id: _id.toString(),
      name,
      // Nothing can be in a Series yet (#308, #309).
      postCount: 0,
      failedCount: 0,
    }));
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
    return this.toDetail(series);
  }

  async get(userId: string, seriesId: string): Promise<SeriesDetail> {
    const series = await this.seriesModel
      .findOne(this.owned(userId, seriesId))
      .lean();
    if (!series) throw this.notFound(seriesId);
    return this.toDetail(series);
  }

  async update(
    userId: string,
    seriesId: string,
    { name, brief }: UpdateSeriesDto,
  ): Promise<SeriesDetail> {
    const set = {
      ...(name !== undefined ? { name } : {}),
      ...(brief ? { brief } : {}),
    };
    const series = await this.seriesModel
      .findOneAndUpdate(
        this.owned(userId, seriesId),
        { $set: set, ...(brief === '' ? { $unset: { brief: '' } } : {}) },
        { returnDocument: 'after' },
      )
      .lean();
    if (!series) throw this.notFound(seriesId);
    return this.toDetail(series);
  }

  /** Permanent: a Series has no Trash. */
  async delete(userId: string, seriesId: string): Promise<{ id: string }> {
    const result = await this.seriesModel.deleteOne(
      this.owned(userId, seriesId),
    );
    if (result.deletedCount !== 1) throw this.notFound(seriesId);
    return { id: seriesId };
  }

  /**
   * Matches the Series only when the user owns it, so another user's is the
   * same `404` as one that does not exist.
   */
  private owned(userId: string, seriesId: string) {
    if (!Types.ObjectId.isValid(seriesId)) throw this.notFound(seriesId);
    return {
      _id: new Types.ObjectId(seriesId),
      user: new Types.ObjectId(userId),
    };
  }

  private notFound(seriesId: string) {
    return new NotFoundException(`Series ${seriesId} not found`);
  }

  private toDetail({ _id, name, brief }: StoredSeries): SeriesDetail {
    return {
      id: _id.toString(),
      name,
      ...(brief ? { brief } : {}),
      // Nothing can be in a Series yet (#308, #309).
      entryCount: 0,
      pastedCount: 0,
      reads: { read: 0, skipped: 0, scheduled: 0 },
    };
  }
}
