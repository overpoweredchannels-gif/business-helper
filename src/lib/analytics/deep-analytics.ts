// Deep Analytics (UMAIR, 2027-01-02; Codex plan approved): the 10 essential
// graphs — sales, profit, sales vs profit, margin, discounts & returns,
// products, top customers, employees, suppliers, expenses. Pure builder:
// every graph carries its exact supporting table rows and per-point
// drill-down lines (the records behind the bar), so a graph, its table
// and its PDF can never disagree. Money truth is inherited from
// analytics.ts (operating expenses only reduce net profit; unknown-cost
// lines disclosed, never zero-costed).

import type { AnalyticsTrendBucket } from "./analytics";

export type DeepGraphUnit = "money" | "percent" | "count";

export interface DeepGraphPoint {
  label: string;
  value: number;
  /** Paired second series (sales vs profit). */
  secondary?: number;
  /** Exact records behind this point, shown on click (drill-down). */
  drill: string[];
}

export interface DeepGraph {
  id: string;
  title: string;
  subtitle: string;
  unit: DeepGraphUnit;
  primaryLabel: string;
  secondaryLabel?: string;
  points: DeepGraphPoint[];
  columns: string[];
  rows: string[][];
  empty: string;
}

const num = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Compact axis scaling, Pakistan style: K / Lakh / Crore. Exact values
 *  always stay in tooltips, tables and PDFs — this is axis-only. */
export function formatCompactScale(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  const trim = (n: number) => String(Math.round(n * 10) / 10).replace(/\.0$/, "");
  if (abs >= 10_000_000) return `${sign}${trim(abs / 10_000_000)} Cr`;
  if (abs >= 100_000) return `${sign}${trim(abs / 100_000)} Lakh`;
  if (abs >= 1_000) return `${sign}${trim(abs / 1_000)}K`;
  return `${sign}${trim(abs)}`;
}

/** Readable axis ceiling: 1/2/5 × 10^n at or above the largest value. */
export function niceAxisMax(values: number[]): number {
  const max = Math.max(0, ...values.map((v) => Math.abs(v)));
  if (max === 0) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 5, 10]) {
    if (max <= step * power) return step * power;
  }
  return 10 * power;
}

/** Top N + one honest "Other" bucket — never silently drops the tail. */
export function topWithOther<T extends { label: string; value: number; drill: string[] }>(
  items: T[],
  limit = 10,
): Array<{ label: string; value: number; drill: string[] }> {
  const sorted = [...items].filter((i) => i.value !== 0).sort((a, b) => b.value - a.value);
  if (sorted.length <= limit) return sorted;
  const rest = sorted.slice(limit);
  return [
    ...sorted.slice(0, limit),
    {
      label: `Other (${rest.length})`,
      value: rest.reduce((sum, i) => sum + i.value, 0),
      drill: rest.map((i) => `${i.label}: ${i.value}`),
    },
  ];
}

type Row = Record<string, unknown>;

export interface DeepAnalyticsInput {
  trends: AnalyticsTrendBucket[];
  /** Bucket key for a YYYY-MM-DD date at the current granularity. */
  bucketKeyForDate: (date: string) => string;
  salesTransactions: Row[];
  salesItems: Row[];
  expenses: Row[];
  productAnalytics: Row[];
  customerAnalytics: Row[];
  staffAnalytics: Row[];
  purchases: Row[];
  suppliers: Row[];
  customerNameById: Record<string, string>;
  money: (value: number) => string;
}

