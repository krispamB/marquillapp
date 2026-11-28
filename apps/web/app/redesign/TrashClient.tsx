"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@clerk/nextjs";
import { RefreshCw, RotateCcw } from "lucide-react";
import RedesignShell from "./Shell";
import { formatBytes } from "./formatBytes";
import { fetchTrashArtifacts, restoreTrashArtifact } from "./storageRequests";
import type { TrashArtifactRow } from "./storageTypes";
import { artifactTypeLabels } from "./ArtifactResponse";
import type { ConnectedAccount, PaymentUsageResponse, SubscriptionTier, UserProfile } from "../lib/types";

const DAY_MS = 86_400_000;
/** Items this close to their purge date are called out. */
const URGENT_DAYS = 7;

function formatDate(iso: string) {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(iso));
}

function formatDateTime(iso: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}

export function daysUntil(iso: string, now = Date.now()) {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / DAY_MS));
}

function purgeLabel(days: number) {
  if (days <= 0) return "Deleted forever today";
  if (days === 1) return "Deleted forever tomorrow";
  return `Deleted forever in ${days} days`;
}

type Notice = { tone: "success" | "error"; text: string; href?: string };

export default function TrashClient({
  user,
  connectedAccounts,
  primaryAccountId,
  subscription,
  initialUsage,
}: {
  user: UserProfile;
  connectedAccounts: ConnectedAccount[];
  primaryAccountId?: string;
  subscription?: SubscriptionTier | null;
  initialUsage?: PaymentUsageResponse["data"] | null;
}) {
  const [selectedAccountId, setSelectedAccountId] = useState(primaryAccountId ?? connectedAccounts[0]?.id);
  const [items, setItems] = useState<TrashArtifactRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // Days left are counted from when the list was loaded, so they stay stable between renders.
  const [now, setNow] = useState(() => Date.now());

  const loadTrash = useCallback(async () => {
    setIsLoading(true);
    setLoadFailed(false);
    try {
      const rows = await fetchTrashArtifacts();
      // Soonest to be deleted first, so nothing expires unnoticed.
      setItems([...rows].sort((a, b) => new Date(a.purgeAt).getTime() - new Date(b.purgeAt).getTime()));
      setNow(Date.now());
    } catch {
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Wait for Clerk, so the first request carries a fresh session token. On a
  // direct load the session cookie may already have expired.
  const { isLoaded: authLoaded } = useAuth();
  useEffect(() => {
    if (!authLoaded) return;
    const timer = window.setTimeout(() => void loadTrash(), 0);
    return () => window.clearTimeout(timer);
  }, [authLoaded, loadTrash]);

  async function restore(item: TrashArtifactRow) {
    const name = item.title?.trim() || artifactTypeLabels[item.type];
    setRestoringId(item.id);
    setNotice(null);
    try {
      await restoreTrashArtifact(item.id);
      setItems((current) => current.filter((row) => row.id !== item.id));
      setNotice({ tone: "success", text: `Restored “${name}”.`, href: `/artifacts/${encodeURIComponent(item.id)}` });
    } catch (reason) {
      const message = reason instanceof Error && reason.message ? reason.message : "";
      setNotice({
        tone: "error",
        text: /not found|404/i.test(message)
          ? `“${name}” was already removed and can't be restored.`
          : `“${name}” couldn't be restored. Try again.`,
      });
      void loadTrash();
    } finally {
      setRestoringId(null);
    }
  }

  const totalBytes = items.reduce((sum, item) => sum + item.bytes, 0);

  return (
    <RedesignShell
      user={user}
      accounts={connectedAccounts}
      selectedAccountId={selectedAccountId}
      onSelectAccount={setSelectedAccountId}
      subscription={subscription}
      initialUsage={initialUsage}
      active="settings"
      title="Trash"
      topbar={{ back: { href: "/settings/storage", label: "Back to storage" } }}
    >
      <div className="mq-storage-page">
        <div className="mq-page-heading mq-page-heading-compact">
          <div>
            <span className="mq-eyebrow">Storage</span>
            <h1 className="mq-h1-dup">Trash</h1>
            <p>Deleted artifacts stay here for 30 days, then they&apos;re deleted forever. Until then, their files count toward your storage. <Link href="/settings/storage">See storage</Link></p>
          </div>
        </div>

        <div className="mq-storage-live" aria-live="polite">
          {notice ? (
            <div className={`mq-alert ${notice.tone === "success" ? "mq-alert-success" : "mq-alert-error"} mq-storage-notice`}>
              <span>{notice.text}</span>
              {notice.href ? <Link href={notice.href}>Open it</Link> : null}
            </div>
          ) : null}
        </div>

        {loadFailed ? (
          <div className="mq-alert mq-alert-error mq-storage-error" role="alert">
            <span>We couldn&apos;t load Trash. Check your connection and try again.</span>
            <button type="button" className="mq-secondary-button mq-button-small" onClick={() => void loadTrash()}>
              <RefreshCw size={14} aria-hidden="true" /> Try again
            </button>
          </div>
        ) : null}

        <section className="mq-card mq-storage-card" aria-labelledby="trash-title" aria-busy={isLoading}>
          <div className="mq-card-heading">
            <h2 id="trash-title" className="mq-title">In Trash</h2>
            {!isLoading && !loadFailed && items.length ? (
              <span className="mq-storage-count">
                {items.length} {items.length === 1 ? "item" : "items"}
                {totalBytes > 0 ? ` · ${formatBytes(totalBytes)}` : ""}
              </span>
            ) : null}
          </div>

          {isLoading && !items.length ? (
            <div className="mq-storage-card-body" role="status">
              <span className="mq-sr-only">Loading Trash…</span>
              <span className="mq-skeleton-line is-wide" />
              <span className="mq-skeleton-line" />
              <span className="mq-skeleton-line is-wide" />
            </div>
          ) : null}

          {!isLoading && !loadFailed && !items.length ? (
            <p className="mq-empty">Trash is empty. Artifacts you delete will wait here for 30 days.</p>
          ) : null}

          {items.length ? (
            <ul className="mq-storage-list">
              {items.map((item) => {
                const name = item.title?.trim() || artifactTypeLabels[item.type];
                const days = daysUntil(item.purgeAt, now);
                const urgent = days <= URGENT_DAYS;
                return (
                  <li key={item.id} className={`mq-storage-row${urgent ? " is-urgent" : ""}`}>
                    <span className="mq-storage-row-copy">
                      <span className="mq-storage-row-title">{name}</span>
                      <small>
                        {urgent ? <span className="mq-sr-only">Expiring soon: </span> : null}
                        <time
                          dateTime={item.purgeAt}
                          title={`Deleted forever ${formatDateTime(item.purgeAt)}`}
                          className={`mq-nowrap${urgent ? " mq-storage-urgent" : ""}`}
                        >
                          {purgeLabel(days)}
                        </time>
                        {" · "}
                        <span className="mq-nowrap">{item.bytes > 0 ? `uses ${formatBytes(item.bytes)}` : "no stored files"}</span>
                        {" · "}
                        <span className="mq-nowrap">deleted {formatDate(item.deletedAt)}</span>
                      </small>
                    </span>
                    <button
                      type="button"
                      className="mq-secondary-button mq-button-small mq-storage-row-action"
                      disabled={restoringId !== null}
                      onClick={() => void restore(item)}
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      {restoringId === item.id ? "Restoring…" : "Restore"}
                      <span className="mq-sr-only"> {name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>
      </div>
    </RedesignShell>
  );
}
