import type { StylePreset } from "../lib/types";
import type { ArtifactType } from "./artifactTypes";

const artifactPromptKey = (artifactId: string) => `marquill:artifact:${artifactId}:prompt`;

export function storeArtifactPrompt(artifactId: string, prompt: string) {
  try {
    window.sessionStorage.setItem(artifactPromptKey(artifactId), prompt);
  } catch {
    // Draft continuity is optional; a storage policy or quota must not block a run.
  }
}

export function readArtifactPrompt(artifactId: string) {
  try {
    return window.sessionStorage.getItem(artifactPromptKey(artifactId));
  } catch {
    return null;
  }
}

const artifactDesignSystemKey = (artifactId: string) => `marquill:artifact:${artifactId}:design-system`;

export function storeArtifactDesignSystem(artifactId: string, designSystemId: string | undefined) {
  try {
    if (designSystemId) window.sessionStorage.setItem(artifactDesignSystemKey(artifactId), designSystemId);
    else window.sessionStorage.removeItem(artifactDesignSystemKey(artifactId));
  } catch {
    // Draft continuity is optional; a storage policy or quota must not block a run.
  }
}

export function readArtifactDesignSystem(artifactId: string) {
  try {
    return window.sessionStorage.getItem(artifactDesignSystemKey(artifactId)) ?? undefined;
  } catch {
    return undefined;
  }
}

/** What the prompt card holds. A draft keeps all of it. */
export type ComposerSettings = {
  type?: ArtifactType;
  prompt: string;
  withResearch: boolean;
  stylePreset: StylePreset;
  designSystemId?: string;
};

export type StudioDraft = ComposerSettings & { seriesId?: string };

const STUDIO_DRAFT_KEY = "marquill:studio:draft";

/** Keeps what is in the Studio while the user is away creating a Series. */
export function storeStudioDraft(draft: StudioDraft) {
  try {
    window.sessionStorage.setItem(STUDIO_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Without storage the Studio comes back empty.
  }
}

/** The kept draft, once: reading it also removes it. */
export function takeStudioDraft(): StudioDraft | undefined {
  try {
    const stored = window.sessionStorage.getItem(STUDIO_DRAFT_KEY);
    window.sessionStorage.removeItem(STUDIO_DRAFT_KEY);
    return stored ? JSON.parse(stored) as StudioDraft : undefined;
  } catch {
    return undefined;
  }
}
