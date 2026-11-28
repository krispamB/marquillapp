import Link from "next/link";
import { HardDrive, LockKeyhole } from "lucide-react";
import { formatBytes } from "./formatBytes";
import type { StorageBannerLevel } from "./storageThresholds";
import { isUnlimitedStorage } from "./storageThresholds";

/**
 * Warns at 80% of the allowance and blocks new documents when full.
 * `context="storage-page"` is for the Storage page itself, which already lists
 * the ways to free space, so the banner doesn't link back to it.
 */
export default function StorageQuotaBanner({
  level,
  usedBytes,
  limitBytes,
  upgradeHint,
  context = "workspace",
  trashBytes = 0,
}: {
  level: StorageBannerLevel;
  usedBytes: number;
  limitBytes: number;
  upgradeHint?: string;
  context?: "workspace" | "storage-page";
  /** On the Storage page, explains the part of the usage that frees itself. */
  trashBytes?: number;
}) {
  if (level === "none" || isUnlimitedStorage(limitBytes)) return null;

  const isFull = level === "full";
  const onStoragePage = context === "storage-page";
  const message = isFull
    ? onStoragePage
      ? `New documents and refinements are paused. Delete old versions below or compare plans to keep creating.${trashBytes > 0 ? ` The ${formatBytes(trashBytes)} in Trash frees up as items are deleted forever.` : ""}`
      : (upgradeHint ?? "Your storage is full. Delete old versions or upgrade for more space.")
    : onStoragePage
      ? `${formatBytes(Math.max(limitBytes - usedBytes, 0))} left. When storage is full, new documents are paused until you free space or upgrade.`
      : `You have used ${formatBytes(usedBytes)} of ${formatBytes(limitBytes)}. Free space before you run out.`;

  // The Storage page lists every way to free space and has its own plan row.
  const action = onStoragePage
    ? null
    : isFull
      ? { href: "/billing#change-plan", label: "Upgrade" }
      : { href: "/settings/storage", label: "Manage storage" };

  return (
    <div className={`mq-storage-banner${isFull ? " is-full" : " is-warning"}`} role={isFull ? "alert" : "status"}>
      <span className="mq-storage-banner-icon" aria-hidden="true">
        {isFull ? <LockKeyhole size={16} /> : <HardDrive size={16} />}
      </span>
      <span className="mq-storage-banner-copy">
        <strong>{isFull ? "Storage full" : "Storage almost full"}</strong>
        <span>{message}</span>
      </span>
      {action ? (
        <Link href={action.href} className="mq-secondary-button mq-button-small">
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}
