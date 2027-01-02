// Analytics (UMAIR, 2027-01-01): the sidebar "Reports & insights" group is
// now "Analytics" and "Money" is gone — Expenses stands alone. This module
// is the pure, testable core behind the Analytics dashboards: Profit & Loss
// trends bucketed by day / month / year / season, revenue / profit / sales
// metric selection, category breakdown, product profitability, invoice /
// customer / staff rollups, the missing-expenses gross-profit warning, the
// PDF report rows, and the BI + Market Intelligence AI data-connection
// PREP payload (a versioned, aggregate-only context object — deliberately
// NOT connected to any AI endpoint yet).
//
// Money truth rules carried over from Profit & Loss / FIFO:
// - Gross profit uses costed lines only; unknown-cost lines are counted
//   and disclosed, never silently treated as zero cost.
// - Purchase-linked (landed) expenses are capitalised into inventory and
//   reach profit through COGS, so only OPERATING expenses (not linked to
//   a purchase invoice) reduce net profit here. Subtracting both would
//   double-count.
// - When no operating expense is recorded for a period with revenue, the
//   "net" figure is really gross profit and must be labelled as such.

import { zeroFillDailySeries } from "../reports/consistent-calculation";

export type AnalyticsGranularity = "day" | "month" | "year" | "season";
export type AnalyticsMetric = "revenue" | "profit" | "sales";

export interface AnalyticsDailyPoint {
  /** YYYY-MM-DD */
  date: string;
  /** Sales-line revenue, net of line discounts. */
  revenue: number;
  /** Costed revenue minus known COGS (unknown-cost lines excluded). */
  grossProfit: number;
  /** Operating expenses only (purchase-linked landed costs excluded). */
  operatingExpenses: number;
  /** Purchase-linked expenses, shown for disclosure, never subtracted. */
  purchaseLinkedExpenses: number;
  /** grossProfit - operatingExpenses. Gross, not net, when no operating
   *  expense was recorded — see missingExpensesAssessment. */
  netProfit: number;
  /** Sales invoices issued that day. */
  invoices: number;
  unknownCostLines: number;
  unknownCostRevenue: number;
}

export interface AnalyticsTrendBucket extends Omit<AnalyticsDailyPoint, "date"> {
  key: string;
  label: string;
}

const num = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Meteorological seasons. December belongs to the winter that ends in
 *  the following February, so 2026-12 groups with 2027-01/02 as
 *  "Winter 2027" — one season, never split across two buckets. */
export function seasonBucketFor(date: string): { key: string; label: string; sort: string } {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  if (month === 12) return { key: `${year + 1}-winter`, label: `Winter ${year + 1}`, sort: `${year + 1}-0` };
  if (month <= 2) return { key: `${year}-winter`, label: `Winter ${year}`, sort: `${year}-0` };
  if (month <= 5) return { key: `${year}-spring`, label: `Spring ${year}`, sort: `${year}-1` };
  if (month <= 8) return { key: `${year}-summer`, label: `Summer ${year}`, sort: `${year}-2` };
  return { key: `${year}-autumn`, label: `Autumn ${year}`, sort: `${year}-3` };
}

/** Bucket key a date falls into at a granularity — shared so drill-down
 *  records always land in the same bucket as their trend bar. */
export function analyticsBucketKey(date: string, granularity: AnalyticsGranularity): string {
  return bucketFor(date, granularity).key;
}

function bucketFor(date: string, granularity: AnalyticsGranularity): { key: string; label: string; sort: string } {
  if (granularity === "day") return { key: date, label: date, sort: date };
  if (granularity === "month") {
    const key = date.slice(0, 7);
    return { key, label: `${MONTH_NAMES[Number(date.slice(5, 7)) - 1] ?? key} ${date.slice(0, 4)}`, sort: key };
  }
  if (granularity === "year") {
    const key = date.slice(0, 4);
    return { key, label: key, sort: key };
  }
  return seasonBucketFor(date);
}

/** Bucket daily points into day / month / year / season trend rows,
 *  oldest first. Every money field sums; nothing is averaged away. */
