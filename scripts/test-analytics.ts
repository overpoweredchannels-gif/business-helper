import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  analyticsMetricValue,
  analyticsReportLines,
  analyticsTotals,
  bucketAnalyticsTrends,
  buildAnalyticsAiContext,
  buildDailyProfitLossPoints,
  categoryBreakdown,
  invoiceAnalytics,
  missingExpensesAssessment,
  seasonBucketFor,
} from "../src/lib/analytics/analytics";
import { groupNavigationItems } from "../src/lib/dashboard/navigation-groups";
import { navigationItems } from "../src/lib/tradeos/constants";

// --- Sidebar: Money removed, Expenses only, Analytics rename ---
const groups = groupNavigationItems(navigationItems);
assert.deepEqual(
  groups.map((group) => group.label),
  ["Home", "Sales", "Customers", "Employees", "Inventory", "Suppliers", "Expenses", "Analytics", "AI tools", "Setup & Data Import", "Settings"],
  "sidebar has Expenses + Analytics, no Money / Reports & insights",
);
const expensesGroup = groups.find((group) => group.label === "Expenses");
assert.equal(expensesGroup?.standalone, true, "Expenses is a standalone destination");
assert.deepEqual(expensesGroup?.items.map((item) => item.id), ["expenses"], "Expenses group holds Expenses only");
assert.deepEqual(
  groups.find((group) => group.label === "Analytics")?.items.map((item) => item.id).sort(),
  ["business-intelligence", "business-records", "market-intelligence", "profit-loss"],
  "Analytics holds P&L, BI, records and Market Intelligence",
);

// --- Daily P&L points: operating vs purchase-linked, unknown cost ---
const points = buildDailyProfitLossPoints({
  salesTransactions: [
    { id: "s1", sale_date: "2026-12-15", invoice_number: "INV-1", customer_id: "c1", total_amount: 1000, payment_type: "cash" },
    { id: "s2", sale_date: "2027-01-10", invoice_number: "INV-2", customer_id: "c1", total_amount: 2000, payment_type: "credit" },
    { id: "s3", sale_date: "2027-04-05", invoice_number: "INV-3", customer_id: "c2", total_amount: 500, payment_type: "cash" },
  ],
  salesItems: [
    { sales_transaction_id: "s1", product_id: "p1", quantity: 2, selling_price: 500, discount: 0, purchase_price_snapshot: 300 },
    { sales_transaction_id: "s2", product_id: "p1", quantity: 1, selling_price: 2000, discount: 0, purchase_price_snapshot: 1200 },
    { sales_transaction_id: "s3", product_id: "p2", quantity: 1, selling_price: 500, discount: 0, purchase_price_snapshot: 0 },
  ],
  expenses: [
    { expense_date: "2027-01-10", amount: 100, expense_type: "Rent" },
    { expense_date: "2027-01-10", amount: 999, expense_type: "Transport", purchase_transaction_id: "buy1" },
  ],
  products: [{ id: "p1" }, { id: "p2" }],
  cogsForLine: (item) => {
    const snapshot = Number(item.purchase_price_snapshot) || 0;
    return snapshot > 0 ? Number(item.quantity) * snapshot : null;
  },
});
assert.equal(points.length, 3);
const jan = points.find((point) => point.date === "2027-01-10")!;
assert.equal(jan.revenue, 2000);
assert.equal(jan.grossProfit, 800, "gross = costed revenue - known COGS");
assert.equal(jan.operatingExpenses, 100);
assert.equal(jan.purchaseLinkedExpenses, 999, "landed cost disclosed, not subtracted");
assert.equal(jan.netProfit, 700, "net subtracts operating expenses only — no double-count");
const apr = points.find((point) => point.date === "2027-04-05")!;
assert.equal(apr.unknownCostLines, 1, "unknown-cost line counted, never zero-costed");
assert.equal(apr.grossProfit, 0);

// --- Trend bucketing: day / month / year / season + metric switch ---
assert.equal(bucketAnalyticsTrends(points, "day").length, 3);
assert.deepEqual(bucketAnalyticsTrends(points, "month").map((b) => b.label), ["Dec 2026", "Jan 2027", "Apr 2027"]);
assert.deepEqual(bucketAnalyticsTrends(points, "year").map((b) => [b.label, b.revenue]), [["2026", 1000], ["2027", 2500]]);
const seasons = bucketAnalyticsTrends(points, "season");
assert.deepEqual(seasons.map((b) => b.label), ["Winter 2027", "Spring 2027"], "Dec 2026 groups into Winter 2027 with Jan");
assert.equal(seasons[0].revenue, 3000);
assert.equal(seasonBucketFor("2026-12-31").key, seasonBucketFor("2027-02-01").key, "one winter, one bucket");
assert.equal(analyticsMetricValue(seasons[0], "revenue"), 3000);
assert.equal(analyticsMetricValue(seasons[0], "profit"), seasons[0].netProfit);
assert.equal(analyticsMetricValue(seasons[0], "sales"), 2, "sales metric = invoice count");

const totals = analyticsTotals(points);
assert.equal(totals.revenue, 3500);
assert.equal(totals.invoices, 3);
assert.equal(totals.netProfit, totals.grossProfit - 100);

