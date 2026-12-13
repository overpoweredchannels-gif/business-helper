"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { UserRound } from "lucide-react";

export const control = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-input bg-card px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
export const primary = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
export const input = "min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 sm:text-sm";

export function EmployeeAvatar({ name, image }: { name: string; image?: string | null }) {
  const validImage = image && (/^https:\/\//i.test(image) || image.startsWith("/") && !image.startsWith("//"));
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]?.toUpperCase()).join("");
  return (
    <span aria-hidden="true" className="relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-primary-light text-lg font-semibold text-primary">
      {initials || <UserRound className="size-6" />}
      {validImage && (
        // The photo URL may belong to the customer's own storage.
        // eslint-disable-next-line @next/next/no-img-element
        <img key={image} src={image} alt="" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover" onError={(event) => { event.currentTarget.style.display = "none"; }} />
      )}
    </span>
  );
}

export function CardDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    return () => { if (node?.open) node.close(); };
  }, []);
  return (
    <dialog ref={dialog} aria-label={title}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-5 text-foreground shadow-xl backdrop:bg-foreground/30 sm:p-6">
      <h2 className="mb-4 text-xl font-semibold tracking-tight">{title}</h2>
      {children}
    </dialog>
  );
}

export function CardError({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/25 bg-destructive-bg p-3 text-sm text-destructive">
      <p>{text}</p>
      {onRetry && <button type="button" className={control} onClick={onRetry}>Retry</button>}
    </div>
  );
}
