"use client";

import { useRef, useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import type { ActionMenuItem } from "./ActionMenu";
import SeriesPassage from "./SeriesPassage";
import { ApiRequestError } from "./api";
import { artifactDisplayTitle, artifactTypeLabels } from "./artifactPresentation";
import { retryEntry } from "./seriesRequests";
import type { MemoryEntry } from "./seriesTypes";
import { formatDay } from "./types";
import useWritingEntry from "./useWritingEntry";

/** A pasted post has no title of its own: its text isn't kept. */
export const entryTitle = ({ artifact, pasted }: MemoryEntry) =>
  pasted ? "Post from elsewhere" : artifact ? artifactDisplayTitle(artifact) : "Published post";

function LinkedInLink({ href, children }: { href?: string; children: string }) {
  if (!href) return <span>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}<span className="mq-sr-only">, open on LinkedIn</span> <ExternalLink size={11} aria-hidden="true" />
    </a>
  );
}

/** When and where it was published. */
function EntryFacts({ entry }: { entry: MemoryEntry }) {
  const { artifact, pasted, publications, publishedAt } = entry;
  // A pasted date is a day, kept as midnight UTC.
  const day = formatDay(publishedAt, pasted ? "UTC" : undefined);
  return (
    <>
      <time dateTime={pasted ? publishedAt.slice(0, 10) : publishedAt}>{day}</time>
      {artifact ? <span>{artifactTypeLabels[artifact.type]}</span> : null}
      {publications.map((publication) => {
        const publishedOn = formatDay(publication.publishedAt);
        return (
          <LinkedInLink key={publication.postId} href={publication.url}>
            {publishedOn === day ? publication.accountName : `${publication.accountName}, ${publishedOn}`}
          </LinkedInLink>
        );
      })}
      {pasted?.link ? <LinkedInLink href={pasted.link}>LinkedIn</LinkedInLink> : null}
      {pasted ? <span className="is-mark">Added by hand</span> : null}
      {!pasted && artifact?.deleted !== false ? <span className="is-mark">Artifact deleted</span> : null}
    </>
  );
}

/** Why a retry was refused, in the user's terms. */
function retryProblem(reason: unknown) {
  if (reason instanceof ApiRequestError) {
    if (reason.code === "series.source_unavailable") return "The post's text is gone, so Mark has nothing to write from.";
    if (reason.status === 429) return "That's too many tries for now. Wait a while, then try again.";
  }
  return "That didn't work. Try again in a moment.";
}

function FailedEntry({
  seriesId,
  entry,
  onRetried,
  onChange,
}: {
  seriesId: string;
  entry: MemoryEntry;
  onRetried: (entry: MemoryEntry) => void;
  onChange: (entry: MemoryEntry | null) => void;
}) {
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function retry() {
    if (isBusy) return;
    setIsBusy(true);
    setProblem(null);
    try {
      onRetried(await retryEntry(seriesId, entry.id));
    } catch (reason) {
      setIsBusy(false);
      const { code, status } = reason instanceof ApiRequestError ? reason : { code: undefined, status: undefined };
      // It was written, retried or removed somewhere else, so show that instead.
      if (status === 404 || code === "series.entry_not_failed") return onChange(null);
      setProblem(retryProblem(reason));
      if (code === "series.source_unavailable") onChange({ ...entry, canRetry: false });
    }
  }

  return (
    <>
      <div className="mq-series-entry-note is-warning">
        <span>Mark couldn&apos;t write this entry, so he skips it.</span>
        {entry.canRetry ? (
          <button type="button" className="mq-secondary-button mq-button-small" aria-disabled={isBusy} onClick={() => void retry()}>
            <RefreshCw size={14} aria-hidden="true" /> {isBusy ? "Trying again…" : "Try again"}
          </button>
        ) : null}
      </div>
      {problem ? <p className="mq-in-place-error" role="alert">{problem}</p> : null}
    </>
  );
}

/** What Mark has for the post: the two texts, or why there are none. */
function EntryText({ entry }: { entry: MemoryEntry }) {
  switch (entry.status) {
    case "WRITING":
      return <p className="mq-series-entry-note">Mark is writing this entry.</p>;
    case "DELETED":
      return <p className="mq-series-entry-note">Entry deleted. Mark doesn&apos;t read this post.</p>;
    default:
      return (
        <>
          <p className="mq-series-said"><span className="mq-sr-only">What it said: </span>{entry.whatItSaid}</p>
          {entry.howItWasTold ? (
            <p className="mq-series-told"><span className="mq-sr-only">How it was told: </span>{entry.howItWasTold}</p>
          ) : null}
        </>
      );
  }
}

/** One published post and what Mark remembers of it. */
export default function SeriesEntry({
  seriesId,
  entry,
  actions,
  onChange,
}: {
  seriesId: string;
  entry: MemoryEntry;
  actions: ActionMenuItem[];
  /** The entry as it is now, or `null` when it has to be read again with the rest. */
  onChange: (entry: MemoryEntry | null) => void;
}) {
  const ref = useRef<HTMLLIElement>(null);
  useWritingEntry(seriesId, entry, onChange);
  const { artifact, status } = entry;

  return (
    <SeriesPassage
      passageRef={ref}
      className={`is-published${status === "WRITTEN" ? " is-written" : ""}`}
      title={entryTitle(entry)}
      artifactId={artifact && !artifact.deleted ? artifact.id : undefined}
      facts={<EntryFacts entry={entry} />}
      actions={actions}
    >
      {status === "FAILED" ? (
        <FailedEntry
          seriesId={seriesId}
          entry={entry}
          onChange={onChange}
          onRetried={(writing) => {
            // The button goes away, so keep focus on the entry.
            ref.current?.focus({ preventScroll: true });
            onChange(writing);
          }}
        />
      ) : <EntryText entry={entry} />}
    </SeriesPassage>
  );
}
