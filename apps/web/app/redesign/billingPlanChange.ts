import type { BillingSummaryResponse, Tier } from "../lib/types";

export function getPlanAction(
  summary: BillingSummaryResponse | null,
  currentTier: Tier | undefined,
  tier: Tier,
) {
  if (!summary) return "unavailable";
  if (summary.tier?.id === tier._id || currentTier?._id === tier._id) return "current";
  if (summary.pendingDowngrade?.tier.id === tier._id) return "pending";
  if (!summary.nextRenewalDate || summary.tier?.isDefault) return "checkout";
  if (tier.isDefault || !currentTier || tier.monthlyPrice === currentTier.monthlyPrice) return "unavailable";
  return tier.monthlyPrice > currentTier.monthlyPrice ? "upgrade" : "downgrade";
}

export function formatBillingDate(date: string) {
  return new Date(date).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
