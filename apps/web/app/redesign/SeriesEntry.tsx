"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ExternalLink, PenLine, RefreshCw, Trash2 } from "lucide-react";
import type { ActionMenuItem } from "./ActionMenu";
import ConfirmDialog from "./ConfirmDialog";
import { InPlaceForm, PageTextField } from "./InPlaceEdit";
import SeriesPassage from "./SeriesPassage";
import { ApiRequestError } from "./api";
import { artifactDisplayTitle, artifactTypeLabels } from "./artifactPresentation";
import { deleteEntry, isNotFound, problemText, retryEntry, updateEntry } from "./seriesRequests";
import { SERIES_LIMITS, type MemoryEntry } from "./seriesTypes";
import { formatDay } from "./types";
import useWritingEntry from "./useWritingEntry";


function LinkedInLink({ href, children }: { href?: string; children: string }) {
  if (!href) return <span>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}<span className="mq-sr-only">, open on LinkedIn</span> <ExternalLink size={11} aria-hidden="true" />
    </a>
  );
}

/** The entry's element, to move focus to it. */
export const entryElementId = (entryId: string) => `entry-${entryId}`;

/** A pasted date is a day, kept as midnight UTC. */
const entryDay = ({ pasted, publishedAt }: MemoryEntry) => formatDay(publishedAt, pasted ? "UTC" : undefined);

/** A pasted post has no title of its own: its text isn't kept, so its day tells it apart. */
export const entryTitle = (entry: MemoryEntry) =>
  entry.pasted ? `Post from elsewhere, ${entryDay(entry)}` : entry.artifact ? artifactDisplayTitle(entry.artifact) : "Published post";

/** Once its entry is deleted, a post stays on the page only while its artifact is there. */
const outlivesEntry = ({ artifact }: MemoryEntry) => artifact?.deleted === false;

type EntryField = "said" | "told";
/** An entry's two texts while the user writes them, and the one they clicked. */
export type EntryDraft = { said: string; told: string; from: EntryField };

/** When and where it was published. */
function EntryFacts({ entry }: { entry: MemoryEntry }) {
  const { artifact, pasted, publications, publishedAt } = entry;
  const day = entryDay(entry);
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
      {pasted ? <span>Pasted</span> : null}
      {!pasted && artifact?.deleted !== false ? <span className="is-mark">Artifact deleted</span> : null}
    </>
  );
}

function WriteButton({ isDisabled = false, onWrite }: { isDisabled?: boolean; onWrite: () => void }) {
  return (
    <button
      type="button"
      data-edits="said"
      className="mq-secondary-button mq-button-small"
      aria-disabled={isDisabled}
      onClick={() => { if (!isDisabled) onWrite(); }}
    >
      <PenLine size={14} aria-hidden="true" /> Write it yourself
    </button>
  );
}

function FailedEntry({
  seriesId,
  entry,
  onRetried,
  onChange,
  onWrite,
}: {
  seriesId: string;
  entry: MemoryEntry;
  onRetried: (entry: MemoryEntry) => void;
  onChange: (entry: MemoryEntry | null) => void;
  onWrite: () => void;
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
      setProblem(problemText(reason, {
        "series.source_unavailable": "The post's text is gone, so Mark has nothing to write from.",
      }));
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
        <WriteButton isDisabled={isBusy} onWrite={onWrite} />
      </div>
      {problem ? <p className="mq-in-place-error" role="alert">{problem}</p> : null}
    </>
  );
}

/** What Mark has for the post: the two texts, or why there are none. */
function EntryText({ entry, onEdit }: { entry: MemoryEntry; onEdit: (field: EntryField) => void }) {
  switch (entry.status) {
    case "WRITING":
      return (
        <div className="mq-series-entry-note">
          <span>Mark is writing this entry.</span>
          <WriteButton onWrite={() => onEdit("said")} />
        </div>
      );
    case "DELETED":
      return <p className="mq-series-entry-note">Entry deleted. Mark doesn&apos;t read this post.</p>;
    default:
      return (
        <>
          <button type="button" data-edits="said" className="mq-page-text-button" title="Click to edit" onClick={() => onEdit("said")}>
            <span className="mq-series-said-label"><span className="mq-sr-only">Edit </span>Mark&apos;s summary</span>
            {entry.whatItSaid}
          </button>
          <button type="button" data-edits="told" className="mq-page-text-button mq-series-told" title="Click to edit" onClick={() => onEdit("told")}>
            {entry.howItWasTold ? (
              <>
                <span className="mq-series-told-label"><span className="mq-sr-only">Edit </span>How it was told</span>
                <span className="mq-series-told-text">{entry.howItWasTold}</span>
              </>
            ) : "Add how it was told."}
          </button>
        </>
      );
  }
}

