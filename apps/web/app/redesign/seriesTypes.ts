import type { ArtifactStatus, ArtifactType } from "./artifactTypes";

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

/** An artifact in the Series that isn't published: scheduled, or a draft. */
export type UpcomingArtifact = {
  id: string;
  type: ArtifactType;
  title?: string;
  status: ArtifactStatus;
  /** Absent for a draft. */
  scheduledAt?: string;
  createdAt: string;
};

/** What Mark remembers of one published post. Everything but the two texts is read-only. */
export type MemoryEntry = {
  id: string;
  status: "WRITING" | "FAILED" | "WRITTEN" | "DELETED";
  publishedAt: string;
  whatItSaid?: string;
  howItWasTold?: string;
  /** Whether Mark still has something to read, so trying again can work. */
  canRetry: boolean;
  /** Absent for a pasted post. */
  artifact?: { id: string; type: ArtifactType; title?: string; deleted: boolean };
  /** Every account it was published to, earliest first. */
  publications: { postId: string; accountName: string; publishedAt: string; url?: string }[];
  /** Present only for a pasted post. */
  pasted?: { link?: string };
};

/**
 * The time zone to show when a Series was last published in. A pasted date is a
 * day, kept as midnight UTC, and in the user's own time zone it can be the day
 * before. The list doesn't say which posts were pasted, but no post is
 * published at exactly midnight to the millisecond.
 */
export const publishedTimeZone = (publishedAt: string) => (publishedAt.endsWith("T00:00:00.000Z") ? "UTC" : undefined);

/** How many entries Mark couldn't write, in words. */
export const failedEntriesLabel = (count: number) =>
  count === 1 ? "1 entry couldn't be written" : `${count} entries couldn't be written`;

export const SERIES_LIMITS = { perUser: 50, name: 100, brief: 1000, whatItSaid: 600, howItWasTold: 400, entriesRead: 50, pasted: 50, pastedText: 3000, pastedLink: 1000 } as const;

export const BRIEF_HINT =
  "Say who the Series is for and what it covers. Mark reads this for every post, so a distinctive phrase here tends to turn up in all of them.";

/** The Studio with this Series chosen. */
export const studioHref = (seriesId: string) => `/artifacts/new?${new URLSearchParams({ series: seriesId })}`;

/** The blank Series page, which returns to the Studio when it's done. */
export const NEW_SERIES_FROM_STUDIO = "/series/new?from=studio";
