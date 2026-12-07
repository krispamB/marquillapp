"use client";

import { AlertTriangle } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { useBodyScrollLock } from "../lib/bodyScrollLock";

/**
 * Asks before something that can't be undone. Mount it to open it. It stays
 * open while `onConfirm` runs, and shows the error if that fails; the caller
 * unmounts it when it succeeds.
 */
export default function ConfirmDialog({
  title,
  body,
  keepLabel,
  confirmLabel,
  busyLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  body: string;
  keepLabel: string;
  confirmLabel: string;
  busyLabel: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const titleId = useId();
  const bodyId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useBodyScrollLock(true);

  // A modal <dialog> keeps focus inside, and gives it back when it closes. A
  // layout effect, because it must close before React removes it to do that.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  function dismiss() {
    if (!isBusy) onClose();
  }

  async function confirm() {
    setIsBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : "That didn't work. Try again.");
      setIsBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      className="mq-feedback-backdrop mq-confirm-dialog"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onMouseDown={(event) => { if (event.currentTarget === event.target) dismiss(); }}
    >
      <section className="mq-feedback-modal mq-delete-modal">
        <div className="mq-feedback-result">
          <span className="mq-feedback-result-icon is-error"><AlertTriangle size={24} /></span>
          <h2 id={titleId}>{title}</h2>
          <p id={bodyId}>{body}</p>
          {error ? <p className="mq-delete-error" role="alert">{error}</p> : null}
          <div className="mq-delete-actions">
            <button type="button" className="mq-secondary-button" disabled={isBusy} onClick={dismiss}>{keepLabel}</button>
            <button type="button" className="mq-delete-button" disabled={isBusy} onClick={() => void confirm()}>
              {isBusy ? busyLabel : confirmLabel}
            </button>
          </div>
        </div>
      </section>
    </dialog>
  );
}