export function bucketAnalyticsTrends(
  points: AnalyticsDailyPoint[],
  granularity: AnalyticsGranularity,
): AnalyticsTrendBucket[] {
  const buckets = new Map<string, AnalyticsTrendBucket & { sort: string }>();
  for (const point of points) {
    if (!/^\d{4}-\d{2}-\d{2}/.test(point.date)) continue;
    const { key, label, sort } = bucketFor(point.date, granularity);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        key, label, sort,
        revenue: 0, grossProfit: 0, operatingExpenses: 0,
        purchaseLinkedExpenses: 0, netProfit: 0, invoices: 0,
        unknownCostLines: 0, unknownCostRevenue: 0,
      };
      buckets.set(key, bucket);
    }
    bucket.revenue += num(point.revenue);
    bucket.grossProfit += num(point.grossProfit);
    bucket.operatingExpenses += num(point.operatingExpenses);
    bucket.purchaseLinkedExpenses += num(point.purchaseLinkedExpenses);
    bucket.netProfit += num(point.netProfit);
    bucket.invoices += num(point.invoices);
    bucket.unknownCostLines += num(point.unknownCostLines);
    bucket.unknownCostRevenue += num(point.unknownCostRevenue);
  }
  return [...buckets.values()]
    .sort((a, b) => a.sort.localeCompare(b.sort))
    .map((bucket) => ({
      key: bucket.key, label: bucket.label, revenue: bucket.revenue,
      grossProfit: bucket.grossProfit, operatingExpenses: bucket.operatingExpenses,
      purchaseLinkedExpenses: bucket.purchaseLinkedExpenses, netProfit: bucket.netProfit,
      invoices: bucket.invoices, unknownCostLines: bucket.unknownCostLines,
      unknownCostRevenue: bucket.unknownCostRevenue,
    }));
}

/** The value a trend chart plots for the chosen metric. "sales" is the
 *  invoice count — revenue already covers sales value in money. */
export function analyticsMetricValue(bucket: AnalyticsTrendBucket, metric: AnalyticsMetric): number {
  if (metric === "profit") return bucket.netProfit;
  if (metric === "sales") return bucket.invoices;
  return bucket.revenue;
}

export interface AnalyticsTotals {
  revenue: number;
  grossProfit: number;
  operatingExpenses: number;
  purchaseLinkedExpenses: number;
  netProfit: number;
  invoices: number;
  averageInvoiceValue: number;
  /** Net margin on revenue; null when there is no revenue to divide by. */
  netMarginPercent: number | null;
  grossMarginPercent: number | null;
  unknownCostLines: number;
  unknownCostRevenue: number;
}

export function analyticsTotals(points: AnalyticsDailyPoint[]): AnalyticsTotals {
  const totals = points.reduce(
    (sum, point) => ({
      revenue: sum.revenue + num(point.revenue),
      grossProfit: sum.grossProfit + num(point.grossProfit),
      operatingExpenses: sum.operatingExpenses + num(point.operatingExpenses),
      purchaseLinkedExpenses: sum.purchaseLinkedExpenses + num(point.purchaseLinkedExpenses),
      netProfit: sum.netProfit + num(point.netProfit),
      invoices: sum.invoices + num(point.invoices),
      unknownCostLines: sum.unknownCostLines + num(point.unknownCostLines),
      unknownCostRevenue: sum.unknownCostRevenue + num(point.unknownCostRevenue),
    }),
    { revenue: 0, grossProfit: 0, operatingExpenses: 0, purchaseLinkedExpenses: 0, netProfit: 0, invoices: 0, unknownCostLines: 0, unknownCostRevenue: 0 },
  );
  return {
    ...totals,
    averageInvoiceValue: totals.invoices > 0 ? totals.revenue / totals.invoices : 0,
    netMarginPercent: totals.revenue > 0 ? (totals.netProfit / totals.revenue) * 100 : null,
    grossMarginPercent: totals.revenue > 0 ? (totals.grossProfit / totals.revenue) * 100 : null,
  };
}

