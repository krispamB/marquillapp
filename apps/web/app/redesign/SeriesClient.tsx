"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PenLine, Plus, RefreshCw, Trash2 } from "lucide-react";
import MarquillSelect from "../../components/ui/MarquillSelect";
import type { ConnectedAccount, SubscriptionTier, UserProfile } from "../lib/types";
import ActionMenu from "./ActionMenu";
import ConfirmDialog from "./ConfirmDialog";
import { InPlaceForm, PageTextField } from "./InPlaceEdit";
import RedesignShell from "./Shell";
import { ApiRequestError } from "./api";
import { deleteSeries, fetchSeries, fetchSeriesList, updateSeries } from "./seriesRequests";
import { BRIEF_HINT, SERIES_LIMITS, type SeriesDetail, type SeriesSummary } from "./seriesTypes";
import useAuthedLoad from "./useAuthedLoad";

const NEW_SERIES = "new";

const isNotFound = (reason: unknown) => reason instanceof ApiRequestError && reason.status === 404;

/** What deleting the Series takes with it. */
function deleteConsequence({ brief, entryCount }: SeriesDetail) {
  const entries = entryCount ? `${entryCount} memory ${entryCount === 1 ? "entry" : "entries"}` : "";
  const lost = [brief ? "the brief" : "", entries].filter(Boolean).join(" and ") || "the Series";
  return `This deletes ${lost}. Your posts and artifacts stay.`;
}

/** The title, which switches between Series, the page's menu, and the brief. */
function SeriesOpening({
  series,
  all,
  onChange,
}: {
  series: SeriesDetail;
  /** Every Series, once loaded, for the switcher. */
  all: SeriesSummary[] | null;
  onChange: (series: SeriesDetail) => void;
}) {
  const router = useRouter();
  const rootRef = useRef<HTMLElement>(null);
  const [name, setName] = useState<string | null>(null);
  const [brief, setBrief] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  /** Puts focus back on what was edited, once it has replaced the form. */
  function returnFocusTo(selector: string) {
    requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true }));
  }
  function closeName() {
    setName(null);
    returnFocusTo("h1 button");
  }
  function closeBrief() {
    setBrief(null);
    returnFocusTo(".mq-series-brief");
  }

  async function confirmDelete() {
    try {
      await deleteSeries(series.id);
    } catch (reason) {
      // Already deleted, in another tab for example.
      if (!isNotFound(reason)) throw reason;
    }
    router.replace("/series");
  }

  const listed = all?.some((item) => item.id === series.id) ? all : [series, ...(all ?? [])];
  const options = [
    // Its name comes from the Series itself, so a rename shows at once.
    ...listed.map(({ id, name: label }) => ({ value: id, label: id === series.id ? series.name : label })),
    { value: NEW_SERIES, label: "New Series", icon: <Plus size={14} /> },
  ];

  return (
    <header ref={rootRef} className="mq-series-opening">
      {name === null ? (
        <div className="mq-series-title-row">
          <h1>
            <MarquillSelect
              className="mq-series-title"
              value={series.id}
              options={options}
              ariaLabel="Series"
              dropdownHeader="Your Series"
              onChange={(value) => router.push(`/series/${encodeURIComponent(value)}`)}
            />
          </h1>
          <ActionMenu
            label="Series actions"
            items={[
              { label: "Rename", icon: <PenLine size={14} />, onSelect: () => setName(series.name) },
              { label: "Delete Series", icon: <Trash2 size={14} />, isDanger: true, onSelect: () => setIsDeleting(true) },
            ]}
          />
        </div>
      ) : (
        <InPlaceForm
          canSave={Boolean(name.trim())}
          onCancel={closeName}
          onSave={async () => {
            onChange(await updateSeries(series.id, { name }));
            closeName();
          }}
        >
          <PageTextField
            label="Name"
            value={name}
            onChange={setName}
            maxLength={SERIES_LIMITS.name}
            className="mq-series-title-field"
            autoFocus
            singleLine
          />
        </InPlaceForm>
      )}

      {brief === null ? (
        <button
          type="button"
          className={`mq-page-text-button mq-series-brief${series.brief ? "" : " is-blank"}`}
          title="Click to edit"
          onClick={() => setBrief(series.brief ?? "")}
        >
          {series.brief ? <span className="mq-sr-only">Edit the brief: </span> : null}
          {series.brief ?? "Add a brief: who this Series is for and what it covers."}
        </button>
      ) : (
        <InPlaceForm
          hint={BRIEF_HINT}
          onCancel={closeBrief}
          onSave={async () => {
            onChange(await updateSeries(series.id, { brief }));
            closeBrief();
          }}
        >
          <PageTextField label="Brief" value={brief} onChange={setBrief} maxLength={SERIES_LIMITS.brief} autoFocus />
        </InPlaceForm>
      )}

      {isDeleting ? (
        <ConfirmDialog
          title={`Delete “${series.name}”?`}
          body={deleteConsequence(series)}
          keepLabel="Keep Series"
          confirmLabel="Delete Series"
          busyLabel="Deleting…"
          onConfirm={confirmDelete}
          onClose={() => setIsDeleting(false)}
        />
      ) : null}
    </header>
  );
}

/** One Series, read top to bottom. Render it with `key={seriesId}`, so switching Series starts afresh. */
export function SeriesStory({ seriesId }: { seriesId: string }) {
  const load = useCallback((signal: AbortSignal) => fetchSeries(seriesId, signal), [seriesId]);
  const { data: series, setData: setSeries, error, retry } = useAuthedLoad(load);
  // If these fail to load, the switcher still offers New Series.
  const { data: all } = useAuthedLoad(fetchSeriesList);

  if (isNotFound(error)) {
    return (
      <div className="mq-card mq-series-empty">
        <h1>This Series isn&apos;t here</h1>
        <p>It may have been deleted.</p>
        <Link href="/series" className="mq-secondary-button">See your Series</Link>
      </div>
    );
  }
  if (error) {
    return (
      <div className="mq-alert mq-alert-error mq-series-load-error" role="alert">
        <span>We couldn&apos;t load this Series. Check your connection and try again.</span>
        <button type="button" className="mq-secondary-button mq-button-small" onClick={retry}>
          <RefreshCw size={14} aria-hidden="true" /> Try again
        </button>
      </div>
    );
  }
  return (
    <div className="mq-series-page">
      {series ? (
        <SeriesOpening series={series} all={all} onChange={setSeries} />
      ) : (
        <div className="mq-series-skeleton" role="status">
          <span className="mq-sr-only">Loading this Series…</span>
          <span className="mq-skeleton-line" />
          <span className="mq-skeleton-line is-wide" />
        </div>
      )}
    </div>
  );
}

export default function SeriesClient({
  user,
  connectedAccounts,
  primaryAccountId,
  subscription,
  seriesId,
}: {
  user: UserProfile;
  connectedAccounts: ConnectedAccount[];
  primaryAccountId?: string;
  subscription?: SubscriptionTier | null;
  seriesId: string;
}) {
  return (
    <RedesignShell
      user={user}
      accounts={connectedAccounts}
      selectedAccountId={primaryAccountId}
      subscription={subscription}
      active="series"
      title="Series"
      topbar={{ back: { href: "/series", label: "All Series" }, credits: {} }}
      showAccountSelector={false}
    >
      <SeriesStory key={seriesId} seriesId={seriesId} />
    </RedesignShell>
  );
}
