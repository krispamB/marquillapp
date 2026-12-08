"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import { useBodyScrollLock } from "../lib/bodyScrollLock";
import { isSeriesEnabled } from "../lib/flags";
import type { PostDetailResponse } from "../lib/types";
import { API_BASE, readApi } from "./api";

/** How long a slow read can hold up the delete. */
const CHECK_TIMEOUT_MS = 5000;

type DialogProps = {
  isPublished: boolean;
  isDeleting: boolean;
  onClose: () => void;
  onConfirm: () => void;
};

/** Confirms deleting the post. Closed while `postId` is null. */
export default function DeleteConfirmModal({ postId, ...props }: DialogProps & { postId: string | null }) {
  return postId ? <DeletePostDialog key={postId} postId={postId} {...props} /> : null;
}

/**
 * The Series that loses this post's memory entry, read each time the dialog
 * opens. If the read fails or is slow, the post can still be deleted, with a
 * warning that an entry may go too.
 */
function useSeriesLosingEntry(postId: string) {
  const [seriesName, setSeriesName] = useState<string>();
  const [checking, setChecking] = useState(isSeriesEnabled);
  const [checkFailed, setCheckFailed] = useState(false);

  useEffect(() => {
    if (!isSeriesEnabled()) return;
    const controller = new AbortController();
    const giveUp = window.setTimeout(() => {
      controller.abort();
      setCheckFailed(true);
      setChecking(false);
    }, CHECK_TIMEOUT_MS);
    readApi<PostDetailResponse>(`${API_BASE}/posts/${encodeURIComponent(postId)}`, { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted) setSeriesName(response?.data?.memoryEntryDeletedWithPost?.seriesName);
      })
      .catch(() => { if (!controller.signal.aborted) setCheckFailed(true); })
      .finally(() => {
        window.clearTimeout(giveUp);
        if (!controller.signal.aborted) setChecking(false);
      });
    return () => {
      window.clearTimeout(giveUp);
      controller.abort();
    };
  }, [postId]);

  return { seriesName, checking, checkFailed };
}

function DeletePostDialog({ postId, isPublished, isDeleting, onClose, onConfirm }: DialogProps & { postId: string }) {
  useBodyScrollLock(true);
  const { seriesName, checking, checkFailed } = useSeriesLosingEntry(postId);

  return (
    <div className="mq-feedback-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}>
      <section className="mq-feedback-modal mq-delete-modal" role="dialog" aria-modal="true" aria-labelledby="delete-post-title">
        <button type="button" className="mq-feedback-close" onClick={onClose} disabled={isDeleting} aria-label="Close delete dialog"><X size={17} /></button>
        <div className="mq-feedback-result">
          <span className="mq-feedback-result-icon is-error"><AlertTriangle size={24} /></span>
          <span className="mq-eyebrow">Permanent action</span>
          <h2 id="delete-post-title">Delete post?</h2>
          <p>This cannot be undone.</p>
          {isPublished ? <p className="mq-delete-warning">This published post will also be removed from LinkedIn.</p> : null}
          {seriesName ? <p className="mq-delete-warning">Its memory entry in the Series “{seriesName}” will be deleted too, including anything you edited.</p> : null}
          {isPublished && checkFailed ? <p className="mq-delete-warning">We couldn’t check whether this post has a memory entry in a Series. If it does, the entry may be deleted too, including anything you edited.</p> : null}
          <div className="mq-delete-actions">
            <button type="button" className="mq-secondary-button" onClick={onClose} disabled={isDeleting}>Keep post</button>
            <button type="button" className="mq-delete-button" onClick={onConfirm} disabled={isDeleting || checking}>{isDeleting ? "Deleting…" : checking ? "Checking…" : "Delete post"}</button>
          </div>
        </div>
      </section>
    </div>
  );
}
