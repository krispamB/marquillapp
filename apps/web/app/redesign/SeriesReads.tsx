"use client";

import { useCallback } from "react";
import { fetchSeries } from "./seriesRequests";
import type { SeriesDetail } from "./seriesTypes";
import useAuthedLoad from "./useAuthedLoad";

const count = (total: number, one: string, many: string) => `${total} ${total === 1 ? one : many}`;

/** What Mark reads for the next artifact in this Series, and what he leaves out. */
export function describeReads({ brief, entryCount, reads: { read, skipped, scheduled } }: SeriesDetail) {
  // More written entries than he reads: he takes the newest.
  const newest = entryCount - skipped > read ? "the newest " : "";
  const sources = [
    brief ? "the brief" : "",
    read ? `${newest}${count(read, "memory entry", "memory entries")}` : "",
  ].filter(Boolean).join(" and ");
  return [
    sources ? `Mark will read ${sources}.` : "Mark has nothing to read in this Series yet.",
    skipped ? `He'll skip ${count(skipped, "entry", "entries")} with no text.` : "",
    scheduled ? `${count(scheduled, "scheduled post isn't", "scheduled posts aren't")} included yet.` : "",
  ].filter(Boolean).join(" ");
}

/** The Studio's line about the chosen Series. Give it the id as its `key`, so one Series never shows another's counts. */
export default function SeriesReads({ seriesId }: { seriesId: string }) {
  const load = useCallback((signal: AbortSignal) => fetchSeries(seriesId, signal), [seriesId]);
  const { data } = useAuthedLoad(load);
  // It only informs, so a failed load leaves it empty.
  return <p className="mq-studio-series-reads" role="status">{data ? describeReads(data) : null}</p>;
}