// --- Missing expenses => gross warning ---
const missing = missingExpensesAssessment({ revenue: 1000, operatingExpenseCount: 0, operatingExpenses: 0, purchaseLinkedExpenseCount: 0 });
assert.equal(missing.missing, true);
assert.match(missing.warning ?? "", /gross profit, not net profit/);
const onlyLanded = missingExpensesAssessment({ revenue: 1000, operatingExpenseCount: 0, operatingExpenses: 0, purchaseLinkedExpenseCount: 2 });
assert.equal(onlyLanded.onlyPurchaseLinked, true);
assert.match(onlyLanded.warning ?? "", /only purchase-linked/);
assert.equal(
  missingExpensesAssessment({ revenue: 1000, operatingExpenseCount: 1, operatingExpenses: 50, purchaseLinkedExpenseCount: 0 }).missing,
  false,
  "recorded operating expenses clear the warning",
);
assert.equal(
  missingExpensesAssessment({ revenue: 0, operatingExpenseCount: 0, operatingExpenses: 0, purchaseLinkedExpenseCount: 0 }).missing,
  false,
  "no revenue, no warning",
);

// --- Category breakdown + product profitability share ---
const categories = categoryBreakdown([
  { categoryName: "Shampoo", quantitySold: 10, netRevenue: 3000, grossProfit: 1200, invoiceCount: 4 },
  { categoryName: "Shampoo", quantitySold: 5, netRevenue: 1000, grossProfit: 200, invoiceCount: 2 },
  { categoryName: "Soap", quantitySold: 8, netRevenue: 1000, grossProfit: 500, invoiceCount: 3 },
  { categoryName: "Dead", quantitySold: 0, netRevenue: 0, grossProfit: 0, invoiceCount: 0 },
]);
assert.deepEqual(categories.map((c) => c.categoryName), ["Shampoo", "Soap"], "unsold categories excluded, revenue order");
assert.equal(categories[0].revenueSharePercent, 80);
assert.equal(categories[0].marginPercent, 35);

// --- Invoice analytics ---
const invoices = invoiceAnalytics(
  [
    { invoice_number: "INV-1", customer_id: "c1", sale_date: "2027-01-01", total_amount: 1000, payment_type: "cash" },
    { invoice_number: "INV-2", customer_id: "c1", sale_date: "2027-01-02", total_amount: 3000, payment_type: "credit" },
  ],
  { c1: "Ali Traders" },
);
assert.equal(invoices.invoiceCount, 2);
assert.equal(invoices.averageValue, 2000);
assert.equal(invoices.topInvoices[0].invoiceNumber, "INV-2");
assert.equal(invoices.topInvoices[0].customerName, "Ali Traders");
assert.deepEqual(invoices.byPaymentType.map((row) => row.paymentType), ["credit", "cash"]);

// --- AI prep context: versioned, aggregate-only, NOT connected ---
const context = buildAnalyticsAiContext({
  rangeLabel: "Last 30 days",
  totals,
  warnings: [missing.warning!],
  trends: seasons,
  categories,
  products: [{ productName: "Shampoo 500ml", categoryName: "Shampoo", netRevenue: 3000, grossProfit: 1200, profitMargin: 40 }],
  customers: [{ customerName: "Ali Traders", totalSales: 3000, invoiceCount: 2, outstandingBalance: 500 }],
  staff: [{ staffName: "Hamza", salesCount: 2, salesAmount: 3000, paymentsCollected: 1000 }],
  invoices,
  marketIntelligence: { active: 3, highCritical: 1, priceUp: 2, supplyShortage: 0, addedThisWeek: 1 },
});
assert.equal(context.schema, "aankh.analytics-ai-context/v1");
assert.equal(context.connected, false, "prep only — no AI connection claimed");
assert.equal(context.marketIntelligence?.highCritical, 1, "Market Intelligence aggregates ride along");
const serialized = JSON.stringify(context);
assert.doesNotMatch(serialized, /cnic|phone|address/i, "no personal identifiers in the AI prep payload");
assert.equal(JSON.parse(serialized).totals.revenue, 3500, "payload is plain serializable data");

// --- PDF report lines carry the same figures + warning ---
const lines = analyticsReportLines({
  rangeLabel: "Last 30 days",
  granularity: "season",
  totals,
  trends: seasons,
  categories,
  warnings: [missing.warning!],
  money: (value) => `Rs ${value}`,
});
assert.ok(lines.some((line) => line.includes("Winter 2027")), "season trend in PDF");
assert.ok(lines.some((line) => line.startsWith("Warning:")), "gross warning in PDF");
assert.ok(lines.some((line) => line.includes("Shampoo")), "category breakdown in PDF");

// --- Wiring: dashboard mounted in BI (full) and P&L (trends), PDF export ---
const page = readFileSync("src/app/page.tsx", "utf8");
assert.match(page, /<AnalyticsDashboard\s+variant="full"/, "full Analytics dashboard in Business Intelligence");
assert.match(page, /<AnalyticsDashboard\s+variant="profit-loss"/, "P&L trends dashboard in Profit & Loss");
const component = readFileSync("src/components/analytics/AnalyticsDashboard.tsx", "utf8");
assert.match(component, /Export PDF/, "PDF export button");
assert.match(component, /import\("jspdf"\)/, "real PDF generation, not print-only");
assert.match(component, /Missing expenses — profit shown is gross, not net/, "gross warning banner");
for (const label of ["Profit & Sales", "Categories", "Products", "Invoices", "Customers", "Staff"]) {
  assert.ok(component.includes(`label: "${label}"`), `${label} dashboard tab`);
}
assert.doesNotMatch(component, /fetch\(|authorizedFetch|cloudFetch/, "AI prep makes no network call");

console.log("Analytics passed: Expenses-only sidebar, Analytics rename, day/month/year/season P&L trends, revenue/profit/sales metrics, missing-expenses gross warning, category/product/invoice/customer/staff dashboards, PDF rows, AI prep context (not connected).");
