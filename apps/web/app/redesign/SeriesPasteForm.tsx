"use client";

import { useId, useState } from "react";
import { InPlaceForm, PageTextField } from "./InPlaceEdit";
import { ApiRequestError } from "./api";
import { pasteEntry, problemText } from "./seriesRequests";
import { SERIES_LIMITS, type MemoryEntry } from "./seriesTypes";
import { formatDay } from "./types";

export type PasteDraft = { text: string; publishedOn: string; link: string };
export const BLANK_PASTE: PasteDraft = { text: "", publishedOn: "", link: "" };

/** LinkedIn launched in 2003, and the API takes nothing older. */
const EARLIEST_DAY = "2003-01-01";

/** Today where the user is, as a date field has it. */
function today() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}

function isLinkedInLink(value: string) {
  try {
    const { protocol, hostname } = new URL(value);
    return protocol === "https:" && (hostname === "linkedin.com" || hostname.endsWith(".linkedin.com"));
  } catch {
    return false;
  }
}

/** What has to change before the post can be added, if anything. */
function draftProblem({ text, publishedOn, link }: PasteDraft) {
  const over = text.trim().length - SERIES_LIMITS.pastedText;
  if (over > 0) return `The text is ${over.toLocaleString("en-US")} ${over === 1 ? "character" : "characters"} too long. Shorten it to ${SERIES_LIMITS.pastedText.toLocaleString("en-US")}.`;
  if (publishedOn > today()) return "That date is in the future. Use the day the post was published.";
  if (publishedOn < EARLIEST_DAY) return "That date is before LinkedIn existed. Check the year.";
  if (link.trim() && !isLinkedInLink(link.trim())) return "That isn't a LinkedIn link. Use one that starts with https://www.linkedin.com/, or leave it out.";
  return null;
}

/** Adds posts published outside Marquill, one after another. It stays open until the user is done. */
export default function SeriesPasteForm({
  seriesId,
  pastedCount,
  draft,
  onDraft,
  onAdd,
  onFull,
  onShow,
  onClose,
}: {
  seriesId: string;
  pastedCount: number;
  /** Kept by the page, so closing the form doesn't lose it. */
  draft: PasteDraft;
  onDraft: (update: (current: PasteDraft) => PasteDraft) => void;
  onAdd: (entry: MemoryEntry) => void;
  /** The API says the Series has no room left. */
  onFull: () => void;
  /** Takes the user to the entry in the timeline. */
  onShow: (entry: MemoryEntry) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [added, setAdded] = useState<MemoryEntry | null>(null);
  const isFull = pastedCount >= SERIES_LIMITS.pasted;
  const set = (change: Partial<PasteDraft>) => onDraft((current) => ({ ...current, ...change }));

  async function add() {
    const problem = draftProblem(draft);
    if (problem) throw new Error(problem);
    let entry: MemoryEntry;
    try {
      entry = await pasteEntry(seriesId, draft);
    } catch (reason) {
      if (reason instanceof ApiRequestError && reason.code === "series.pasted_limit_reached") onFull();
      throw new Error(problemText(reason, {
        "series.pasted_limit_reached": "The post wasn't added.",
        400: "The post wasn't added. Check the text, the date and the link, then try again.",
        404: "This Series was deleted somewhere else, so the post wasn't added. Copy your text if you want to keep it.",
        429: "You've added a lot of posts in the last hour. Wait a while, then add this one.",
      }));
    }
    onAdd(entry);
    setAdded(entry);
    // Anything typed while it was being added is the next one.
    onDraft((current) => (current === draft ? BLANK_PASTE : current));
  }

  return (
    <section className="mq-series-paste" aria-label="Paste a post from elsewhere">
      {isFull ? (
        <p className="mq-alert" role="alert">
          This Series has {SERIES_LIMITS.pasted} posts from elsewhere, the most it can keep. Delete one to add another.
        </p>
      ) : (
        <p className="mq-in-place-hint">
          Mark writes a memory entry from the text and puts it at its date. {pastedCount} of {SERIES_LIMITS.pasted} added.
        </p>
      )}
      {/* A new form for each post, which starts in the text field. */}
      <InPlaceForm
        key={added?.id}
        saveLabel="Add post"
        busyLabel="Adding…"
        cancelLabel="Done"
        isSecondary
        canSave={Boolean(draft.text.trim() && draft.publishedOn) && !isFull}
        onSave={add}
        onCancel={onClose}
      >
        <PageTextField
          label="Post text"
          value={draft.text}
          onChange={(text) => set({ text })}
          maxLength={SERIES_LIMITS.pastedText}
          canExceed
          placeholder="Paste the whole post."
          className="mq-series-paste-text"
          autoFocus
        />
        <div className="mq-series-paste-facts">
          <label htmlFor={`${id}-date`}>Published on</label>
          <input
            id={`${id}-date`}
            type="date"
            required
            min={EARLIEST_DAY}
            max={today()}
            value={draft.publishedOn}
            onChange={(event) => set({ publishedOn: event.target.value })}
          />
          <label htmlFor={`${id}-link`}>LinkedIn link (optional)</label>
          <input
            id={`${id}-link`}
            type="url"
            autoComplete="off"
            maxLength={SERIES_LIMITS.pastedLink}
            placeholder="https://www.linkedin.com/posts/…"
            value={draft.link}
            onChange={(event) => set({ link: event.target.value })}
          />
        </div>
      </InPlaceForm>
      <p className="mq-in-place-hint" role="status">
        {added ? (
          <span key={added.id}>
            Added the post from {formatDay(added.publishedAt, "UTC")}. Mark is writing its entry.{" "}
            <button type="button" className="mq-link-button" onClick={() => onShow(added)}>Show it</button>
          </span>
        ) : null}
      </p>
    </section>
  );
}
