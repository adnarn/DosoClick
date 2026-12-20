import { useEffect, useId, useRef, useState } from "react";
import { MessageSquareWarning } from "lucide-react";

export const ReasonModal = ({
  open,
  title,
  message,
  reasonLabel = "Reason",
  placeholder = "Enter a reason",
  minLength = 10,
  confirmLabel = "Submit",
  cancelLabel = "Cancel",
  loadingLabel,
  loading = false,
  onConfirm,
  onCancel,
}) => {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const titleId = useId();
  const descriptionId = useId();
  const errorId = useId();
  const inputId = useId();
  const dialogRef = useRef(null);
  const textareaRef = useRef(null);
  const previousFocusRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setReason("");
    setError("");
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;

    previousFocusRef.current = document.activeElement;
    const focusTarget = textareaRef.current || dialogRef.current;
    focusTarget?.focus?.();

    return () => {
      const previous = previousFocusRef.current;
      if (
        previous &&
        typeof previous.focus === "function" &&
        document.contains(previous)
      ) {
        previous.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;

    const handleKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (!loading) onCancel?.();
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [loading, onCancel, open]);

  if (!open) return null;

  const handleSubmit = (event) => {
    event.preventDefault();
    if (loading) return;

    const trimmed = reason.trim();
    if (!trimmed) {
      setError("A reason is required.");
      return;
    }
    if (trimmed.length < minLength) {
      setError(`Reason must be at least ${minLength} characters.`);
      return;
    }

    setError("");
    onConfirm?.(trimmed);
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
        aria-hidden="true"
        onClick={() => {
          if (!loading) onCancel?.();
        }}
      />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={message ? descriptionId : undefined}
        tabIndex={-1}
        className="relative z-10 w-full max-w-lg rounded-xl bg-white p-5 shadow-xl outline-none dark:bg-slate-900 sm:p-6"
      >
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 rounded-full bg-amber-100 p-2.5 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400">
            <MessageSquareWarning className="h-5 w-5" aria-hidden="true" />
          </div>

          <div className="min-w-0 flex-1">
            <h2
              id={titleId}
              className="text-lg font-semibold text-slate-900 dark:text-slate-50"
            >
              {title}
            </h2>
            {message && (
              <div
                id={descriptionId}
                className="mt-2 text-sm text-slate-600 dark:text-slate-300"
              >
                {message}
              </div>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5" noValidate>
          <label
            htmlFor={inputId}
            className="block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            {reasonLabel}
            <span className="ml-1 text-red-600 dark:text-red-400" aria-hidden="true">
              *
            </span>
          </label>
          <textarea
            ref={textareaRef}
            id={inputId}
            name="reason"
            rows={4}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              if (error) setError("");
            }}
            placeholder={placeholder}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            required
            className={`mt-1.5 block w-full resize-y rounded-lg border px-3 py-2 text-sm text-slate-900 shadow-sm outline-none transition-colors placeholder:text-slate-400 focus:ring-2 dark:bg-slate-800 dark:text-slate-50 dark:placeholder:text-slate-500 ${
              error
                ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                : "border-slate-300 focus:border-blue-500 focus:ring-blue-500 dark:border-slate-600"
            }`}
          />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Minimum {minLength} characters.
          </p>
          {error && (
            <p
              id={errorId}
              role="alert"
              className="mt-2 text-sm font-medium text-red-600 dark:text-red-400"
            >
              {error}
            </p>
          )}

          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onCancel}
              disabled={loading}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {cancelLabel}
            </button>
            <button
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:focus-visible:ring-offset-slate-900"
            >
              {loading ? loadingLabel || `${confirmLabel}...` : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ReasonModal;
