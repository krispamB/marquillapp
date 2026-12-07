import { describe, expect, test } from "bun:test";
import { describeReads } from "./SeriesReads";

const series = (
  { read = 0, skipped = 0, scheduled = 0 }: { read?: number; skipped?: number; scheduled?: number },
  { brief, older = 0 }: { brief?: string; older?: number } = {},
) => ({
  id: "s1",
  name: "Weekly releases",
  ...(brief ? { brief } : {}),
  entryCount: read + skipped + older,
  pastedCount: 0,
  reads: { read, skipped, scheduled },
});

describe("describeReads", () => {
  test.each([
    ["a new Series", series({}), "Mark has nothing to read in this Series yet."],
    ["only a brief", series({}, { brief: "For founders" }), "Mark will read the brief."],
    ["one of each", series({ read: 1, skipped: 1, scheduled: 1 }),
      "Mark will read 1 memory entry. He'll skip 1 entry with no text. 1 scheduled post isn't included yet."],
    ["several of each", series({ read: 12, skipped: 2, scheduled: 3 }, { brief: "For founders" }),
      "Mark will read the brief and 12 memory entries. He'll skip 2 entries with no text. 3 scheduled posts aren't included yet."],
    ["nothing written yet", series({ skipped: 1 }),
      "Mark has nothing to read in this Series yet. He'll skip 1 entry with no text."],
    ["exactly as many as he reads", series({ read: 50 }), "Mark will read 50 memory entries."],
    ["more than he reads", series({ read: 50, skipped: 1 }, { brief: "For founders", older: 3 }),
      "Mark will read the brief and the newest 50 memory entries. He'll skip 1 entry with no text."],
  ])("%s", (_case, detail, text) => {
    expect(describeReads(detail)).toBe(text);
  });
});
