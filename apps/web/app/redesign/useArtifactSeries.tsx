"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, BookOpen, Undo2, X } from "lucide-react";
import type { ActionMenuItem } from "./ActionMenu";
import type { SeriesRef } from "./artifactTypes";
import ChooseSeriesDialog from "./ChooseSeriesDialog";
import ConfirmDialog from "./ConfirmDialog";
import { fetchArtifactSeries, setArtifactSeries } from "./seriesRequests";

/** The artifact an action is about. `title` is what the user sees, so never empty. */
export type SeriesTarget = { id: string; title: string; series?: SeriesRef };

type Notice = { text: string; openSeriesId?: string; isError?: boolean };

const NOTICE_MS = 8000;

/**
 * Adds artifacts to a Series, moves them and takes them out, for the library
 * and the Series page. Taking one out asks first when that deletes its memory
 * entry. Give `actions(artifact)` to its menu, and render `ui` first in the
 * page: it holds the dialogs and the notice that follows.
 */
export default function useArtifactSeries({
  onChange,
  openSeriesId,
}: {
  /** Called once the API has made the change. */
  onChange: (artifactId: string, series: SeriesRef | undefined) => void;
  /** The Series on screen, which a notice never offers to open. */
  openSeriesId?: string;
}) {
  const [choosingFor, setChoosingFor] = useState<SeriesTarget | null>(null);
  const [takingOut, setTakingOut] = useState<SeriesTarget | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function apply({ id, title, series: from }: SeriesTarget, seriesId: string | null) {
    setNotice(null);
    const series = await setArtifactSeries(id, seriesId);
    onChange(id, series);
    setNotice(series
      ? { text: `“${title}” is now in ${series.name}.`, openSeriesId: series.id === openSeriesId ? undefined : series.id }
      : { text: `“${title}” is out of ${from?.name ?? "its Series"}. It's still in Artifacts.` });
  }

  async function change(artifact: SeriesTarget, seriesId: string | null) {
    try {
      await apply(artifact, seriesId);
    } catch (reason) {
      const detail = reason instanceof Error && reason.message ? ` ${reason.message}` : "";
      setNotice({ text: `“${artifact.title}” wasn't changed.${detail}`, isError: true });
    }
  }

  /** Asks first when there is an entry to lose. The page may be behind: the artifact can have been published since it loaded. */
  async function takeOut(artifact: SeriesTarget, from: SeriesRef) {
    if (from.hasEntry) return setTakingOut(artifact);
    setNotice(null);
    let series: SeriesRef | undefined;
    try {
      series = await fetchArtifactSeries(artifact.id);
    } catch {
      setNotice({ text: `“${artifact.title}” wasn't taken out, because we couldn't check whether that deletes a memory entry. Try again in a moment.`, isError: true });
      return;
    }
    if (series?.id !== from.id) {
      onChange(artifact.id, series);
      setNotice({ text: `“${artifact.title}” had already left ${from.name}.` });
    } else if (series.hasEntry) {
      onChange(artifact.id, series);
      setTakingOut({ ...artifact, series });
    } else await change(artifact, null);
  }

  function actions(artifact: SeriesTarget): ActionMenuItem[] {
    const { series } = artifact;
    if (!series) {
      return [{ label: "Add to a Series", icon: <BookOpen size={14} />, onSelect: () => setChoosingFor(artifact) }];
    }
    return [
      { label: "Move to another Series", icon: <ArrowRight size={14} />, onSelect: () => setChoosingFor(artifact) },
      { label: "Take out of Series", icon: <Undo2 size={14} />, onSelect: () => void takeOut(artifact, series) },
    ];
  }

  const ui = (
    <>
      <div className="mq-page-notice" role={notice?.isError ? "alert" : "status"}>
        {notice ? (
          <div className={notice.isError ? "is-error" : ""}>
            <span>{notice.text}</span>
            {notice.openSeriesId ? <Link href={`/series/${encodeURIComponent(notice.openSeriesId)}`}>Open</Link> : null}
            <button type="button" className="mq-icon-button" aria-label="Dismiss" onClick={() => setNotice(null)}><X size={14} /></button>
          </div>
        ) : null}
      </div>
      {choosingFor ? (
        <ChooseSeriesDialog
          title={`${choosingFor.series ? "Move" : "Add"} “${choosingFor.title}” to`}
          currentId={choosingFor.series?.id}
          onChoose={(seriesId) => {
            setChoosingFor(null);
            void change(choosingFor, seriesId);
          }}
          onClose={() => setChoosingFor(null)}
        />
      ) : null}
      {takingOut ? (
        <ConfirmDialog
          title={`Take “${takingOut.title}” out of ${takingOut.series?.name ?? "its Series"}?`}
          body="This deletes its memory entry, including anything you edited. The artifact and its LinkedIn post stay."
          keepLabel="Keep it here"
          confirmLabel="Take it out"
          busyLabel="Taking it out…"
          onConfirm={async () => {
            await apply(takingOut, null);
            setTakingOut(null);
          }}
          onClose={() => setTakingOut(null)}
        />
      ) : null}
    </>
  );

  return { actions, change, ui };
}
