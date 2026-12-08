import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

const navigations: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: (url: string) => { navigations.push(`push ${url}`); },
    replace: (url: string) => { navigations.push(`replace ${url}`); },
  }),
  notFound: () => { throw new Error("404"); },
}));
mock.module("@clerk/nextjs", () => ({ useAuth: () => ({ isLoaded: true }) }));

const { ArtifactStudio } = await import("./ArtifactStudioClient");
const { NewSeriesForm } = await import("./NewSeriesClient");

GlobalRegistrator.register();

const realFetch = globalThis.fetch;
const realFlag = process.env.NEXT_PUBLIC_SERIES_ENABLED;
let series: { id: string; name: string }[];
let reads: Record<string, object>;
let created: { path: string; body: Record<string, unknown> }[];
let createReply: { status: number; body: object };

beforeEach(() => {
  process.env.NEXT_PUBLIC_SERIES_ENABLED = "true";
  window.sessionStorage.clear();
  navigations.length = 0;
  created = [];
  series = [{ id: "s1", name: "Weekly releases" }, { id: "s2", name: "Customer calls" }];
  reads = {
    s1: { brief: "For founders", entryCount: 14, reads: { read: 12, skipped: 2, scheduled: 1 } },
    s2: { entryCount: 0, reads: { read: 0, skipped: 0, scheduled: 0 } },
  };
  createReply = { status: 202, body: { artifactId: "a1", runId: "r1" } };
  globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
    const path = String(input).replace(/^.*\/api\/v1/, "");
    const answer = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
    if (init.method === "POST") {
      created.push({ path, body: JSON.parse(String(init.body)) });
      if (path === "/artifacts") return answer(createReply.body, createReply.status);
      series = [...series, { id: "s3", name: "Hiring" }];
      return answer({ data: { id: "s3", name: "Hiring" } }, 201);
    }
    if (path === "/series") return answer({ data: series });
    const detail = reads[path.replace("/series/", "")];
    if (detail) return answer({ data: detail });
    if (path.startsWith("/series/")) return answer({ message: "Series not found" }, 404);
    if (path === "/storage") return answer({ data: { usedBytes: 0, limitBytes: -1, overQuota: false } });
    return answer({ data: [] });
  }) as typeof fetch;
});
afterEach(cleanup);
afterAll(async () => {
  globalThis.fetch = realFetch;
  if (realFlag === undefined) delete process.env.NEXT_PUBLIC_SERIES_ENABLED;
  else process.env.NEXT_PUBLIC_SERIES_ENABLED = realFlag;
  // React may still have work queued, which needs the DOM.
  await new Promise((resolve) => setTimeout(resolve, 20));
  await GlobalRegistrator.unregister();
});

type View = ReturnType<typeof render>;
const promptField = (view: View) =>
  view.getByLabelText("Describe the artifact you want to create") as HTMLTextAreaElement;
/** See SeriesClient.test.tsx: React looks for a changed value on keyup here. */
function type(element: HTMLTextAreaElement, value: string) {
  element.focus();
  fireEvent.change(element, { target: { value } });
  fireEvent.keyUp(element);
}
async function pick(view: View, select: RegExp, option: string) {
  fireEvent.click(view.getByRole("button", { name: select }));
  fireEvent.click(await view.findByRole("option", { name: option }));
}
const submit = (view: View) => fireEvent.click(view.getByRole("button", { name: "Create artifact" }));

