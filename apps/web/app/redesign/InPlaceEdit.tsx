"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";

/** Text written straight onto the page: the field grows with it, and a counter shows how much is left. */
export function PageTextField({
  label,
  value,
  onChange,
  maxLength,
  canExceed = false,
  placeholder,
  className = "",
  autoFocus = false,
  singleLine = false,
  fieldRef,
  onEnter,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  /** Takes longer text and flags the counter, where cutting a pasted text short would go unnoticed. */
  canExceed?: boolean;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  /** Still a textarea, so a long value wraps, but it holds no line breaks. */
  singleLine?: boolean;
  fieldRef?: RefObject<HTMLTextAreaElement | null>;
  /** What Enter does in a single-line field. Without it, Enter submits the form. */
  onEnter?: () => void;
}) {
  const id = useId();
  const ownRef = useRef<HTMLTextAreaElement>(null);
  const ref = fieldRef ?? ownRef;

  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
  }, [ref, value]);

  useEffect(() => {
    const field = ref.current;
    if (!autoFocus || !field) return;
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
  }, [autoFocus, ref]);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!singleLine || event.key !== "Enter" || event.nativeEvent.isComposing) return;
    if (event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    if (onEnter) onEnter();
    else event.currentTarget.form?.requestSubmit();
  }

  return (
    <div className="mq-page-text">
      <div className="mq-page-text-head">
        <label htmlFor={id}>{label}</label>
        {/* Read out always, but shown only once the limit is near. */}
        <span id={`${id}-count`} className={value.length > maxLength ? "is-over" : value.length < maxLength * 0.8 ? "mq-sr-only" : undefined}>
          {value.length.toLocaleString("en-US")} / {maxLength.toLocaleString("en-US")}
        </span>
      </div>
      <textarea
        id={id}
        ref={ref}
        rows={1}
        className={className}
        value={value}
        maxLength={canExceed ? undefined : maxLength}
        placeholder={placeholder}
        aria-describedby={`${id}-count`}
        onChange={(event) => onChange(singleLine ? event.target.value.replace(/\s*\n\s*/g, " ") : event.target.value)}
        onKeyDown={handleKeyDown}
      />
    </div>
  );
}

/**
 * Wraps fields edited where they stand: Escape cancels, Ctrl or Cmd + Enter
 * saves. It stays open with the text intact when `onSave` fails, and shows the
 * error; the caller unmounts it when it succeeds. While saving, the buttons keep
 * focus, so it isn't lost if that fails.
 */
export function InPlaceForm({
  saveLabel = "Save",
  busyLabel = "Saving…",
  cancelLabel = "Cancel",
  isSecondary = false,
  canSave = true,
  hint,
  onSave,
  onCancel,
  children,
}: {
  saveLabel?: string;
  busyLabel?: string;
  cancelLabel?: string;
  /** For a form beside a more important action. */
  isSecondary?: boolean;
  canSave?: boolean;
  hint?: string;
  onSave: () => Promise<void>;
  onCancel: () => void;
  children: ReactNode;
}) {
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!canSave || isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      await onSave();
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : "That couldn't be saved. Try again.");
      setIsSaving(false);
    }
  }

  return (
    <form
      className="mq-in-place-form"
      noValidate
      onSubmit={(event) => { event.preventDefault(); void save(); }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape" && !isSaving) onCancel();
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          void save();
        }
      }}
    >
      {children}
      {hint ? <p className="mq-in-place-hint">{hint}</p> : null}
      {error ? <p className="mq-in-place-error" role="alert">{error}</p> : null}
      <div className="mq-in-place-actions">
        <button type="submit" className={isSecondary ? "mq-secondary-button" : "mq-primary-button"} disabled={!canSave} aria-disabled={isSaving}>
          {isSaving ? busyLabel : saveLabel}
        </button>
        <button type="button" className="mq-quiet-button" aria-disabled={isSaving} onClick={() => { if (!isSaving) onCancel(); }}>{cancelLabel}</button>
      </div>
    </form>
  );
}
