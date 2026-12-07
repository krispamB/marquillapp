"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PenLine, Plus, RefreshCw, Trash2 } from "lucide-react";
import MarquillMark from "../../components/brand/MarquillMark";
import MarquillSelect from "../../components/ui/MarquillSelect";
import type { ConnectedAccount, SubscriptionTier, UserProfile } from "../lib/types";
import ActionMenu from "./ActionMenu";
import ArtifactComposer from "./ArtifactComposer";
import ConfirmDialog from "./ConfirmDialog";
import { InPlaceForm, PageTextField } from "./InPlaceEdit";
import PostArtifactPicker from "./PostArtifactPicker";
import { entryElementId, entryTitle } from "./SeriesEntry";
import SeriesTimeline, { RECENT_POSTS } from "./SeriesTimeline";
import SeriesUpcoming from "./SeriesUpcoming";
import RedesignShell from "./Shell";
import StorageQuotaBanner from "./StorageQuotaBanner";
import { artifactDisplayTitle } from "./artifactPresentation";
import { deleteSeries, fetchEntries, fetchSeries, fetchSeriesList, fetchUpcoming, isNotFound, updateSeries } from "./seriesRequests";
import { BRIEF_HINT, SERIES_LIMITS, studioHref, type MemoryEntry, type SeriesDetail, type SeriesSummary } from "./seriesTypes";
import { canUseResearch } from "./tier-access";
import useArtifactComposer from "./useArtifactComposer";
import useArtifactSeries from "./useArtifactSeries";
import useAuthedLoad from "./useAuthedLoad";

const NEW_SERIES = "new";
/** The API's page size. */
const ENTRIES_PER_PAGE = 20;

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

/** The Studio's prompt card, always writing into this Series. */
function SeriesComposer({ seriesId, researchAvailable }: { seriesId: string; researchAvailable: boolean }) {
  const composer = useArtifactComposer({ researchAvailable, seriesId });
  return (
    <>
      {composer.isDocumentBlocked && composer.storageSummary ? (
        <StorageQuotaBanner
          level="full"
          usedBytes={composer.storageSummary.usedBytes}
          limitBytes={composer.storageSummary.limitBytes}
        />
      ) : null}
      <ArtifactComposer composer={composer} placeholder="What happens next?" />
    </>
  );
}

/** Part of the page that didn't load, and the way to load it again. */
function LoadError({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="mq-alert mq-alert-error mq-series-load-error" role="alert">
      <span>{text}</span>
      <button type="button" className="mq-secondary-button mq-button-small" onClick={onRetry}>
        <RefreshCw size={14} aria-hidden="true" /> Try again
      </button>
    </div>
  );
}

