"use client";

// Analytics dashboards (UMAIR, 2027-01-01): Profit & Loss trends with
// year / month / day / season filters, revenue / profit / sales metric
// switch, the missing-expenses gross-profit warning, category breakdown,
// product-wise profitability, and invoice / product / customer / staff
// analytics, plus a real PDF export. Rendered in full inside Business
// Intelligence (the Analytics group) and as trends-only inside Profit &
// Loss, both fed by the same pure core (src/lib/analytics/analytics.ts)
// so the two screens can never disagree on a figure.
//
// BI / Market Intelligence AI connection is PREP ONLY: the versioned
// aggregate context can be copied for a future connection; nothing here
// calls an AI endpoint.

import { useMemo, useState } from "react";
import { formatBooksMoney } from "@/lib/tradeos/formatters";
import { salesLineCogsInMainUnits } from "@/lib/ai/assistant-kpi-block";
import {
  analyticsBucketKey,
  analyticsMetricValue,
  analyticsReportLines,
  analyticsTotals,
  bucketAnalyticsTrends,
  buildAnalyticsAiContext,
  buildDailyProfitLossPoints,
  categoryBreakdown,
  invoiceAnalytics,
  missingExpensesAssessment,
  type AnalyticsGranularity,
  type AnalyticsMetric,
} from "@/lib/analytics/analytics";
import {
  buildDeepGraphs,
  deepGraphReportLines,
  formatCompactScale,
  niceAxisMax,
  type DeepGraph,
} from "@/lib/analytics/deep-analytics";

type Row = Record<string, unknown>;

export interface AnalyticsDashboardProps {
  /** "full" = every dashboard tab; "profit-loss" = trends + warning + PDF. */
  variant: "full" | "profit-loss";
  rangeLabel: string;
  salesItems: Row[];
  salesTransactions: Row[];
  expenses: Row[];
  products: Row[];
  /** BI product-wise rollup (full variant only). */
  productAnalytics?: Row[];
  customerAnalytics?: Row[];
  staffAnalytics?: Row[];
  customers?: Row[];
  purchases?: Row[];
  suppliers?: Row[];
  /** Sales returns in range: revenue/profit net of returns. */
  returns?: Row[];
  returnItems?: Row[];
  /** Range bounds for zero-filling quiet days on the daily trend. */
  rangeStart?: string | null;
  rangeEnd?: string | null;
  /** FIFO batch-allocation COGS resolver (snapshot fallback). */
  cogsForLine?: (item: Row, product?: Row) => number | null;
  marketIntelligence?: { active: number; highCritical: number; priceUp: number; supplyShortage: number; addedThisWeek: number } | null;
}

const GRANULARITIES: Array<{ value: AnalyticsGranularity; label: string }> = [
  { value: "day", label: "Day" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
  { value: "season", label: "Season" },
];
const METRICS: Array<{ value: AnalyticsMetric; label: string }> = [
  { value: "revenue", label: "Revenue" },
  { value: "profit", label: "Profit" },
  { value: "sales", label: "Sales (invoices)" },
];
const TABS = [
  { value: "profit-sales", label: "Profit & Sales" },
  { value: "categories", label: "Categories" },
  { value: "products", label: "Products" },
  { value: "invoices", label: "Invoices" },
  { value: "customers", label: "Customers" },
  { value: "staff", label: "Staff" },
] as const;
type AnalyticsTab = (typeof TABS)[number]["value"];

const money = (value: unknown) => formatBooksMoney(Number(value) || 0);
const qty = (value: unknown) => String(Math.round((Number(value) || 0) * 100) / 100);
const pct = (value: number | null | undefined) => (value == null ? "—" : `${value.toFixed(1)}%`);

/** Canvas-rendered PDF (same approach as the employee record PDF) so
 *  product / customer names in any script survive into the file. */
async function downloadAnalyticsPdf(title: string, lines: string[]) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  const canvas = document.createElement("canvas");
  const width = 840;
  const height = 1188;
  canvas.width = width * 2;
  canvas.height = height * 2;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("PDF rendering is unavailable.");
  context.scale(2, 2);
  let y = 0;
  let page = 1;
  const initialize = () => {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.fillStyle = "#202124";
    context.font = "600 17px system-ui, sans-serif";
    context.fillText("Aankh · Analytics", 48, 50);
    context.fillStyle = "#51565d";
    context.font = "13px system-ui, sans-serif";
    context.fillText(`Page ${page}`, 48, height - 35);
    y = 87;
  };
  const finishPage = () => pdf.addImage(canvas.toDataURL("image/jpeg", 0.91), "JPEG", 0, 0, 595.28, 841.89);
  const text = (value: string, size = 15, bold = false) => {
    context.font = `${bold ? "600 " : ""}${size}px system-ui, sans-serif`;
    const wrapped: string[] = [];
    let line = "";
    for (const word of value.split(/\s+/)) {
      if (line && context.measureText(`${line} ${word}`).width > width - 96) {
        wrapped.push(line);
        line = "";
      }
      line += `${word} `;
    }
    if (line.trim()) wrapped.push(line);
    for (const part of wrapped.length ? wrapped : [""]) {
      if (y > height - 75) {
        finishPage();
        pdf.addPage();
        page += 1;
        initialize();
      }
      context.font = `${bold ? "600 " : ""}${size}px system-ui, sans-serif`;
      context.fillStyle = bold ? "#202124" : "#51565d";
      context.fillText(part, 48, y);
      y += size + 8;
    }
  };
  initialize();
  text(title, 24, true);
  for (const line of lines) text(line);
  finishPage();
  pdf.save("aankh-analytics.pdf");
}