export function buildDeepGraphs(input: DeepAnalyticsInput): DeepGraph[] {
  const { trends, money } = input;

  // Drill-down: the exact invoices inside each trend bucket.
  const invoicesByBucket = new Map<string, string[]>();
  const dateBySaleId = new Map<string, string>();
  for (const sale of input.salesTransactions) {
    const date = String(sale.sale_date || sale.created_at || "").slice(0, 10);
    dateBySaleId.set(String(sale.id), date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const key = input.bucketKeyForDate(date);
    const customer = input.customerNameById[String(sale.customer_id ?? "")] || "Walk-in / unknown";
    const lines = invoicesByBucket.get(key) ?? [];
    lines.push(`${String(sale.invoice_number ?? "—")} · ${date} · ${customer} · ${money(num(sale.total_amount))} · ${String(sale.payment_type ?? "—")}`);
    invoicesByBucket.set(key, lines);
  }
  const trendDrill = (bucket: AnalyticsTrendBucket) => invoicesByBucket.get(bucket.key) ?? [];

  // Discounts per bucket from sale lines; returns counted from any
  // transaction whose status marks it returned/refunded.
  const discountByBucket = new Map<string, number>();
  for (const item of input.salesItems) {
    const date = dateBySaleId.get(String(item.sales_transaction_id)) ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const key = input.bucketKeyForDate(date);
    discountByBucket.set(key, (discountByBucket.get(key) ?? 0) + num(item.discount));
  }
  const returnsByBucket = new Map<string, number>();
  for (const sale of input.salesTransactions) {
    const status = String(sale.status ?? sale.sale_status ?? "").toLowerCase();
    if (!status.includes("return") && !status.includes("refund")) continue;
    const date = String(sale.sale_date || sale.created_at || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const key = input.bucketKeyForDate(date);
    returnsByBucket.set(key, (returnsByBucket.get(key) ?? 0) + num(sale.total_amount));
  }

  const trendGraph = (
    id: string, title: string, subtitle: string, unit: DeepGraphUnit,
    primaryLabel: string, value: (b: AnalyticsTrendBucket) => number,
    format: (v: number) => string,
  ): DeepGraph => ({
    id, title, subtitle, unit, primaryLabel,
    points: trends.map((b) => ({ label: b.label, value: value(b), drill: trendDrill(b) })),
    columns: ["Period", primaryLabel, "Invoices"],
    rows: trends.map((b) => [b.label, format(value(b)), String(b.invoices)]),
    empty: "No sales or expenses in this period yet.",
  });

  const rankedGraph = (
    id: string, title: string, subtitle: string, primaryLabel: string,
    items: Array<{ label: string; value: number; drill: string[] }>,
    columns: string[], rowFor: (item: { label: string; value: number }) => string[],
    empty: string,
  ): DeepGraph => {
    const points = topWithOther(items, 10);
    return {
      id, title, subtitle, unit: "money", primaryLabel, points,
      columns, rows: points.map(rowFor), empty,
    };
  };

  const supplierName = new Map(input.suppliers.map((s) => [String(s.id), String(s.supplier_name ?? s.name ?? "Unknown supplier")]));
  const purchasesBySupplier = new Map<string, { total: number; lines: string[] }>();
  for (const purchase of input.purchases) {
    const name = supplierName.get(String(purchase.supplier_id)) ?? "Unknown supplier";
    const entry = purchasesBySupplier.get(name) ?? { total: 0, lines: [] };
    entry.total += num(purchase.total_amount);
    entry.lines.push(`${String(purchase.invoice_number ?? "—")} · ${String(purchase.purchase_date || purchase.created_at || "").slice(0, 10)} · ${money(num(purchase.total_amount))}`);
    purchasesBySupplier.set(name, entry);
  }

  const expensesByType = new Map<string, { total: number; lines: string[] }>();
  for (const expense of input.expenses) {
    if (expense.purchase_transaction_id) continue; // landed cost lives in COGS
    const type = String(expense.expense_type ?? expense.category ?? "Other").trim() || "Other";
    const entry = expensesByType.get(type) ?? { total: 0, lines: [] };
    entry.total += num(expense.amount);
    entry.lines.push(`${String(expense.expense_date || expense.created_at || "").slice(0, 10)} · ${money(num(expense.amount))}${expense.notes ? ` · ${String(expense.notes)}` : ""}`);
    expensesByType.set(type, entry);
  }

  return [
    trendGraph("sales-time", "Sales over time", "Revenue (net of line discounts) per period. Click a bar for its invoices.", "money", "Revenue", (b) => b.revenue, money),
    trendGraph("profit-time", "Profit over time", "Net profit per period — gross profit minus operating expenses. Click a bar for its invoices.", "money", "Net profit", (b) => b.netProfit, money),
    {
      id: "sales-vs-profit", title: "Sales vs profit",
      subtitle: "Revenue against net profit in the same period — the gap is cost and running expenses.",
      unit: "money", primaryLabel: "Revenue", secondaryLabel: "Net profit",
      points: trends.map((b) => ({ label: b.label, value: b.revenue, secondary: b.netProfit, drill: trendDrill(b) })),
      columns: ["Period", "Revenue", "Gross profit", "Operating expenses", "Net profit"],
      rows: trends.map((b) => [b.label, money(b.revenue), money(b.grossProfit), money(b.operatingExpenses), money(b.netProfit)]),
      empty: "No sales or expenses in this period yet.",
    },
    trendGraph("margin-trend", "Margin trend", "Net margin % per period (net profit ÷ revenue).", "percent", "Net margin",
      (b) => (b.revenue > 0 ? (b.netProfit / b.revenue) * 100 : 0),
      (v) => `${v.toFixed(1)}%`),
    {
      id: "discounts-returns", title: "Discounts & returns",
      subtitle: "Line discounts given per period, with returned/refunded invoice value where recorded.",
      unit: "money", primaryLabel: "Discounts", secondaryLabel: "Returns",
      points: trends.map((b) => ({
        label: b.label,
        value: discountByBucket.get(b.key) ?? 0,
        secondary: returnsByBucket.get(b.key) ?? 0,
        drill: trendDrill(b),
      })),
      columns: ["Period", "Discounts", "Returns"],
      rows: trends.map((b) => [b.label, money(discountByBucket.get(b.key) ?? 0), money(returnsByBucket.get(b.key) ?? 0)]),
      empty: "No discounts or returns in this period.",
    },
    rankedGraph("products", "Top products", "Products by revenue, with gross profit in the table.", "Revenue",
      input.productAnalytics.map((p) => ({
        label: String(p.productName ?? "Unknown product"),
        value: num(p.netRevenue ?? p.salesValue),
        drill: [`Category: ${String(p.categoryName ?? "No category")}`, `Qty sold: ${num(p.quantitySold)}`, `Gross profit: ${money(num(p.grossProfit))}`, `Invoices: ${num(p.invoiceCount)}`, `Stock now: ${num(p.currentStock)}`],
      })),
      ["Product", "Revenue"], (i) => [i.label, money(i.value)],
      "No product sales in this period."),
    rankedGraph("customers", "Top customers", "Customers by sales value. Click for payments and outstanding.", "Sales",
      input.customerAnalytics.map((c) => ({
        label: String(c.customerName ?? "Unknown customer"),
        value: num(c.totalSales),
        drill: [`Invoices: ${num(c.invoiceCount)}`, `Average invoice: ${money(num(c.averageInvoiceValue))}`, `Payments received: ${money(num(c.paymentsReceived))}`, `Outstanding: ${money(num(c.outstandingBalance))}`, `Overdue: ${money(num(c.overdueAmount))}`],
      })),
      ["Customer", "Sales"], (i) => [i.label, money(i.value)],
      "No customer sales in this period."),
    rankedGraph("employees", "Employee performance", "Sales value by employee. Profit/cost stay owner-only.", "Sales value",
      input.staffAnalytics.map((s) => ({
        label: String(s.staffName ?? "Unknown staff"),
        value: num(s.salesAmount),
        drill: [`Sales: ${num(s.salesCount)}`, `Payments collected: ${money(num(s.paymentsCollected))}`, `Duty hours: ${num(s.dutyHours)}h`],
      })),
      ["Employee", "Sales value"], (i) => [i.label, money(i.value)],
      "No staff sales in this period."),
    rankedGraph("suppliers", "Supplier purchases", "Purchase value by supplier. Click for its purchase invoices.", "Purchases",
      [...purchasesBySupplier.entries()].map(([label, entry]) => ({ label, value: entry.total, drill: entry.lines })),
      ["Supplier", "Purchases"], (i) => [i.label, money(i.value)],
      "No purchases recorded yet."),
    rankedGraph("expenses", "Expenses by type", "Operating expenses only — purchase-linked landed costs stay in COGS, never double-counted.", "Expenses",
      [...expensesByType.entries()].map(([label, entry]) => ({ label, value: entry.total, drill: entry.lines })),
      ["Expense type", "Total"], (i) => [i.label, money(i.value)],
      "No operating expenses recorded in this period."),
  ];
}

/** Per-graph PDF lines: title context, every point, supporting table. */
export function deepGraphReportLines(graph: DeepGraph, rangeLabel: string, money: (v: number) => string): string[] {
  const format = (v: number) => (graph.unit === "percent" ? `${v.toFixed(1)}%` : graph.unit === "count" ? String(v) : money(v));
  const lines = [
    `Period: ${rangeLabel}`,
    graph.subtitle,
    "",
    ...graph.points.map((point) =>
      `${point.label}: ${graph.primaryLabel} ${format(point.value)}${point.secondary === undefined ? "" : ` · ${graph.secondaryLabel ?? "Second series"} ${format(point.secondary)}`}`),
    "",
    graph.columns.join(" · "),
    ...graph.rows.map((row) => row.join(" · ")),
  ];
  return lines;
}
