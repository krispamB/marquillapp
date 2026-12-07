import { NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';

/** A Series as other records show it. */
export interface SeriesRef {
  id: string;
  name: string;
}

export interface ArtifactSeriesRef extends SeriesRef {
  hasEntry: boolean;
}

/**
 * Matches the Series only when the user owns it, so another user's is the
 * same `404` as one that does not exist. Throws that for an id that is not one.
 */
export function ownedSeries(userId: string, seriesId: string) {
  const notFound = () => new NotFoundException(`Series ${seriesId} not found`);
  if (!Types.ObjectId.isValid(seriesId)) throw notFound();
  return {
    filter: {
      _id: new Types.ObjectId(seriesId),
      user: new Types.ObjectId(userId),
    },
    notFound,
  };
}
