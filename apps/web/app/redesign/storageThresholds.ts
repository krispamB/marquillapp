export type StorageBannerLevel = "none" | "warning" | "full";

export function isUnlimitedStorage(limitBytes: number): boolean {
  return limitBytes === -1;
}

/** Share of the allowance in use, from 0 to 1. Unlimited plans return null. */
export function storageUsageRatio(usedBytes: number, limitBytes: number): number | null {
  if (isUnlimitedStorage(limitBytes) || limitBytes <= 0) return null;
  return Math.min(1, Math.max(0, usedBytes / limitBytes));
}

export function storageBannerLevel(
  usedBytes: number,
  limitBytes: number,
  overQuota = false,
): StorageBannerLevel {
  if (isUnlimitedStorage(limitBytes)) return "none";
  if (overQuota || usedBytes >= limitBytes) return "full";
  const ratio = storageUsageRatio(usedBytes, limitBytes);
  if (ratio !== null && ratio >= 0.8) return "warning";
  return "none";
}

/** DOCUMENT launches and refines are blocked when the account is over quota. */
export function documentCreationBlocked(
  usedBytes: number,
  limitBytes: number,
  overQuota = false,
): boolean {
  if (isUnlimitedStorage(limitBytes)) return false;
  return overQuota || usedBytes >= limitBytes;
}