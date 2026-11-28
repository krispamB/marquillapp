import { describe, expect, test } from "bun:test";
import { formatBytes } from "./formatBytes";

const MB = 1_048_576;
const GB = 1_073_741_824;

describe("formatBytes", () => {
  test("formats small counts in bytes or kilobytes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(18_432)).toBe("18 KB");
  });

  test("formats megabytes like the plan copy", () => {
    expect(formatBytes(18 * MB)).toBe("18 MB");
    expect(formatBytes(18.5 * MB)).toBe("18.5 MB");
    expect(formatBytes(52_428_800)).toBe("50 MB");
    expect(formatBytes(524_288_000)).toBe("500 MB");
  });

  test("rounds before choosing the unit", () => {
    expect(formatBytes(GB - 1)).toBe("1 GB");
  });

  test("formats gigabytes", () => {
    expect(formatBytes(2 * GB)).toBe("2 GB");
    expect(formatBytes(2.5 * GB)).toBe("2.5 GB");
  });
});