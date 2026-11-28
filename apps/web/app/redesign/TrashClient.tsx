"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import RedesignShell from "./Shell";
import { formatBytes } from "./formatBytes";
import { fetchTrashArtifacts, restoreTrashArtifact } from "./storageRequests";
import type { TrashArtifactRow } from "./storageTypes";
import { artifactTypeLabels } from "./ArtifactResponse";
import type { ConnectedAccount, PaymentUsageResponse, SubscriptionTier, UserProfile } from "../lib/types";

function formatPurgeDate(purgeAt: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(purgeAt));
}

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
  const [error, setError] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const loadTrash = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setItems(await fetchTrashArtifacts());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Trash could not be loaded.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadTrash(), 0);
    return () => window.clearTimeout(timer);
  }, [loadTrash]);

  async function restore(artifactId: string) {
    setRestoringId(artifactId);
    setError(null);
    try {
      await restoreTrashArtifact(artifactId);
      setItems((current) => current.filter((item) => item.id !== artifactId));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "This artifact could not be restored.");
    } finally {
      setRestoringId(null);
    }
  }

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
      <div className="mq-page-heading mq-page-heading-compact">
        <div>
          <span className="mq-eyebrow">Recover or review</span>
          <h1 className="mq-h1-dup">Trash</h1>
          <p>Deleted artifacts stay here for 30 days, then their stored files are removed.</p>
        </div>
      </div>

      {error ? <div className="mq-alert mq-alert-error" role="alert">{error}</div> : null}
      {isLoading ? <div className="mq-alert">Loading trash…</div> : null}

      <section className="mq-card mq-settings-card">
        <div className="mq-card-heading">
          <span className="mq-title"><Trash2 size={16} /> Trashed artifacts</span>
          {error ? null : <span className="mq-mono">{items.length} {items.length === 1 ? "item" : "items"}</span>}
        </div>
        {!isLoading && !error && !items.length ? (
          <p className="mq-empty">Trash is empty.</p>
        ) : null}
        {items.map((item) => (
          <div key={item.id} className="mq-setting-row mq-trash-row">
            <span className="mq-storage-artifact-copy">
              <strong>{item.title?.trim() || artifactTypeLabels[item.type]}</strong>
              <small>
                {item.bytes > 0
                  ? `Frees ${formatBytes(item.bytes)} on ${formatPurgeDate(item.purgeAt)}`
                  : `Removed on ${formatPurgeDate(item.purgeAt)}`}
              </small>
            </span>
            <button
              type="button"
              className="mq-secondary-button mq-button-small"
              disabled={restoringId === item.id}
              onClick={() => void restore(item.id)}
            >
              {restoringId === item.id ? "Restoring…" : "Restore"}
            </button>
          </div>
        ))}
      </section>

      <p className="mq-storage-trash-footnote">
        <Link href="/settings">Back to settings</Link>
      </p>
    </RedesignShell>
  );
}