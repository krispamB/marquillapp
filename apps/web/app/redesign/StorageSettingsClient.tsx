"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@clerk/nextjs";
import { ArrowUpRight, History, RefreshCw, Trash2 } from "lucide-react";
import RedesignShell from "./Shell";
import StorageMeter from "./StorageMeter";
import StorageQuotaBanner from "./StorageQuotaBanner";
import { formatBytes } from "./formatBytes";
import { fetchStorageSummary, fetchTrashArtifacts } from "./storageRequests";
import { isUnlimitedStorage, storageBannerLevel } from "./storageThresholds";
import type { StorageSummary, TrashArtifactRow } from "./storageTypes";
import { artifactTypeLabels } from "./ArtifactResponse";
import type { ConnectedAccount, PaymentUsageResponse, SubscriptionTier, UserProfile } from "../lib/types";

const LOAD_ERROR = "We couldn't load your storage.";
const DAY_MS = 86_400_000;
/** Matches the Trash page: purges this close are called out. */
const URGENT_DAYS = 7;

function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

export default function StorageSettingsClient({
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
  const [storage, setStorage] = useState<StorageSummary | null>(null);
  const [trash, setTrash] = useState<TrashArtifactRow[] | null>(null);
  const [trashFailed, setTrashFailed] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(false);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [refreshNote, setRefreshNote] = useState("");

  const loadStorage = useCallback(async () => {
    setIsLoading(true);
    setError(false);
    try {
      const [summary, trashRows] = await Promise.all([
        fetchStorageSummary(),
        fetchTrashArtifacts().catch(() => null),
      ]);
      setTrashFailed(trashRows === null);
      setStorage(summary);
      setTrash(trashRows);
      setLoadedAt(Date.now());
      return true;
    } catch {
      setError(true);
      return false;
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Wait for Clerk, so the first request carries a fresh session token. On a
  // direct load the session cookie may already have expired.
  const { isLoaded: authLoaded } = useAuth();
  useEffect(() => {
    if (!authLoaded) return;
    const timer = window.setTimeout(() => void loadStorage(), 0);
    return () => window.clearTimeout(timer);
  }, [authLoaded, loadStorage]);

  const level = storage ? storageBannerLevel(storage.usedBytes, storage.limitBytes, storage.overQuota) : "none";
  const unlimited = storage ? isUnlimitedStorage(storage.limitBytes) : false;
  const deletableVersions = storage?.artifacts.reduce((sum, artifact) => sum + artifact.deletableVersionCount, 0) ?? 0;
  const artifactsWithOldVersions = storage?.artifacts.filter((artifact) => artifact.deletableVersionCount > 0).length ?? 0;
  const largest = storage?.artifacts[0]?.bytes ?? 0;
  // Days until the first Trash item is deleted forever, counted when the page loaded.
  const nextPurgeDays = trash?.length && loadedAt !== null
    ? Math.max(0, Math.ceil((Math.min(...trash.map((item) => new Date(item.purgeAt).getTime())) - loadedAt) / DAY_MS))
    : null;
  const trashEmpty = !trashFailed && (trash?.length ?? 0) === 0 && (storage?.trashBytes ?? 0) === 0;
  // One filled action when space is short: free it first, upgrade if nothing can be freed.
  const primaryAction = level === "none" ? null : deletableVersions > 0 ? "versions" : level === "full" ? "plans" : null;

  return (
    <RedesignShell
      user={user}
      accounts={connectedAccounts}
      selectedAccountId={selectedAccountId}
      onSelectAccount={setSelectedAccountId}
      subscription={subscription}
      initialUsage={initialUsage}
      active="settings"
      title="Storage"
      topbar={{ back: { href: "/settings", label: "Back to settings" } }}
    >
      <div className="mq-storage-page">
        <div className="mq-page-heading mq-page-heading-compact">
          <div>
            <span className="mq-eyebrow">Settings</span>
            <h1 className="mq-h1-dup">Storage</h1>
            <p>See what uses your storage and free up space.</p>
          </div>
        </div>

        {storage && level !== "none" ? (
          <StorageQuotaBanner
            level={level}
            usedBytes={storage.usedBytes}
            limitBytes={storage.limitBytes}
            context="storage-page"
            trashBytes={storage.trashBytes}
          />
        ) : null}

        {error ? (
          <div className="mq-alert mq-alert-error mq-storage-error" role="alert">
            <span>{LOAD_ERROR} Check your connection and try again.</span>
            <button type="button" className="mq-secondary-button mq-button-small" onClick={() => void loadStorage()}>
              <RefreshCw size={14} aria-hidden="true" /> Try again
            </button>
          </div>
        ) : null}

        {isLoading && !storage ? <StorageSkeleton /> : null}

        {storage ? (
          <>
            <section className="mq-card mq-storage-card" aria-labelledby="storage-usage-title">
              <div className="mq-card-heading">
                <h2 id="storage-usage-title" className="mq-title">Usage</h2>
                <button
                  type="button"
                  className="mq-ghost-button mq-storage-refresh"
                  onClick={() => {
                    setRefreshNote("");
                    void loadStorage().then((ok) => { if (ok) setRefreshNote("Storage usage updated."); });
                  }}
                  disabled={isLoading}
                >
                  <RefreshCw size={14} aria-hidden="true" className={isLoading ? "is-spinning" : undefined} />
                  <span>{isLoading ? "Refreshing…" : "Refresh"}</span>
                </button>
              </div>
              <span className="mq-sr-only" role="status">{refreshNote}</span>
              <div className="mq-storage-card-body">
                <StorageMeter
                  usedBytes={storage.usedBytes}
                  limitBytes={storage.limitBytes}
                  trashBytes={storage.trashBytes}
                  overQuota={storage.overQuota}
                />
              </div>

              <ul className="mq-storage-manage">
                <li className="mq-storage-manage-row">
                  <span className="mq-storage-manage-icon" aria-hidden="true"><History size={16} /></span>
                  <span className="mq-storage-manage-copy">
                    <strong>Old versions</strong>
                    <small>
                      {deletableVersions > 0
                        ? `${plural(deletableVersions, "version")} across ${plural(artifactsWithOldVersions, "artifact")} can be deleted`
                        : storage.artifacts.length
                          ? "Nothing to clean up. Only current versions and versions used by posts are stored."
                          : "No artifacts yet."}
                    </small>
                  </span>
                  {deletableVersions > 0 ? (
                    <a
                      href="#largest-artifacts"
                      onClick={(event) => {
                        event.preventDefault();
                        const heading = document.getElementById("storage-artifacts-title");
                        heading?.scrollIntoView({ behavior: "smooth", block: "start" });
                        const firstAction = document.querySelector<HTMLElement>("#largest-artifacts .mq-storage-row-action");
                        (firstAction ?? heading)?.focus({ preventScroll: true });
                      }}
                      className={`${primaryAction === "versions" ? "mq-primary-button" : "mq-secondary-button"} mq-button-small`}
                    >
                      Review old versions
                    </a>
                  ) : null}
                </li>
                <li className="mq-storage-manage-row">
                  <span className="mq-storage-manage-icon" aria-hidden="true"><Trash2 size={16} /></span>
                  <span className="mq-storage-manage-copy">
                    <strong>Trash</strong>
                    <small>
                      {trash && trash.length ? (
                        <>
                          {plural(trash.length, "item")} · {formatBytes(storage.trashBytes)}
                          {nextPurgeDays !== null ? (
                            <> · <span className={nextPurgeDays <= URGENT_DAYS ? "mq-storage-urgent" : undefined}>next deleted forever {nextPurgeDays <= 0 ? "today" : nextPurgeDays === 1 ? "tomorrow" : `in ${nextPurgeDays} days`}</span></>
                          ) : null}
                          . Items count toward your storage until they&apos;re deleted forever.
                        </>
                      ) : storage.trashBytes > 0
                          ? `${formatBytes(storage.trashBytes)}. Items count toward your storage until they're deleted forever, 30 days after you delete them.`
                          : trashFailed
                            ? "Couldn't load Trash items."
                            : "Empty. Deleted artifacts stay here for 30 days."}
                    </small>
                  </span>
                  {trashEmpty ? null : (
                    <Link href="/settings/trash" className="mq-secondary-button mq-button-small">Open Trash</Link>
                  )}
                </li>
                {unlimited ? null : (
                  <li className="mq-storage-manage-row">
                    <span className="mq-storage-manage-icon" aria-hidden="true"><ArrowUpRight size={16} /></span>
                    <span className="mq-storage-manage-copy">
                      <strong>More storage</strong>
                      <small>Higher plans include more space for documents and their versions.</small>
                    </span>
                    <Link
                      href="/billing#change-plan"
                      className={`${primaryAction === "plans" ? "mq-primary-button" : "mq-secondary-button"} mq-button-small`}
                    >
                      Compare plans
                    </Link>
                  </li>
                )}
              </ul>
            </section>

            {storage.artifacts.length ? (
            <section id="largest-artifacts" className="mq-card mq-storage-card" aria-labelledby="storage-artifacts-title">
              <div className="mq-card-heading">
                <h2 id="storage-artifacts-title" className="mq-title" tabIndex={-1}>Largest artifacts</h2>
                {storage.artifacts.length ? (
                  <span className="mq-storage-count">{plural(storage.artifacts.length, "artifact")}</span>
                ) : null}
              </div>
              {storage.artifacts.length ? (
                <>
                  <ul className="mq-storage-list">
                    {storage.artifacts.map((artifact) => {
                      const name = artifact.title?.trim() || artifactTypeLabels[artifact.type];
                      const href = `/artifacts/${encodeURIComponent(artifact.id)}#versions`;
                      return (
                        <li key={artifact.id} className="mq-storage-row">
                          <span className="mq-storage-row-copy">
                            <Link href={href} className="mq-storage-row-title">{name}</Link>
                            <small>
                              <span className="mq-storage-row-size">{formatBytes(artifact.bytes)}</span>
                              {" · "}<span className="mq-nowrap">{plural(artifact.versionCount, "version")}</span>
                              {artifact.deletableVersionCount > 0 ? (
                                <>{" · "}<span className="mq-nowrap">{artifact.deletableVersionCount} can be deleted</span></>
                              ) : null}
                            </small>
                            <span className="mq-storage-row-bar" aria-hidden="true">
                              <span style={{ width: `${largest ? Math.max(2, (artifact.bytes / largest) * 100) : 0}%` }} />
                            </span>
                          </span>
                          {artifact.deletableVersionCount > 0 ? (
                            <Link
                              href={href}
                              className="mq-secondary-button mq-button-small mq-storage-row-action"
                              aria-label={`Review versions of ${name}`}
                            >
                              Review versions
                            </Link>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mq-storage-footnote">
                    Deleting a version is permanent and frees its space right away. The current version and versions used by scheduled or published posts can&apos;t be deleted.
                  </p>
                </>
              ) : null}
            </section>
            ) : null}
          </>
        ) : null}
      </div>
    </RedesignShell>
  );
}

function StorageSkeleton() {
  return (
    <div className="mq-storage-skeleton" role="status" aria-busy="true">
      <span className="mq-sr-only">Loading storage…</span>
      <div className="mq-card mq-storage-card">
        <div className="mq-storage-card-body">
          <span className="mq-skeleton-line is-wide" />
          <span className="mq-skeleton-line is-bar" />
          <span className="mq-skeleton-line" />
        </div>
      </div>
      <div className="mq-card mq-storage-card">
        <div className="mq-storage-card-body">
          <span className="mq-skeleton-line is-wide" />
          <span className="mq-skeleton-line" />
          <span className="mq-skeleton-line is-wide" />
          <span className="mq-skeleton-line" />
        </div>
      </div>
    </div>
  );
}
