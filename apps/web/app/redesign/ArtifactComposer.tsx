"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ArrowUp, LoaderCircle, LockKeyhole, Orbit, PenLine, X } from "lucide-react";
import MarquillSelect from "../../components/ui/MarquillSelect";
import { StylePreset } from "../lib/types";
import DesignSystemMenu from "./DesignSystemMenu";
import FeatureLimitNotice from "./FeatureLimitNotice";
import { artifactTypeIcons, artifactTypeLabels } from "./artifactPresentation";
import type { ArtifactType } from "./artifactTypes";
import { PROMPT_MAX_LENGTH, type ArtifactComposerState } from "./useArtifactComposer";

const typeOptions: Array<{ type: ArtifactType; description: string }> = [
  { type: "POST", description: "Write a LinkedIn post" },
  { type: "POLL", description: "Start a conversation" },
  { type: "DOCUMENT", description: "Build a swipeable story" },
];

const styleOptions = [
  { value: StylePreset.PROFESSIONAL, label: "Professional" },
  { value: StylePreset.STORYTELLING, label: "Storytelling" },
  { value: StylePreset.EDUCATIONAL, label: "Educational" },
  { value: StylePreset.BOLD, label: "Bold" },
  { value: StylePreset.CONTRARIAN, label: "Contrarian" },
  { value: StylePreset.FOUNDER, label: "Founder" },
];

/** The prompt card with its type, design, voice and Research controls. State comes from `useArtifactComposer`. */
export default function ArtifactComposer({
  composer,
  placeholder,
  seriesPicker,
  seriesNote,
}: {
  composer: ArtifactComposerState;
  placeholder: string;
  /** Where the Studio chooses a Series. The Series page has none: it always writes into its own. */
  seriesPicker?: ReactNode;
  /** What Mark will read of the Series chosen there. */
  seriesNote?: ReactNode;
}) {
  const { settings, update, designSystems, isCreating, isReady, error, researchAvailable } = composer;
  const { type, prompt, withResearch, stylePreset } = settings;
  const promptRef = useRef<HTMLTextAreaElement>(null);
  // Grow the prompt with its text; CSS sets the floor (one line on phones) and the cap.
  useLayoutEffect(() => {
    const field = promptRef.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, [prompt]);

  const SelectedIcon = type ? artifactTypeIcons[type] : null;
  const selectedDesignSystem = designSystems.systems.find((system) => system.id === composer.designSystemId);

  return (
    <form
      className="mq-artifact-studio-form"
      onSubmit={(event) => { event.preventDefault(); void composer.create(); }}
    >
      <div className="mq-artifact-prompt-card">
        <label htmlFor="artifact-prompt" className="sr-only">Describe the artifact you want to create</label>
        <textarea
          id="artifact-prompt"
          ref={promptRef}
          value={prompt}
          onChange={(event) => update({ prompt: event.target.value })}
          placeholder={placeholder}
          maxLength={PROMPT_MAX_LENGTH}
          rows={1}
        />

        <div className="mq-artifact-prompt-footer">
          <div className="mq-artifact-prompt-modes">
            <button
              type="button"
              role="switch"
              aria-checked={withResearch}
              className={`mq-artifact-research-toggle${withResearch ? " is-active" : ""}${!researchAvailable ? " is-locked" : ""}`}
              onClick={() => update({ withResearch: !withResearch })}
              disabled={!researchAvailable}
              title={researchAvailable ? "Add web research" : "Research is available on paid plans"}
            >
              <span className="mq-artifact-switch" aria-hidden="true"><i /></span>
              <Orbit size={14} aria-hidden="true" />
              <span className="mq-artifact-research-label">Research</span>
              {!researchAvailable ? <LockKeyhole size={12} aria-hidden="true" /> : null}
            </button>

            {seriesPicker}

            {type && SelectedIcon ? (
              <button
                type="button"
                className="mq-artifact-type-selection"
                onClick={() => update({ type: undefined })}
                aria-label={`Cancel ${artifactTypeLabels[type]} selection`}
                title={`Cancel ${artifactTypeLabels[type]} selection`}
              >
                <span className="mq-artifact-selection-icon" aria-hidden="true">
                  <SelectedIcon className="mq-artifact-selection-type-icon" size={16} />
                  <X className="mq-artifact-selection-cancel-icon" size={14} />
                </span>
                <strong>{artifactTypeLabels[type]}</strong>
              </button>
            ) : null}
          </div>

          <div className="mq-artifact-prompt-controls">
            {type === "DOCUMENT" && designSystems.state.status === "loading" ? (
              <span className="mq-design-status" role="status">Loading designs…</span>
            ) : null}
            {type === "DOCUMENT" && selectedDesignSystem ? (
              <DesignSystemMenu
                systems={designSystems.systems}
                value={selectedDesignSystem.id}
                onChange={(designSystemId) => update({ designSystemId })}
                triggerLabel={selectedDesignSystem.name}
                triggerAriaLabel={`Design: ${selectedDesignSystem.name}`}
                createOwn
                align="end"
                disabled={isCreating}
              />
            ) : null}

            {type === "POST" ? (
              <label className="mq-artifact-studio-select">
                <PenLine size={14} />
                <span className="sr-only">Writing style</span>
                <MarquillSelect
                  value={stylePreset}
                  onChange={(value) => update({ stylePreset: value as StylePreset })}
                  options={styleOptions}
                  ariaLabel="Writing style"
                />
              </label>
            ) : null}

            <button
              type="submit"
              className={`mq-artifact-submit${isReady ? " is-ready" : ""}${isCreating ? " is-loading" : ""}`}
              disabled={!composer.canSubmit}
              aria-label="Create artifact"
              title={isReady ? "Create artifact" : "Choose a format and describe your idea"}
            >
              {isCreating ? <LoaderCircle size={18} /> : <ArrowUp size={18} />}
            </button>
          </div>
        </div>
      </div>

      {seriesNote}

      {!type ? (
        <fieldset className="mq-artifact-type-options">
          <legend className="sr-only">Choose a format</legend>
          {typeOptions.map(({ type: option, description }) => {
            const Icon = artifactTypeIcons[option];
            return (
              <button
                key={option}
                type="button"
                aria-pressed="false"
                onClick={() => {
                  update({ type: option });
                  // The row goes once a format is chosen, so focus moves on to the prompt instead of being lost.
                  promptRef.current?.focus({ preventScroll: true });
                }}
              >
                <Icon size={16} />
                <span><strong>{artifactTypeLabels[option]}</strong><small>{description}</small></span>
              </button>
            );
          })}
        </fieldset>
      ) : null}

      {typeof error === "string" ? (
        <div className="mq-artifact-create-error" role="alert">{error}</div>
      ) : error ? (
        <FeatureLimitNotice error={error} />
      ) : null}
    </form>
  );
}
