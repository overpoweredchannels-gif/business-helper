"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import { fromMinorUnits, parsePostingSelection, toMinorUnits } from "@/features/business-settings/payment-posting";
import { invoicePaymentPart, invoicePaymentParts, type InvoicePaymentPart } from "@/lib/payments/invoice-payment-parts";
import type { Currency } from "@/lib/regional/settings";

type Account = { id: string; accountType: string; displayName: string; currency: string; maskedIdentifier?: string | null; isEnabled?: boolean; archivedAt?: string | null };
type Amounts = { books: string; native: string; rate: string };
const empty: Amounts = { books: "", native: "", rate: "" };
const cash: Account = { id: "", accountType: "cash", displayName: "Cash", currency: "" };
const focus = "min-h-11 rounded border border-input bg-background px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function selectableAccounts(value: unknown): Account[] {
  if (!Array.isArray(value)) throw new Error("Invalid payment accounts");
  return value.flatMap(account => {
    if (!account || typeof account.id !== "string" || !account.id || typeof account.accountType !== "string"
      || typeof account.displayName !== "string" || typeof account.currency !== "string"
      || account.isEnabled === false || account.archivedAt) return [];
    const { id, accountType, displayName, currency, maskedIdentifier } = account;
    return [{ id, accountType, displayName, currency, maskedIdentifier: typeof maskedIdentifier === "string" ? maskedIdentifier : null }];
  });
}

function methodStyle(method: string) {
  switch (method) {
    case "cash": return "bg-muted text-foreground";
    case "bank": return "bg-primary-light text-primary";
    case "card": return "bg-accent text-accent-foreground";
    case "easypaisa": return "bg-success/10 text-success";
    case "jazzcash": return "bg-warning/10 text-warning";
    default: return "bg-accent text-accent-foreground";
  }
}

export function InvoicePaymentBreakdown({ value }: { value: unknown }) {
  return <div className="flex flex-wrap gap-1">{invoicePaymentParts(value).map((part, index) =>
    <span key={index} className={`rounded px-2 py-1 text-xs tabular-nums ${methodStyle(part.method)}`}>
      {part.label} {part.amount}
    </span>
  )}</div>;
}

