/** One earlier post in a Series, as Mark reads it. */
export interface SeriesContextEntry {
  publishedAt: Date;
  whatItSaid: string;
  /** Absent when the entry has none, and on all but the newest entries. */
  howItWasTold?: string;
}

/** What Mark reads of a Series when he generates or refines an Artifact in it. */
export interface SeriesContext {
  name: string;
  brief?: string;
  /** Oldest first. */
  entries: SeriesContextEntry[];
}

/** Narrow role interface consumed by the workflow engine's `StepContext`. */
export interface SeriesContextReader {
  /**
   * What an Artifact's Series tells its next run, or `undefined` when it is in
   * none. Read from the Artifact itself, so a move or a delete counts at once.
   */
  readForArtifact(artifactId: string): Promise<SeriesContext | undefined>;
}
