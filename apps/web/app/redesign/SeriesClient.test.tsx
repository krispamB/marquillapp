import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { SeriesDetail, SeriesSummary } from "./seriesTypes";

const navigations: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: (url: string) => { navigations.push(`push ${url}`); },
    replace: (url: string) => { navigations.push(`replace ${url}`); },
  }),
  notFound: () => { throw new Error("404"); },
}));
mock.module("@clerk/nextjs", () => ({ useAuth: () => ({ isLoaded: true }) }));

const { SeriesStory } = await import("./SeriesClient");
const { SeriesList } = await import("./SeriesListClient");
const { NewSeriesForm } = await import("./NewSeriesClient");

GlobalRegistrator.register();

const releases: SeriesDetail = {
  id: "s1",
  name: "Weekly releases",
  brief: "For founders who ship every week.",
  entryCount: 14,
  pastedCount: 0,
  reads: { read: 14, skipped: 0, scheduled: 0 },
};
const summary = (id: string, name: string, extra: Partial<SeriesSummary> = {}): SeriesSummary =>
  ({ id, name, postCount: 0, failedCount: 0, ...extra });

type Reply = { status?: number; body: object };
/** What the API answers, keyed by method and path. A test changes what it needs. */
let replies: Record<string, Reply>;
let sent: { request: string; body?: unknown }[];

const realFetch = globalThis.fetch;
beforeEach(() => {
  navigations.length = 0;
  sent = [];
  replies = {
    "GET /series": { body: { data: [summary("s1", "Weekly releases"), summary("s2", "Customer calls")] } },
    "GET /series/s1": { body: { data: releases } },
  };
  globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
    const request = `${init.method ?? "GET"} ${String(input).replace(/^.*\/api\/v1/, "")}`;
    sent.push({ request, ...(init.body ? { body: JSON.parse(String(init.body)) } : {}) });
    const { status = 200, body } = replies[request] ?? { status: 500, body: { message: `No reply for ${request}` } };
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
});
afterEach(cleanup);
afterAll(async () => {
  globalThis.fetch = realFetch;
  await GlobalRegistrator.unregister();
});

const writes = () => sent.filter(({ request }) => !request.startsWith("GET"));
const field = (view: ReturnType<typeof render>, name: string) => view.getByLabelText(name) as HTMLTextAreaElement;
/**
 * React picks how it notices typing when react-dom loads, which is before this
 * file has a DOM. It then looks for a changed value on keyup, not on input.
 */
function type(element: HTMLTextAreaElement, value: string) {
  element.focus();
  fireEvent.change(element, { target: { value } });
  fireEvent.keyUp(element);
}

