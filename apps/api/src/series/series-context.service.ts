import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
// The schema files, not the barrel, which most specs mock.
import { Artifact } from '../database/schemas/artifact.schema';
import {
  MemoryEntryStatus,
  StoredMemoryEntry,
} from '../database/schemas/memory-entry.schema';
import { Series } from '../database/schemas/series.schema';
import type {
  SeriesContext,
  SeriesContextEntry,
  SeriesContextReader,
} from './series-context.interface';
import {
  MAX_HOW_IT_WAS_TOLD_READ,
  MAX_MEMORY_ENTRIES_READ,
} from './series.constants';

/** Reads what a run is told of its Artifact's Series (docs/series-spec.md, section 5). */
@Injectable()
export class SeriesContextService implements SeriesContextReader {
  constructor(
    @InjectModel(Artifact.name) private readonly artifacts: Model<Artifact>,
    @InjectModel(Series.name) private readonly series: Model<Series>,
    @InjectModel(StoredMemoryEntry.name)
    private readonly entries: Model<StoredMemoryEntry>,
  ) {}

  async readForArtifact(
    artifactId: string,
  ): Promise<SeriesContext | undefined> {
    const artifact = await this.artifacts
      .findById(artifactId, { user: 1, series: 1 })
      .lean<{ user: Types.ObjectId; series?: Types.ObjectId }>();
    if (!artifact?.series) return undefined;

    const { user, series: seriesId } = artifact;
    const [series, newest] = await Promise.all([
      this.series
        .findOne({ _id: seriesId, user }, { name: 1, brief: 1 })
        .lean<Pick<Series, 'name' | 'brief'>>(),
      // `GET /series/:id` counts the same entries in `reads.read`.
      this.entries
        .find(
          {
            user,
            series: seriesId,
            status: MemoryEntryStatus.WRITTEN,
            publishedAt: { $type: 'date' },
            artifact: { $ne: new Types.ObjectId(artifactId) },
          },
          { _id: 0, publishedAt: 1, whatItSaid: 1, howItWasTold: 1 },
        )
        .sort({ publishedAt: -1, _id: -1 })
        .limit(MAX_MEMORY_ENTRIES_READ)
        .lean<SeriesContextEntry[]>(),
    ]);
    // Deleted since: counts as no Series.
    if (!series) return undefined;

    return {
      name: series.name,
      ...(series.brief ? { brief: series.brief } : {}),
      entries: newest
        .map(({ publishedAt, whatItSaid, howItWasTold }, index) => ({
          publishedAt,
          whatItSaid,
          ...(howItWasTold && index < MAX_HOW_IT_WAS_TOLD_READ
            ? { howItWasTold }
            : {}),
        }))
        .reverse(),
    };
  }
}
