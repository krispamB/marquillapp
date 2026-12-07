"use client";

import { Fragment, useState } from "react";
import { ChevronsUpDown } from "lucide-react";
import type { ActionMenuItem } from "./ActionMenu";
import SeriesEntry, { type EntryDraft } from "./SeriesEntry";
import { failedEntriesLabel, SERIES_LIMITS, type MemoryEntry, type SeriesSummary } from "./seriesTypes";

/** Posts shown when a Series opens, and how many each unfold adds. */
export const RECENT_POSTS = 4;
const UNFOLD = 10;
/** Folding away one or two posts saves nothing. */
const MIN_FOLDED = 3;

/** How many of the loaded posts are on screen when the user has asked to see `shown`. */
export const visiblePosts = (loaded: number, hasMore: boolean, shown: number) =>
  (hasMore || loaded - shown >= MIN_FOLDED ? Math.min(loaded, shown) : loaded);

/** The story so far, oldest first: older posts folded away, then the newest. */
export default function SeriesTimeline({
  seriesId,
  items,
  hasMore,
  counts,
  shown,
  canUnfold,
  onShow,
  actionsFor,
  onChange,
  onRemove,
}: {
  seriesId: string;
  /** Newest first, as the API lists them. */
  items: MemoryEntry[];
  /** Whether there are older ones that aren't loaded. */
  hasMore: boolean;
  /** The whole Series, for what is folded away. Absent until loaded. */
  counts?: Pick<SeriesSummary, "postCount" | "failedCount">;
  /** How many posts the user has asked to see. */
  shown: number;
  /** False when the older ones couldn't be loaded, which the page says above this. */
  canUnfold: boolean;
  onShow: (shown: number) => void;
  actionsFor: (entry: MemoryEntry) => ActionMenuItem[];
  onChange: (entryId: string, entry: MemoryEntry | null) => void;
  onRemove: (entryId: string) => void;
}) {
  /** Text being written, by entry. Kept here, so folding an entry away doesn't lose it. */
  const [drafts, setDrafts] = useState<Record<string, EntryDraft | undefined>>({});
  const visible = items.slice(0, visiblePosts(items.length, hasMore, shown));
  const isFolded = hasMore || visible.length < items.length;
  const isLoading = hasMore && shown > items.length;
  const isFailed = ({ status }: MemoryEntry) => status === "FAILED";
  const foldedCount = (hasMore ? counts?.postCount ?? 0 : items.length) - visible.length;
  const foldedFailed = hasMore
    ? (counts?.failedCount ?? 0) - visible.filter(isFailed).length
    : items.slice(visible.length).filter(isFailed).length;
  const showsTheRest = foldedCount > 0 && foldedCount < UNFOLD + MIN_FOLDED;
  /** The oldest entry Mark reads, when he leaves out older ones. */
  const written = visible.filter(({ status }) => status === "WRITTEN");
  const oldestRead = written.length > SERIES_LIMITS.entriesRead ? written[SERIES_LIMITS.entriesRead - 1].id : undefined;

  return (
    <section className="mq-series-past" aria-label="Published posts">
      {canUnfold && (isFolded || items.length - RECENT_POSTS >= MIN_FOLDED) ? (
        <button
          type="button"
          className="mq-series-fold"
          aria-disabled={isLoading}
          onClick={() => { if (!isLoading) onShow(isFolded ? shown + UNFOLD : RECENT_POSTS); }}
        >
          <ChevronsUpDown size={14} aria-hidden="true" />
          {isLoading ? <span>Loading earlier posts…</span> : isFolded ? (
            <span>
              <strong>{foldedCount > 0 ? `${foldedCount} earlier posts` : "Earlier posts"}</strong>
              {foldedFailed > 0 ? <>. <em>{failedEntriesLabel(foldedFailed)}</em></> : null}
              {showsTheRest ? ". Show all" : `. Show ${UNFOLD}`}
            </span>
          ) : <span>Fold earlier posts</span>}
        </button>
      ) : null}
      <ul>
        {[...visible].reverse().map((entry) => (
          <Fragment key={entry.id}>
            {entry.id === oldestRead ? (
              <li className="mq-series-memory-line">Mark reads from here on, the newest {SERIES_LIMITS.entriesRead} entries.</li>
            ) : null}
            <SeriesEntry
              seriesId={seriesId}
              entry={entry}
              draft={drafts[entry.id]}
              actions={actionsFor(entry)}
              onDraft={(draft) => setDrafts((current) => ({ ...current, [entry.id]: draft }))}
              onChange={(changed) => onChange(entry.id, changed)}
              onRemove={() => onRemove(entry.id)}
            />
          </Fragment>
        ))}
      </ul>
      <p className="mq-series-memory-line">Mark&apos;s memory ends here. He reads the newest {SERIES_LIMITS.entriesRead} entries.</p>
    </section>
  );
}
