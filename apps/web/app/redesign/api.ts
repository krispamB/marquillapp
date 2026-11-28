import { apiFetch } from "../lib/api";
import {
  FeatureLimitExceededError,
  type FeatureLimitErrorResponse,
} from "../lib/types";
import type { DeleteArtifactResponse } from "./artifactTypes";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3500/api/v1";

export class ApiRequestError extends Error {
  status: number;
  /** The API's stable error `code`, when the body carries one (e.g. `design_system.unavailable`). */
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
  }
}

function isFeatureLimitError(
  payload: unknown,
): payload is Partial<FeatureLimitErrorResponse> & { code: "FEATURE_LIMIT_EXCEEDED" } {
  if (!payload || typeof payload !== "object") return false;
  const candidate = payload as Partial<FeatureLimitErrorResponse>;
  return candidate.code === "FEATURE_LIMIT_EXCEEDED";
}

function normalizeFeatureLimitError(
  payload: Partial<FeatureLimitErrorResponse> & { code: "FEATURE_LIMIT_EXCEEDED" },
): FeatureLimitErrorResponse {
  return {
    code: payload.code,
    feature: typeof payload.feature === "string" ? payload.feature : "unknown",
    limit: typeof payload.limit === "number" ? payload.limit : 0,
    currentUsage: typeof payload.currentUsage === "number" ? payload.currentUsage : 0,
    tier: {
      id: typeof payload.tier?.id === "string" ? payload.tier.id : "",
      name: typeof payload.tier?.name === "string" ? payload.tier.name : "Current",
    },
    upgradeHint:
      typeof payload.upgradeHint === "string" && payload.upgradeHint
        ? payload.upgradeHint
        : "This feature is not included in your current plan.",
  };
}

export async function readApi<T>(input: string, init: RequestInit = {}) {
  const response = await apiFetch(input, init);
  const text = await response.text();
  let payload: T | null = null;
  if (text) {
    try {
      payload = JSON.parse(text) as T;
    } catch {
      payload = null;
    }
  }
  if (!response.ok) {
    const limitPayload = isFeatureLimitError(payload)
      ? payload
      : payload && typeof payload === "object" && "message" in payload
        && isFeatureLimitError((payload as { message?: unknown }).message)
        ? (payload as { message: Partial<FeatureLimitErrorResponse> & { code: "FEATURE_LIMIT_EXCEEDED" } }).message
        : null;
    if (limitPayload) {
      throw new FeatureLimitExceededError(normalizeFeatureLimitError(limitPayload));
    }
    const message =
      payload && typeof payload === "object" && payload !== null && "message" in payload
        ? String((payload as { message?: unknown }).message ?? "")
        : text;
    const code =
      payload && typeof payload === "object" && "code" in payload && typeof payload.code === "string"
        ? payload.code
        : undefined;
    throw new ApiRequestError(message || `Request failed with ${response.status}.`, response.status, code);
  }
  return payload as T;
}

export function jsonRequest(body: unknown, init: RequestInit = {}): RequestInit {
  return {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
    body: JSON.stringify(body),
  };
}

export function deleteArtifactRequest(artifactId: string) {
  return readApi<DeleteArtifactResponse>(
    `${API_BASE}/artifacts/${encodeURIComponent(artifactId)}`,
    { method: "DELETE" },
  );
}

export function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
