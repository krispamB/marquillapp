"use client";

import type { ActionMenuItem } from "./ActionMenu";
import SeriesPassage from "./SeriesPassage";
import { artifactDisplayTitle, artifactTypeLabels } from "./artifactPresentation";
import type { UpcomingArtifact } from "./seriesTypes";
import { formatScheduledDate } from "./types";

/** One artifact waiting in the story. It has left no memory yet, so there is nothing to read here. */
function UpcomingPassage({ artifact, actions }: { artifact: UpcomingArtifact; actions: ActionMenuItem[] }) {
  return (
    <SeriesPassage
      className={artifact.scheduledAt ? "is-scheduled" : ""}
      title={artifactDisplayTitle(artifact)}
      artifactId={artifact.id}
      actions={actions}
      facts={(
        <>
          {artifact.scheduledAt ? (
            <span className="is-mark">Scheduled for <time dateTime={artifact.scheduledAt}>{formatScheduledDate(artifact.scheduledAt)}</time></span>
          ) : <span className="is-mark">Draft</span>}
          <span>{artifactTypeLabels[artifact.type]}</span>
          {artifact.status === "GENERATING" ? <span>Mark is working on it</span> : null}
          {artifact.status === "FAILED" ? <span className="is-warning">Needs attention</span> : null}
        </>
      )}
    />
  );
}

/** The end of the story so far: what is scheduled, by date, then drafts. */
export default function SeriesUpcoming({
  items,
  hasMore,
  onMore,
  actionsFor,
}: {
  items: UpcomingArtifact[];
  hasMore: boolean;
  onMore: () => void;
  actionsFor: (artifact: UpcomingArtifact) => ActionMenuItem[];
}) {
  return (
    <section className="mq-series-ahead" aria-label="Scheduled posts and drafts">
      <ul>
        {items.map((artifact) => (
          <UpcomingPassage key={artifact.id} artifact={artifact} actions={actionsFor(artifact)} />
        ))}
      </ul>
      {hasMore ? <button type="button" className="mq-quiet-button" onClick={onMore}>Show more</button> : null}
    </section>
  );
}
