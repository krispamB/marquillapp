import { formatBytes } from "./formatBytes";
import { isUnlimitedStorage, storageUsageRatio } from "./storageThresholds";

export default function StorageMeter({
  usedBytes,
  limitBytes,
  title = "Storage",
  subtitle,
  compact = false,
}: {
  usedBytes: number;
  limitBytes: number;
  title?: string;
  subtitle?: string;
  compact?: boolean;
}) {
  const unlimited = isUnlimitedStorage(limitBytes);
  const ratio = storageUsageRatio(usedBytes, limitBytes);
  const percent = ratio !== null ? Math.round(ratio * 100) : 0;

  return (
    <div className={`mq-storage-meter${compact ? " is-compact" : ""}`}>
      <div className="mq-storage-meter-heading">
        <span className="mq-title">{title}</span>
        {subtitle ? <span className="mq-mono">{subtitle}</span> : null}
      </div>
      <div className="mq-storage-meter-copy">
        <strong>{formatBytes(usedBytes)}</strong>
        <span>
          {unlimited ? "used · unlimited plan" : `of ${formatBytes(limitBytes)} used`}
        </span>
      </div>
      {unlimited ? null : (
        <div
          className="mq-storage-meter-progress"
          role="progressbar"
          aria-label={`${title} used`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  );
}