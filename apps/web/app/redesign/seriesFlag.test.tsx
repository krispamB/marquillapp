import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { cleanup, render } from "@testing-library/react";
import { afterAll, afterEach, describe, expect, mock, test } from "bun:test";

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  notFound: () => { throw new Error("404"); },
}));

const { default: RedesignShell } = await import("./Shell");
const { default: LibrarySwitch } = await import("./LibrarySwitch");
const { default: SeriesLayout } = await import("../series/layout");

GlobalRegistrator.register();
const realFetch = globalThis.fetch;
const realFlag = process.env.NEXT_PUBLIC_SERIES_ENABLED;
globalThis.fetch = (async () => new Response("{}")) as unknown as typeof fetch;
afterEach(cleanup);
afterAll(async () => {
  globalThis.fetch = realFetch;
  if (realFlag === undefined) delete process.env.NEXT_PUBLIC_SERIES_ENABLED;
  else process.env.NEXT_PUBLIC_SERIES_ENABLED = realFlag;
  await GlobalRegistrator.unregister();
});

function seriesLinks() {
  const view = render(
    <RedesignShell user={{ name: "Ada Obi", email: "ada@example.com" }} accounts={[]} active="artifacts" title="Artifacts">
      <LibrarySwitch active="artifacts" />
    </RedesignShell>,
  );
  return view.queryAllByRole("link", { name: "Series" }).map((link) => link.getAttribute("href"));
}

describe("NEXT_PUBLIC_SERIES_ENABLED", () => {
  test("off: nothing links to Series, and its pages are 404s", () => {
    delete process.env.NEXT_PUBLIC_SERIES_ENABLED;
    expect(seriesLinks()).toEqual([]);
    expect(() => SeriesLayout({ children: null })).toThrow("404");
  });

  test("on: the sidebar and the phone's switch link to Series", () => {
    process.env.NEXT_PUBLIC_SERIES_ENABLED = "true";
    expect(seriesLinks()).toEqual(["/series", "/series"]);
    expect(SeriesLayout({ children: "page" })).toBe("page");
  });
});
