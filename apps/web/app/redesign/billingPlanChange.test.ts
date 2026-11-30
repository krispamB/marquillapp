import { describe, expect, test } from "bun:test";
import type { BillingSummaryResponse, Tier } from "../lib/types";
import { formatBillingDate, getPlanAction } from "./billingPlanChange";

function tier(id: string, monthlyPrice: number): Tier {
  return {
    _id: id,
    name: id,
    monthlyPrice,
    yearlyPrice: monthlyPrice * 12,
    isDefault: monthlyPrice === 0,
    isActive: true,
  };
}

const free = tier("Free", 0);
const starter = tier("Starter", 10);
const creator = tier("Creator", 20);
const pro = tier("Pro Writer", 30);
const renewal = "2026-12-20T12:00:00";
const summary: BillingSummaryResponse = {
  tier: { id: creator._id, name: creator.name },
  billingInterval: "monthly",
  nextRenewalDate: renewal,
  subscriptionStatus: "active",
  cancelAtPeriodEnd: false,
  pendingDowngrade: null,
};

describe("getPlanAction", () => {
  test("offers checkout for free plans and subscriptions without a renewal date", () => {
    expect(getPlanAction({ ...summary, tier: { name: free.name, isDefault: true } }, free, creator)).toBe("checkout");
    expect(getPlanAction({ ...summary, nextRenewalDate: null }, creator, pro)).toBe("checkout");
  });

  test("compares monthly prices for paid subscribers and excludes the free tier", () => {
    expect(getPlanAction(summary, creator, creator)).toBe("current");
    expect(getPlanAction(summary, creator, pro)).toBe("upgrade");
    expect(getPlanAction(summary, creator, starter)).toBe("downgrade");
    expect(getPlanAction(summary, creator, free)).toBe("unavailable");
  });

  test("marks the pending destination and allows a different downgrade", () => {
    const pending = {
      ...summary,
      pendingDowngrade: { tier: { id: starter._id, name: starter.name }, effectiveAt: renewal },
    };
    expect(getPlanAction(pending, creator, starter)).toBe("pending");
    expect(getPlanAction(pending, creator, tier("Other", 15))).toBe("downgrade");
  });

  test("fails closed when the billing summary or current price is unavailable", () => {
    expect(getPlanAction(null, creator, pro)).toBe("unavailable");
    expect(getPlanAction(summary, undefined, pro)).toBe("unavailable");
  });
});

test("formats billing dates with the month and day in the current locale", () => {
  expect(formatBillingDate(renewal)).toBe(
    new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(renewal)),
  );
});
