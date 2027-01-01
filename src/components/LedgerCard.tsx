import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { formatBooksMoney as money } from "@/lib/tradeos/formatters";

export function LedgerCard({ name, amount, supplier, customerId, open, loading = false, children }: {
  name: string;
  amount?: number;
  supplier?: boolean;
  customerId?: string;
  loading?: boolean;
  open: () => void;
  children: ReactNode;
}) {
  const [label, tone] = amount === undefined ? [loading ? "Loading balance" : "Balance unavailable", "text-body"]
    : amount < 0 ? ["Advance", "text-advance"]
    : amount === 0 ? ["Settled", "text-settled"]
    : supplier ? ["To pay", "text-payable"] : ["To collect", "text-collect"];
  return (
    <li className="flex min-w-0">
      <button type="button" data-customer-id={customerId} onClick={open}
        className={`${tone} group flex w-full flex-col items-start gap-3 rounded-2xl border border-border border-l-4 border-l-current bg-card p-5 text-left whitespace-normal shadow-sm transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring [overflow-wrap:anywhere] ${tone}`}>
        <span className="flex w-full items-start justify-between gap-2">
          <strong className="text-2xl font-extrabold leading-tight text-foreground group-hover:underline">{name}</strong>
          <ChevronRight aria-hidden className="size-6 shrink-0" />
        </span>
        <span className="text-sm font-bold">
          {loading && amount === undefined ? (
            <span aria-label="Loading balance" className="mt-1 block h-8 w-28 animate-pulse rounded bg-muted" />
          ) : <>{label}{amount !== undefined && <span className="block text-2xl tabular-nums">{money(Math.abs(amount))}</span>}</>}
        </span>
        <span className="mt-auto grid w-full gap-1 border-t border-border pt-3 text-sm text-body tabular-nums">{children}</span>
      </button>
    </li>
  );
}
