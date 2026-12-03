import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterAll, afterEach, expect, spyOn, test } from "bun:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { DashboardPost } from "../lib/types";
import CalendarClient from "./CalendarClient";
import { toYearMonth } from "./types";

GlobalRegistrator.register();
afterEach(async () => {
  await act(async () => { cleanup(); });
});
afterAll(() => GlobalRegistrator.unregister());

test("shows scheduled posts from page two in the calendar and agenda", async () => {
  const accountId = "665f1a7f8f1e2c3d4a5b6c7d";
  const now = new Date();
  const posts: DashboardPost[] = Array.from({ length: 21 }, (_, index) => ({
    _id: `post-${index + 1}`,
    title: `Scheduled post ${index + 1}`,
    connectedAccount: accountId,
    status: "SCHEDULED",
    scheduledAt: new Date(now.getFullYear(), now.getMonth(), index + 1, 12).toISOString(),
  }));
  const postQueries: string[] = [];
  const mockFetch = async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input), "http://localhost:3000");
    if (!url.pathname.endsWith("/posts")) return Response.json({});

    postQueries.push(url.searchParams.toString());
    const start = (Number(url.searchParams.get("page") ?? "1") - 1) * 20;
    return Response.json({ data: posts.slice(start, start + 20) });
  };
  const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(mockFetch, { preconnect: fetch.preconnect }),
  );
  const noop = () => {};

  try {
    await act(async () => {
      render(
        <AppRouterContext.Provider value={{
          back: noop,
          forward: noop,
          refresh: noop,
          push: noop,
          replace: noop,
          prefetch: noop,
          bfcacheId: "calendar",
        }}>
          <CalendarClient
            user={{ name: "Ada Lovelace", email: "ada@example.com", preferences: { theme: "light" } }}
            connectedAccounts={[{ id: accountId, provider: "LINKEDIN", isActive: true }]}
          />
        </AppRouterContext.Provider>,
      );
    });

    const view = within(document.body);
    const gridPost = view.getByLabelText("Scheduled post 21");
    expect(gridPost.getAttribute("href")).toBe("/posts/post-21/edit");
    const month = toYearMonth(now);
    expect(postQueries.sort()).toEqual([
      `connectedAccount=${accountId}&month=${month}&page=1`,
      `connectedAccount=${accountId}&month=${month}&page=2`,
      `connectedAccount=${accountId}&status=SCHEDULED&page=1`,
      `connectedAccount=${accountId}&status=SCHEDULED&page=2`,
    ]);

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Week" }));
    });
    expect(view.getByText("21 scheduled")).toBeTruthy();
    expect(view.getByText("Scheduled post 21")).toBeTruthy();
  } finally {
    fetchSpy.mockRestore();
  }
});

test("dragging a post to another day reschedules it with scheduledAt and keeps its time", async () => {
  const accountId = "665f1a7f8f1e2c3d4a5b6c7d";
  const now = new Date();
  const post: DashboardPost = {
    _id: "post-drag",
    title: "Drag me",
    connectedAccount: accountId,
    status: "SCHEDULED",
    scheduledAt: new Date(now.getFullYear(), now.getMonth(), 1, 14, 37).toISOString(),
  };
  const scheduleBodies: unknown[] = [];
  const mockFetch = async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost:3000");
    if (url.pathname.endsWith("/posts/post-drag/schedule")) {
      scheduleBodies.push(JSON.parse(String(init?.body)));
      return Response.json({ data: post });
    }
    if (url.pathname.endsWith("/posts")) return Response.json({ data: [post] });
    return Response.json({});
  };
  const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(mockFetch, { preconnect: fetch.preconnect }),
  );
  const noop = () => {};

  try {
    await act(async () => {
      render(
        <AppRouterContext.Provider value={{ back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop, bfcacheId: "calendar" }}>
          <CalendarClient
            user={{ name: "Ada Lovelace", email: "ada@example.com", preferences: { theme: "light" } }}
            connectedAccounts={[{ id: accountId, provider: "LINKEDIN", isActive: true }]}
          />
        </AppRouterContext.Provider>,
      );
    });

    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const target = Array.from(document.querySelectorAll(".mq-calendar-cell:not(.is-muted)"))
      .find((cell) => cell.querySelector(".mq-calendar-day")?.textContent === String(lastDay));
    expect(target).toBeTruthy();

    await act(async () => {
      fireEvent.drop(target!, { dataTransfer: { getData: () => "post-drag" } });
    });

    expect(scheduleBodies).toHaveLength(1);
    const body = scheduleBodies[0] as Record<string, string>;
    expect(body.scheduledTime).toBeUndefined();
    const moved = new Date(body.scheduledAt);
    expect(moved.getDate()).toBe(lastDay);
    expect(moved.getMonth()).toBe(now.getMonth());
    expect(moved.getHours()).toBe(14);
    expect(moved.getMinutes()).toBe(37);
  } finally {
    fetchSpy.mockRestore();
  }
});

test("shows a scheduled post on its scheduled day when it was last updated in an earlier month", async () => {
  const accountId = "665f1a7f8f1e2c3d4a5b6c7d";
  const now = new Date();
  const scheduled: DashboardPost = {
    _id: "post-scheduled-ahead",
    title: "Scheduled ahead",
    connectedAccount: accountId,
    status: "SCHEDULED",
    scheduledAt: new Date(now.getFullYear(), now.getMonth(), 15, 9).toISOString(),
    updatedAt: new Date(now.getFullYear(), now.getMonth() - 1, 20).toISOString(),
  };
  const nextMonth: DashboardPost = {
    _id: "post-next-month",
    title: "Belongs to a later month",
    connectedAccount: accountId,
    status: "SCHEDULED",
    scheduledAt: new Date(now.getFullYear(), now.getMonth() + 1, 15, 9).toISOString(),
  };
  const mockFetch = async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input), "http://localhost:3000");
    if (!url.pathname.endsWith("/posts")) return Response.json({});
    // Mirror the API: `month` matches updatedAt, so it never returns these posts.
    if (url.searchParams.get("status") === "SCHEDULED") return Response.json({ data: [scheduled, nextMonth] });
    return Response.json({ data: [] });
  };
  const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(mockFetch, { preconnect: fetch.preconnect }),
  );
  const noop = () => {};

  try {
    await act(async () => {
      render(
        <AppRouterContext.Provider value={{ back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop, bfcacheId: "calendar" }}>
          <CalendarClient
            user={{ name: "Ada Lovelace", email: "ada@example.com", preferences: { theme: "light" } }}
            connectedAccounts={[{ id: accountId, provider: "LINKEDIN", isActive: true }]}
          />
        </AppRouterContext.Provider>,
      );
    });

    const view = within(document.body);
    expect(view.getByLabelText("Scheduled ahead")).toBeTruthy();
    expect(view.queryByLabelText("Belongs to a later month")).toBeNull();
  } finally {
    fetchSpy.mockRestore();
  }
});
