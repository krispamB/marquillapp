"use client";

import { AlertTriangle } from "lucide-react";
import { useId, useState } from "react";
import ModalDialog from "./ModalDialog";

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
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    <ModalDialog labelledBy={titleId} describedBy={bodyId} onDismiss={dismiss}>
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
    </ModalDialog>
  );
}
