"use client";
// Sale History subpages (Umair, 31 Dec 2026): ik lambi scroll list di
// jagah subpages — Overview (invoice/date/payment-status/payment-method
// filters), Invoice-wise (invoice number search), Customer-wise (customer
// cards -> ohdi sales), Product-wise (category + product cards -> product
// di sales history + graph). Har subpage vich date + payment filters.
import { useMemo, useState } from "react";
import { useRegional } from "@/components/regional/RegionalProvider";

export type HistoryTx = {
  id: string;
  invoice_number?: string | null;
  customer_id?: string | null;
  created_at: string;
  total_amount?: number | string | null;
  payment_type?: string | null;
  split_tender?: unknown;
};
export type HistoryItem = {
  sales_transaction_id: string;
  product_id: string;
  quantity?: number | string | null;
  selling_price?: number | string | null;
  discount?: number | string | null;
};
export type HistoryCustomer = { id: string; customer_name?: string | null };
export type HistoryProduct = {
  id: string;
  name?: string | null;
  category?: string | null;
  category_name?: string | null;
};

export type HistoryReturn = {
  id: string; return_number?: string | null; customer_id?: string | null;
  sales_transaction_id?: string | null; return_date?: string | null; status?: string | null;
  refund_amount?: number | string | null; refund_method?: string | null;
  refund_payment_account_id?: string | null; refund_status?: string | null; refund_date?: string | null;
};
export type HistoryReturnItem = {
  sales_return_id: string; quantity?: number | string | null;
  unit_price?: number | string | null; discount?: number | string | null;
};
type Props = {
  returns?: HistoryReturn[];
  returnItems?: HistoryReturnItem[];
  transactions: HistoryTx[];
  items: HistoryItem[];
  customers: HistoryCustomer[];
  products: HistoryProduct[];
  formatMoney: (n: number) => string;
  statusOf: (tx: HistoryTx) => string; // paid|partial|overdue|returned|unpaid
};

type View = "overview" | "invoice" | "customer" | "product";
type Preset = "today" | "week" | "month" | "all" | "custom";

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const dayKey = (iso: string) => iso.slice(0, 10);

function presetRange(preset: Preset, from: string, to: string): [string, string] {
  const today = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  if (preset === "today") return [iso(today), iso(today)];
  if (preset === "week") {
    const start = new Date(today);
    start.setDate(today.getDate() - 6);
    return [iso(start), iso(today)];
  }
  if (preset === "month")
    return [iso(new Date(today.getFullYear(), today.getMonth(), 1)), iso(today)];
  if (preset === "custom") return [from, to];
  return ["", ""];
}

/** Payment method bucket: cash / card / bank (account) / credit / split. */
export function paymentMethodOf(tx: HistoryTx): string {
  const tender = tx.split_tender;
  if (Array.isArray(tender) && tender.length > 1) return "split";
  const type = (tx.payment_type ?? "cash").toLowerCase();
  if (type === "credit") return "credit";
  if (type === "card") return "card";
  if (type === "cash") return "cash";
  return "bank";
}

/** User-facing wording keeps unpaid credit distinct from a genuinely partial
 * collection; the underlying status value remains unchanged for callers. */
export function saleStatusLabel(status: string): string {
  if (status === "partial") return "Credit unclear";
  if (status === "unpaid" || status === "overdue") return "Credit clear";
  return status === "paid" ? "Paid" : status === "returned" ? "Returned" : status;
}