/** One published post and what Mark remembers of it. */
export default function SeriesEntry({
  seriesId,
  entry,
  isLabelled = false,
  draft,
  actions,
  onDraft,
  onChange,
  onRemove,
}: {
  seriesId: string;
  entry: MemoryEntry;
  /** Shows what its two texts are, for the whole time line. */
  isLabelled?: boolean;
  /** What the user is writing in place of the entry's text, if anything. */
  draft?: EntryDraft;
  /** What can be done with its artifact. */
  actions: ActionMenuItem[];
  onDraft: (draft: EntryDraft | undefined) => void;
  /** The entry as it is now, or `null` when it has to be read again with the rest. */
  onChange: (entry: MemoryEntry | null) => void;
  /** The entry is deleted, and its post leaves the page with it. */
  onRemove: () => void;
}) {
  const ref = useRef<HTMLLIElement>(null);
  const returnTo = useRef<EntryField | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  /** The entry was deleted somewhere else while the user was writing. */
  const isStale = useRef(false);
  // If Mark finishes while the user writes, their text stays, and saving it replaces his.
  useWritingEntry(seriesId, entry, onChange, Boolean(draft) || isDeleting);
  const { artifact, status } = entry;

  function edit(from: EntryField) {
    onDraft({ said: entry.whatItSaid ?? "", told: entry.howItWasTold ?? "", from });
  }
  function closeDraft(from: EntryField) {
    returnTo.current = from;
    onDraft(undefined);
  }
  // Puts focus back on what was edited, once it has replaced the form.
  useLayoutEffect(() => {
    const root = ref.current;
    if (draft || !returnTo.current || !root) return;
    const opener = root.querySelector<HTMLElement>(`[data-edits="${returnTo.current}"]`) ?? root.querySelector<HTMLElement>("[data-edits]");
    returnTo.current = null;
    (opener ?? root).focus({ preventScroll: true });
  }, [draft]);

  async function save({ said, told, from }: EntryDraft) {
    try {
      // Both, so what is saved is what the form shows, even if Mark finished meanwhile.
      onChange(await updateEntry(seriesId, entry.id, { whatItSaid: said, howItWasTold: told }));
    } catch (reason) {
      isStale.current = isNotFound(reason);
      throw new Error(problemText(reason, {
        404: "This entry was deleted somewhere else, so there's nothing to save to. Copy your text if you want to keep it.",
      }));
    }
    closeDraft(from);
  }

  async function confirmDelete() {
    let isAlreadyGone = false;
    try {
      await deleteEntry(seriesId, entry.id);
    } catch (reason) {
      isAlreadyGone = isNotFound(reason);
      if (!isAlreadyGone) throw new Error(problemText(reason));
    }
    setIsDeleting(false);
    if (!outlivesEntry(entry)) onRemove();
    else if (isAlreadyGone) onChange(null);
    else onChange({ ...entry, status: "DELETED", whatItSaid: undefined, howItWasTold: undefined, canRetry: false });
  }

  return (
    <SeriesPassage
      id={entryElementId(entry.id)}
      passageRef={ref}
      className={`is-published${status === "WRITTEN" ? " is-written" : ""}${entry.pasted ? " is-pasted" : ""}${isLabelled ? " is-labelled" : ""}`}
      title={entryTitle(entry)}
      // A pasted post has no title of its own, so its date and "Pasted" lead instead.
      isTitleHidden={Boolean(entry.pasted)}
      artifactId={artifact && !artifact.deleted ? artifact.id : undefined}
      facts={<EntryFacts entry={entry} />}
      // None while writing: they would take the entry, and the text with it.
      actions={draft ? [] : [
        ...(status === "WRITTEN" ? [{ label: "Edit entry", icon: <PenLine size={14} />, onSelect: () => edit("said") }] : []),
        ...actions,
        ...(status === "DELETED" ? [] : [{ label: "Delete entry", icon: <Trash2 size={14} />, isDanger: true, onSelect: () => setIsDeleting(true) }]),
      ]}
    >
      {draft ? (
        <InPlaceForm
          canSave={Boolean(draft.said.trim())}
          onSave={() => save(draft)}
          onCancel={() => {
            closeDraft(draft.from);
            if (isStale.current) onChange(null);
          }}
        >
          <PageTextField
            label="What it said"
            value={draft.said}
            onChange={(said) => onDraft({ ...draft, said })}
            maxLength={SERIES_LIMITS.whatItSaid}
            placeholder="The points it made and anything it promised."
            autoFocus={draft.from === "said"}
          />
          <PageTextField
            label="How it was told (optional)"
            value={draft.told}
            onChange={(told) => onDraft({ ...draft, told })}
            maxLength={SERIES_LIMITS.howItWasTold}
            placeholder="How it opened, how it was shaped and how it ended."
            autoFocus={draft.from === "told"}
          />
        </InPlaceForm>
      ) : status === "FAILED" ? (
        <FailedEntry
          seriesId={seriesId}
          entry={entry}
          onChange={onChange}
          onWrite={() => edit("said")}
          onRetried={(writing) => {
            // The button goes away, so keep focus on the entry.
            ref.current?.focus({ preventScroll: true });
            onChange(writing);
          }}
        />
      ) : <EntryText entry={entry} onEdit={edit} />}

      {isDeleting ? (
        <ConfirmDialog
          title={`Delete the memory entry for ${entry.pasted ? `the post from ${entryDay(entry)}` : `“${entryTitle(entry)}”`}?`}
          body={outlivesEntry(entry)
            ? "The post stays, and Mark won't know about it when he writes the next one."
            : "It leaves this page, and Mark won't know about it when he writes the next one. The post itself stays where you published it."}
          keepLabel="Keep entry"
          confirmLabel="Delete entry"
          busyLabel="Deleting…"
          onConfirm={confirmDelete}
          onClose={() => setIsDeleting(false)}
        />
      ) : null}
    </SeriesPassage>
  );
}