describe("SeriesStory", () => {
  async function openStory() {
    const view = render(<SeriesStory seriesId="s1" />);
    await view.findByRole("button", { name: "Series: Weekly releases" });
    return view;
  }
  function choose(view: ReturnType<typeof render>, action: string) {
    fireEvent.click(view.getByRole("button", { name: "Series actions" }));
    fireEvent.click(view.getByRole("menuitem", { name: action }));
  }

  test("saves only the brief, and shows what the API stored", async () => {
    replies["PATCH /series/s1"] = { body: { data: { ...releases, brief: "For CTOs." } } };
    const view = await openStory();

    fireEvent.click(view.getByRole("button", { name: /For founders/ }));
    type(field(view, "Brief"), "For CTOs. ");
    expect(view.getByText("10 / 1,000")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Save" }));

    await view.findByRole("button", { name: /For CTOs\./ });
    expect(writes()).toEqual([{ request: "PATCH /series/s1", body: { brief: "For CTOs. " } }]);
  });

  test("keeps the typed text when a save fails", async () => {
    replies["PATCH /series/s1"] = { status: 503, body: { message: "Try again soon." } };
    const view = await openStory();

    fireEvent.click(view.getByRole("button", { name: /For founders/ }));
    type(field(view, "Brief"), "For CTOs.");
    fireEvent.click(view.getByRole("button", { name: "Save" }));

    expect((await view.findByRole("alert")).textContent).toBe("Try again soon.");
    expect(field(view, "Brief").value).toBe("For CTOs.");
  });

  test("leaves the brief as it was on Escape", async () => {
    const view = await openStory();

    fireEvent.click(view.getByRole("button", { name: /For founders/ }));
    type(field(view, "Brief"), "Never mind");
    fireEvent.keyDown(field(view, "Brief"), { key: "Escape" });

    expect(view.getByRole("button", { name: /For founders/ })).toBeTruthy();
    expect(writes()).toEqual([]);
  });

  test("renames from the menu, and never to nothing", async () => {
    replies["PATCH /series/s1"] = { body: { data: { ...releases, name: "Releases" } } };
    const view = await openStory();

    choose(view, "Rename");
    type(field(view, "Name"), "  ");
    expect((view.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    type(field(view, "Name"), "Releases");
    fireEvent.click(view.getByRole("button", { name: "Save" }));

    await view.findByRole("button", { name: "Series: Releases" });
    expect(writes()).toEqual([{ request: "PATCH /series/s1", body: { name: "Releases" } }]);
  });

  test("switches Series from the title", async () => {
    const view = await openStory();
    await waitFor(() => expect(sent.length).toBe(2));

    fireEvent.click(view.getByRole("button", { name: "Series: Weekly releases" }));
    fireEvent.click(await view.findByRole("option", { name: "Customer calls" }));

    expect(navigations).toEqual(["push /series/s2"]);
  });

  test("names the Series and what goes with it before deleting", async () => {
    replies["DELETE /series/s1"] = { body: { data: { id: "s1" } } };
    const view = await openStory();

    choose(view, "Delete Series");
    const dialog = view.getByRole("dialog");
    expect(dialog.textContent).toContain("Delete “Weekly releases”?");
    expect(dialog.textContent).toContain("This deletes the brief and 14 memory entries. Your posts and artifacts stay.");
    fireEvent.click(view.getByRole("button", { name: "Keep Series" }));
    expect(view.queryByRole("dialog")).toBeNull();
    expect(writes()).toEqual([]);

    choose(view, "Delete Series");
    fireEvent.click(view.getByRole("button", { name: "Delete Series" }));
    await waitFor(() => expect(navigations).toEqual(["replace /series"]));
    expect(writes()).toEqual([{ request: "DELETE /series/s1" }]);
  });

  test("says so when the Series doesn't exist", async () => {
    replies["GET /series/s1"] = { status: 404, body: { message: "Series s1 not found" } };
    const view = render(<SeriesStory seriesId="s1" />);

    const link = await view.findByRole("link", { name: "See your Series" });
    expect(link.getAttribute("href")).toBe("/series");
  });
});

describe("SeriesList", () => {
  test("flags only the Series with an entry that failed", async () => {
    replies["GET /series"] = {
      body: {
        data: [
          summary("s1", "Weekly releases", { postCount: 3, lastPublishedAt: "2026-12-01T09:00:00.000Z", failedCount: 1 }),
          summary("s2", "Customer calls"),
        ],
      },
    };
    const view = render(<SeriesList />);

    const releasesRow = await view.findByRole("link", { name: /Weekly releases/ });
    expect(releasesRow.getAttribute("href")).toBe("/series/s1");
    expect(releasesRow.textContent).toContain("3 posts");
    expect(releasesRow.textContent).toContain("1 entry couldn't be written");
    const callsRow = view.getByRole("link", { name: /Customer calls/ });
    expect(callsRow.textContent).toBe("Customer callsNo posts yet");
  });

  test("loads again after a failure", async () => {
    const list = replies["GET /series"];
    replies["GET /series"] = { status: 500, body: {} };
    const view = render(<SeriesList />);

    const retry = await view.findByRole("button", { name: "Try again" });
    replies["GET /series"] = list;
    fireEvent.click(retry);

    expect(await view.findByRole("link", { name: /Weekly releases/ })).toBeTruthy();
  });
});

describe("NewSeriesForm", () => {
  test("creates the Series and replaces the form with its page", async () => {
    replies["POST /series"] = { status: 201, body: { data: { ...releases, id: "s3" } } };
    const view = render(<NewSeriesForm />);

    type(field(view, "Name"), "Weekly\nreleases");
    fireEvent.keyDown(field(view, "Name"), { key: "Enter" });
    expect(document.activeElement).toBe(field(view, "Brief (optional)"));
    fireEvent.click(view.getByRole("button", { name: "Start Series" }));

    await waitFor(() => expect(navigations).toEqual(["replace /series/s3"]));
    expect(writes()).toEqual([{ request: "POST /series", body: { name: "Weekly releases", brief: "" } }]);
  });

  test("shows the API's message when another tab took the last place", async () => {
    const message = "You have 50 Series, the most you can keep. Delete one to start another.";
    replies["POST /series"] = { status: 409, body: { code: "series.limit_reached", limit: 50, message } };
    const view = render(<NewSeriesForm />);

    type(field(view, "Name"), "One more");
    fireEvent.click(view.getByRole("button", { name: "Start Series" }));

    expect((await view.findByRole("alert")).textContent).toBe(message);
    expect(field(view, "Name").value).toBe("One more");
  });

  test("says the limit up front when the user already has 50", async () => {
    replies["GET /series"] = { body: { data: Array.from({ length: 50 }, (_, i) => summary(`s${i}`, `Series ${i}`)) } };
    const view = render(<NewSeriesForm />);

    expect((await view.findByRole("alert")).textContent).toContain("You have 50 Series");
    type(field(view, "Name"), "One more");
    expect((view.getByRole("button", { name: "Start Series" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
