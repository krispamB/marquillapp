import { formatBytes } from "./formatBytes";
import { isUnlimitedStorage, storageBannerLevel, storageUsageRatio } from "./storageThresholds";

/**
 * Plan storage as one bar. With `trashBytes`, the bar splits into what live
 * Artifacts hold and what Trash still holds (Trash counts toward the
 * allowance until it is purged), and a legend gives each total.
 */
export default function StorageMeter({
  usedBytes,
  limitBytes,
  trashBytes,
  overQuota = false,
  legend = true,
  title,
  compact = false,
}: {
  usedBytes: number;
  limitBytes: number;
  trashBytes?: number;
  overQuota?: boolean;
  /** Show the Artifacts / Trash / Available legend under the bar. */
  legend?: boolean;
  /** Visible heading above the figures. Omit when the surrounding card already names it. */
  title?: string;
  compact?: boolean;
}) {
  const unlimited = isUnlimitedStorage(limitBytes);
  const ratio = storageUsageRatio(usedBytes, limitBytes);
  const percent = ratio !== null ? Math.round(ratio * 100) : 0;
  const level = storageBannerLevel(usedBytes, limitBytes, overQuota);
  const trash = Math.min(Math.max(trashBytes ?? 0, 0), usedBytes);
  const live = usedBytes - trash;
  const leftBytes = unlimited ? 0 : Math.max(limitBytes - usedBytes, 0);
  // Over the allowance, scale against usage so the bar fills without implying free space.
  const scale = Math.max(limitBytes, usedBytes);
  const share = (bytes: number) => (unlimited || scale <= 0 ? 0 : Math.min(100, (bytes / scale) * 100));
  const split = trashBytes !== undefined;
  const showLegend = split && legend;
  const valueText = unlimited
    ? `${formatBytes(usedBytes)} used, unlimited plan`
    : `${formatBytes(usedBytes)} of ${formatBytes(limitBytes)} used, ${usedBytes > limitBytes ? "over quota" : `${percent}%`}${trashBytes ? `, ${formatBytes(trash)} in Trash` : ""}`;

  return (
    <div className={`mq-storage-meter${compact ? " is-compact" : ""}${level !== "none" ? ` is-${level}` : ""}`}>
      {title ? <span className="mq-storage-meter-title">{title}</span> : null}
      <div className="mq-storage-meter-copy">
        <span className="mq-storage-meter-figure">
          <strong>{formatBytes(usedBytes)}</strong>
          <span>{unlimited ? "used" : `of ${formatBytes(limitBytes)}`}</span>
        </span>
        <span className="mq-storage-meter-left">
          {unlimited
            ? "Unlimited plan"
            : level === "full"
              ? "Storage full"
              : `${percent}% used · ${formatBytes(leftBytes)} left`}
        </span>
      </div>
      {unlimited ? null : (
        <div
          className="mq-storage-meter-progress"
          role="progressbar"
          aria-label="Storage used"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={valueText}
        >
          <span className="mq-storage-meter-live" style={{ width: `${share(split ? live : usedBytes)}%` }} />
          {split && trash > 0 ? (
            <span className="mq-storage-meter-trash" style={{ width: `${share(trash)}%` }} />
          ) : null}
        </div>
      )}
      {showLegend ? (
        <ul className="mq-storage-legend" aria-label="Storage breakdown">
          <li>
            <i className="is-live" aria-hidden="true" />
            <span>Artifacts</span>
            <strong>{formatBytes(live)}</strong>
          </li>
          <li>
            <i className="is-trash" aria-hidden="true" />
            <span>Trash</span>
            <strong>{formatBytes(trash)}</strong>
          </li>
          {unlimited ? null : (
            <li>
              <i className="is-free" aria-hidden="true" />
              <span>Available</span>
              <strong>{formatBytes(leftBytes)}</strong>
            </li>
          )}
        </ul>
      ) : null}
    </div>
  );
}
