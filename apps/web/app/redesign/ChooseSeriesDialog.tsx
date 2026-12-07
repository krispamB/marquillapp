"use client";

import Link from "next/link";
import { useId } from "react";
import { BookOpen, Plus, RefreshCw, X } from "lucide-react";
import ModalDialog from "./ModalDialog";
import { fetchSeriesList } from "./seriesRequests";
import useAuthedLoad from "./useAuthedLoad";

/** Chooses a Series for an artifact. Choosing one is the whole action, so there is nothing to confirm. */
export default function ChooseSeriesDialog({
  title,
  currentId,
  onChoose,
  onClose,
}: {
  title: string;
  /** The Series it is in now, which is not offered. */
  currentId?: string;
  onChoose: (seriesId: string) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const { data: all, error, retry } = useAuthedLoad(fetchSeriesList);
  const choices = all?.filter(({ id }) => id !== currentId);

  return (
    <ModalDialog labelledBy={titleId} onDismiss={onClose}>
      <section className="mq-feedback-modal mq-choose-series">
        <header>
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="mq-icon-button" aria-label="Close" onClick={onClose}><X size={16} /></button>
        </header>
        {error ? (
          <p className="mq-choose-series-note" role="alert">
            Your Series couldn&apos;t be loaded.
            <button type="button" className="mq-quiet-button" onClick={retry}><RefreshCw size={14} aria-hidden="true" /> Try again</button>
          </p>
        ) : !choices ? (
          <p className="mq-choose-series-note" role="status">Loading your Series…</p>
        ) : choices.length ? (
          <ul>
            {choices.map(({ id, name }) => (
              <li key={id}>
                <button type="button" onClick={() => onChoose(id)}><BookOpen size={14} aria-hidden="true" /> <span>{name}</span></button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mq-choose-series-note">{currentId ? "You have no other Series." : "You have no Series yet."}</p>
        )}
        <footer><Link href="/series/new" className="mq-quiet-button"><Plus size={14} aria-hidden="true" /> New Series</Link></footer>
      </section>
    </ModalDialog>
  );
}