export function InvoiceMultiplePayment({ request, scope, currency, total, onChange, onSave, onPrint, busy }: {
  request: (url: string, init?: RequestInit) => Promise<Response>;
  scope: string;
  currency: Currency;
  total: string;
  onChange: (parts: InvoicePaymentPart[], error: string | null) => void;
  onSave: () => void;
  onPrint: () => void;
  busy: boolean;
}) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "offline" | "error">("loading");
  const [amounts, setAmounts] = useState<Record<string, Amounts>>({});
  useEffect(() => {
    let live = true;
    const cacheKey = `aankh:invoice-payment-options:v1:${scope}`;
    async function load() {
      let response: Response;
      try {
        response = await request("/api/identity/organization/payment-accounts");
      } catch {
        if (!live) return;
        try {
          const saved = selectableAccounts(JSON.parse(localStorage.getItem(cacheKey) ?? "null"));
          setAccounts(saved);
          setLoadState("offline");
        } catch {
          setLoadState("error");
        }
        return;
      }
      if (!live) return;
      if (!response.ok) {
        try { localStorage.removeItem(cacheKey); } catch { /* Browser storage can be disabled. */ }
        setLoadState("error");
        return;
      }
      const saved = selectableAccounts((await response.json()).accounts);
      if (!live) return;
      setAccounts(saved);
      setLoadState("ready");
      try { localStorage.setItem(cacheKey, JSON.stringify(saved)); } catch { /* Continue with the online list. */ }
    }
    void load().catch(() => { if (live) setLoadState("error"); });
    return () => { live = false; };
  }, [request, scope]);

  const choices = [cash, ...accounts];
  const parts: InvoicePaymentPart[] = [];
  let sum = BigInt(0);
  const canUseAccounts = loadState === "ready" || loadState === "offline";
  let error: string | null = loadState === "error" ? "Could not load saved payment accounts. Check your connection, then reopen multiple payment." : null;
  for (const account of choices) {
    const entry = amounts[account.id] ?? empty;
    if (!entry.books.trim() && !entry.native.trim() && !entry.rate.trim()) continue;
    const books = toMinorUnits(entry.books.trim(), currency);
    if (books === null || books <= BigInt(0) || !/^\d{1,12}(\.\d{1,2})?$/.test(entry.books.trim())) {
      error ??= `Enter an exact positive amount for ${account.displayName}.`;
      continue;
    }
    sum += books;
    const foreign = !!account.id && account.currency !== currency;
    const parsed = parsePostingSelection(account.id ? {
      paymentAccountId: account.id, accountCurrency: account.currency,
      accountAmount: foreign ? entry.native : entry.books.trim(), exchangeRate: foreign ? entry.rate : "1",
    } : {}, account.currency, currency);
    if ("error" in parsed) { error ??= `${account.displayName}: ${parsed.error}`; continue; }
    parts.push(invoicePaymentPart(entry.books.trim(), parsed.value, account.accountType, account.displayName));
  }
  const target = toMinorUnits(total, currency) ?? BigInt(0);
  const remainder = target - sum;
  error ??= remainder > 0 ? "Payment is below the invoice total." : remainder < 0 ? "Payment exceeds the invoice total." : null;
  error ??= parts.length < 2 ? "Enter amounts on at least two payment methods." : null;

  const update = (account: string, field: keyof Amounts, value: string) =>
    setAmounts(current => ({ ...current, [account]: { ...(current[account] ?? empty), [field]: value } }));
  const advance = (event: KeyboardEvent<HTMLElement>) => {
    if (!["Enter", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.stopPropagation();
    if (event.key === "Enter" && event.target instanceof HTMLButtonElement) return;
    if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && event.target instanceof HTMLInputElement) return;
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-payment-nav]:not(:disabled)"));
    const index = controls.indexOf(event.target as HTMLElement);
    const next = controls[index + (event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1)];
    if (index < 0 || !next) return;
    event.preventDefault();
    next.focus();
  };
  const submit = (print: boolean) => {
    onChange(parts, error);
    if (!error && canUseAccounts) {
      if (print) onPrint();
      else onSave();
    }
  };
  // The encompassing invoice can also be saved using its own shortcut.
  // Keep its payload in sync with every keyboard edit.
  const signature = JSON.stringify(parts);
  useEffect(() => {
    onChange(JSON.parse(signature) as InvoicePaymentPart[], error ?? (canUseAccounts ? null : "Loading payment accounts."));
    // The callback only writes the derived payload to a parent ref.
  }, [signature, error, canUseAccounts, onChange]);

  return <section aria-label="Multiple payment" onKeyDown={advance} className="space-y-3 rounded border border-border p-4">
    {loadState === "offline" && <p className="text-sm text-warning">Using saved payment methods from this device. Reconnect to sync the invoice. The server will verify each account before posting.</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      {choices.map((account, index) => {
        const entry = amounts[account.id] ?? empty;
        const foreign = account.id && account.currency !== currency;
        return <div key={account.id} className="space-y-2">
          <button type="button" data-payment-nav className={`${focus} ${methodStyle(account.accountType)}`}
            onClick={event => event.currentTarget.parentElement?.querySelector("input")?.focus()}>
            {account.displayName}{account.maskedIdentifier ? ` ${account.maskedIdentifier}` : ""}
          </button>
          <label className="flex flex-col gap-1 text-sm">
            {account.displayName} amount ({currency})
            <input data-payment-nav data-payment-index={index} className={`${focus} tabular-nums`} inputMode="decimal"
              value={entry.books} onChange={event => update(account.id, "books", event.target.value)} />
          </label>
          {foreign && <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-sm">Native amount ({account.currency})
              <input data-payment-nav className={focus} inputMode="decimal" value={entry.native} onChange={event => update(account.id, "native", event.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-sm">Exchange rate
              <input data-payment-nav className={focus} inputMode="decimal" value={entry.rate} onChange={event => update(account.id, "rate", event.target.value)} />
            </label>
          </div>}
        </div>;
      })}
    </div>
    <p className="tabular-nums" role="status">Invoice {total} {currency} · Paid {fromMinorUnits(sum, currency)} {currency} · {remainder < 0 ? "Overpaid" : "Remaining"} {fromMinorUnits(remainder < 0 ? -remainder : remainder, currency)} {currency}</p>
    {error && <p className="text-sm text-destructive">{error}</p>}
    <div className="flex gap-2">
      <button type="button" data-payment-nav className={focus} disabled={busy} onClick={() => submit(false)}>Save invoice</button>
      <button type="button" data-payment-nav className={focus} disabled={busy} onClick={() => submit(true)}>Save and print invoice</button>
    </div>
  </section>;
}
