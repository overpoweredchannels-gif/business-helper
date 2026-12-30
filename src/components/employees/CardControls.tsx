"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ArrowUpRight, Radio, UserRound } from "lucide-react";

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

export const profileCard =
  "group flex h-full min-h-11 w-full flex-col gap-4 rounded-2xl border border-border bg-card p-4 text-start text-foreground shadow-workspace-card transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-workspace-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transform-none sm:p-5";

export function ProfileCardBody({
  name,
  image,
  subtitle,
  status,
  fields,
  footer,
}: {
  name: string;
  image?: string | null;
  subtitle?: string | null;
  status: string;
  fields: [string, ReactNode][];
  footer?: { label: string; tone: string } | null;
}) {
  return (
    <>
      <div className="flex w-full items-start gap-3">
        <EmployeeAvatar name={name} image={image} />
        <div className="min-w-0 flex-1">
          <h2 className="break-words [overflow-wrap:anywhere] text-base font-semibold tracking-tight sm:text-lg">
            <bdi>{name}</bdi>
          </h2>
          <p className="text-sm capitalize text-body [overflow-wrap:anywhere]">{subtitle}</p>
          <span className="mt-1 inline-block rounded-full bg-muted px-2 py-0.5 text-xs font-medium capitalize">
            {status}
          </span>
        </div>
        <ArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
      </div>
      <dl className="grid w-full grid-cols-2 gap-x-2 gap-y-2 border-t border-border pt-3 text-sm">
        {fields.filter(([, value]) => value != null && value !== "" && value !== "—").map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-body">{label}</dt>
            <dd className="break-words [overflow-wrap:anywhere] font-medium tabular-nums">
              <bdi>{value || "—"}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      {footer && (
        <span
          className={`mt-auto inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${footer.tone}`}
        >
          <Radio aria-hidden className="size-3.5 shrink-0" />
          {footer.label}
        </span>
      )}
    </>
  );
}

export function CardDialog({
  title,
  onClose,
  children,
  wide,
  back,
}: {
  wide?: boolean;
  back?: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      if (node?.open) node.close();
      document.body.style.overflow = previous;
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className={`m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card text-foreground shadow-xl backdrop:bg-foreground/30 sm:p-6 ${wide ? "max-w-5xl p-3" : "max-w-lg p-5"}`}
    >
      {back && (
        <button type="button" className={control + " mb-3"} onClick={onClose}>
          ← {back}
        </button>
      )}
      <h2 className="mb-4 [overflow-wrap:anywhere] text-xl font-semibold tracking-tight">{title}</h2>
      {children}
    </dialog>
  );
}

export function CardError({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/25 bg-destructive-bg p-3 text-sm text-destructive"
    >
      <p>{text}</p>
      {onRetry && (
        <button type="button" className={control} onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}
