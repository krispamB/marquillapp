import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterAll, afterEach, describe, expect, test } from "bun:test";
import type { ArtifactSummary } from "./artifactTypes";
import { ArtifactCard, versionNote } from "./ArtifactsClient";

GlobalRegistrator.register();
afterEach(cleanup);
afterAll(() => GlobalRegistrator.unregister());

const readyArtifact: ArtifactSummary = {
  id: "artifact-1",
  type: "POST",
  title: "A ready post",
  status: "READY",
};

describe("ArtifactCard attach action", () => {
  test("shows the action for a READY artifact and forwards the artifact", () => {
    let selectedId = "";
    const view = render(
      <ArtifactCard
        artifact={readyArtifact}
        isAttachDisabled={false}
        isAttaching={false}
        onAttach={(artifact) => { selectedId = artifact.id; }}
        onDelete={() => {}}
      />,
    );

    fireEvent.click(view.getByRole("button", { name: "Attach to post" }));

    expect(selectedId).toBe("artifact-1");
  });

  test("does not show the action for a non-READY artifact", () => {
    const view = render(
      <ArtifactCard
        artifact={{ ...readyArtifact, status: "GENERATING" }}
        isAttachDisabled={false}
        isAttaching={false}
        onAttach={() => {}}
        onDelete={() => {}}
      />,
    );

    expect(view.queryByRole("button", { name: "Attach to post" })).toBeNull();
  });

  test("disables attachment while deletion is active", () => {
    const view = render(
      <ArtifactCard
        artifact={readyArtifact}
        isAttachDisabled
        isAttaching={false}
        onAttach={() => {}}
        onDelete={() => {}}
      />,
    );

    expect(view.getByRole("button", { name: "Attach to post" }).hasAttribute("disabled")).toBe(true);
  });
});

describe("ArtifactCard menu", () => {
  const card = (props: Partial<Parameters<typeof ArtifactCard>[0]>) => render(
    <ArtifactCard
      artifact={{ ...readyArtifact, series: { id: "s1", name: "Weekly releases", hasEntry: false } }}
      isAttachDisabled={false}
      isAttaching={false}
      onAttach={() => {}}
      onDelete={() => {}}
      {...props}
    />,
  );

  test("holds the Series actions and Delete, and the card links to its Series", () => {
    let deletedId = "";
    const view = card({
      seriesActions: [{ label: "Take out of Series", icon: null, onSelect: () => {} }],
      onDelete: (artifact) => { deletedId = artifact.id; },
    });

    expect(view.getByRole("link", { name: "Series: Weekly releases" }).getAttribute("href")).toBe("/series/s1");
    fireEvent.click(view.getByRole("button", { name: "Actions for A ready post" }));
    expect(view.getAllByRole("menuitem").map((item) => item.textContent?.trim())).toEqual(["Take out of Series", "Delete artifact"]);
    fireEvent.click(view.getByRole("menuitem", { name: "Delete artifact" }));
    expect(deletedId).toBe("artifact-1");
  });

  test("is only a Delete button when Series is off", () => {
    const view = card({});

    expect(view.getByRole("button", { name: "Delete A ready post" })).toBeTruthy();
    expect(view.queryByRole("button", { name: /^Actions for/ })).toBeNull();
    expect(view.queryByRole("link", { name: /Weekly releases/ })).toBeNull();
  });
});

describe("versionNote", () => {
  test("names the Current Version when no Attempt is newer", () => {
    expect(versionNote({ ...readyArtifact, currentVersion: 2 })).toBe("Current v2");
  });

  test("keeps the Current Version beside an in-flight refinement", () => {
    expect(versionNote({
      ...readyArtifact,
      status: "GENERATING",
      currentVersion: 1,
      latestAttempt: { version: 2, status: "GENERATING", runId: "run-2" },
    })).toBe("Current v1 · refining v2");
  });

  test("keeps the Current Version beside a failed refinement", () => {
    expect(versionNote({
      ...readyArtifact,
      currentVersion: 1,
      latestAttempt: { version: 2, status: "FAILED", failureCode: "internal" },
    })).toBe("Current v1 · refinement v2 failed");
  });

  test("falls back to the derived status when there is no Current Version", () => {
    expect(versionNote({
      ...readyArtifact,
      status: "FAILED",
      latestAttempt: { version: 1, status: "FAILED" },
    })).toBe("Needs attention");
  });
});

describe("ArtifactCard version note", () => {
  test("shows a failed refinement while the artifact stays READY and attachable", () => {
    const view = render(
      <ArtifactCard
        artifact={{
          ...readyArtifact,
          currentVersion: 1,
          latestAttempt: { version: 2, status: "FAILED" },
        }}
        isAttachDisabled={false}
        isAttaching={false}
        onAttach={() => {}}
        onDelete={() => {}}
      />,
    );

    expect(view.getByText("Current v1 · refinement v2 failed")).toBeTruthy();
    expect(view.getByRole("button", { name: "Attach to post" })).toBeTruthy();
  });
});
