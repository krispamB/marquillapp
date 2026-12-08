"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useBodyScrollLock } from "../lib/bodyScrollLock";

/** A modal over the page. Mount it to open it. Escape and a click outside the content call `onDismiss`. */
export default function ModalDialog({
  labelledBy,
  describedBy,
  onDismiss,
  children,
}: {
  labelledBy: string;
  describedBy?: string;
  onDismiss: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useBodyScrollLock(true);

  // A modal <dialog> keeps focus inside, and gives it back when it closes. A
  // layout effect, because it must close before React removes it to do that.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="mq-feedback-backdrop mq-modal-dialog"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onCancel={(event) => { event.preventDefault(); onDismiss(); }}
      onMouseDown={(event) => { if (event.currentTarget === event.target) onDismiss(); }}
    >
      {children}
    </dialog>
  );
}
