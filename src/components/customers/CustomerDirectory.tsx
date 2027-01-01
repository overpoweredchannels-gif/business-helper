"use client";
import { useState, type ReactNode } from "react";
import { LedgerCard } from "@/components/LedgerCard";
import { Archive, Plus } from "lucide-react";
import { control, primary, input } from "@/components/employees/CardControls";
import { policies, type Book } from "@/components/sales/CustomerHistory";
import type { Customer } from "@/lib/tradeos/types";
import { WALK_IN_CUSTOMER_NAME } from "@/lib/offline/walk-in-customer";
import { customerAlert, present, totals } from "@/lib/sales/customer-accounts";
import { formatBooksMoney as money } from "@/lib/tradeos/formatters";

export function CustomerDirectory({
  status, setStatus,
  title,
  book,
  busy,
  currency,
  customers,
  archived,
  toggle,
  add,
  open,
  search,
  tools,
  empty,
  notices,
}: {
  status: string;
  setStatus: (status: string) => void;
  title: string;
  book: Book;
  busy: boolean;
  currency: string;
  customers: Customer[];
  archived: boolean;
  toggle: () => void;
  add: () => void;
  open: (id: string) => void;
  search: ReactNode;
  tools: ReactNode;
  empty: ReactNode;
  notices: ReactNode;
}) {
  const [policy, setPolicy] = useState("");
  const active = book.data.customers.filter((c) => c.is_active !== false);
  const walk = active.find((c) => c.customer_name === WALK_IN_CUSTOMER_NAME);
  const walkBalance = walk && book.accounts.get(walk.id);
  const activeIds = new Set(active.map((c) => c.id));
  const overall = totals(
    book.rows.filter((tx) => tx.customer_id && activeIds.has(tx.customer_id)),
    book.today,
  );
  const matches = customers.filter((c) => {
    const b = book.accounts.get(c.id);
    if (policy && (c.credit_policy || "cash_only") !== policy) return false;
    if (!status) return true;
    if (!b) return false;
    if (status === "clear") return !b.outstanding;
    if (status === "late") return b.overdue > 0;
    if (status === "flag") return b.outstanding > 0 && (c.credit_policy || "cash_only") === "cash_only";
    return b.outstanding > 0;
  });
  if (status === "due") {
    matches.sort((a, b) => (book.accounts.get(b.id)?.outstanding ?? 0) - (book.accounts.get(a.id)?.outstanding ?? 0));
  }
  return (
    <div className="min-w-0 space-y-3 sm:space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="font-heading text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            {archived ? "Archived customers" : title}
          </h1>
          {!busy && !book.error && (
            <p className="mt-1 text-sm text-body">
              {active.length - Number(!!walk)} named · {Number(!!walk)} walk-in ·{" "}
              {book.data.customers.length - active.length} archived (excluded)
            </p>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            className={control}
            onClick={() => {
              setPolicy("");
              setStatus("");
              toggle();
            }}
          >
            <Archive aria-hidden className="size-4" />
            {archived ? "Active customers" : "Archive"}
          </button>
          {!archived && (
            <>
              <button type="button" className={primary} onClick={add}>
                <Plus aria-hidden className="size-4" />
                Add customer
              </button>
              {tools && (
                <div className="min-w-0 max-sm:[&_.import-export-toolbar]:gap-1 max-sm:[&_button]:px-2 max-sm:[&_button]:text-xs">
                  {tools}
                </div>
              )}
            </>
          )}
        </div>
      </header>
      {notices}
      {busy ? (
        <p role="status" className="motion-safe:animate-pulse text-sm text-body">
          Loading customer accounts…
        </p>
      ) : book.error ? (
        <p role="alert">
          {book.error}{" "}
          <button className={control} onClick={book.reload}>
            Retry
          </button>
        </p>
      ) : (
        !archived && (
          <dl
            aria-label={`Active accounts · ${currency}`}
            className="grid grid-cols-3 gap-2 rounded-2xl border border-border bg-card p-3 text-sm sm:gap-3 sm:p-4 xl:grid-cols-6"
          >
            {[
              ["Active named", active.length - Number(!!walk)],
              [
                "Walk-in invoices / total",
                walkBalance ? walkBalance.rows.length + " / " + money(walkBalance.total) : "—",
              ],
              ["Outstanding", money(overall.outstanding)],
              ["Unpaid invoices", overall.due.length],
              ["Overdue", money(overall.overdue)],
              [
                "Credit customers",
                active.filter((c) => c.credit_policy && c.credit_policy !== "cash_only").length,
              ],
            ].map(([label, value], index) => (
              <div key={label} className={`min-w-0 rounded-xl p-3 text-foreground ${["bg-primary-light", "bg-muted", "bg-warning-light", "bg-sidebar-active", "bg-destructive-bg", "bg-success-light"][index]}`}>
                <dt className="text-xs font-medium">{label}</dt>
                <dd className="font-semibold tabular-nums [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
          </dl>
        )
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 basis-full sm:min-w-44 sm:flex-1">{search}</div>
        <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium sm:max-w-48">
          Status
          <select className={input + " min-w-0"} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All customers</option>
            <option value="due">To collect</option>
            <option value="late">Overdue</option>
            <option value="clear">Settled</option>
            <option value="flag">Cash Only with balance</option>
          </select>
        </label>
        <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium sm:max-w-48">
          Credit policy
          <select className={input + " min-w-0"} value={policy} onChange={(e) => setPolicy(e.target.value)}>
            <option value="">All policies</option>
            {Object.entries(policies).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {busy && customers.length === 0 ? (
        <div role="status" aria-label="Loading customers" className="grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
          {[0, 1, 2].map((row) => <div key={row} className="h-40 animate-pulse rounded-2xl border border-border bg-muted/50" />)}
        </div>
      ) : !customers.length ? empty : !matches.length ? <p role="status">No customers match these filters.</p> : null}
      {(!busy || customers.length > 0) && <ul id="customer-directory-results" className="grid items-stretch gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
        {matches.map((c) => {
          const b = busy || book.error ? undefined : book.accounts.get(c.id);
          const isWalk = c.customer_name === WALK_IN_CUSTOMER_NAME;
          const rule = c.credit_policy || "cash_only";
          return (
            <LedgerCard key={c.id} customerId={c.id} name={c.customer_name}
              amount={b?.outstanding} loading={busy} open={() => open(c.id)}>
              {b && b.overdue > 0 && <strong className="text-overdue">Overdue {money(b.overdue)}</strong>}
              {b && <span>Alerts · {customerAlert(b, rule)}</span>}
              {isWalk ? busy ? <span className="h-4 w-40 animate-pulse rounded bg-muted" aria-label="Loading walk-in invoices" /> : <span>Walk-in · {b?.rows.length ?? "—"} invoices {b && money(b.total)}</span> : (
                <>
                  <span>{[c.customer_type, c.phone || c.whatsapp].filter(Boolean).join(" · ") || "Customer"}</span>
                  <span>{[c.address, c.area, c.city].map(present).filter(v => v !== "—").join(", ")}</span>
                </>
              )}
            </LedgerCard>
          );
        })}
      </ul>}
    </div>
  );
}
