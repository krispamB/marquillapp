"use client";

import { AlertTriangle, X } from "lucide-react";
import { useBodyScrollLock } from "../lib/bodyScrollLock";
import { formatBytes } from "./formatBytes";

export default function ArtifactVersionDeleteModal({
  isOpen,
  isDeleting,
  version,
  sizeBytes,
  error,
  onClose,
  onConfirm,
}: {
  isOpen: boolean;
  isDeleting: boolean;
  version: number;
  sizeBytes?: number;
  error?: string | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  useBodyScrollLock(isOpen);
  if (!isOpen) return null;

  return (
    <div
      className="mq-feedback-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target && !isDeleting) onClose();
      }}
    >
      <section className="mq-feedback-modal mq-delete-modal" role="dialog" aria-modal="true" aria-labelledby="delete-version-title">
        <button type="button" className="mq-feedback-close" onClick={onClose} disabled={isDeleting} aria-label="Close delete dialog">
          <X size={17} />
        </button>
        <div className="mq-feedback-result">
          <span className="mq-feedback-result-icon is-error"><AlertTriangle size={24} /></span>
          <span className="mq-eyebrow">Permanent action</span>
          <h2 id="delete-version-title">Delete version {version}?</h2>
          <p>
            {typeof sizeBytes === "number"
              ? `This frees about ${formatBytes(sizeBytes)} immediately.`
              : "This version's stored files will be removed."}
          </p>
          <p>The version stays in history without its files. This cannot be undone.</p>
          <p>The Current Version and versions used by a scheduled or published post are kept.</p>
          {error ? <p className="mq-delete-error" role="alert">{error}</p> : null}
          <div className="mq-delete-actions">
            <button type="button" className="mq-secondary-button" onClick={onClose} disabled={isDeleting}>Keep version</button>
            <button type="button" className="mq-delete-button" onClick={onConfirm} disabled={isDeleting}>
              {isDeleting ? "Deleting…" : "Delete version"}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}