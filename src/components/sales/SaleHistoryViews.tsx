"use client";
import { useMemo, useState } from "react";
type Row = Record<string, unknown>;
type AnyRow = object;
type Props = { initialInvoiceSearch?: string; initialProductId?: string; returns?: AnyRow[]; returnItems?: AnyRow[]; transactions?: AnyRow[]; items?: AnyRow[]; customers?: AnyRow[]; products?: AnyRow[]; formatMoney?: (value: number) => string; statusOf?: (tx: never) => string };
const text = (v: unknown) => v == null ? "" : String(v);
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
export default function SaleHistoryViews({ initialInvoiceSearch = "", initialProductId = "", returns = [], returnItems = [], transactions = [], items = [], customers = [], products = [], formatMoney, statusOf }: Props) { const returnsR = returns as Row[]; const returnItemsR = returnItems as Row[]; const transactionsR = transactions as Row[]; const itemsR = items as Row[]; const customersR = customers as Row[]; const productsR = products as Row[];
  const [query, setQuery] = useState(initialInvoiceSearch);
  const money = formatMoney ?? ((v: number) => v.toLocaleString());
  const customerName = (id: unknown) => text(customersR.find(c => text(c.id) === text(id))?.name) || "Walk-in";
  const productName = (id: unknown) => text(productsR.find(p => text(p.id) === text(id))?.name) || "Product";
  const rows = useMemo(() => transactionsR.filter(tx => {
    const txItems = itemsR.filter(i => text(i.sales_transaction_id ?? i.transaction_id) === text(tx.id));
    if (initialProductId && !txItems.some(i => text(i.product_id) === initialProductId)) return false;
    const q = query.trim().toLowerCase(); if (!q) return true;
    return [tx.invoice_number, tx.id, customerName(tx.customer_id), ...txItems.map(i => productName(i.product_id))].join(" ").toLowerCase().includes(q);
  }), [transactionsR, itemsR, customersR, productsR, query, initialProductId]);
  return <section className="space-y-4 rounded-2xl bg-emerald-950 p-4 text-white shadow-sm sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold">Sales history</h2><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search invoice, customer or product" aria-label="Search sales history" className="min-w-0 rounded border border-emerald-200 bg-white px-3 py-2 text-slate-900" /></div>
    {rows.length === 0 ? <p className="text-sm text-emerald-100">No sales match this search.</p> : <ul className="space-y-2">{rows.slice(0, 100).map(tx => { const txItems = itemsR.filter(i => text(i.sales_transaction_id ?? i.transaction_id) === text(tx.id)); return <li key={text(tx.id)} className="rounded-xl bg-emerald-900 p-3"><div className="flex flex-wrap justify-between gap-2"><strong>{text(tx.invoice_number) || text(tx.id)}</strong><span>{money(num(tx.total_amount ?? tx.total))}</span></div><p className="text-sm text-emerald-100">{customerName(tx.customer_id)} · {text(tx.transaction_date ?? tx.created_at).slice(0, 10)} · {statusOf ? statusOf(tx as never) : text(tx.payment_status ?? tx.status)}</p>{txItems.length > 0 && <p className="mt-1 text-sm text-emerald-50">{txItems.map(i => `${productName(i.product_id)} × ${text(i.quantity)}`).join(", ")}</p>}</li>; })}</ul>}
    {returnsR.length > 0 && <div><h3 className="font-bold">Returns & refunds</h3><ul className="mt-2 space-y-2">{returnsR.slice(0, 50).map(r => <li key={text(r.id)} className="rounded-xl bg-rose-900 p-3 text-sm">{text(r.return_number ?? r.id)} · {money(num(r.total_amount ?? r.refund_amount ?? r.total))} · {returnItemsR.filter(i => text(i.sales_return_id ?? i.return_id) === text(r.id)).map(i => productName(i.product_id)).join(", ")}</li>)}</ul></div>}
  </section>;
}
