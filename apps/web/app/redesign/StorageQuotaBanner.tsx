import Link from "next/link";
import { HardDrive, LockKeyhole } from "lucide-react";
import { formatBytes } from "./formatBytes";
import type { StorageBannerLevel } from "./storageThresholds";
import { isUnlimitedStorage } from "./storageThresholds";

export default function StorageQuotaBanner({
  level,
  usedBytes,
  limitBytes,
  upgradeHint,
}: {
  level: StorageBannerLevel;
  usedBytes: number;
  limitBytes: number;
  upgradeHint?: string;
}) {
  if (level === "none" || isUnlimitedStorage(limitBytes)) return null;

  const isFull = level === "full";
  const message = isFull
    ? (upgradeHint ?? "Your storage is full. Delete old versions or upgrade for more space.")
    : `You have used ${formatBytes(usedBytes)} of ${formatBytes(limitBytes)}. Free space before you run out.`;

  return (
    <div className={`mq-storage-banner${isFull ? " is-full" : ""}`} role={isFull ? "alert" : "status"}>
      <span className="mq-storage-banner-icon" aria-hidden="true">
        {isFull ? <LockKeyhole size={16} /> : <HardDrive size={16} />}
      </span>
      <span className="mq-storage-banner-copy">
        <strong>{isFull ? "Storage full" : "Storage almost full"}</strong>
        <span>{message}</span>
      </span>
      <Link href={isFull ? "/billing#change-plan" : "/settings/storage"} className="mq-secondary-button mq-button-small">
        {isFull ? "Upgrade" : "Manage storage"}
      </Link>
    </div>
  );
}