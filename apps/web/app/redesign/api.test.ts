import { afterEach, describe, expect, test } from "bun:test";
import { FeatureLimitExceededError } from "../lib/types";
import { readApi } from "./api";

describe("readApi feature limits", () => {
  const realFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test("unwraps FEATURE_LIMIT_EXCEEDED from a nested message object", async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({
      statusCode: 403,
      message: {
        code: "FEATURE_LIMIT_EXCEEDED",
        feature: "storage_bytes",
        limit: 52_428_800,
        currentUsage: 53_477_376,
        tier: { id: "free", name: "Free" },
        upgradeHint: "Your storage is full.",
      },
    }), { status: 403 })) as unknown as typeof fetch;

    const reason = await readApi("/storage").catch((error) => error);
    expect(reason).toBeInstanceOf(FeatureLimitExceededError);
    expect((reason as FeatureLimitExceededError).feature).toBe("storage_bytes");
    expect((reason as FeatureLimitExceededError).upgradeHint).toBe("Your storage is full.");
  });
});