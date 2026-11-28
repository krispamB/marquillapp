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

  test("formats megabytes with one decimal when helpful", () => {
    expect(formatBytes(18 * MB)).toBe("18.0 MB");
    expect(formatBytes(52_428_800)).toBe("50.0 MB");
  });

  test("formats gigabytes", () => {
    expect(formatBytes(2 * GB)).toBe("2 GB");
    expect(formatBytes(2.5 * GB)).toBe("2.5 GB");
  });
});