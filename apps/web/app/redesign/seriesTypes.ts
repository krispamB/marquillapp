/** Shapes and limits from apps/api/docs/api/series.md. */
export type SeriesSummary = {
  id: string;
  name: string;
  postCount: number;
  /** Absent when nothing in the Series is published. */
  lastPublishedAt?: string;
  /** Memory entries Mark could not write. */
  failedCount: number;
};

export type SeriesDetail = {
  id: string;
  name: string;
  brief?: string;
  entryCount: number;
  pastedCount: number;
  reads: { read: number; skipped: number; scheduled: number };
};

export const SERIES_LIMITS = { perUser: 50, name: 100, brief: 1000 } as const;

export const BRIEF_HINT =
  "Say who the Series is for and what it covers. Mark reads this for every post, so a distinctive phrase here tends to turn up in all of them.";
