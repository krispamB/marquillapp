const BINARY = 1024;

/**
 * Formats a byte count in binary units (1 MB = 1,048,576 bytes) for display.
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";

  const units = ["B", "KB", "MB", "GB", "TB"] as const;
  let value = bytes;
  let unitIndex = 0;

  while (value >= BINARY && unitIndex < units.length - 1) {
    value /= BINARY;
    unitIndex += 1;
  }

  if (unitIndex === 0) return `${Math.round(value)} ${units[unitIndex]}`;
  if (unitIndex === 1) return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unitIndex]}`;

  if (unitIndex === 2) {
    return `${value.toFixed(1)} ${units[unitIndex]}`;
  }

  const digits = unitIndex === 3 && value < 10 ? 1 : 0;
  const formatted = value.toFixed(digits).replace(/\.0$/, "");
  return `${formatted} ${units[unitIndex]}`;
}