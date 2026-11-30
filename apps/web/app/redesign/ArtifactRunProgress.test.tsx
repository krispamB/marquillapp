import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterAll, afterEach, describe, expect, test } from "bun:test";
import ArtifactRunProgress, {
  ArtifactRunSummary,
  finishedRunLabel,
  liveRunLabel,
} from "./ArtifactRunProgress";
import type { RunState } from "./useArtifactRun";

GlobalRegistrator.register();
afterEach(cleanup);
afterAll(() => GlobalRegistrator.unregister());

const running: RunState = {
  status: "running",
  type: "POST",
  steps: [
    { step: "RESEARCH", status: "completed" },
    { step: "GENERATE", status: "active" },
  ],
  credits: 12,
  sourcesFound: 3,
};

describe("liveRunLabel", () => {
  test("names the step the backend reports as active", () => {
    expect(liveRunLabel(running, "POST")).toBe("Writing your post…");
  });

  test("falls back to the next pending step between steps", () => {
    expect(liveRunLabel({
      ...running,
      steps: [{ step: "RESEARCH", status: "completed" }, { step: "GENERATE", status: "pending" }],
    }, "POLL")).toBe("Shaping your poll…");
  });

  test("reports connection and result states", () => {
    expect(liveRunLabel({ status: "connecting", steps: [], credits: 0 })).toBe("Starting build…");
    expect(liveRunLabel({ ...running, status: "reconnecting" })).toBe("Reconnecting…");
    expect(liveRunLabel({ ...running, status: "loading-result" })).toBe("Preparing your response…");
    expect(liveRunLabel({ ...running, status: "failed" })).toBe("Build stopped");
  });
});

describe("finishedRunLabel", () => {
  test("summarizes the duration in past tense", () => {
    expect(finishedRunLabel(8_200)).toBe("Worked for 8s");
    expect(finishedRunLabel(200)).toBe("Worked for 1s");
    expect(finishedRunLabel(60_000)).toBe("Worked for 1m");
    expect(finishedRunLabel(75_400)).toBe("Worked for 1m 15s");
    expect(finishedRunLabel(undefined)).toBe("Finished");
  });
});

describe("ArtifactRunProgress", () => {
  test("shows the live step and the credits on one collapsed row", () => {
    const view = render(
      <ArtifactRunProgress run={running} artifactId="artifact-1" onRetryLoad={() => undefined} />,
    );

    const toggle = view.getByRole("button", { name: /Writing your post…/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(view.getByText("12 credits")).toBeTruthy();
    expect(view.container.querySelector(".mq-studio-thinking.is-running")).toBeTruthy();

    fireEvent.click(toggle);

    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(view.getByText("Researching sources")).toBeTruthy();
    expect(view.getByText("3 sources found")).toBeTruthy();
  });

  test("opens the failure reason by default and stops the shimmer", () => {
    const view = render(
      <ArtifactRunProgress
        run={{ ...running, status: "failed", failureReason: "Out of ideas.", failureAction: "retry-create" }}
        artifactId="artifact-1"
        onRetryLoad={() => undefined}
      />,
    );

    expect(view.getByRole("button", { name: /Build stopped/ }).getAttribute("aria-expanded")).toBe("true");
    expect(view.getByText("Out of ideas.")).toBeTruthy();
    expect(view.container.querySelector(".mq-studio-thinking.is-running")).toBeNull();
  });
});

describe("ArtifactRunSummary", () => {
  test("stays collapsed as a past-tense row and expands to the steps", () => {
    const view = render(
      <ArtifactRunSummary
        artifactType="DOCUMENT"
        summary={{
          durationMs: 8_000,
          steps: [{ step: "GENERATE", status: "completed" }, { step: "RENDER_PDF", status: "completed" }],
        }}
      />,
    );

    const toggle = view.getByRole("button", { name: /Worked for 8s/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(toggle);

    expect(view.getByText("Building your carousel")).toBeTruthy();
    expect(view.getByText("Rendering the carousel PDF")).toBeTruthy();
  });
});
