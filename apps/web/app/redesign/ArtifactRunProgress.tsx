"use client";

import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  Circle,
  LoaderCircle,
  RefreshCw,
  XCircle,
} from "lucide-react";
import type { ArtifactType, WorkflowStep } from "./artifactTypes";
import type { ProgressStep, RunState, RunSummary, StepStatus } from "./useArtifactRun";

const stepLabels: Record<WorkflowStep, string> = {
  RESOLVE_INPUT: "Understanding your brief",
  RESEARCH: "Researching sources",
  GENERATE: "Generating your artifact",
  RENDER_PDF: "Rendering the carousel PDF",
  PERSIST_VERSION: "Saving your artifact",
};

function stepLabel(step: WorkflowStep, type?: ArtifactType) {
  if (step !== "GENERATE") return stepLabels[step];
  if (type === "POST") return "Writing your post";
  if (type === "POLL") return "Shaping your poll";
  if (type === "DOCUMENT") return "Building your carousel";
  return stepLabels.GENERATE;
}

/** The words on the row while a run is live: the step the backend says it is on. */
export function liveRunLabel(run: RunState, type?: ArtifactType) {
  if (run.status === "failed") return "Build stopped";
  if (run.status === "reconnecting") return "Reconnecting…";
  if (run.status === "loading-result") return "Preparing your response…";

  const current = run.steps.find(({ status }) => status === "active" || status === "retrying")
    ?? run.steps.find(({ status }) => status === "pending");
  if (current) return `${stepLabel(current.step, type)}…`;
  if (run.steps.length) return "Preparing your response…";
  return "Starting build…";
}

/** The past-tense summary once the run has finished, e.g. "Worked for 8s". */
export function finishedRunLabel(durationMs?: number) {
  if (typeof durationMs !== "number") return "Finished";
  const seconds = Math.max(1, Math.round(durationMs / 1000));
  if (seconds < 60) return `Worked for ${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `Worked for ${minutes}m${rest ? ` ${rest}s` : ""}`;
}

function RunStepIcon({ status }: { status: StepStatus }) {
  if (status === "completed") return <Check size={12} strokeWidth={2.4} />;
  if (status === "active" || status === "retrying") return <LoaderCircle size={12} />;
  if (status === "failed") return <XCircle size={12} />;
  return <Circle size={8} />;
}

function RunSteps({
  steps,
  type,
  sourcesFound,
}: {
  steps: ProgressStep[];
  type?: ArtifactType;
  sourcesFound?: number;
}) {
  return (
    <ol className="mq-studio-run-steps">
      {steps.map(({ step, status, message }) => (
        <li key={step} className={`is-${status}`}>
          <span className="mq-studio-step-icon" aria-hidden="true"><RunStepIcon status={status} /></span>
          <span>
            <strong>{stepLabel(step, type)}</strong>
            {step === "RESEARCH" && typeof sourcesFound === "number" ? (
              <small>{sourcesFound} source{sourcesFound === 1 ? "" : "s"} found</small>
            ) : null}
            {message ? <small>{status === "retrying" ? `Retrying — ${message}` : message}</small> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** One collapsible row: the label, a chevron, then muted meta such as the credit count. */
function ThinkingRow({
  state,
  label,
  meta,
  expanded,
  onToggle,
  children,
}: {
  state: "running" | "done" | "failed";
  label: string;
  meta?: string;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const panelId = useId();
  return (
    <div className={`mq-studio-thinking is-${state}${expanded ? " is-expanded" : ""}`}>
      <button
        type="button"
        className="mq-studio-thinking-toggle"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
      >
        <span className="mq-studio-thinking-label">{label}</span>
        <ChevronDown className="mq-studio-thinking-chevron" size={14} aria-hidden="true" />
        {meta ? <small className="mq-studio-thinking-meta">{meta}</small> : null}
      </button>
      {/* A sibling status region, so step changes are announced rather than folded into the button's name. */}
      {state === "done" ? null : <span className="sr-only" role="status">{label}</span>}
      <div id={panelId} className="mq-studio-thinking-panel" hidden={!expanded}>
        {children}
      </div>
    </div>
  );
}

/** The live run: the current backend step, shimmering, with the credits spent so far. */
export default function ArtifactRunProgress({
  run,
  artifactType,
  artifactId,
  seriesId,
  onRetryLoad,
}: {
  run: RunState;
  artifactType?: ArtifactType;
  artifactId: string;
  /** The Series it is in, so that starting again stays in it. */
  seriesId?: string;
  onRetryLoad: () => void;
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isFailureCollapsed, setIsFailureCollapsed] = useState(false);
  const type = run.type ?? artifactType;
  const isFailed = run.status === "failed";
  const expanded = isFailed ? !isFailureCollapsed : isExpanded;
  const retryHref = `/artifacts/new?${new URLSearchParams({
    ...(type ? { type } : {}),
    restore: artifactId,
    ...(seriesId ? { series: seriesId } : {}),
  }).toString()}`;

  return (
    <ThinkingRow
      state={isFailed ? "failed" : "running"}
      label={liveRunLabel(run, type)}
      meta={run.credits > 0 ? `${run.credits} credits` : undefined}
      expanded={expanded}
      onToggle={() => {
        if (isFailed) setIsFailureCollapsed((current) => !current);
        else setIsExpanded((current) => !current);
      }}
    >
      {run.steps.length ? (
        <RunSteps steps={run.steps} type={type} sourcesFound={run.sourcesFound} />
      ) : !isFailed ? (
        <p className="mq-studio-thinking-note">Connecting to the run…</p>
      ) : null}

      {run.status === "reconnecting" ? (
        <p className="mq-studio-thinking-note"><RefreshCw size={12} aria-hidden="true" /> Connection interrupted. Reconnecting…</p>
      ) : null}

      {isFailed ? (
        <div className="mq-studio-run-failure">
          <p>{run.failureReason || "The run stopped before the artifact was ready."}</p>
          {run.failureAction === "retry-create" ? <Link href={retryHref}>Try again</Link> : null}
          {run.failureAction === "retry-load" ? (
            <button type="button" onClick={onRetryLoad}><RefreshCw size={13} /> Load response again</button>
          ) : null}
        </div>
      ) : null}
    </ThinkingRow>
  );
}

/** The finished run, folded to "Worked for 8s" above the version it built. */
export function ArtifactRunSummary({
  summary,
  artifactType,
}: {
  summary: RunSummary;
  artifactType?: ArtifactType;
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  return (
    <ThinkingRow
      state="done"
      label={finishedRunLabel(summary.durationMs)}
      expanded={isExpanded}
      onToggle={() => setIsExpanded((current) => !current)}
    >
      {summary.steps.length ? (
        <RunSteps steps={summary.steps} type={artifactType} sourcesFound={summary.sourcesFound} />
      ) : (
        <p className="mq-studio-thinking-note">Mark finished this version.</p>
      )}
    </ThinkingRow>
  );
}
