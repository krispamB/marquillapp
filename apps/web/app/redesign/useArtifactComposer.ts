"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { FeatureLimitExceededError, StylePreset } from "../lib/types";
import { ApiRequestError } from "./api";
import { createArtifactBody, createArtifactRequest } from "./artifactRequests";
import { storeArtifactDesignSystem, storeArtifactPrompt, type ComposerSettings } from "./artifactStudioStorage";
import type { ArtifactType } from "./artifactTypes";
import { resolveDesignSystemId } from "./designSystems";
import { fetchStorageSummary } from "./storageRequests";
import { documentCreationBlocked } from "./storageThresholds";
import useAuthedLoad from "./useAuthedLoad";
import useDesignSystems from "./useDesignSystems";

export const PROMPT_MAX_LENGTH = 2000;

const loadStorage = () => fetchStorageSummary();

/**
 * Everything behind the prompt card, for the Studio and the Series page: the
 * prompt, its settings, and starting the run. Render it with `ArtifactComposer`.
 */
export default function useArtifactComposer({
  researchAvailable,
  initialType,
  seriesId,
}: {
  researchAvailable: boolean;
  initialType?: ArtifactType;
  /** The Series the artifact is created in. */
  seriesId?: string;
}) {
  const router = useRouter();
  const [settings, setSettings] = useState<ComposerSettings>({
    type: initialType,
    prompt: "",
    withResearch: false,
    stylePreset: StylePreset.PROFESSIONAL,
  });
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<FeatureLimitExceededError | string | null>(null);
  const { data: storageSummary } = useAuthedLoad(loadStorage);
  const designSystems = useDesignSystems(settings.type === "DOCUMENT");

  const { type, prompt } = settings;
  // A failed or empty list leaves no choice to make: no id is sent and the API uses `margin`.
  const designSystemId = resolveDesignSystemId(designSystems.systems, settings.designSystemId);
  const isDocumentBlocked = type === "DOCUMENT" && storageSummary !== null && documentCreationBlocked(
    storageSummary.usedBytes,
    storageSummary.limitBytes,
    storageSummary.overQuota,
  );
  const isReady = Boolean(type && prompt.trim());
  const canSubmit = isReady && !isCreating && !isDocumentBlocked;

  const update = useCallback((change: Partial<ComposerSettings>) => {
    setSettings((current) => ({ ...current, ...change }));
    if (change.prompt !== undefined) setError((current) => (typeof current === "string" ? null : current));
  }, []);

  async function create() {
    if (!type || !canSubmit) return;
    const trimmedPrompt = prompt.trim();
    setError(null);
    setIsCreating(true);
    try {
      const response = await createArtifactRequest(createArtifactBody({
        type,
        prompt: trimmedPrompt,
        withResearch: researchAvailable && settings.withResearch,
        stylePreset: settings.stylePreset,
        designSystemId,
        seriesId,
      }));
      if (!response?.artifactId || !response.runId) {
        throw new Error("The artifact run could not be started.");
      }
      storeArtifactPrompt(response.artifactId, trimmedPrompt);
      storeArtifactDesignSystem(response.artifactId, type === "DOCUMENT" ? designSystemId : undefined);
      router.push(`/artifacts/${encodeURIComponent(response.artifactId)}?run=${encodeURIComponent(response.runId)}`);
    } catch (reason) {
      if (reason instanceof FeatureLimitExceededError) setError(reason);
      // The only thing this request looks up is the Series.
      else if (seriesId && reason instanceof ApiRequestError && reason.status === 404) {
        setError("That Series was deleted, so nothing was created.");
      } else setError(reason instanceof Error ? reason.message : "The artifact run could not be started.");
      setIsCreating(false);
    }
  }

  return {
    settings,
    update,
    researchAvailable,
    designSystems,
    designSystemId,
    storageSummary,
    isDocumentBlocked,
    isReady,
    canSubmit,
    isCreating,
    error,
    create,
  };
}

export type ArtifactComposerState = ReturnType<typeof useArtifactComposer>;
