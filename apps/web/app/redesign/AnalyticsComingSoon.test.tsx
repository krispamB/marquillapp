import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { cleanup, render } from "@testing-library/react";
import { afterAll, afterEach, describe, expect, mock, test } from "bun:test";

GlobalRegistrator.register();

const { default: AnalyticsComingSoon } = await import("./AnalyticsComingSoon");

afterEach(cleanup);
afterAll(() => GlobalRegistrator.unregister());

describe("AnalyticsComingSoon", () => {
  test("names the section and says analytics are coming", () => {
    const view = render(<AnalyticsComingSoon />);
    expect(view.getByRole("region", { name: "LinkedIn post analytics are on the way" })).toBeTruthy();
    expect(view.getByText("Coming soon")).toBeTruthy();
  });

  test("makes no network requests", () => {
    const fetchSpy = mock(() => Promise.resolve(new Response("{}")));
    const original = globalThis.fetch;
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    try {
      render(<AnalyticsComingSoon />);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = original;
    }
  });
});
