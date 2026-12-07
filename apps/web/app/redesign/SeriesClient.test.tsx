import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { MemoryEntry, SeriesDetail, SeriesSummary, UpcomingArtifact } from "./seriesTypes";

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
    "GET /series/s1/entries?page=1": { body: { data: [], page: 1, pages: 0 } },
    "GET /series/s1/upcoming?page=1": { body: { data: [], page: 1, pages: 1 } },
    "GET /storage": { body: { data: { usedBytes: 0, limitBytes: -1, overQuota: false } } },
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
  // React may still have work queued, which needs the DOM.
  await new Promise((resolve) => setTimeout(resolve, 20));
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
  async function act(view: ReturnType<typeof render>, title: string, action: string) {
    fireEvent.click(await view.findByRole("button", { name: `Actions for ${title}` }));
    fireEvent.click(view.getByRole("menuitem", { name: action }));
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
    await waitFor(() => expect(sent.map(({ request }) => request)).toContain("GET /series"));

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

  describe("scheduled posts and drafts", () => {
    const launch: UpcomingArtifact = {
      id: "a1", type: "POST", title: "Launch day", status: "READY",
      scheduledAt: "2026-12-09T09:00:00.000Z", createdAt: "2026-12-01T09:00:00.000Z",
    };
    const draft: UpcomingArtifact = { id: "a2", type: "POLL", status: "GENERATING", createdAt: "2026-12-02T09:00:00.000Z" };
    const upcoming = (data: UpcomingArtifact[], page = 1, pages = 1): Reply => ({ body: { data, page, pages } });
    const page = (number: number) => `GET /series/s1/upcoming?page=${number}`;
    /** The artifact as it is now, which taking it out reads first. */
    const current = (hasEntry: boolean): Reply =>
      ({ body: { data: { id: "a1", series: { id: "s1", name: "Weekly releases", hasEntry } } } });

    test("lists them in the API's order, a page at a time", async () => {
      replies[page(1)] = upcoming([launch], 1, 2);
      replies[page(2)] = upcoming([draft], 2, 2);
      const view = await openStory();

      fireEvent.click(await view.findByRole("button", { name: "Show more" }));
      const second = await view.findByRole("link", { name: "Untitled poll" });

      expect(second.closest("li")?.textContent).toContain("DraftPollMark is working on it");
      const rows = view.getAllByRole("listitem");
      expect(rows.map((row) => row.querySelector("h2")?.textContent)).toEqual(["Launch day", "Untitled poll"]);
      expect(rows[0].textContent).toContain("Scheduled for");
      expect(view.queryByRole("button", { name: "Show more" })).toBeNull();
    });

    test("keeps the composer when the list fails, and loads it again", async () => {
      replies[page(1)] = { status: 500, body: {} };
      const view = await openStory();

      const retry = await view.findByRole("button", { name: "Try again" });
      expect(view.getByPlaceholderText("What happens next?")).toBeTruthy();
      replies[page(1)] = upcoming([launch]);
      fireEvent.click(retry);

      expect(await view.findByRole("link", { name: "Launch day" })).toBeTruthy();
    });

    test("takes one out without asking", async () => {
      replies[page(1)] = upcoming([launch]);
      replies["GET /artifacts/a1"] = current(false);
      replies["PUT /artifacts/a1/series"] = { body: { data: { id: "a1" } } };
      const view = await openStory();
      await view.findByRole("link", { name: "Launch day" });
      replies[page(1)] = upcoming([]);

      await act(view, "Launch day", "Take out of Series");

      await view.findByText("“Launch day” is out of Weekly releases. It's still in Artifacts.");
      // Counted, because a failed try with an element makes Bun print the whole DOM, which takes longer than the test may.
      await waitFor(() => expect(view.queryAllByRole("link", { name: "Launch day" }).length).toBe(0));
      expect(writes()).toEqual([{ request: "PUT /artifacts/a1/series", body: { seriesId: null } }]);
    });

    test("moves one to another Series, which the notice opens", async () => {
      replies[page(1)] = upcoming([launch]);
      replies["PUT /artifacts/a1/series"] = { body: { data: { id: "a1", series: { id: "s2", name: "Customer calls" } } } };
      const view = await openStory();

      await act(view, "Launch day", "Move to another Series");
      const dialog = view.getByRole("dialog");
      await within(dialog).findByRole("button", { name: "Customer calls" });
      expect(within(dialog).queryByRole("button", { name: "Weekly releases" })).toBeNull();
      fireEvent.click(within(dialog).getByRole("button", { name: "Customer calls" }));

      await view.findByText("“Launch day” is now in Customer calls.");
      expect(view.getByRole("link", { name: "Open" }).getAttribute("href")).toBe("/series/s2");
      expect(writes()).toEqual([{ request: "PUT /artifacts/a1/series", body: { seriesId: "s2" } }]);
    });

    test("says so when a change fails, and keeps the row", async () => {
      replies[page(1)] = upcoming([launch]);
      replies["GET /artifacts/a1"] = current(false);
      replies["PUT /artifacts/a1/series"] = { status: 503, body: { message: "Try again soon." } };
      const view = await openStory();

      await act(view, "Launch day", "Take out of Series");

      expect((await view.findByRole("alert")).textContent).toContain("“Launch day” wasn't changed. Try again soon.");
      expect(view.getByRole("link", { name: "Launch day" })).toBeTruthy();
    });

    test("asks before taking one out that was published after the page loaded", async () => {
      replies[page(1)] = upcoming([launch]);
      replies["GET /artifacts/a1"] = current(true);
      const view = await openStory();

      await act(view, "Launch day", "Take out of Series");

      expect((await view.findByRole("dialog")).textContent).toContain("This deletes its memory entry");
      expect(writes()).toEqual([]);
    });

    test("changes nothing when it can't check for an entry", async () => {
      replies[page(1)] = upcoming([launch]);
      replies["GET /artifacts/a1"] = { status: 503, body: {} };
      const view = await openStory();

      await act(view, "Launch day", "Take out of Series");

      expect((await view.findByRole("alert")).textContent).toContain("“Launch day” wasn't taken out");
      expect(writes()).toEqual([]);
    });

    test("leaves an artifact alone that has moved to another Series meanwhile", async () => {
      replies[page(1)] = upcoming([launch]);
      replies["GET /artifacts/a1"] = { body: { data: { id: "a1", series: { id: "s2", name: "Customer calls", hasEntry: false } } } };
      const view = await openStory();

      await act(view, "Launch day", "Take out of Series");

      await view.findByText("“Launch day” had already left Weekly releases.");
      expect(writes()).toEqual([]);
    });

    test("adds an existing artifact, even from another Series, but not one already here", async () => {
      replies["GET /artifacts?page=1"] = {
        body: {
          data: [
            { id: "a1", type: "POST", title: "Launch day", status: "READY", series: { id: "s1", name: "Weekly releases" } },
            { id: "a3", type: "POST", title: "What we heard", status: "FAILED", series: { id: "s2", name: "Customer calls" } },
          ],
          page: 1, pages: 1, total: 2,
        },
      };
      replies["PUT /artifacts/a3/series"] = { body: { data: { id: "a3", series: { id: "s1", name: "Weekly releases" } } } };
      const view = await openStory();

      fireEvent.click(view.getByRole("button", { name: "Add an existing artifact" }));
      const here = await view.findByRole("button", { name: /Launch day/ }) as HTMLButtonElement;
      const elsewhere = view.getByRole("button", { name: /What we heard/ });
      expect(here.disabled).toBe(true);
      expect(elsewhere.textContent).toContain("In Customer calls. Choosing it moves it here.");
      fireEvent.click(elsewhere);

      await view.findByText("“What we heard” is now in Weekly releases.");
      expect(writes()).toEqual([{ request: "PUT /artifacts/a3/series", body: { seriesId: "s1" } }]);
    });
  });

  describe("published posts", () => {
    /** Entry `n` was published on day `n`, so a higher one is newer. */
    const entry = (n: number, extra: Partial<MemoryEntry> = {}): MemoryEntry => ({
      id: `e${n}`,
      status: "WRITTEN",
      publishedAt: new Date(Date.UTC(2026, 0, n, 12)).toISOString(),
      whatItSaid: `Said ${n}.`,
      howItWasTold: `Told ${n}.`,
      canRetry: false,
      artifact: { id: `a${n}`, type: "POST", title: `Post ${n}`, deleted: false },
      publications: [{ postId: `p${n}`, accountName: "Ada", publishedAt: new Date(Date.UTC(2026, 0, n, 12)).toISOString() }],
      ...extra,
    });
    /** `count` entries, newest first, in the API's pages of 20. */
    function publish(entries: MemoryEntry[]) {
      const pages = Math.ceil(entries.length / 20);
      for (let page = 1; page <= Math.max(1, pages); page += 1) {
        replies[`GET /series/s1/entries?page=${page}`] = { body: { data: entries.slice((page - 1) * 20, page * 20), page, pages } };
      }
      replies["GET /series"] = {
        body: {
          data: [
            summary("s1", "Weekly releases", {
              postCount: entries.length,
              failedCount: entries.filter(({ status }) => status === "FAILED").length,
            }),
            summary("s2", "Customer calls"),
          ],
        },
      };
    }
    const many = (count: number) => Array.from({ length: count }, (_, i) => entry(count - i));
    const titles = (view: ReturnType<typeof render>) =>
      within(view.getByRole("region", { name: "Published posts" })).getAllByRole("heading").map(({ textContent }) => textContent);
    const row = (view: ReturnType<typeof render>, title: string) => view.getByRole("heading", { name: title }).closest("li")!;

    test("shows the newest, oldest first, and unfolds the rest in steps across the API's pages", async () => {
      const entries = many(27);
      entries[25] = entry(2, { status: "FAILED" });
      publish(entries);
      const view = await openStory();

      const fold = await view.findByRole("button", { name: /^23 earlier posts/ });
      expect(fold.textContent).toBe("23 earlier posts. 1 entry couldn't be written. Show 10");
      expect(titles(view)).toEqual(["Post 24", "Post 25", "Post 26", "Post 27"]);
      fireEvent.click(fold);
      expect(titles(view)[0]).toBe("Post 14");
      expect(sent.some(({ request }) => request.endsWith("entries?page=2"))).toBe(false);

      fireEvent.click(view.getByRole("button", { name: /^13 earlier posts/ }));
      await waitFor(() => expect(titles(view).length).toBe(24));
      const last = view.getByRole("button", { name: /^3 earlier posts/ });
      expect(last.textContent).toBe("3 earlier posts. 1 entry couldn't be written. Show all");
      fireEvent.click(last);
      await waitFor(() => expect(titles(view).length).toBe(27));
      expect(titles(view)[0]).toBe("Post 1");
      fireEvent.click(view.getByRole("button", { name: "Fold earlier posts" }));
      expect(titles(view).length).toBe(4);
    });

    test("marks where Mark starts reading once there are more than 50 entries", async () => {
      publish(many(55));
      const view = await openStory();

      fireEvent.click(await view.findByRole("button", { name: /^51 earlier posts/ }));
      for (const count of [24, 34, 44, 55]) {
        fireEvent.click(await view.findByRole("button", { name: /^\d+ earlier posts/ }));
        await waitFor(() => expect(titles(view).length).toBe(count));
      }
      expect(view.getByText(/^Mark reads from here on/).nextElementSibling?.querySelector("h2")?.textContent).toBe("Post 6");
    });

    test("keeps what is shown when older posts fail to load", async () => {
      publish(many(30));
      replies["GET /series/s1/entries?page=2"] = { status: 500, body: {} };
      const view = await openStory();

      fireEvent.click(await view.findByRole("button", { name: /^26 earlier posts/ }));
      fireEvent.click(view.getByRole("button", { name: /^16 earlier posts/ }));
      const retry = await view.findByRole("button", { name: "Try again" });
      expect(titles(view).length).toBe(20);
      publish(many(30));
      fireEvent.click(retry);

      await waitFor(() => expect(titles(view).length).toBe(24));
    });

    test("lets the user act only on what each entry allows", async () => {
      publish([
        entry(6, { status: "WRITING", whatItSaid: undefined }),
        entry(5, { status: "FAILED", whatItSaid: undefined, canRetry: false }),
        entry(4, { status: "DELETED", whatItSaid: undefined }),
        entry(3, { artifact: { id: "a3", type: "POLL", title: "Post 3", deleted: true } }),
        entry(2, {
          artifact: undefined, publications: [], publishedAt: "2026-01-02T00:00:00.000Z",
          pasted: { link: "https://www.linkedin.com/posts/x" },
        }),
      ]);
      const view = await openStory();
      await view.findByRole("heading", { name: "Post 3" });
      /** What the row's menu offers. */
      const menu = (title: string) => {
        const trigger = within(row(view, title)).getByRole("button", { name: `Actions for ${title}` });
        fireEvent.click(trigger);
        const items = view.getAllByRole("menuitem").map((item) => item.textContent?.trim());
        fireEvent.click(trigger);
        return items;
      };

      expect(row(view, "Post 6").textContent).toContain("Mark is writing this entry.");
      expect(row(view, "Post 5").textContent).toContain("Mark couldn't write this entry, so he skips it.");
      expect(view.queryByRole("button", { name: "Try again" })).toBeNull();
      expect(row(view, "Post 4").textContent).toContain("Entry deleted. Mark doesn't read this post.");
      expect(menu("Post 6")).toEqual(["Move to another Series", "Take out of Series", "Delete entry"]);
      expect(menu("Post 4")).toEqual(["Move to another Series", "Take out of Series"]);

      // Gone from the library, so it can't be opened, moved or taken out.
      expect(row(view, "Post 3").textContent).toContain("Artifact deleted");
      expect(row(view, "Post 3").textContent).toContain("Said 3.");
      expect(within(row(view, "Post 3")).queryByRole("link", { name: "Post 3" })).toBeNull();
      expect(menu("Post 3")).toEqual(["Edit entry", "Delete entry"]);

      const pasted = row(view, "Post from elsewhere");
      expect(pasted.textContent).toContain("Added by hand");
      expect(pasted.querySelector("time")?.textContent).toBe(
        new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date("2026-01-02")),
      );
      expect(menu("Post from elsewhere")).toEqual(["Edit entry", "Delete entry"]);
    });

    test("links each account a post was published to", async () => {
      publish([entry(9, {
        publications: [
          { postId: "p1", accountName: "Ada", publishedAt: "2026-01-09T12:00:00.000Z", url: "https://www.linkedin.com/feed/update/1" },
          { postId: "p2", accountName: "Acme", publishedAt: "2026-01-20T12:00:00.000Z", url: "https://www.linkedin.com/feed/update/2" },
        ],
      })]);
      const view = await openStory();

      const ada = await view.findByRole("link", { name: /^Ada ?, open on LinkedIn$/ });
      expect(ada.getAttribute("href")).toBe("https://www.linkedin.com/feed/update/1");
      // The second account got it on another day, so it says which.
      expect(view.getByRole("link", { name: /^Acme, .*20.*open on LinkedIn$/ }).getAttribute("href")).toBe("https://www.linkedin.com/feed/update/2");
    });

    test("tries a failed entry again, and reads the Series' counts again", async () => {
      publish([entry(1, { status: "FAILED", whatItSaid: undefined, canRetry: true })]);
      replies["POST /series/s1/entries/e1/retry"] = {
        status: 202, body: { data: entry(1, { status: "WRITING", whatItSaid: undefined }) },
      };
      const view = await openStory();
      const retry = await view.findByRole("button", { name: "Try again" });
      replies["GET /series/s1"] = { body: { data: { ...releases, entryCount: 3 } } };
      fireEvent.click(retry);

      await view.findByText("Mark is writing this entry.");
      expect(document.activeElement).toBe(row(view, "Post 1"));
      expect(writes()).toEqual([{ request: "POST /series/s1/entries/e1/retry" }]);
      await waitFor(() => expect(sent.filter(({ request }) => request === "GET /series/s1").length).toBe(2));
      choose(view, "Delete Series");
      await waitFor(() => expect(view.getByRole("dialog").textContent).toContain("3 memory entries"));
    });

    test("stops offering a retry when the post's text is gone", async () => {
      publish([entry(1, { status: "FAILED", whatItSaid: undefined, canRetry: true })]);
      replies["POST /series/s1/entries/e1/retry"] = { status: 409, body: { code: "series.source_unavailable", message: "Gone" } };
      const view = await openStory();
      fireEvent.click(await view.findByRole("button", { name: "Try again" }));

      expect((await view.findByRole("alert")).textContent).toContain("nothing to write from");
      expect(view.queryByRole("button", { name: "Try again" })).toBeNull();
    });

    test("asks before taking out a post that has an entry", async () => {
      publish([entry(1)]);
      replies["PUT /artifacts/a1/series"] = { status: 503, body: { message: "Try again soon." } };
      const view = await openStory();

      await act(view, "Post 1", "Take out of Series");
      const dialog = view.getByRole("dialog");
      expect(dialog.textContent).toContain("This deletes its memory entry, including anything you edited.");
      expect(writes()).toEqual([]);
      fireEvent.click(within(dialog).getByRole("button", { name: "Take it out" }));
      expect((await within(dialog).findByRole("alert")).textContent).toBe("Try again soon.");

      replies["PUT /artifacts/a1/series"] = { body: { data: { id: "a1" } } };
      publish([]);
      fireEvent.click(within(dialog).getByRole("button", { name: "Take it out" }));
      await view.findByText(/^Nothing in this Series is published yet/);
      expect(view.queryByRole("dialog")).toBeNull();
    });

    test("takes out a post whose entry is deleted without asking, and moves one with an entry without asking", async () => {
      publish([entry(2), entry(1, { status: "DELETED", whatItSaid: undefined })]);
      replies["GET /artifacts/a1"] = { body: { data: { id: "a1", series: { id: "s1", name: "Weekly releases", hasEntry: false } } } };
      replies["PUT /artifacts/a1/series"] = { body: { data: { id: "a1" } } };
      replies["PUT /artifacts/a2/series"] = { body: { data: { id: "a2", series: { id: "s2", name: "Customer calls", hasEntry: true } } } };
      const view = await openStory();

      await act(view, "Post 1", "Take out of Series");
      await view.findByText(/^“Post 1” is out of Weekly releases/);
      await act(view, "Post 2", "Move to another Series");
      fireEvent.click(await within(view.getByRole("dialog")).findByRole("button", { name: "Customer calls" }));
      await view.findByText("“Post 2” is now in Customer calls.");
    });

    test("edits both texts in place, and requires what it said", async () => {
      publish([entry(1)]);
      replies["PATCH /series/s1/entries/e1"] = { body: { data: entry(1, { whatItSaid: "Search shipped.", howItWasTold: undefined }) } };
      const view = await openStory();

      fireEvent.click(await view.findByRole("button", { name: /Told 1\./ }));
      expect(document.activeElement).toBe(field(view, "How it was told (optional)"));
      type(field(view, "How it was told (optional)"), "");
      type(field(view, "What it said"), "  ");
      expect((view.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
      type(field(view, "What it said"), "Search shipped.");
      expect(view.getByText("15 / 600")).toBeTruthy();
      fireEvent.click(view.getByRole("button", { name: "Save" }));

      await view.findByRole("button", { name: /Search shipped\./ });
      expect(writes()).toEqual([
        { request: "PATCH /series/s1/entries/e1", body: { whatItSaid: "Search shipped.", howItWasTold: "" } },
      ]);
      await waitFor(() => expect(document.activeElement?.textContent).toBe("Add how it was told."));
    });

    test("leaves the entry as it was on Escape, and gives focus back", async () => {
      publish([entry(1)]);
      const view = await openStory();

      fireEvent.click(await view.findByRole("button", { name: /Said 1\./ }));
      type(field(view, "What it said"), "Never mind");
      fireEvent.keyDown(field(view, "What it said"), { key: "Escape" });

      await waitFor(() => expect(document.activeElement?.textContent).toContain("Said 1."));
      expect(writes()).toEqual([]);
    });

    test("keeps what the user types when Mark finishes meanwhile, and their save wins", async () => {
      publish([entry(2, { status: "FAILED", whatItSaid: undefined, howItWasTold: undefined }), entry(1, { status: "WRITING", whatItSaid: undefined, howItWasTold: undefined })]);
      replies["PATCH /series/s1/entries/e1"] = { body: { data: entry(1, { whatItSaid: "Mine.", howItWasTold: undefined }) } };
      replies["PUT /artifacts/a2/series"] = { body: { data: { id: "a2", series: { id: "s2", name: "Customer calls", hasEntry: true } } } };
      const view = await openStory();
      await view.findByRole("heading", { name: "Post 1" });

      fireEvent.click(within(row(view, "Post 1")).getByRole("button", { name: "Write it yourself" }));
      expect(field(view, "What it said").value).toBe("");
      type(field(view, "What it said"), "Mine.");
      // Moving another post reads the timeline again, with Mark's finished text in it.
      publish([entry(1, { whatItSaid: "Mark's." })]);
      await act(view, "Post 2", "Move to another Series");
      fireEvent.click(await within(view.getByRole("dialog")).findByRole("button", { name: "Customer calls" }));
      await waitFor(() => expect(row(view, "Post 1").className).toContain("is-written"));
      expect(field(view, "What it said").value).toBe("Mine.");
      fireEvent.click(view.getByRole("button", { name: "Save" }));

      await view.findByRole("button", { name: /Mine\./ });
      expect(writes().at(-1)?.body).toEqual({ whatItSaid: "Mine.", howItWasTold: "" });
    });

    test("keeps the typed text through a fold, and when the entry was deleted somewhere else", async () => {
      publish(many(8));
      replies["PATCH /series/s1/entries/e1"] = { status: 404, body: { message: "Memory Entry not found" } };
      const view = await openStory();
      fireEvent.click(await view.findByRole("button", { name: /^4 earlier posts/ }));
      fireEvent.click(view.getByRole("button", { name: /Said 1\./ }));
      type(field(view, "What it said"), "Mine.");
      fireEvent.click(view.getByRole("button", { name: "Fold earlier posts" }));
      fireEvent.click(view.getByRole("button", { name: /^4 earlier posts/ }));

      fireEvent.click(view.getByRole("button", { name: "Save" }));
      expect((await view.findByRole("alert")).textContent).toContain("deleted somewhere else");
      expect(field(view, "What it said").value).toBe("Mine.");
    });

    test("deletes an artifact's entry after asking, and keeps its post", async () => {
      publish([entry(1)]);
      replies["DELETE /series/s1/entries/e1"] = { body: { data: { id: "e1" } } };
      const view = await openStory();

      await act(view, "Post 1", "Delete entry");
      const dialog = view.getByRole("dialog");
      expect(dialog.textContent).toContain("The post stays, and Mark won't know about it");
      expect(writes()).toEqual([]);
      fireEvent.click(within(dialog).getByRole("button", { name: "Delete entry" }));

      await view.findByText("Entry deleted. Mark doesn't read this post.");
      expect(view.queryByText("Said 1.")).toBeNull();
      expect(view.queryByRole("dialog")).toBeNull();
    });

    test("takes a pasted post off the page with its entry, even if it was already deleted", async () => {
      const pasted = (n: number) => entry(n, { artifact: undefined, publications: [], pasted: {} });
      publish([entry(3), pasted(2), entry(1)]);
      replies["DELETE /series/s1/entries/e2"] = { status: 404, body: { message: "Memory Entry not found" } };
      const view = await openStory();

      await act(view, "Post from elsewhere", "Delete entry");
      publish([entry(3), entry(1)]);
      fireEvent.click(within(view.getByRole("dialog")).getByRole("button", { name: "Delete entry" }));

      await waitFor(() => expect(titles(view)).toEqual(["Post 1", "Post 3"]));
      await waitFor(() => expect(document.activeElement === row(view, "Post 3")).toBe(true));
    });
  });

  test("writes the next one into this Series", async () => {
    replies["POST /artifacts"] = { status: 202, body: { artifactId: "a9", runId: "r9" } };
    const view = await openStory();

    type(view.getByPlaceholderText("What happens next?") as HTMLTextAreaElement, "We shipped search");
    fireEvent.click(view.getByRole("button", { name: /^Poll/ }));
    expect(view.queryByRole("button", { name: /^Series$/ })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Create artifact" }));

    await waitFor(() => expect(navigations).toEqual(["push /artifacts/a9?run=r9"]));
    expect(writes()).toEqual([{
      request: "POST /artifacts",
      body: expect.objectContaining({ type: "POLL", seriesId: "s1" }),
    }]);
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
