import { afterEach, describe, expect, test } from "bun:test";
import { FeatureLimitExceededError } from "../lib/types";
import { ApiRequestError, readApi } from "./api";

const respond = (status: number, body: unknown) => {
  globalThis.fetch = (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
};

describe("readApi errors", () => {
  const realFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  // Nest sends a FeatureGateForbiddenException's payload as the whole body.
  test("raises FeatureLimitExceededError for a top-level FEATURE_LIMIT_EXCEEDED body", async () => {
    respond(403, {
      code: "FEATURE_LIMIT_EXCEEDED",
      feature: "storage_bytes",
      limit: 52_428_800,
      currentUsage: 53_477_376,
      tier: { id: "free", name: "Free" },
      upgradeHint: "Your storage is full.",
    });

    const reason = await readApi("/artifacts").catch((error) => error);
    expect(reason).toBeInstanceOf(FeatureLimitExceededError);
    expect((reason as FeatureLimitExceededError).feature).toBe("storage_bytes");
  });

  test("keeps other 403s as ApiRequestError with their code and message", async () => {
    respond(403, { statusCode: 403, code: "CLERK_EMAIL_UNVERIFIED", message: "Verify your email." });

    const reason = await readApi("/artifacts").catch((error) => error);
    expect(reason).toBeInstanceOf(ApiRequestError);
    expect((reason as ApiRequestError).message).toBe("Verify your email.");
  });
});
