import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterAll, afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import type { MemoryEntry } from "./seriesTypes";
import useWritingEntry from "./useWritingEntry";

GlobalRegistrator.register();

const writing: MemoryEntry = {
  id: "e1", status: "WRITING", publishedAt: "2026-12-01T09:00:00.000Z", canRetry: false, publications: [],
};
const written: MemoryEntry = { ...writing, status: "WRITTEN", whatItSaid: "Search shipped." };

let reads: number;
let reply: { status: number; body: object };
let settled: (MemoryEntry | null)[];
let isHidden: boolean;

const realFetch = globalThis.fetch;
beforeEach(() => {
  jest.useFakeTimers();
  reads = 0;
  reply = { status: 200, body: { data: writing } };
  settled = [];
  isHidden = false;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => isHidden });
  globalThis.fetch = (async () => {
    reads += 1;
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  }) as unknown as typeof fetch;
});
afterEach(() => {
  cleanup();
  jest.useRealTimers();
});
afterAll(async () => {
  globalThis.fetch = realFetch;
  await GlobalRegistrator.unregister();
});

const watch = (entry: MemoryEntry) =>
  renderHook(({ isPaused, ...props }: MemoryEntry & { isPaused?: boolean }) =>
    useWritingEntry("s1", props, (result) => { settled.push(result); }, isPaused), { initialProps: entry as MemoryEntry & { isPaused?: boolean } });

/** Lets a request that has been sent finish. */
async function finishRequest() {
  await act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });
}
/** A second at a time, as each read only plans the next once it's back. */
async function pass(seconds: number) {
  for (let i = 0; i < seconds; i += 1) {
    jest.advanceTimersByTime(1_000);
    await finishRequest();
  }
}
async function setHidden(hidden: boolean) {
  isHidden = hidden;
  document.dispatchEvent(new Event("visibilitychange"));
  await finishRequest();
}

describe("useWritingEntry", () => {
  test("reads every 3 seconds, then every 15 after a minute", async () => {
    watch(writing);

    await pass(2);
    expect(reads).toBe(0);
    await pass(58);
    expect(reads).toBe(20);
    await pass(14);
    expect(reads).toBe(20);
    await pass(16);
    expect(reads).toBe(22);
    expect(settled).toEqual([]);
  });

  test("hands over the finished entry and stops", async () => {
    const view = watch(writing);
    await pass(3);
    reply.body = { data: written };
    await pass(3);
    expect(settled).toEqual([written]);

    view.rerender(written);
    await pass(60);
    expect(reads).toBe(2);
  });

  test("never starts for an entry that isn't being written", async () => {
    watch({ ...writing, status: "FAILED" });

    await pass(30);
    await setHidden(false);
    expect(reads).toBe(0);
  });

  test("stops while the tab is hidden, and reads at once on return", async () => {
    watch(writing);
    await pass(3);
    await setHidden(true);
    await pass(60);
    expect(reads).toBe(1);

    await setHidden(false);
    expect(reads).toBe(2);
    await pass(15);
    expect(reads).toBe(3);
  });

  test("waits while the user has the entry open, then carries on", async () => {
    const view = watch(writing);
    await pass(3);
    view.rerender({ ...writing, isPaused: true });
    reply.body = { data: written };
    await pass(60);
    expect(settled).toEqual([]);

    view.rerender(writing);
    await pass(3);
    expect(settled).toEqual([written]);
  });

  test("stops on unmount", async () => {
    const view = watch(writing);
    await pass(3);
    view.unmount();

    await pass(30);
    await setHidden(false);
    expect(reads).toBe(1);
  });

  test("keeps trying after a failed read, and says when the entry is gone", async () => {
    reply = { status: 503, body: {} };
    watch(writing);
    await pass(3);
    expect(settled).toEqual([]);

    reply = { status: 404, body: {} };
    await pass(15);
    expect(settled).toEqual([null]);
    await pass(60);
    expect(reads).toBe(2);
  });
});