function KpiCard({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="workspace-panel rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="mt-2 text-xl font-semibold tabular-nums text-foreground">{value}</div>
      {note ? <div className="mt-1 text-xs text-muted-foreground">{note}</div> : null}
    </div>
  );
}

function AnalyticsTable({ head, rows, empty }: { head: string[]; rows: string[][]; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm tabular-nums">
        <thead className="text-xs uppercase text-muted-foreground">
          <tr>{head.map((cell) => <th key={cell} className="py-2 pr-3">{cell}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row, index) => (
            <tr key={`${row[0]}-${index}`}>
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className={`py-2 pr-3 ${cellIndex === 0 ? "font-medium text-foreground" : "text-foreground/80"}`}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DeepGraphCard({ graph, rangeLabel, onError }: { graph: DeepGraph; rangeLabel: string; onError: (message: string) => void }) {
  const [selected, setSelected] = useState<number | null>(null);
  const format = (value: number) => (graph.unit === "percent" ? `${value.toFixed(1)}%` : money(value));
  const axisMax = niceAxisMax(graph.points.flatMap((point) => [point.value, point.secondary ?? 0]));
  const exportGraphPdf = async () => {
    try {
      await downloadAnalyticsPdf(`${graph.title} — ${rangeLabel}`, deepGraphReportLines(graph, rangeLabel, (value) => money(value)));
    } catch {
      onError(`PDF export failed for ${graph.title}. Try again in this browser.`);
    }
  };
  return (
    <section className="workspace-panel rounded-xl border border-border bg-card p-4 shadow-sm" data-deep-graph={graph.id} aria-label={graph.title}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-base font-semibold text-foreground">{graph.title}</h4>
          <p className="mt-1 text-sm text-muted-foreground">{graph.subtitle}</p>
        </div>
        <button type="button" onClick={() => void exportGraphPdf()} className="min-h-11 shrink-0 rounded border border-primary px-3 py-2 text-sm font-medium text-primary hover:bg-primary/5">
          Export PDF
        </button>
      </div>
      {graph.points.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">{graph.empty}</p>
      ) : (
        <>
          <p className="mt-3 text-xs text-muted-foreground">
            {graph.primaryLabel}{graph.secondaryLabel ? ` / ${graph.secondaryLabel}` : ""} · scale to {graph.unit === "percent" ? `${axisMax}%` : formatCompactScale(axisMax)} · click a bar for exact records
          </p>
          <div className="mt-2 space-y-2">
            {graph.points.map((point, index) => (
              <button
                key={`${point.label}-${index}`}
                type="button"
                aria-pressed={selected === index}
                onClick={() => setSelected(selected === index ? null : index)}
                className={`grid min-h-11 w-full grid-cols-[7rem_1fr_auto] items-center gap-3 rounded px-2 text-left text-sm hover:bg-muted ${selected === index ? "bg-muted" : ""}`}
              >
                <span className="truncate text-muted-foreground">{point.label}</span>
                <span className="space-y-1">
                  <span className="block h-3 overflow-hidden rounded bg-muted">
                    <span className={`block h-full rounded ${point.value < 0 ? "bg-destructive" : "bg-primary"}`} style={{ width: `${Math.max(point.value === 0 ? 0 : 2, (Math.abs(point.value) / axisMax) * 100)}%` }} />
                  </span>
                  {point.secondary !== undefined ? (
                    <span className="block h-3 overflow-hidden rounded bg-muted">
                      <span className={`block h-full rounded ${point.secondary < 0 ? "bg-destructive" : "bg-success"}`} style={{ width: `${Math.max(point.secondary === 0 ? 0 : 2, (Math.abs(point.secondary) / axisMax) * 100)}%` }} />
                    </span>
                  ) : null}
                </span>
                <span className="font-medium tabular-nums text-foreground">
                  {format(point.value)}{point.secondary !== undefined ? ` / ${format(point.secondary)}` : ""}
                </span>
              </button>
            ))}
          </div>
          {selected !== null && graph.points[selected] ? (
            <div className="mt-3 rounded border border-border bg-muted/40 p-3 text-sm" data-graph-drilldown={graph.id}>
              <p className="font-medium text-foreground">{graph.points[selected].label} — exact records</p>
              {graph.points[selected].drill.length === 0 ? (
                <p className="mt-1 text-muted-foreground">No records behind this bar in the loaded period.</p>
              ) : (
                <ul className="mt-1 space-y-1 text-foreground/80">
                  {graph.points[selected].drill.slice(0, 50).map((line, index) => <li key={index} className="tabular-nums">{line}</li>)}
                </ul>
              )}
              {graph.points[selected].drill.length > 50 ? <p className="mt-1 text-muted-foreground">Showing first 50 of {graph.points[selected].drill.length} records — export the PDF or Export Business Records for the full list.</p> : null}
            </div>
          ) : null}
          <div className="mt-3">
            <AnalyticsTable head={graph.columns} rows={graph.rows} empty={graph.empty} />
          </div>
        </>
      )}
    </section>
  );
}

export function AnalyticsDashboard(props: AnalyticsDashboardProps) {
  const [granularity, setGranularity] = useState<AnalyticsGranularity>("month");
  const [metric, setMetric] = useState<AnalyticsMetric>("revenue");
  const [tab, setTab] = useState<AnalyticsTab>("profit-sales");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const points = useMemo(
    () => buildDailyProfitLossPoints({
      salesItems: props.salesItems,
      salesTransactions: props.salesTransactions,
      expenses: props.expenses,
      products: props.products,
      returns: props.returns,
      returnItems: props.returnItems,
      rangeStart: props.rangeStart,
      rangeEnd: props.rangeEnd,
      cogsForLine: props.cogsForLine
        ?? ((item, product) => salesLineCogsInMainUnits(item as { quantity: unknown }, product)),
    }),
    [props.salesItems, props.salesTransactions, props.expenses, props.products,
      props.returns, props.returnItems, props.rangeStart, props.rangeEnd, props.cogsForLine],
  );
  const totals = useMemo(() => analyticsTotals(points), [points]);
  const trends = useMemo(() => bucketAnalyticsTrends(points, granularity), [points, granularity]);
  const assessment = useMemo(
    () => missingExpensesAssessment({
      revenue: totals.revenue,
      operatingExpenseCount: props.expenses.filter((expense) => !expense.purchase_transaction_id).length,
      operatingExpenses: totals.operatingExpenses,
      purchaseLinkedExpenseCount: props.expenses.filter((expense) => Boolean(expense.purchase_transaction_id)).length,
    }),
    [props.expenses, totals],
  );
  const categories = useMemo(() => categoryBreakdown(props.productAnalytics ?? []), [props.productAnalytics]);
  const invoices = useMemo(() => {
    const nameById: Record<string, string> = {};
    for (const customer of props.customers ?? []) {
      nameById[String(customer.id)] = String(customer.customer_name ?? customer.shop_name ?? "");
    }
    return invoiceAnalytics(props.salesTransactions, nameById);
  }, [props.salesTransactions, props.customers]);
  const deepGraphs = useMemo(() => {
    const nameById: Record<string, string> = {};
    for (const customer of props.customers ?? []) {
      nameById[String(customer.id)] = String(customer.customer_name ?? customer.shop_name ?? "");
    }
    return buildDeepGraphs({
      trends,
      bucketKeyForDate: (date) => analyticsBucketKey(date, granularity),
      salesTransactions: props.salesTransactions,
      salesItems: props.salesItems,
      expenses: props.expenses,
      productAnalytics: props.productAnalytics ?? [],
      customerAnalytics: props.customerAnalytics ?? [],
      staffAnalytics: props.staffAnalytics ?? [],
      purchases: props.purchases ?? [],
      suppliers: props.suppliers ?? [],
      customerNameById: nameById,
      money: (value) => money(value),
    });
  }, [trends, granularity, props.salesTransactions, props.salesItems, props.expenses, props.productAnalytics, props.customerAnalytics, props.staffAnalytics, props.purchases, props.suppliers, props.customers]);
  const warnings = useMemo(
    () => [
      ...(assessment.warning ? [assessment.warning] : []),
      ...(totals.unknownCostLines > 0
        ? [`${totals.unknownCostLines} sales line(s) have no known cost (${money(totals.unknownCostRevenue)} revenue) and are excluded from gross profit.`]
        : []),
    ],
    [assessment.warning, totals.unknownCostLines, totals.unknownCostRevenue],
  );
  const maxMetric = Math.max(1, ...trends.map((bucket) => Math.abs(analyticsMetricValue(bucket, metric))));
  const profitLabel = assessment.missing ? "Gross profit (no expenses recorded)" : "Net profit";

  const exportPdf = async () => {
    setError(null);
    try {
      await downloadAnalyticsPdf(
        `Profit & Loss Analytics — ${props.rangeLabel}`,
        analyticsReportLines({
          rangeLabel: props.rangeLabel,
          granularity,
          totals,
          trends,
          categories,
          warnings,
          money: (value) => money(value),
        }),
      );
      setNotice("Analytics PDF downloaded.");
    } catch {
      setError("PDF export failed in this browser. Try again, or use the CSV exports.");
    }
  };

  const copyAiContext = async () => {
    setError(null);
    const context = buildAnalyticsAiContext({
      rangeLabel: props.rangeLabel,
      totals,
      warnings,
      trends,
      categories,
      products: (props.productAnalytics ?? []) as never[],
      customers: (props.customerAnalytics ?? []) as never[],
      staff: (props.staffAnalytics ?? []) as never[],
      invoices,
      marketIntelligence: props.marketIntelligence ?? null,
    });
    try {
      await navigator.clipboard.writeText(JSON.stringify(context, null, 2));
      setNotice("AI data summary copied. BI + Market Intelligence data is prepared for connection — no AI service is connected to it yet.");
    } catch {
      setError("Copy failed in this browser.");
    }
  };

  const productRows = [...(props.productAnalytics ?? [])]
    .filter((product) => Number(product.quantitySold) > 0 || Number(product.salesValue) > 0)
    .sort((a, b) => Number(b.grossProfit ?? 0) - Number(a.grossProfit ?? 0))
    .map((product) => [
      String(product.productName ?? "Unknown product"),
      String(product.categoryName ?? "No category"),
      qty(product.quantitySold),
      money(product.netRevenue ?? product.salesValue),
      money(product.knownCogs),
      money(product.grossProfit),
      pct(product.profitMargin == null ? null : Number(product.profitMargin)),
      String(product.invoiceCount ?? 0),
      qty(product.currentStock),
    ]);
  const customerRows = [...(props.customerAnalytics ?? [])]
    .sort((a, b) => Number(b.totalSales ?? 0) - Number(a.totalSales ?? 0))
    .map((customer) => [
      String(customer.customerName ?? "Unknown customer"),
      money(customer.totalSales),
      String(customer.invoiceCount ?? 0),
      money(customer.averageInvoiceValue),
      money(customer.paymentsReceived),
      money(customer.outstandingBalance),
      money(customer.overdueAmount),
    ]);
  const staffRows = [...(props.staffAnalytics ?? [])]
    .sort((a, b) => Number(b.salesAmount ?? 0) - Number(a.salesAmount ?? 0))
    .map((member) => [
      String(member.staffName ?? "Unknown staff"),
      String(member.salesCount ?? 0),
      money(member.salesAmount),
      money(member.paymentsCollected),
      `${qty(member.dutyHours)}h`,
      `${member.tasksCompleted ?? 0}/${member.tasksCreated ?? 0}`,
    ]);

  return (
    <div className="workspace-panel mb-5 rounded-xl border border-border bg-card p-4 shadow-sm" data-analytics-dashboard={props.variant}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h3 className="text-lg font-semibold text-foreground">Analytics — Profit &amp; Loss trends</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {props.rangeLabel} · revenue, profit and sales by day, month, year or season. Basis: revenue net of discounts and returns, excl. tax; COGS from FIFO batch allocations. Purchase-linked landed costs stay in COGS; only operating expenses reduce net profit.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void exportPdf()} className="min-h-11 rounded border border-primary px-3 py-2 text-sm font-medium text-primary hover:bg-primary/5">
            Export PDF
          </button>
          {props.variant === "full" ? (
            <button type="button" onClick={() => void copyAiContext()} className="min-h-11 rounded border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-muted">
              Copy AI data summary (prep)
            </button>
          ) : null}
        </div>
      </div>

      {notice ? <p className="mt-3 rounded border border-success/20 bg-success/5 px-3 py-2 text-sm text-success">{notice}</p> : null}
      {error ? <p role="alert" className="mt-3 rounded border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p> : null}

      {assessment.warning ? (
        <div role="alert" className="mt-4 rounded border border-warning/30 bg-warning/5 p-4 text-sm text-warning-text">
          <p className="font-semibold">Missing expenses — profit shown is gross, not net</p>
          <p className="mt-1">{assessment.warning}</p>
        </div>
      ) : null}
      {totals.unknownCostLines > 0 ? (
        <p className="mt-3 text-sm text-warning-text">
          {totals.unknownCostLines} sales line(s) have no known cost ({money(totals.unknownCostRevenue)} revenue) and are excluded from gross profit.
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Trend period">
        {GRANULARITIES.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={granularity === option.value}
            onClick={() => setGranularity(option.value)}
            className={`min-h-11 rounded-lg px-3 py-2 text-sm font-medium ${granularity === option.value ? "bg-primary text-primary-foreground" : "border border-border text-foreground hover:bg-muted"}`}
          >
            {option.label}
          </button>
        ))}
        <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
        {METRICS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={metric === option.value}
            onClick={() => setMetric(option.value)}
            className={`min-h-11 rounded-lg px-3 py-2 text-sm font-medium ${metric === option.value ? "bg-primary text-primary-foreground" : "border border-border text-foreground hover:bg-muted"}`}
          >
            {option.label}
          </button>
        ))}
      </div>

      {trends.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">No sales or expenses in this period yet.</p>
      ) : (
        <>
          <div className="mt-4 space-y-2" aria-label={`${metric} trend by ${granularity}`}>
            {trends.map((bucket) => {
              const value = analyticsMetricValue(bucket, metric);
              return (
                <div key={bucket.key} className="grid grid-cols-[7rem_1fr_auto] items-center gap-3 text-sm">
                  <span className="truncate text-muted-foreground">{bucket.label}</span>
                  <span className="h-3 overflow-hidden rounded bg-muted">
                    <span
                      className={`block h-full rounded ${value < 0 ? "bg-destructive" : "bg-primary"}`}
                      style={{ width: `${Math.max(value === 0 ? 0 : 2, (Math.abs(value) / maxMetric) * 100)}%` }}
                    />
                  </span>
                  <span className="font-medium tabular-nums text-foreground">{metric === "sales" ? value : money(value)}</span>
                </div>
              );
            })}
          </div>
          <div className="mt-4">
            <AnalyticsTable
              head={["Period", "Revenue", "Gross profit", "Operating expenses", profitLabel, "Invoices"]}
              rows={trends.map((bucket) => [
                bucket.label,
                money(bucket.revenue),
                money(bucket.grossProfit),
                money(bucket.operatingExpenses),
                money(bucket.netProfit),
                String(bucket.invoices),
              ])}
              empty="No trend data in this period."
            />
          </div>
        </>
      )}

      <div className="mt-5 grid gap-4 xl:grid-cols-2" aria-label="Deep analytics graphs">
        {deepGraphs.map((graph) => (
          <DeepGraphCard key={graph.id} graph={graph} rangeLabel={props.rangeLabel} onError={setError} />
        ))}
      </div>

      {props.variant === "full" ? (
        <>
          <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Analytics dashboards">
            {TABS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={tab === option.value}
                onClick={() => setTab(option.value)}
                className={`min-h-11 rounded-lg px-3 py-2 text-sm font-medium ${tab === option.value ? "bg-primary text-primary-foreground" : "border border-border text-foreground hover:bg-muted"}`}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div className="mt-4">
            {tab === "profit-sales" ? (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <KpiCard label="Revenue" value={money(totals.revenue)} />
                  <KpiCard label="Gross profit (costed lines)" value={money(totals.grossProfit)} note={`Margin ${pct(totals.grossMarginPercent)}`} />
                  <KpiCard label="Operating expenses" value={money(totals.operatingExpenses)} note={`Landed (in COGS): ${money(totals.purchaseLinkedExpenses)}`} />
                  <KpiCard label={profitLabel} value={money(totals.netProfit)} note={`Margin ${pct(totals.netMarginPercent)}`} />
                  <KpiCard label="Sales invoices" value={String(totals.invoices)} />
                  <KpiCard label="Average invoice" value={money(totals.averageInvoiceValue)} />
                  <KpiCard label="Categories selling" value={String(categories.length)} />
                  <KpiCard label="Products selling" value={String(productRows.length)} />
                </div>
                <h4 className="text-base font-medium text-foreground">Category breakdown</h4>
                <AnalyticsTable
                  head={["Category", "Revenue", "Share", "Gross profit", "Margin", "Qty sold"]}
                  rows={categories.map((category) => [
                    category.categoryName,
                    money(category.revenue),
                    pct(category.revenueSharePercent),
                    money(category.grossProfit),
                    pct(category.marginPercent),
                    qty(category.quantitySold),
                  ])}
                  empty="No category sales in this period."
                />
              </div>
            ) : null}
            {tab === "categories" ? (
              <AnalyticsTable
                head={["Category", "Products", "Qty sold", "Revenue", "Share", "Gross profit", "Margin", "Invoices"]}
                rows={categories.map((category) => [
                  category.categoryName,
                  String(category.productCount),
                  qty(category.quantitySold),
                  money(category.revenue),
                  pct(category.revenueSharePercent),
                  money(category.grossProfit),
                  pct(category.marginPercent),
                  String(category.invoiceCount),
                ])}
                empty="No category sales in this period."
              />
            ) : null}
            {tab === "products" ? (
              <AnalyticsTable
                head={["Product", "Category", "Qty sold", "Revenue", "Known cost", "Gross profit", "Margin", "Invoices", "Stock"]}
                rows={productRows}
                empty="No product sales in this period."
              />
            ) : null}
            {tab === "invoices" ? (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <KpiCard label="Invoices" value={String(invoices.invoiceCount)} />
                  <KpiCard label="Invoice value" value={money(invoices.totalValue)} />
                  <KpiCard label="Average invoice" value={money(invoices.averageValue)} />
                </div>
                <AnalyticsTable
                  head={["Payment type", "Invoices", "Value"]}
                  rows={invoices.byPaymentType.map((row) => [row.paymentType, String(row.count), money(row.totalValue)])}
                  empty="No invoices in this period."
                />
                <h4 className="text-base font-medium text-foreground">Top invoices</h4>
                <AnalyticsTable
                  head={["Invoice", "Customer", "Date", "Payment", "Value"]}
                  rows={invoices.topInvoices.map((row) => [row.invoiceNumber, row.customerName, row.date || "—", row.paymentType, money(row.totalValue)])}
                  empty="No invoices in this period."
                />
              </div>
            ) : null}
            {tab === "customers" ? (
              <AnalyticsTable
                head={["Customer", "Sales", "Invoices", "Average invoice", "Payments received", "Outstanding", "Overdue"]}
                rows={customerRows}
                empty="No customer analytics in this period."
              />
            ) : null}
            {tab === "staff" ? (
              <AnalyticsTable
                head={["Staff", "Sales", "Sales value", "Payments collected", "Duty hours", "Tasks done"]}
                rows={staffRows}
                empty="No staff analytics in this period."
              />
            ) : null}
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            AI connection prep: Business Intelligence + Market Intelligence aggregates are packaged as a versioned summary (Copy AI data summary). No AI service is connected to it yet.
          </p>
        </>
      ) : null}
    </div>
  );
}
