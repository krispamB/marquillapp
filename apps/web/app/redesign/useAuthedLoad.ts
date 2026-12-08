"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/nextjs";

/**
 * Loads data from the API when the component mounts. It waits for Clerk, so the
 * request carries a fresh session token: on a direct load the session cookie
 * may already have expired. `load` must be stable between renders.
 */
export default function useAuthedLoad<T>(load: (signal: AbortSignal) => Promise<T>) {
  const { isLoaded } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isLoaded) return;
    const controller = new AbortController();
    load(controller.signal)
      .then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setError(reason); });
    return () => controller.abort();
  }, [attempt, isLoaded, load]);

  const retry = useCallback(() => {
    setError(null);
    setAttempt((current) => current + 1);
  }, []);

  return { data, setData, error, retry };
}
