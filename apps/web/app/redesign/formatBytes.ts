const BINARY = 1024;
const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/**
 * Formats a byte count in binary units (1 MB = 1,048,576 bytes) for display,
 * matching the plan copy: "50 MB", "18.5 MB", "2 GB". Values are rounded before
 * the unit is chosen, so 1023.96 MB reads "1 GB", not "1024 MB".
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";

  let value = bytes;
  let unitIndex = 0;
  let rounded = round(value, unitIndex);

  while (rounded >= BINARY && unitIndex < UNITS.length - 1) {
    value /= BINARY;
    unitIndex += 1;
    rounded = round(value, unitIndex);
  }

  return `${String(rounded)} ${UNITS[unitIndex]}`;
}

/** Bytes are whole; larger units keep one decimal under 10 (and for MB, under 100). */
function round(value: number, unitIndex: number): number {
  if (unitIndex === 0) return Math.round(value);
  const decimals = value < (unitIndex === 2 ? 100 : 10) ? 1 : 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
