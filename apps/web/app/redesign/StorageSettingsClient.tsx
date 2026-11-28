"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { HardDrive, Trash2 } from "lucide-react";
import RedesignShell from "./Shell";
import StorageMeter from "./StorageMeter";
import { formatBytes } from "./formatBytes";
import { fetchStorageSummary } from "./storageRequests";
import type { StorageSummary } from "./storageTypes";
import { artifactTypeLabels } from "./ArtifactResponse";
import type { ConnectedAccount, PaymentUsageResponse, SubscriptionTier, UserProfile } from "../lib/types";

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
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStorage = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setStorage(await fetchStorageSummary());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Storage usage could not be loaded.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadStorage(), 0);
    return () => window.clearTimeout(timer);
  }, [loadStorage]);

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
    >
      <div className="mq-page-heading mq-page-heading-compact">
        <div>
          <span className="mq-eyebrow">Workspace storage</span>
          <h1 className="mq-h1-dup">Storage</h1>
          <p>See what your carousels use and recover space when you need it.</p>
        </div>
        <Link href="/settings/trash" className="mq-secondary-button mq-button-small">
          <Trash2 size={14} /> Trash
        </Link>
      </div>

      {error ? <div className="mq-alert mq-alert-error" role="alert">{error}</div> : null}
      {isLoading ? <div className="mq-alert">Loading storage…</div> : null}

      {storage ? (
        <section className="mq-settings-grid">
          <div className="mq-card mq-settings-card">
            <div className="mq-card-heading">
              <span className="mq-title"><HardDrive size={16} /> Usage</span>
              {storage.trashBytes > 0 ? (
                <span className="mq-mono">{formatBytes(storage.trashBytes)} in Trash</span>
              ) : null}
            </div>
            <StorageMeter usedBytes={storage.usedBytes} limitBytes={storage.limitBytes} />
          </div>

          <div className="mq-card mq-settings-card">
            <div className="mq-card-heading">
              <span className="mq-title">By artifact</span>
              <span className="mq-mono">{storage.artifacts.length} with stored files</span>
            </div>
            {storage.artifacts.length ? storage.artifacts.map((artifact) => (
              <div key={artifact.id} className="mq-setting-row mq-storage-artifact-row">
                <span className="mq-storage-artifact-copy">
                  <Link href={`/artifacts/${encodeURIComponent(artifact.id)}#versions`}>
                    <strong>{artifact.title?.trim() || artifactTypeLabels[artifact.type]}</strong>
                  </Link>
                  <small>
                    {formatBytes(artifact.bytes)}
                    {artifact.versionCount > 0 ? ` · ${artifact.versionCount} ${artifact.versionCount === 1 ? "version" : "versions"} stored` : null}
                  </small>
                </span>
                {artifact.deletableVersionCount > 0 ? (
                  <Link
                    href={`/artifacts/${encodeURIComponent(artifact.id)}#versions`}
                    className="mq-secondary-button mq-button-small"
                  >
                    Delete old versions
                  </Link>
                ) : null}
              </div>
            )) : (
              <p className="mq-empty">No stored carousel files yet.</p>
            )}
          </div>
        </section>
      ) : null}
    </RedesignShell>
  );
}