"use client";

import { useCallback, useEffect, useState } from "react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { readJsonBody } from "@/lib/tradeos/safe-json";
import { formatBooksMoney, formatDate as formatSharedDate } from "@/lib/tradeos/formatters";
import { Banknote, Loader2, AlertCircle, CheckCircle2, ChevronDown, Calendar } from "lucide-react";
import { cn } from "@/lib/utils";

// Employee cash collections (Employee Settings hub, slice 3, 30 Nov 2026).
// Only cash sales made BY an employee need collection: the customer paid
// the sale in full, but the cash sits with the employee until the owner
// receives it from them. The owner picks a date, sees that day's cash
// sales, and records the cash received per sale ("collect the cash").
// A short payment opens the popup: move the remainder to the customer's
// credit balance, or keep it pending from the employee. Pending
// collections from earlier days stay visible below the day list. Fetches
// go through cloudFetch + readJsonBody so the desktop app never throws
// the empty-body JSON error. Recording is owner-only (the route enforces
// requireOwner).

interface SaleItem {
  product_id: string;
  name: string;
  quantity: number;
  selling_price: number;
  discount: number;
}

interface CollectionSale {
  id: string;
  invoice_number: string;
  customer_id: string;
  customer_name: string;
  shop_name: string | null;
  employee_id: string;
  employee_name: string;
  sale_date: string;
  created_at: string;
  total_amount: number;
  collected: number;
  credited: number;
  remaining: number;
  status: "pending" | "collected";
  items: SaleItem[];
}

function localToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default function EmployeeCashCollections({
  employeeId,
  employeeName,
  onCollected,
}: {
  employeeId: string;
  employeeName: string;
  onCollected?: () => void;
}) {
  const { t } = useRegional();
  const [date, setDate] = useState(localToday());
  const [daySales, setDaySales] = useState<CollectionSale[]>([]);
  const [earlierPending, setEarlierPending] = useState<CollectionSale[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [shortPay, setShortPay] = useState<{ saleId: string; amount: number } | null>(null);
  const [acting, setActing] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dayRes, pendingRes] = await Promise.all([
        cloudFetch(`/api/employee-collections?mode=day&employeeId=${employeeId}&date=${date}`),
        cloudFetch(`/api/employee-collections?mode=pending&employeeId=${employeeId}`),
      ]);
      const dayData = await readJsonBody(dayRes);
      const pendingData = await readJsonBody(pendingRes);
      if (!dayData?.ok) throw new Error((dayData?.error as string | undefined) || t('employees.collections.loadFailed'));
      if (!pendingData?.ok) throw new Error((pendingData?.error as string | undefined) || t('employees.collections.loadFailed'));
      const day = (dayData.sales ?? []) as CollectionSale[];
      const pending = ((pendingData.sales ?? []) as CollectionSale[]).filter((s) => s.sale_date !== date);
      setDaySales(day);
      setEarlierPending(pending);
      setAmounts((prev) => {
        const next = { ...prev };
        for (const s of [...day, ...pending]) {
          if (next[s.id] === undefined) next[s.id] = String(s.remaining);
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('employees.collections.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [employeeId, date, t]);

  useEffect(() => {
    load();
  }, [load]);

  const record = async (sale: CollectionSale, amount: number, remainderAction?: "credit" | "pending") => {
    setActing(sale.id);
    setMessage(null);
    try {
      const res = await cloudFetch("/api/employee-collections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ salesTransactionId: sale.id, amountCollected: amount, remainderAction }),
      });
      const data = await readJsonBody(res);
      if (!data?.ok) throw new Error((data?.error as string | undefined) || t('employees.collections.loadFailed'));
      setMessage({ type: "ok", text: t('employees.collections.recorded') });
      setShortPay(null);
      setExpanded(null);
      await load();
      onCollected?.();
    } catch (err) {
      setMessage({ type: "error", text: err instanceof Error ? err.message : t('employees.collections.loadFailed') });
    } finally {
      setActing(null);
    }
  };

  const submitCollect = (sale: CollectionSale) => {
    const raw = Number(amounts[sale.id] ?? "");
    if (!Number.isFinite(raw) || raw <= 0 || raw > sale.remaining) {
      setMessage({ type: "error", text: t('employees.collections.invalidAmount') });
      return;
    }
    const amount = Math.round(raw * 100) / 100;
    // A short payment needs the owner's call on the remainder before
    // anything is recorded; a full payment settles the sale outright.
    if (amount < sale.remaining) {
      setShortPay({ saleId: sale.id, amount });
      return;
    }
    void record(sale, amount);
  };

  const saleTime = (s: CollectionSale) =>
    new Date(s.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  const renderSale = (sale: CollectionSale) => {
    const isOpen = expanded === sale.id;
    const pendingShort = shortPay?.saleId === sale.id;
    return (
      <div key={sale.id} className="rounded-2xl border border-border bg-card overflow-hidden">
        <button
          type="button"
          onClick={() => setExpanded(isOpen ? null : sale.id)}
          className="w-full flex items-center justify-between gap-3 px-5 py-4 hover:bg-muted/30 transition-colors text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-10 rounded-xl bg-primary-light flex items-center justify-center shrink-0">
              <Banknote className="size-5 text-primary" />
            </div>
            <div className="min-w-0">
              <div className="font-medium text-foreground">{sale.invoice_number}</div>
              <div className="text-xs text-body truncate">
                {sale.shop_name ?? sale.customer_name} · {saleTime(sale)}
              </div>
              <div className="text-xs text-light-text mt-0.5">
                {sale.collected > 0 && `${t('employees.collections.collectedLabel')}: ${formatBooksMoney(sale.collected)} · `}
                {t('employees.collections.remainingLabel')}: {formatBooksMoney(sale.remaining)}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span
              className={cn(
                "rounded px-2 py-1 text-xs font-semibold",
                sale.status === "pending" ? "bg-destructive-bg text-destructive" : "bg-success-light text-success",
              )}
            >
              {sale.status === "pending" ? t('employees.collections.pendingMark') : t('employees.collections.collectedMark')}
            </span>
            <span className="font-heading font-bold text-foreground tabular-nums">{formatBooksMoney(sale.total_amount)}</span>
            <ChevronDown className={cn("size-4 text-light-text transition-transform", isOpen && "rotate-180")} />
          </div>
        </button>

        {isOpen && (
          <div className="border-t border-border px-5 py-4 grid gap-4">
            <div>
              <h4 className="text-sm font-medium text-foreground mb-2">{sale.customer_name}</h4>
              <div className="rounded-lg border border-border divide-y divide-border">
                {sale.items.map((item) => (
                  <div key={item.product_id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <span className="text-foreground">{item.name}</span>
                    <span className="text-body tabular-nums">
                      {item.quantity} × {formatBooksMoney(item.selling_price)}
                    </span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {formatBooksMoney(item.quantity * item.selling_price - item.discount)}
                    </span>
                  </div>
                ))}
              </div>
              {sale.credited > 0 && (
                <p className="text-xs text-body mt-2">
                  {t('employees.collections.creditedLabel')}: {formatBooksMoney(sale.credited)}
                </p>
              )}
            </div>

            {sale.remaining > 0 && (
              <div className="grid gap-3">
                <label className="flex flex-col gap-2 text-sm text-foreground/80">
                  <span>{t('employees.collections.amountReceived')}</span>
                  <input
                    type="number"
                    min={0}
                    max={sale.remaining}
                    step="0.01"
                    inputMode="decimal"
                    value={amounts[sale.id] ?? ""}
                    onChange={(e) => setAmounts((prev) => ({ ...prev, [sale.id]: e.target.value }))}
                    className="w-full rounded-lg border border-input bg-card px-3.5 py-2.5 text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => submitCollect(sale)}
                  disabled={acting === sale.id}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {acting === sale.id ? <Loader2 className="size-4 animate-spin" /> : <Banknote className="size-4" />}
                  {t('employees.collections.collectCash')}
                </button>

                {pendingShort && (
                  <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 grid gap-3">
                    <p className="text-sm font-medium text-foreground">
                      {t('employees.collections.shortTitle').replace(
                        "{amount}",
                        formatBooksMoney(sale.remaining - shortPay.amount),
                      )}
                    </p>
                    <div className="flex flex-col sm:flex-row gap-3">
                      <button
                        type="button"
                        onClick={() => void record(sale, shortPay.amount, "credit")}
                        disabled={acting === sale.id}
                        className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {t('employees.collections.toCredit')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void record(sale, shortPay.amount, "pending")}
                        disabled={acting === sale.id}
                        className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border border-border px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {t('employees.collections.keepPending')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5 grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold text-foreground flex items-center gap-2">
          <Banknote className="size-5 text-success" /> {t('employees.collections.dayTitle')} — {employeeName}
        </h3>
        <label className="flex items-center gap-2 text-sm text-body">
          <Calendar className="size-4 text-light-text" />
          <input
            type="date"
            value={date}
            max={localToday()}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="min-h-11 rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      </div>

      {message && (
        <div
          className={cn(
            "flex items-start gap-2 rounded-2xl border p-4 text-sm",
            message.type === "ok"
              ? "border-success/30 bg-success/10 text-success"
              : "border-destructive/30 bg-destructive-bg text-destructive",
          )}
        >
          {message.type === "ok" ? (
            <CheckCircle2 className="size-4 mt-0.5 shrink-0" />
          ) : (
            <AlertCircle className="size-4 mt-0.5 shrink-0" />
          )}
          {message.text}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-destructive/30 bg-destructive-bg p-4 text-sm text-destructive">
          <AlertCircle className="size-4 mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center py-12 gap-3">
          <Loader2 className="size-8 text-primary animate-spin" />
          <p className="text-sm text-body">{t('team.loading')}</p>
        </div>
      ) : (
        <>
          {daySales.length === 0 ? (
            <p className="text-sm text-body py-4 text-center">
              {t('employees.collections.noCashSales')} ({formatSharedDate(date)})
            </p>
          ) : (
            <div className="grid gap-4">{daySales.map(renderSale)}</div>
          )}

          {earlierPending.length > 0 && (
            <div className="grid gap-4">
              <h4 className="font-semibold text-foreground">{t('employees.collections.pendingEarlier')}</h4>
              {earlierPending.map(renderSale)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
