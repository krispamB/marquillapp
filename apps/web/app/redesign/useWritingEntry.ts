"use client";

import { useEffect, useRef } from "react";
import { ApiRequestError } from "./api";
import { fetchEntry } from "./seriesRequests";
import type { MemoryEntry } from "./seriesTypes";

const FAST_MS = 3_000;
const SLOW_MS = 15_000;
const FAST_FOR_MS = 60_000;

/**
 * While Mark is writing an entry, reads it again until he's done: every 3
 * seconds for the first minute, then every 15, and not while the tab is hidden.
 * `onSettled` gets the finished entry, or `null` when it's no longer there.
 * It waits while `isPaused`, when the user is doing something with the entry.
 */
export default function useWritingEntry(
  seriesId: string,
  { id, status }: MemoryEntry,
  onSettled: (entry: MemoryEntry | null) => void,
  isPaused = false,
) {
  const isWriting = status === "WRITING" && !isPaused;
  const latestOnSettled = useRef(onSettled);
  useEffect(() => { latestOnSettled.current = onSettled; });

  useEffect(() => {
    if (!isWriting) return;
    const startedAt = Date.now();
    let timer: number | undefined;
    let request: AbortController | undefined;

    function stop() {
      window.clearTimeout(timer);
      request?.abort();
    }
    function wait(isSlow = Date.now() - startedAt >= FAST_FOR_MS) {
      timer = window.setTimeout(() => void read(), isSlow ? SLOW_MS : FAST_MS);
    }
    async function read() {
      const { signal } = (request = new AbortController());
      try {
        const entry = await fetchEntry(seriesId, id, signal);
        if (signal.aborted) return;
        if (entry.status === "WRITING") wait();
        else latestOnSettled.current(entry);
      } catch (reason) {
        if (signal.aborted) return;
        if (reason instanceof ApiRequestError && reason.status === 404) latestOnSettled.current(null);
        // Several entries at once can reach the API's rate limit, so ease off.
        else wait(true);
      }
    }
    function handleVisibility() {
      stop();
      if (!document.hidden) void read();
    }

    if (!document.hidden) wait();
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [id, isWriting, seriesId]);
}