describe("ArtifactStudio with Series", () => {
  test("creates in the Series the link chose, or in none once that is picked", async () => {
    const view = render(<ArtifactStudio researchAvailable initialType="POLL" initialSeriesId="s1" />);
    await view.findByRole("button", { name: "Series: Weekly releases" });
    type(promptField(view), "We shipped search");
    submit(view);
    await waitFor(() => expect(navigations).toEqual(["push /artifacts/a1?run=r1"]));
    expect(created[0].body.seriesId).toBe("s1");
    cleanup();

    const again = render(<ArtifactStudio researchAvailable initialType="POLL" initialSeriesId="s1" />);
    await again.findByRole("button", { name: "Series: Weekly releases" });
    await pick(again, /^Series/, "No Series");
    type(promptField(again), "We shipped search");
    submit(again);
    await waitFor(() => expect(created.length).toBe(2));
    expect("seriesId" in created[1].body).toBe(false);
  });

  test("falls back to no Series when the link's is gone", async () => {
    const view = render(<ArtifactStudio researchAvailable initialType="POLL" initialSeriesId="deleted" />);

    expect(await view.findByRole("button", { name: "Series: No Series" })).toBeTruthy();
  });

  test("keeps the prompt when the Series was deleted before creating", async () => {
    createReply = { status: 404, body: { message: "Series s1 not found" } };
    const view = render(<ArtifactStudio researchAvailable initialType="POLL" initialSeriesId="s1" />);
    type(promptField(view), "We shipped search");
    submit(view);

    expect((await view.findByRole("alert")).textContent).toBe("That Series was deleted, so nothing was created.");
    expect(promptField(view).value).toBe("We shipped search");
  });

  test("New Series comes back with the prompt, the settings and the new Series", async () => {
    const studio = render(<ArtifactStudio researchAvailable initialType="POST" />);
    await studio.findByRole("button", { name: "Series: No Series" });
    type(promptField(studio), "Why we hire slowly");
    fireEvent.click(studio.getByRole("switch", { name: /Research/ }));
    await pick(studio, /^Writing style/, "Founder");
    await pick(studio, /^Series/, "New Series");
    expect(navigations).toEqual(["push /series/new?from=studio"]);
    cleanup();

    const form = render(<NewSeriesForm fromStudio />);
    type(form.getByLabelText("Name") as HTMLTextAreaElement, "Hiring");
    fireEvent.click(form.getByRole("button", { name: "Start Series" }));
    await waitFor(() => expect(navigations[1]).toBe("replace /artifacts/new?series=s3"));
    cleanup();

    const back = render(<ArtifactStudio researchAvailable initialSeriesId="s3" />);
    await back.findByRole("button", { name: "Series: Hiring" });
    await waitFor(() => expect(promptField(back).value).toBe("Why we hire slowly"));
    submit(back);
    await waitFor(() => expect(created.length).toBe(2));
    expect(created[1]).toEqual({
      path: "/artifacts",
      body: expect.objectContaining({ type: "POST", withResearch: true, stylePreset: "founder", seriesId: "s3" }),
    });
    cleanup();

    // Only once: the next visit to the Studio starts empty.
    const later = render(<ArtifactStudio researchAvailable />);
    await later.findByRole("button", { name: "Series: No Series" });
    expect(promptField(later).value).toBe("");
  });

  test("cancelling New Series restores the Series that was chosen", async () => {
    const studio = render(<ArtifactStudio researchAvailable initialType="POST" initialSeriesId="s2" />);
    await studio.findByRole("button", { name: "Series: Customer calls" });
    type(promptField(studio), "What we heard");
    await pick(studio, /^Series/, "New Series");
    cleanup();

    const form = render(<NewSeriesForm fromStudio />);
    fireEvent.click(form.getByRole("button", { name: "Cancel" }));
    expect(navigations[1]).toBe("push /artifacts/new");
    cleanup();

    const back = render(<ArtifactStudio researchAvailable />);
    expect(await back.findByRole("button", { name: "Series: Customer calls" })).toBeTruthy();
    expect(promptField(back).value).toBe("What we heard");
  });

  test("says what Mark will read of the chosen Series, and of no other", async () => {
    const view = render(<ArtifactStudio researchAvailable initialType="POST" initialSeriesId="s1" />);
    await view.findByText(
      "Mark will read the brief and 12 memory entries. He'll skip 2 entries with no text. 1 scheduled post isn't included yet.",
    );

    await pick(view, /^Series/, "Customer calls");
    await view.findByText("Mark has nothing to read in this Series yet.");
    expect(view.queryByText(/12 memory entries/)).toBeNull();

    await pick(view, /^Series/, "No Series");
    expect(view.queryByText(/^Mark (will read|has nothing)/)).toBeNull();
  });

  test("creating still works when what Mark reads can't be loaded", async () => {
    reads = {};
    const view = render(<ArtifactStudio researchAvailable initialType="POLL" initialSeriesId="s1" />);
    await view.findByRole("button", { name: "Series: Weekly releases" });
    type(promptField(view), "We shipped search");
    submit(view);

    await waitFor(() => expect(created[0]?.body.seriesId).toBe("s1"));
    expect(view.queryByRole("alert")).toBeNull();
  });

  test("off: there is no picker, and a link's Series is ignored", async () => {
    delete process.env.NEXT_PUBLIC_SERIES_ENABLED;
    const view = render(<ArtifactStudio researchAvailable initialType="POLL" initialSeriesId="s1" />);

    expect(view.queryByRole("button", { name: /^Series/ })).toBeNull();
    type(promptField(view), "We shipped search");
    submit(view);
    await waitFor(() => expect(created.length).toBe(1));
    expect("seriesId" in created[0].body).toBe(false);
  });
});