export interface MissingExpensesAssessment {
  /** True when revenue exists but no operating expense was recorded:
   *  the profit shown is gross profit, not net. */
  missing: boolean;
  /** Purchase-linked expenses exist but no operating ones — the classic
   *  "expenses are recorded, just not the running costs" case. */
  onlyPurchaseLinked: boolean;
  warning: string | null;
}

export function missingExpensesAssessment(input: {
  revenue: number;
  operatingExpenseCount: number;
  operatingExpenses: number;
  purchaseLinkedExpenseCount: number;
}): MissingExpensesAssessment {
  const missing = input.revenue > 0 && input.operatingExpenseCount === 0 && input.operatingExpenses === 0;
  const onlyPurchaseLinked = missing && input.purchaseLinkedExpenseCount > 0;
  return {
    missing,
    onlyPurchaseLinked,
    warning: missing
      ? onlyPurchaseLinked
        ? "No operating expenses recorded for this period — only purchase-linked (landed) costs. Profit shown is gross profit, not net profit. Add rent, salaries, transport and other running costs in Expenses for a true net profit."
        : "No expenses recorded for this period. Profit shown is gross profit, not net profit — it will be overstated until running costs are added in Expenses."
      : null,
  };
}

export interface CategoryBreakdownRow {
  categoryName: string;
  productCount: number;
  quantitySold: number;
  revenue: number;
  grossProfit: number;
  invoiceCount: number;
  marginPercent: number | null;
  revenueSharePercent: number;
}

/** Category breakdown from product-wise analytics rows (the BI product
 *  rollup already carries each product's category). */
