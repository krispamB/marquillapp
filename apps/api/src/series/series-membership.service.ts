import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
// The schema files, not the barrel, which most specs mock.
import { Artifact } from '../database/schemas/artifact.schema';
import { Series } from '../database/schemas/series.schema';
import { ownedSeries, type SeriesRef } from './series-ref';

/** What `PUT /artifacts/:id/series` returns. */
export interface ArtifactMembership {
  id: string;
  series?: SeriesRef;
}

/**
 * Which Series an Artifact is in, after its launch. Every write passes
 * `timestamps: false`, so changing Series never reorders the library.
 */
@Injectable()
export class SeriesMembershipService {
  constructor(
    @InjectModel(Artifact.name) private readonly artifactModel: Model<Artifact>,
    @InjectModel(Series.name) private readonly seriesModel: Model<Series>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  /**
   * Puts a live Artifact in a Series, moves it there from another, or takes it
   * out (`null`). The transaction writes to the Artifact first, so two changes
   * to one Artifact conflict, and to the Series it joins, so joining conflicts
   * with a delete of that Series. Mongo retries whichever lost.
   *
   * Memory follows membership, so `sync` (#309) belongs inside this
   * transaction, with its session.
   */
  async change(
    userId: string,
    artifactId: string,
    seriesId: string | null,
  ): Promise<ArtifactMembership> {
    const artifactNotFound = () =>
      new NotFoundException(`Artifact ${artifactId} not found`);
    if (!Types.ObjectId.isValid(artifactId)) throw artifactNotFound();
    const target = seriesId === null ? null : ownedSeries(userId, seriesId);

    return this.connection.transaction(async (session) => {
      const { matchedCount } = await this.artifactModel.updateOne(
        {
          _id: new Types.ObjectId(artifactId),
          user: new Types.ObjectId(userId),
          deletedAt: { $exists: false },
        },
        {
          $inc: { seriesRevision: 1 },
          ...(target
            ? { $set: { series: target.filter._id } }
            : { $unset: { series: '' } }),
        },
        { session, timestamps: false },
      );
      if (matchedCount !== 1) throw artifactNotFound();
      if (!target) return { id: artifactId };

      const series = await this.seriesModel
        .findOneAndUpdate(
          target.filter,
          { $inc: { revision: 1 } },
          { session, timestamps: false, returnDocument: 'after' },
        )
        .lean();
      if (!series) throw target.notFound();
      return {
        id: artifactId,
        series: { id: series._id.toString(), name: series.name },
      };
    });
  }

  /** Takes out every Artifact, Trash included, as part of a Series delete. */
  async clear(seriesId: Types.ObjectId, session: ClientSession): Promise<void> {
    await this.artifactModel.updateMany(
      { series: seriesId },
      { $unset: { series: '' }, $inc: { seriesRevision: 1 } },
      { session, timestamps: false },
    );
  }
}