/** The story itself: what is published, what is scheduled or still a draft, then the composer. */
function SeriesPosts({
  series,
  counts,
  researchAvailable,
  onCountsChange,
}: {
  series: SeriesDetail;
  /** This Series in the list, once loaded. */
  counts?: SeriesSummary;
  researchAvailable: boolean;
  /** Called when what the Series holds has changed, so its counts have to be read again. */
  onCountsChange: () => void;
}) {
  const { id, name } = series;
  const [shown, setShown] = useState(RECENT_POSTS);
  const [upcomingPages, setUpcomingPages] = useState(1);
  const [isAdding, setIsAdding] = useState(false);
  const lineRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const hasOpened = useRef(false);
  /** Takes focus to its new place once the timeline has changed. */
  const moveFocus = useRef<(() => void) | null>(null);
  const entryPages = Math.ceil(shown / ENTRIES_PER_PAGE);
  const loadEntries = useCallback((signal: AbortSignal) => fetchEntries(id, entryPages, signal), [entryPages, id]);
  const loadUpcoming = useCallback((signal: AbortSignal) => fetchUpcoming(id, upcomingPages, signal), [id, upcomingPages]);
  const { data: published, setData: setPublished, error: publishedError, retry: reloadPublished } = useAuthedLoad(loadEntries);
  const { data: upcoming, setData: setUpcoming, error: upcomingError, retry: reloadUpcoming } = useAuthedLoad(loadUpcoming);
  const membership = useArtifactSeries({
    openSeriesId: id,
    onChange: (artifactId, joined) => {
      if (joined?.id !== id) {
        // It left, so it goes at once. Reading the rest again takes a moment.
        setPublished((current) => current && { ...current, items: current.items.filter(({ artifact }) => artifact?.id !== artifactId) });
        setUpcoming((current) => current && { ...current, items: current.items.filter((artifact) => artifact.id !== artifactId) });
      }
      reloadPublished();
      reloadUpcoming();
      onCountsChange();
    },
  });
  const closePicker = useCallback(() => setIsAdding(false), []);

  function handleEntryChange(entryId: string, entry: MemoryEntry | null) {
    if (entry) {
      setPublished((current) => current && {
        ...current,
        items: current.items.map((item) => (item.id === entryId ? entry : item)),
      });
    } else reloadPublished();
    onCountsChange();
  }

  function handleEntryRemoved(entryId: string) {
    const items = published?.items ?? [];
    const index = items.findIndex((item) => item.id === entryId);
    // Focus goes to the next post down, or else the one above.
    const neighbour = items[index - 1] ?? items[index + 1];
    setPublished((current) => current && { ...current, items: current.items.filter((item) => item.id !== entryId) });
    moveFocus.current = () => {
      const passage = neighbour && document.getElementById(entryElementId(neighbour.id));
      (passage ?? lineRef.current)?.focus({ preventScroll: true });
    };
    reloadPublished();
    onCountsChange();
  }
  useLayoutEffect(() => {
    moveFocus.current?.();
    moveFocus.current = null;
  }, [published]);

  // The page opens at the end, where the next post goes, once it has its length.
  const isPublishedSettled = Boolean(published || publishedError);
  const isSettled = isPublishedSettled && Boolean(upcoming || upcomingError);
  useEffect(() => {
    if (!isSettled || hasOpened.current) return;
    hasOpened.current = true;
    endRef.current?.scrollIntoView?.({ block: "end", behavior: "instant" });
  }, [isSettled]);

  return (
    <>
      {membership.ui}
      <div ref={lineRef} tabIndex={-1} className="mq-series-line">
        {publishedError ? <LoadError text="We couldn't load what's published." onRetry={reloadPublished} /> : null}
        {published?.items.length ? (
          <SeriesTimeline
            {...published}
            seriesId={id}
            counts={counts}
            shown={shown}
            canUnfold={!publishedError}
            onShow={setShown}
            onChange={handleEntryChange}
            onRemove={handleEntryRemoved}
            actionsFor={(entry) => (entry.artifact && !entry.artifact.deleted
              ? membership.actions({
                id: entry.artifact.id,
                title: entryTitle(entry),
                series: { id, name, hasEntry: entry.status !== "DELETED" },
              })
              : [])}
          />
        ) : published ? (
          <p className="mq-series-none">
            Nothing in this Series is published yet.
            {upcoming?.items.length ? null : " Write the first post below, or add an artifact you already have."}
          </p>
        ) : publishedError ? null : <p className="mq-series-none" role="status">Loading the posts in this Series…</p>}

        {upcomingError ? (
          <LoadError text="We couldn't load what's scheduled and drafted." onRetry={reloadUpcoming} />
        ) : upcoming?.items.length ? (
          <SeriesUpcoming
            {...upcoming}
            onMore={() => setUpcomingPages((current) => current + 1)}
            actionsFor={(artifact) => membership.actions({
              id: artifact.id,
              title: artifactDisplayTitle(artifact),
              // As far as the page knows. Taking it out checks first.
              series: { id, name, hasEntry: false },
            })}
          />
        ) : !upcoming && isPublishedSettled ? (
          <p className="mq-series-none" role="status">Loading what&apos;s scheduled and drafted…</p>
        ) : null}
      </div>

      <section className="mq-series-next" aria-label="Write the next one">
        <span className="mq-series-next-mark"><MarquillMark size={20} theme="auto" title="" /></span>
        <SeriesComposer seriesId={id} researchAvailable={researchAvailable} />
        <button type="button" className="mq-quiet-button" onClick={() => setIsAdding(true)}>Add an existing artifact</button>
      </section>
      <div ref={endRef} className="mq-series-end" />

      {isAdding ? (
        <PostArtifactPicker
          isOpen
          purpose="series"
          seriesId={id}
          onClose={closePicker}
          onSelect={(artifact) => {
            closePicker();
            void membership.change({ id: artifact.id, title: artifactDisplayTitle(artifact), series: artifact.series }, id);
          }}
        />
      ) : null}
    </>
  );
}

/** One Series, read top to bottom. Render it with `key={seriesId}`, so switching Series starts afresh. */
export function SeriesStory({
  seriesId,
  researchAvailable = false,
}: {
  seriesId: string;
  researchAvailable?: boolean;
}) {
  const load = useCallback((signal: AbortSignal) => fetchSeries(seriesId, signal), [seriesId]);
  const { data: series, setData: setSeries, error, retry } = useAuthedLoad(load);
  // If these fail to load, the switcher still offers New Series.
  const { data: all, retry: reloadAll } = useAuthedLoad(fetchSeriesList);

  if (isNotFound(error)) {
    return (
      <div className="mq-card mq-series-empty">
        <h1>This Series isn&apos;t here</h1>
        <p>It may have been deleted.</p>
        <Link href="/series" className="mq-secondary-button">See your Series</Link>
      </div>
    );
  }
  // Once it's on screen, failing to read its counts again isn't worth losing the page.
  if (error && !series) {
    return <LoadError text="We couldn't load this Series. Check your connection and try again." onRetry={retry} />;
  }
  return (
    <div className="mq-series-page">
      {series ? (
        <>
          <SeriesOpening series={series} all={all} onChange={setSeries} />
          <SeriesPosts
            series={series}
            counts={all?.find(({ id }) => id === seriesId)}
            researchAvailable={researchAvailable}
            onCountsChange={() => {
              retry();
              reloadAll();
            }}
          />
        </>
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
      newArtifactHref={studioHref(seriesId)}
    >
      <SeriesStory
        key={seriesId}
        seriesId={seriesId}
        researchAvailable={canUseResearch(subscription ?? user.tier)}
      />
    </RedesignShell>
  );
}