export function categoryBreakdown(
  products: Array<{
    categoryName?: string | null;
    quantitySold?: unknown;
    netRevenue?: unknown;
    salesValue?: unknown;
    grossProfit?: unknown;
    invoiceCount?: unknown;
  }>,
): CategoryBreakdownRow[] {
  const groups = new Map<string, CategoryBreakdownRow>();
  let totalRevenue = 0;
  for (const product of products) {
    const revenue = num(product.netRevenue ?? product.salesValue);
    if (revenue === 0 && num(product.quantitySold) === 0) continue;
    const categoryName = product.categoryName?.trim() || "No category";
    let row = groups.get(categoryName);
    if (!row) {
      row = { categoryName, productCount: 0, quantitySold: 0, revenue: 0, grossProfit: 0, invoiceCount: 0, marginPercent: null, revenueSharePercent: 0 };
      groups.set(categoryName, row);
    }
    row.productCount += 1;
    row.quantitySold += num(product.quantitySold);
    row.revenue += revenue;
    row.grossProfit += num(product.grossProfit);
    row.invoiceCount += num(product.invoiceCount);
    totalRevenue += revenue;
  }
  return [...groups.values()]
    .map((row) => ({
      ...row,
      marginPercent: row.revenue > 0 ? (row.grossProfit / row.revenue) * 100 : null,
      revenueSharePercent: totalRevenue > 0 ? (row.revenue / totalRevenue) * 100 : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);
}

export interface InvoiceAnalytics {
  invoiceCount: number;
  totalValue: number;
  averageValue: number;
  byPaymentType: Array<{ paymentType: string; count: number; totalValue: number }>;
  topInvoices: Array<{ invoiceNumber: string; customerName: string; date: string; totalValue: number; paymentType: string }>;
}

export function invoiceAnalytics(
  invoices: Array<{
    invoice_number?: string | null;
    customer_id?: string | null;
    sale_date?: string | null;
    created_at?: string | null;
    total_amount?: unknown;
    payment_type?: string | null;
  }>,
  customerNameById: Record<string, string> = {},
): InvoiceAnalytics {
  const byPayment = new Map<string, { paymentType: string; count: number; totalValue: number }>();
  let totalValue = 0;
  const rows = invoices.map((invoice) => {
    const value = num(invoice.total_amount);
    const paymentType = invoice.payment_type?.trim() || "Not recorded";
    totalValue += value;
    const group = byPayment.get(paymentType) ?? { paymentType, count: 0, totalValue: 0 };
    group.count += 1;
    group.totalValue += value;
    byPayment.set(paymentType, group);
    return {
      invoiceNumber: invoice.invoice_number?.trim() || "—",
      customerName: customerNameById[String(invoice.customer_id ?? "")] || "Walk-in / unknown",
      date: (invoice.sale_date || invoice.created_at || "").slice(0, 10),
      totalValue: value,
      paymentType,
    };
  });
  return {
    invoiceCount: invoices.length,
    totalValue,
    averageValue: invoices.length > 0 ? totalValue / invoices.length : 0,
    byPaymentType: [...byPayment.values()].sort((a, b) => b.totalValue - a.totalValue),
    topInvoices: rows.sort((a, b) => b.totalValue - a.totalValue).slice(0, 10),
  };
}

/** Build the daily Profit & Loss points from raw period records. The COGS
 *  callback is the app's FIFO batch-allocation resolver (fifoLineCogs,
 *  snapshot fallback) so Analytics can never drift from the dashboard /
 *  Profit & Loss cost basis. Revenue is line revenue net of discounts
 *  AND net of sales returns (netted on the return date, COGS restored
 *  at the original line's cost) — the same net basis as
 *  summarizeSales in src/lib/reports/consistent-calculation, excl. tax.
 *  When rangeStart/rangeEnd are supplied, missing days inside the
 *  range are zero-filled so quiet days show on the trend. */
export function buildDailyProfitLossPoints(input: {
  salesItems: Array<Record<string, unknown>>;
  salesTransactions: Array<Record<string, unknown>>;
  expenses: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
  cogsForLine: (item: Record<string, unknown>, product?: Record<string, unknown>) => number | null;
  returns?: Array<Record<string, unknown>>;
  returnItems?: Array<Record<string, unknown>>;
  rangeStart?: string | null;
  rangeEnd?: string | null;
}): AnalyticsDailyPoint[] {
  const productById = new Map(input.products.map((product) => [String(product.id), product]));
  const dateBySaleId = new Map(
    input.salesTransactions.map((sale) => [
      String(sale.id),
      String(sale.sale_date || sale.created_at || "").slice(0, 10),
    ]),
  );
  const byDate = new Map<string, AnalyticsDailyPoint>();
  const ensure = (date: string): AnalyticsDailyPoint | null => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    let point = byDate.get(date);
    if (!point) {
      point = {
        date, revenue: 0, grossProfit: 0, operatingExpenses: 0,
        purchaseLinkedExpenses: 0, netProfit: 0, invoices: 0,
        unknownCostLines: 0, unknownCostRevenue: 0,
      };
      byDate.set(date, point);
    }
    return point;
  };
  for (const sale of input.salesTransactions) {
    const point = ensure(String(sale.sale_date || sale.created_at || "").slice(0, 10));
    if (point) point.invoices += 1;
  }
  for (const item of input.salesItems) {
    const point = ensure(dateBySaleId.get(String(item.sales_transaction_id)) ?? "");
    if (!point) continue;
    const revenue = num(item.quantity) * num(item.selling_price) - num(item.discount);
    point.revenue += revenue;
    const cogs = input.cogsForLine(item, productById.get(String(item.product_id)));
    if (cogs === null) {
      point.unknownCostLines += 1;
      point.unknownCostRevenue += revenue;
    } else {
      point.grossProfit += revenue - cogs;
    }
  }
  for (const expense of input.expenses) {
    const point = ensure(String(expense.expense_date || expense.created_at || "").slice(0, 10));
    if (!point) continue;
    if (expense.purchase_transaction_id) point.purchaseLinkedExpenses += num(expense.amount);
    else point.operatingExpenses += num(expense.amount);
  }
  // Returns net on the return date: revenue and (for costed originals)
  // gross profit come back out, COGS restored at the original line's
  // FIFO cost. Cancelled returns never net. An unknown-cost original
  // was excluded from profit, so only its revenue/unknown disclosure
  // is reversed — subtracting its full value from profit would invent
  // a loss that was never booked as profit.
  const liveReturns = new Map<string, Record<string, unknown>>();
  for (const r of input.returns ?? []) {
    const status = String(r.status ?? "").toLowerCase();
    if (status !== "cancelled" && status !== "voided" && !r.voided_at) liveReturns.set(String(r.id), r);
  }
  for (const item of input.returnItems ?? []) {
    const row = liveReturns.get(String(item.sales_return_id ?? item.return_id));
    if (!row) continue;
    const point = ensure(String(row.return_date || row.created_at || "").slice(0, 10));
    if (!point) continue;
    const value = Math.max(0, num(item.quantity) * num(item.unit_price) - num(item.discount));
    point.revenue -= value;
    const sourceId = String(row.sales_transaction_id ?? row.original_sale_id ?? "");
    const original = input.salesItems.find(
      (si) => String(si.sales_transaction_id) === sourceId && String(si.product_id) === String(item.product_id));
    const restoredCogs = original
      ? input.cogsForLine({ ...original, quantity: item.quantity }, productById.get(String(item.product_id)))
      : null;
    if (restoredCogs === null) point.unknownCostRevenue -= value;
    else point.grossProfit -= value - restoredCogs;
  }
  const points = [...byDate.values()]
    .map((point) => ({ ...point, netProfit: point.grossProfit - point.operatingExpenses }))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!input.rangeStart && !input.rangeEnd) return points;
  return zeroFillDailySeries(points, input.rangeStart, input.rangeEnd, (date) => ({
    date, revenue: 0, grossProfit: 0, operatingExpenses: 0,
    purchaseLinkedExpenses: 0, netProfit: 0, invoices: 0,
    unknownCostLines: 0, unknownCostRevenue: 0,
  }));
}

