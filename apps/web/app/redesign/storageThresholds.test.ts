import { describe, expect, test } from "bun:test";
import {
  documentCreationBlocked,
  storageBannerLevel,
  storageUsageRatio,
} from "./storageThresholds";

const MB = 1_048_576;

describe("storageThresholds", () => {
  test("treats -1 as unlimited", () => {
    expect(storageUsageRatio(999_999_999, -1)).toBeNull();
    expect(storageBannerLevel(999_999_999, -1)).toBe("none");
    expect(documentCreationBlocked(999_999_999, -1)).toBe(false);
  });

  test("raises a warning from 80% usage", () => {
    const limit = 50 * MB;
    expect(storageBannerLevel(limit * 0.79, limit)).toBe("none");
    expect(storageBannerLevel(limit * 0.8, limit)).toBe("warning");
    expect(storageBannerLevel(limit * 0.95, limit)).toBe("warning");
  });

  test("marks full usage and overQuota as blocked", () => {
    const limit = 50 * MB;
    expect(storageBannerLevel(limit, limit)).toBe("full");
    expect(documentCreationBlocked(limit, limit)).toBe(true);
    expect(documentCreationBlocked(limit * 0.5, limit, true)).toBe(true);
  });

  test("computes usage ratio", () => {
    expect(storageUsageRatio(25 * MB, 50 * MB)).toBeCloseTo(0.5);
    expect(storageUsageRatio(60 * MB, 50 * MB)).toBe(1);
  });
});