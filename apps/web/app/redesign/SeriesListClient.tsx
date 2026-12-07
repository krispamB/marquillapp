"use client";

import Link from "next/link";
import { AlertTriangle, BookOpen, ChevronRight, Plus, RefreshCw } from "lucide-react";
import type { ConnectedAccount, SubscriptionTier, UserProfile } from "../lib/types";
import LibrarySwitch from "./LibrarySwitch";
import RedesignShell from "./Shell";
import { fetchSeriesList } from "./seriesRequests";
import type { SeriesSummary } from "./seriesTypes";
import useAuthedLoad from "./useAuthedLoad";

const formatDate = (iso: string) =>
  new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));

function NewSeriesLink() {
  return <Link href="/series/new" className="mq-primary-button"><Plus size={15} /> New Series</Link>;
}

function SeriesRow({ series }: { series: SeriesSummary }) {
  const { failedCount, lastPublishedAt, postCount } = series;
  return (
    <li>
      <Link href={`/series/${encodeURIComponent(series.id)}`} className="mq-list-row mq-series-row">
        <span className="mq-row-copy">
          <strong>{series.name}</strong>
          <small>
            <span>{postCount === 0 ? "No posts yet" : `${postCount} ${postCount === 1 ? "post" : "posts"}`}</span>
            {lastPublishedAt ? <span>Last published <time dateTime={lastPublishedAt}>{formatDate(lastPublishedAt)}</time></span> : null}
            {failedCount ? (
              <span className="mq-series-failed">
                <AlertTriangle size={12} aria-hidden="true" />
                {failedCount === 1 ? "1 entry couldn't be written" : `${failedCount} entries couldn't be written`}
              </span>
            ) : null}
          </small>
        </span>
        <ChevronRight size={15} className="mq-row-arrow" aria-hidden="true" />
      </Link>
    </li>
  );
}

/** Every Series the user has, loaded when it mounts. */
export function SeriesList() {
  const { data: series, error, retry } = useAuthedLoad(fetchSeriesList);

  if (error) {
    return (
      <div className="mq-alert mq-alert-error mq-series-load-error" role="alert">
        <span>We couldn&apos;t load your Series. Check your connection and try again.</span>
        <button type="button" className="mq-secondary-button mq-button-small" onClick={retry}>
          <RefreshCw size={14} aria-hidden="true" /> Try again
        </button>
      </div>
    );
  }
  if (!series) {
    return (
      <div className="mq-card mq-series-skeleton" role="status">
        <span className="mq-sr-only">Loading your Series…</span>
        <span className="mq-skeleton-line is-wide" />
        <span className="mq-skeleton-line" />
        <span className="mq-skeleton-line is-wide" />
      </div>
    );
  }
  if (!series.length) {
    return (
      <div className="mq-card mq-series-empty">
        <BookOpen size={24} aria-hidden="true" />
        <h2>No Series yet</h2>
        <p>Use a Series for posts that tell one continuing story, such as a post about each weekly release. Mark reads what you&apos;ve already published in it before he writes the next one.</p>
        <NewSeriesLink />
      </div>
    );
  }
  return (
    <>
      <div className="mq-series-toolbar"><NewSeriesLink /></div>
      <ul className="mq-card mq-list-card mq-series-list">
        {series.map((item) => <SeriesRow key={item.id} series={item} />)}
      </ul>
    </>
  );
}

export default function SeriesListClient({
  user,
  connectedAccounts,
  primaryAccountId,
  subscription,
}: {
  user: UserProfile;
  connectedAccounts: ConnectedAccount[];
  primaryAccountId?: string;
  subscription?: SubscriptionTier | null;
}) {
  return (
    <RedesignShell
      user={user}
      accounts={connectedAccounts}
      selectedAccountId={primaryAccountId}
      subscription={subscription}
      active="series"
      title="Series"
      topbar={{ credits: {} }}
      showAccountSelector={false}
    >
      <LibrarySwitch active="series" />
      <h1 className="mq-h1-dup">Series</h1>
      <SeriesList />
    </RedesignShell>
  );
}
