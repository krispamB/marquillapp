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
    expect(postQueries).toEqual([
      `connectedAccount=${accountId}&month=${month}&page=1`,
      `connectedAccount=${accountId}&month=${month}&page=2`,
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