// ---------------------------------------------------------------------------
// BI / Market Intelligence AI data-connection PREP ONLY.
// A versioned, aggregate-only context payload an AI connection can consume
// later. Nothing here calls a network, an AI endpoint, or a connector, and
// no phone / CNIC / address ever enters it — names and aggregates only,
// exactly what the Analytics screen itself already shows its viewer.
// ---------------------------------------------------------------------------

export const ANALYTICS_AI_CONTEXT_SCHEMA = "aankh.analytics-ai-context/v1";

export interface AnalyticsAiContext {
  schema: typeof ANALYTICS_AI_CONTEXT_SCHEMA;
  /** Prep only: no AI service is connected to this payload yet. */
  connected: false;
  rangeLabel: string;
  totals: AnalyticsTotals;
  warnings: string[];
  trends: AnalyticsTrendBucket[];
  categories: CategoryBreakdownRow[];
  topProductsByProfit: Array<{ name: string; category: string; revenue: number; grossProfit: number; marginPercent: number | null }>;
  topCustomersBySales: Array<{ name: string; totalSales: number; invoiceCount: number; outstandingBalance: number }>;
  staff: Array<{ name: string; salesCount: number; salesAmount: number; paymentsCollected: number }>;
  invoices: { count: number; totalValue: number; averageValue: number; byPaymentType: InvoiceAnalytics["byPaymentType"] };
  marketIntelligence: { active: number; highCritical: number; priceUp: number; supplyShortage: number; addedThisWeek: number } | null;
}

