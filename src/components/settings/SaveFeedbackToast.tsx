"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export type SaveFeedback = {
  id: number;
  kind: "success" | "error";
  message: string;
};

/**
 * Clear save confirmation for Business Settings (Umair feedback 13 Dec):
 * a toast card with an animated tick, like modern apps — a small green
 * line of text was too easy to miss. Success auto-dismisses after 4s,
 * errors after 8s and stay dismissible; the inline error detail remains
 * on the page and the user's edits are never cleared by this toast.
 * Animation is disabled under prefers-reduced-motion (globals.css).
 */
export function SaveFeedbackToast({
  feedback,
  onDismiss,
  onRetry,
  retryLabel = "Retry",
  placement = "viewport",
}: {
  feedback: SaveFeedback | null;
  onDismiss: () => void;
  onRetry?: () => void;
  retryLabel?: string;
  placement?: "viewport" | "inline";
}) {
  useEffect(() => {
    if (!feedback || onRetry) return;
    const timer = window.setTimeout(
      onDismiss,
      feedback.kind === "success" ? 4000 : 8000,
    );
    return () => window.clearTimeout(timer);
  }, [feedback, onDismiss, onRetry]);

  if (!feedback) return null;
  const success = feedback.kind === "success";
  const toast = (
    <div
      key={feedback.id}
      data-testid="settings-save-toast"
      data-kind={feedback.kind}
      role={success ? "status" : "alert"}
      aria-live={success ? "polite" : "assertive"}
      className={`animate-settingsToast flex items-center gap-3 overflow-hidden rounded-2xl border border-border bg-card p-3 pe-1 shadow-workspace-card-hover ${
        placement === "inline"
          ? "relative mt-4"
          : "fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[120] mx-auto w-auto max-w-sm sm:inset-x-auto sm:bottom-6 sm:end-6 sm:mx-0 sm:w-[22rem]"
      }`}
    >
      <span
        aria-hidden
        className={`animate-settingsPop flex size-11 shrink-0 items-center justify-center rounded-full ${
          success
            ? "bg-success text-success-foreground"
            : "bg-destructive text-destructive-foreground"
        }`}
      >
        {success ? (
          <svg viewBox="0 0 24 24" className="size-6" fill="none">
            <path
              className="settings-tick-path"
              d="M5 12.5l4.5 4.5L19 7.5"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="size-6" fill="none">
            <path
              d="M12 6v8"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <circle cx="12" cy="17.5" r="1.8" fill="currentColor" />
          </svg>
        )}
      </span>
      <div className="min-w-0 flex-1 text-sm font-semibold leading-snug text-foreground">
        <h3>{feedback.message}</h3>
        {onRetry && (
          <button type="button" onClick={onRetry} className="min-h-11 min-w-11 rounded px-2 text-primary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {retryLabel}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X aria-hidden className="size-5" />
      </button>
      {!onRetry && <span
        aria-hidden
        className={`animate-settingsToastProgress absolute inset-x-0 bottom-0 h-1 origin-left rtl:origin-right ${
          success ? "bg-success" : "bg-destructive"
        }`}
        style={{ animationDuration: success ? "4000ms" : "8000ms" }}
      />}
    </div>
  );
  // A native dialog's top layer sits above the page, so dialog callers keep
  // their error and Retry control inside the dialog.
  return placement === "inline" || typeof document === "undefined" ? toast : createPortal(toast, document.body);
}