export default function SaleHistoryViews({
  returns = [], returnItems = [],
  transactions,
  items,
  customers,
  products,
  formatMoney,
  statusOf,
}: Props) {
  const { t } = useRegional();
  const [view, setView] = useState<View>("overview");
  const [preset, setPreset] = useState<Preset>("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("all");
  const [method, setMethod] = useState("all");
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [customerSearch, setCustomerSearch] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<string | null>(null);
  const [productSearch, setProductSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [selectedProduct, setSelectedProduct] = useState<string | null>(null);

  const customerName = (id?: string | null) =>
    customers.find((c) => c.id === id)?.customer_name ?? t('receipt.walkInCustomer');

  const filtered = useMemo(() => {
    const [lo, hi] = presetRange(preset, from, to);
    return transactions
      .filter((tx) => {
        const day = dayKey(tx.created_at);
        if (lo && day < lo) return false;
        if (hi && day > hi) return false;
        if (status !== "all" && statusOf(tx) !== status) return false;
        if (method !== "all" && paymentMethodOf(tx) !== method) return false;
        return true;
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [transactions, preset, from, to, status, method, statusOf]);

  const total = filtered.reduce((s, tx) => s + num(tx.total_amount), 0);

  const filterBar = (
    <div className="mb-4 flex flex-wrap items-end gap-2">
      {(["today", "week", "month", "all", "custom"] as Preset[]).map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => setPreset(p)}
          className={`min-h-11 rounded border px-3 text-sm ${preset === p ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}
        >
          {p === "today" ? t('sell.rangeToday') : p === "week" ? t('saleHistory.thisWeek') : p === "month" ? t('suppliers.thisMonth') : p === "all" ? t('saleHistory.allTime') : t('bi.rangeCustom')}
        </button>
      ))}
      {preset === "custom" && (
        <>
          <label className="text-xs">{t('hist.fromLabel')}
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="ml-1 min-h-11 rounded border border-border px-2" />
          </label>
          <label className="text-xs">{t('hist.toLabel')}
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="ml-1 min-h-11 rounded border border-border px-2" />
          </label>
        </>
      )}
      <select aria-label="Payment status" value={status} onChange={(e) => setStatus(e.target.value)} className="min-h-11 rounded border border-border px-2 text-sm">
        <option value="all">{t('buy.allPaymentStatuses')}</option>
        <option value="paid">{t('sell.statusPaid')}</option>
        <option value="partial">{t('sell.statusPartial')}</option>
        <option value="unpaid">{t('buy.statusUnpaid')}</option>
        <option value="overdue">{t('sell.statusOverdue')}</option>
        <option value="returned">{t('buy.returnedLabel')}</option>
      </select>
      <select aria-label="Payment method" value={method} onChange={(e) => setMethod(e.target.value)} className="min-h-11 rounded border border-border px-2 text-sm">
        <option value="all">{t('saleHistory.allPaymentMethods')}</option>
        <option value="cash">{t('sell.paymentCash')}</option>
        <option value="card">{t('sell.paymentCard')}</option>
        <option value="bank">{t('saleHistory.bankAccount')}</option>
        <option value="credit">{t('sell.paymentCredit')}</option>
        <option value="split">{t('saleHistory.split')}</option>
      </select>
    </div>
  );

  const refundLine = (tx: HistoryTx) => {
    const linked = returns.filter((r) => String(r.sales_transaction_id) === String(tx.id) && r.status !== "cancelled");
    if (!linked.length) return null;
    return linked.map((r) => {
      const lineTotal = returnItems.filter((i) => String(i.sales_return_id) === String(r.id))
        .reduce((sum, i) => sum + Math.max(0, num(i.quantity) * num(i.unit_price) - num(i.discount)), 0);
      const amount = r.refund_amount != null ? num(r.refund_amount) : lineTotal;
      const method = r.refund_method === "cash" ? t('refund.cash') : r.refund_method === "card" ? t('refund.card')
        : r.refund_method === "bank" ? `${t('refund.bank')}${r.refund_payment_account_id ? ` (…${String(r.refund_payment_account_id).slice(-4)})` : ""}`
        : r.refund_method === "credit_adjust" ? t('refund.creditAdjust') : t('refund.notRecorded');
      return `${r.return_number ?? "Return"} ↔ ${tx.invoice_number ?? ""}: ${formatMoney(amount)} · ${method}${r.refund_status ? ` · ${r.refund_status}` : ""}${r.refund_date || r.return_date ? ` · ${r.refund_date ?? r.return_date}` : ""}`;
    }).join(" | ");
  };
  const txList = (rows: HistoryTx[]) =>
    rows.length === 0 ? (
      <p className="text-sm text-muted-foreground">{t('saleHistory.noSalesMatch')}</p>
    ) : (
      <ul className="space-y-2">
        {rows.slice(0, 100).map((tx) => (
          <li key={tx.id} className={`flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm ${rows.indexOf(tx) % 2 ? "bg-muted/35" : "bg-card"}`}>
            <span className="min-w-0">
              <span className="font-semibold">{tx.invoice_number ?? tx.id}</span>{" "}
              <span className="rounded bg-muted px-2 py-0.5 text-xs">{saleStatusLabel(statusOf(tx))}</span>{" "}
              <span className="rounded bg-muted px-2 py-0.5 text-xs">{paymentMethodOf(tx)}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {customerName(tx.customer_id)} · {dayKey(tx.created_at)}
              </span>
              {refundLine(tx) && <span className="block text-xs text-muted-foreground">{refundLine(tx)}</span>}
            </span>
            <span className="shrink-0 font-semibold tabular-nums">{formatMoney(num(tx.total_amount))}</span>
          </li>
        ))}
      </ul>
    );

  // Customer cards (filtered period totals)
  const customerCards = useMemo(() => {
    const map = new Map<string, { id: string; count: number; total: number }>();
    for (const tx of filtered) {
      const id = tx.customer_id ?? "walk-in";
      const row = map.get(id) ?? { id, count: 0, total: 0 };
      row.count += 1;
      row.total += num(tx.total_amount);
      map.set(id, row);
    }
    return [...map.values()]
      .filter((c) => customerName(c.id).toLowerCase().includes(customerSearch.toLowerCase()))
      .sort((a, b) => b.total - a.total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, customerSearch, customers]);

  const categories = useMemo(
    () => [...new Set(products.map((p) => p.category_name ?? p.category).filter(Boolean))] as string[],
    [products],
  );
  const filteredTxIds = useMemo(() => new Set(filtered.map((tx) => tx.id)), [filtered]);
  const productCards = useMemo(() => {
    const map = new Map<string, { qty: number; total: number; count: number }>();
    for (const item of items) {
      if (!filteredTxIds.has(item.sales_transaction_id)) continue;
      const row = map.get(String(item.product_id)) ?? { qty: 0, total: 0, count: 0 };
      row.qty += num(item.quantity);
      row.total += num(item.quantity) * num(item.selling_price) - num(item.discount);
      row.count += 1;
      map.set(String(item.product_id), row);
    }
    return products
      .filter((p) => category === "all" || (p.category_name ?? p.category) === category)
      .filter((p) => (p.name ?? "").toLowerCase().includes(productSearch.toLowerCase()))
      .map((p) => ({ product: p, stats: map.get(String(p.id)) ?? { qty: 0, total: 0, count: 0 } }))
      .sort((a, b) => b.stats.total - a.stats.total);
  }, [items, filteredTxIds, products, category, productSearch]);

  const productDetail = useMemo(() => {
    if (!selectedProduct) return null;
    // Product detail is deliberately all-time; the period switch controls the
    // cards/list, while opening a product provides its complete history.
    const allTxIds = new Set(transactions.map((tx) => tx.id));
    const rows = items.filter(
      (i) => String(i.product_id) === selectedProduct && allTxIds.has(i.sales_transaction_id),
    );
    const byDay = new Map<string, number>();
    for (const row of rows) {
      const tx = transactions.find((t) => t.id === row.sales_transaction_id);
      if (!tx) continue;
      byDay.set(dayKey(tx.created_at), (byDay.get(dayKey(tx.created_at)) ?? 0) + num(row.quantity));
    }
    const days = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-30);
    const max = Math.max(1, ...days.map(([, q]) => q));
    const sales = transactions.filter((tx) =>
      rows.some((r) => r.sales_transaction_id === tx.id),
    );
    return { days, max, sales };
  }, [selectedProduct, items, transactions]);

  const tabs: { id: View; label: string }[] = [
    { id: "overview", label: t('saleHistory.overview') },
    { id: "invoice", label: t('saleHistory.invoiceWise') },
    { id: "customer", label: t('saleHistory.customerWise') },
    { id: "product", label: t('saleHistory.productWise') },
  ];

  return (
    <section aria-label="Sale History" className="mb-6 rounded-lg border border-border bg-card p-4">
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Sale History views">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={view === tab.id}
            onClick={() => setView(tab.id)}
            className={`min-h-11 rounded border px-4 text-sm font-medium ${view === tab.id ? "border-primary bg-primary text-primary-foreground" : "border-border"}`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {filterBar}

      {view === "overview" && (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded border border-border p-3"><p className="text-xs text-muted-foreground">{t('sell.invoicesColumn')}</p><p className="text-lg font-semibold">{filtered.length}</p></div>
            <div className="rounded border border-border p-3"><p className="text-xs text-muted-foreground">{t('history.totalSales')}</p><p className="text-lg font-semibold tabular-nums">{formatMoney(total)}</p></div>
            <div className="rounded border border-border p-3"><p className="text-xs text-muted-foreground">{t('saleHistory.paidInvoices')}</p><p className="text-lg font-semibold">{filtered.filter((tx) => statusOf(tx) === "paid").length}</p></div>
          </div>
          {txList(filtered)}
        </>
      )}

      {view === "invoice" && (
        <>
          <input
            type="text"
            value={invoiceSearch}
            onChange={(e) => setInvoiceSearch(e.target.value)}
            placeholder={t('saleHistory.searchInvoice')}
            aria-label="Search invoice number"
            className="mb-4 min-h-11 w-full rounded border border-border px-3"
          />
          {txList(filtered.filter((tx) => {
            const q = invoiceSearch.toLowerCase();
            return (tx.invoice_number ?? "").toLowerCase().includes(q)
              || customerName(tx.customer_id).toLowerCase().includes(q)
              || returns.some((r) => String(r.sales_transaction_id) === String(tx.id)
                && (r.return_number ?? "").toLowerCase().includes(q));
          }))}
        </>
      )}

      {view === "customer" &&
        (selectedCustomer ? (
          <>
            <button type="button" onClick={() => setSelectedCustomer(null)} className="mb-3 min-h-11 rounded border border-border px-3 text-sm">← {t('bi.allCustomers')}</button>
            <h3 className="mb-3 font-semibold">{customerName(selectedCustomer)}</h3>
            {txList(filtered.filter((tx) => (tx.customer_id ?? "walk-in") === selectedCustomer))}
          </>
        ) : (
          <>
            <input type="text" value={customerSearch} onChange={(e) => setCustomerSearch(e.target.value)} placeholder={t('saleHistory.searchCustomer')} aria-label={t('saleHistory.searchCustomer')} className="mb-4 min-h-11 w-full rounded border border-border px-3" />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {customerCards.map((card) => (
                <button key={card.id} type="button" onClick={() => setSelectedCustomer(card.id)} className="min-h-11 rounded-lg border border-border p-4 text-left hover:border-primary">
                  <span className="block font-semibold">{customerName(card.id)}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{card.count} invoice(s)</span>
                  <span className="mt-1 block font-semibold tabular-nums">{formatMoney(card.total)}</span>
                </button>
              ))}
            </div>
          </>
        ))}

      {view === "product" &&
        (selectedProduct && productDetail ? (
          <>
            <button type="button" onClick={() => setSelectedProduct(null)} className="mb-3 min-h-11 rounded border border-border px-3 text-sm">← {t('bi.allProducts')}</button>
            <h3 className="mb-3 font-semibold">{products.find((p) => String(p.id) === selectedProduct)?.name ?? "Product"}</h3>
            <div className="mb-4 flex h-32 items-end gap-1" aria-label="Quantity sold per day graph">
              {productDetail.days.map(([day, qty]) => (
                <div key={day} title={`${day}: ${qty}`} className="flex min-w-2 flex-1 flex-col items-center justify-end">
                  <span className="text-[10px] tabular-nums">{qty}</span>
                  <div className="w-full rounded-t bg-primary" style={{ height: `${Math.max(4, (qty / productDetail.max) * 96)}px` }} />
                  <span className="mt-1 text-[10px] text-muted-foreground">{day.slice(5)}</span>
                </div>
              ))}
              {productDetail.days.length === 0 && <p className="text-sm text-muted-foreground">{t('sell.noSalesInPeriod')}</p>}
            </div>
            {txList(productDetail.sales)}
          </>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap gap-2">
              <input type="text" value={productSearch} onChange={(e) => setProductSearch(e.target.value)} placeholder={t('saleHistory.searchProduct')} aria-label={t('saleHistory.searchProduct')} className="min-h-11 flex-1 rounded border border-border px-3" />
              <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className="min-h-11 rounded border border-border px-2 text-sm">
                <option value="all">{t('bi.allCategories')}</option>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {productCards.slice(0, 60).map(({ product, stats }) => (
                <button key={String(product.id)} type="button" onClick={() => setSelectedProduct(String(product.id))} className="min-h-11 rounded-lg border border-border p-4 text-left hover:border-primary">
                  <span className="block font-semibold">{product.name ?? "Product"}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{product.category_name ?? product.category ?? ""} · {stats.qty} sold · {stats.count} line(s)</span>
                  <span className="mt-1 block font-semibold tabular-nums">{formatMoney(stats.total)}</span>
                </button>
              ))}
            </div>
          </>
        ))}
    </section>
  );
}