export function buildAnalyticsAiContext(input: {
  rangeLabel: string;
  totals: AnalyticsTotals;
  warnings: string[];
  trends: AnalyticsTrendBucket[];
  categories: CategoryBreakdownRow[];
  products: Array<{ productName?: string; categoryName?: string; netRevenue?: unknown; salesValue?: unknown; grossProfit?: unknown; profitMargin?: unknown }>;
  customers: Array<{ customerName?: string; totalSales?: unknown; invoiceCount?: unknown; outstandingBalance?: unknown }>;
  staff: Array<{ staffName?: string; salesCount?: unknown; salesAmount?: unknown; paymentsCollected?: unknown }>;
  invoices: InvoiceAnalytics;
  marketIntelligence: AnalyticsAiContext["marketIntelligence"];
}): AnalyticsAiContext {
  return {
    schema: ANALYTICS_AI_CONTEXT_SCHEMA,
    connected: false,
    rangeLabel: input.rangeLabel,
    totals: input.totals,
    warnings: input.warnings,
    trends: input.trends,
    categories: input.categories,
    topProductsByProfit: [...input.products]
      .sort((a, b) => num(b.grossProfit) - num(a.grossProfit))
      .slice(0, 10)
      .map((product) => ({
        name: product.productName ?? "Unknown product",
        category: product.categoryName ?? "No category",
        revenue: num(product.netRevenue ?? product.salesValue),
        grossProfit: num(product.grossProfit),
        marginPercent: product.profitMargin == null ? null : num(product.profitMargin),
      })),
    topCustomersBySales: [...input.customers]
      .sort((a, b) => num(b.totalSales) - num(a.totalSales))
      .slice(0, 10)
      .map((customer) => ({
        name: customer.customerName ?? "Unknown customer",
        totalSales: num(customer.totalSales),
        invoiceCount: num(customer.invoiceCount),
        outstandingBalance: num(customer.outstandingBalance),
      })),
    staff: input.staff.map((member) => ({
      name: member.staffName ?? "Unknown staff",
      salesCount: num(member.salesCount),
      salesAmount: num(member.salesAmount),
      paymentsCollected: num(member.paymentsCollected),
    })),
    invoices: {
      count: input.invoices.invoiceCount,
      totalValue: input.invoices.totalValue,
      averageValue: input.invoices.averageValue,
      byPaymentType: input.invoices.byPaymentType,
    },
    marketIntelligence: input.marketIntelligence,
  };
}

/** Plain-text report sections for the PDF export — kept pure so the exact
 *  figures in the PDF are unit-testable without a browser. */
export function analyticsReportLines(input: {
  rangeLabel: string;
  granularity: AnalyticsGranularity;
  totals: AnalyticsTotals;
  trends: AnalyticsTrendBucket[];
  categories: CategoryBreakdownRow[];
  warnings: string[];
  money: (value: number) => string;
}): string[] {
  const { money } = input;
  const lines: string[] = [
    `Period: ${input.rangeLabel} · Trend by ${input.granularity}`,
    "",
    `Revenue: ${money(input.totals.revenue)}`,
    `Gross profit (costed lines): ${money(input.totals.grossProfit)}`,
    `Operating expenses: ${money(input.totals.operatingExpenses)}`,
    `Purchase-linked (landed) expenses, in COGS: ${money(input.totals.purchaseLinkedExpenses)}`,
    `Net profit: ${money(input.totals.netProfit)}`,
    `Sales invoices: ${input.totals.invoices} · Average invoice: ${money(input.totals.averageInvoiceValue)}`,
  ];
  if (input.totals.unknownCostLines > 0) {
    lines.push(`Unknown-cost lines excluded from gross profit: ${input.totals.unknownCostLines} (${money(input.totals.unknownCostRevenue)} revenue)`);
  }
  for (const warning of input.warnings) lines.push(`Warning: ${warning}`);
  lines.push("", `Profit & Loss trend (${input.granularity})`);
  for (const bucket of input.trends) {
    lines.push(`${bucket.label}: revenue ${money(bucket.revenue)} · gross ${money(bucket.grossProfit)} · expenses ${money(bucket.operatingExpenses)} · net ${money(bucket.netProfit)} · invoices ${bucket.invoices}`);
  }
  if (input.categories.length > 0) {
    lines.push("", "Category breakdown");
    for (const category of input.categories) {
      lines.push(`${category.categoryName}: revenue ${money(category.revenue)} (${category.revenueSharePercent.toFixed(1)}%) · gross profit ${money(category.grossProfit)}${category.marginPercent === null ? "" : ` · margin ${category.marginPercent.toFixed(1)}%`}`);
    }
  }
  return lines;
}
