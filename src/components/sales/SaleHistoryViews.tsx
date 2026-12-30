"use client";
// Sale History subpages (Umair, 31 Dec 2026): ik lambi scroll list di
// jagah subpages — Overview (invoice/date/payment-status/payment-method
// filters), Invoice-wise (invoice number search), Customer-wise (customer
// cards -> ohdi sales), Product-wise (category + product cards -> product
// di sales history + graph). Har subpage vich date + payment filters.
import { useMemo, useState } from "react";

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

type Props = {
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

export default function SaleHistoryViews({
  transactions,
  items,
  customers,
  products,
  formatMoney,
  statusOf,
}: Props) {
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
    customers.find((c) => c.id === id)?.customer_name ?? "Walk-in customer";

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
          {p === "today" ? "Today" : p === "week" ? "This week" : p === "month" ? "This month" : p === "all" ? "All time" : "Custom"}
        </button>
      ))}
      {preset === "custom" && (
        <>
          <label className="text-xs">From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="ml-1 min-h-11 rounded border border-border px-2" />
          </label>
          <label className="text-xs">To
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="ml-1 min-h-11 rounded border border-border px-2" />
          </label>
        </>
      )}
      <select aria-label="Payment status" value={status} onChange={(e) => setStatus(e.target.value)} className="min-h-11 rounded border border-border px-2 text-sm">
        <option value="all">All payment statuses</option>
        <option value="paid">Paid</option>
        <option value="partial">Partial</option>
        <option value="unpaid">Unpaid</option>
        <option value="overdue">Overdue</option>
        <option value="returned">Returned</option>
      </select>
      <select aria-label="Payment method" value={method} onChange={(e) => setMethod(e.target.value)} className="min-h-11 rounded border border-border px-2 text-sm">
        <option value="all">All payment methods</option>
        <option value="cash">Cash</option>
        <option value="card">Card</option>
        <option value="bank">Bank / account</option>
        <option value="credit">Credit</option>
        <option value="split">Split</option>
      </select>
    </div>
  );

  const txList = (rows: HistoryTx[]) =>
    rows.length === 0 ? (
      <p className="text-sm text-muted-foreground">No sales match these filters.</p>
    ) : (
      <ul className="space-y-2">
        {rows.slice(0, 100).map((tx) => (
          <li key={tx.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-3 text-sm">
            <span className="min-w-0">
              <span className="font-semibold">{tx.invoice_number ?? tx.id}</span>{" "}
              <span className="rounded bg-muted px-2 py-0.5 text-xs">{statusOf(tx)}</span>{" "}
              <span className="rounded bg-muted px-2 py-0.5 text-xs">{paymentMethodOf(tx)}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {customerName(tx.customer_id)} · {dayKey(tx.created_at)}
              </span>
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
    const rows = items.filter(
      (i) => String(i.product_id) === selectedProduct && filteredTxIds.has(i.sales_transaction_id),
    );
    const byDay = new Map<string, number>();
    for (const row of rows) {
      const tx = transactions.find((t) => t.id === row.sales_transaction_id);
      if (!tx) continue;
      byDay.set(dayKey(tx.created_at), (byDay.get(dayKey(tx.created_at)) ?? 0) + num(row.quantity));
    }
    const days = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-30);
    const max = Math.max(1, ...days.map(([, q]) => q));
    const sales = filtered.filter((tx) =>
      rows.some((r) => r.sales_transaction_id === tx.id),
    );
    return { days, max, sales };
  }, [selectedProduct, items, filteredTxIds, transactions, filtered]);

  const tabs: { id: View; label: string }[] = [
    { id: "overview", label: "Overview" },
    { id: "invoice", label: "Invoice-wise" },
    { id: "customer", label: "Customer-wise" },
    { id: "product", label: "Product-wise" },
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
            <div className="rounded border border-border p-3"><p className="text-xs text-muted-foreground">Invoices</p><p className="text-lg font-semibold">{filtered.length}</p></div>
            <div className="rounded border border-border p-3"><p className="text-xs text-muted-foreground">Total sales</p><p className="text-lg font-semibold tabular-nums">{formatMoney(total)}</p></div>
            <div className="rounded border border-border p-3"><p className="text-xs text-muted-foreground">Paid invoices</p><p className="text-lg font-semibold">{filtered.filter((tx) => statusOf(tx) === "paid").length}</p></div>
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
            placeholder="Search invoice number…"
            aria-label="Search invoice number"
            className="mb-4 min-h-11 w-full rounded border border-border px-3"
          />
          {txList(filtered.filter((tx) => (tx.invoice_number ?? "").toLowerCase().includes(invoiceSearch.toLowerCase())))}
        </>
      )}

      {view === "customer" &&
        (selectedCustomer ? (
          <>
            <button type="button" onClick={() => setSelectedCustomer(null)} className="mb-3 min-h-11 rounded border border-border px-3 text-sm">← All customers</button>
            <h3 className="mb-3 font-semibold">{customerName(selectedCustomer)}</h3>
            {txList(filtered.filter((tx) => (tx.customer_id ?? "walk-in") === selectedCustomer))}
          </>
        ) : (
          <>
            <input type="text" value={customerSearch} onChange={(e) => setCustomerSearch(e.target.value)} placeholder="Search customer…" aria-label="Search customer" className="mb-4 min-h-11 w-full rounded border border-border px-3" />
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
            <button type="button" onClick={() => setSelectedProduct(null)} className="mb-3 min-h-11 rounded border border-border px-3 text-sm">← All products</button>
            <h3 className="mb-3 font-semibold">{products.find((p) => String(p.id) === selectedProduct)?.name ?? "Product"}</h3>
            <div className="mb-4 flex h-32 items-end gap-1" aria-label="Quantity sold per day graph">
              {productDetail.days.map(([day, qty]) => (
                <div key={day} title={`${day}: ${qty}`} className="flex min-w-2 flex-1 flex-col items-center justify-end">
                  <span className="text-[10px] tabular-nums">{qty}</span>
                  <div className="w-full rounded-t bg-primary" style={{ height: `${Math.max(4, (qty / productDetail.max) * 96)}px` }} />
                  <span className="mt-1 text-[10px] text-muted-foreground">{day.slice(5)}</span>
                </div>
              ))}
              {productDetail.days.length === 0 && <p className="text-sm text-muted-foreground">No sales in this period.</p>}
            </div>
            {txList(productDetail.sales)}
          </>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap gap-2">
              <input type="text" value={productSearch} onChange={(e) => setProductSearch(e.target.value)} placeholder="Search product…" aria-label="Search product" className="min-h-11 flex-1 rounded border border-border px-3" />
              <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className="min-h-11 rounded border border-border px-2 text-sm">
                <option value="all">All categories</option>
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
