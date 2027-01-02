import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { CustomerCatalogState } from "../src/components/customers/CustomerCatalogState";
import { LedgerCard } from "../src/components/LedgerCard";
import { KPICard } from "../src/components/dashboard/widgets/KPICard";
import { filterSaleHistory, getSaleHistoryRange, isSaleHistoryRecordInRange } from "../src/lib/sales/sale-history-period";
import { formatBooksMoney, formatQuantity, formatStockQty, setActiveBooksCurrency } from "../src/lib/tradeos/formatters";
import { formatMovementChange } from "../src/lib/inventory/service";

const timezone = "Asia/Karachi";
const janFirst = new Date("2026-12-31T20:00:00.000Z");
const janFirstRange = getSaleHistoryRange("today", "", "", janFirst, timezone);
assert.deepEqual(janFirstRange, { startDate: "2027-01-01", endDateExclusive: "2027-01-02" });

assert.equal(isSaleHistoryRecordInRange({ created_at: "2026-12-31T18:59:59.999Z" }, janFirstRange, timezone), false);
assert.equal(isSaleHistoryRecordInRange({ created_at: "2026-12-31T19:00:00.000Z" }, janFirstRange, timezone), true);
assert.equal(isSaleHistoryRecordInRange({ created_at: "2027-01-01T18:59:59.999Z" }, janFirstRange, timezone), true);
assert.equal(isSaleHistoryRecordInRange({ created_at: "2027-01-01T19:00:00.000Z" }, janFirstRange, timezone), false);
assert.equal(isSaleHistoryRecordInRange({ created_at: "2027-01-01T12:00:00.000Z", sale_date: "2026-12-31" }, janFirstRange, timezone), false);

const janWeek = getSaleHistoryRange("week", "", "", janFirst, timezone);
assert.deepEqual(janWeek, { startDate: "2026-12-28", endDateExclusive: "2027-01-04" }, "weeks start Monday per inventory analytics");
assert.equal(isSaleHistoryRecordInRange({ created_at: "2026-12-27T18:59:59.999Z" }, janWeek, timezone), false);
assert.equal(isSaleHistoryRecordInRange({ created_at: "2026-12-28T19:00:00.000Z" }, janWeek, timezone), true);
assert.equal(isSaleHistoryRecordInRange({ created_at: "2027-01-03T18:59:59.999Z" }, janWeek, timezone), true);
assert.equal(isSaleHistoryRecordInRange({ created_at: "2027-01-03T19:00:00.000Z" }, janWeek, timezone), false);

const janMonth = getSaleHistoryRange("month", "", "", janFirst, timezone);
assert.deepEqual(janMonth, { startDate: "2027-01-01", endDateExclusive: "2027-02-01" });
assert.equal(isSaleHistoryRecordInRange({ created_at: "2027-01-31T18:59:59.999Z" }, janMonth, timezone), true);
assert.equal(isSaleHistoryRecordInRange({ created_at: "2027-01-31T19:00:00.000Z" }, janMonth, timezone), false);
// This month = calendar month (1st to month end), never a rolling
// last-30-days window: mid-January still starts on Jan 1, and a
// late-December sale is outside even though it is <30 days old.
const janMid = new Date("2027-01-15T07:00:00.000Z"); // Jan 15, Asia/Karachi
const janMidMonth = getSaleHistoryRange("month", "", "", janMid, timezone);
assert.deepEqual(janMidMonth, { startDate: "2027-01-01", endDateExclusive: "2027-02-01" });
assert.equal(isSaleHistoryRecordInRange({ created_at: "2026-12-31T18:59:59.999Z" }, janMidMonth, timezone), false, "Dec 31 23:59 PKT is last month");
assert.equal(isSaleHistoryRecordInRange({ created_at: "2026-12-31T19:00:00.000Z" }, janMidMonth, timezone), true, "Jan 1 00:00 PKT is this month");
assert.equal(isSaleHistoryRecordInRange({ created_at: "2026-12-20T07:00:00.000Z" }, janMidMonth, timezone), false, "within 30 days but previous calendar month");
assert.deepEqual(getSaleHistoryRange("custom", "2027-01-01", "2027-01-01", janFirst, timezone), janFirstRange);
assert.deepEqual(getSaleHistoryRange("all", "", "", janFirst, timezone), { startDate: null, endDateExclusive: null });

type TestSale = {
  id: string;
  created_at: string;
  sale_date?: string | null;
  total_amount: number;
  status: string;
  searchableText: string;
};
const sales: TestSale[] = [
  { id: "jan-paid", created_at: "2026-12-31T19:00:00.000Z", total_amount: 12.35, status: "paid", searchableText: "shop alpha product tea" },
  { id: "jan-unpaid", created_at: "2027-01-01T10:00:00.000Z", total_amount: 4.25, status: "unpaid", searchableText: "shop beta product rice" },
  { id: "dec-paid", created_at: "2026-12-31T18:59:59.999Z", total_amount: 9.99, status: "paid", searchableText: "shop alpha product tea" },
];
const filtered = filterSaleHistory(sales, {
  range: janFirstRange,
  timeZone: timezone,
  statusFilter: "paid",
  statusOf: (sale) => sale.status,
  matchesSearch: (sale) => sale.searchableText.includes("alpha") && sale.searchableText.includes("tea"),
});
assert.deepEqual(filtered.map((sale) => sale.id), ["jan-paid"], "date, search and status filters produce one canonical dataset");
assert.equal(filtered.length, 1);
assert.equal(filtered.reduce((sum, sale) => sum + sale.total_amount, 0), 12.35);

setActiveBooksCurrency("EUR");
assert.match(formatBooksMoney(312.456), /€.*312\.46|312\.46.*€/);
assert.equal(formatQuantity(484.14), "484.14");
assert.equal(formatQuantity(228.44), "228.44");
assert.equal(formatStockQty(0.0000024), "0.0000024");
assert.equal(formatStockQty(-3486.87), "-3,486.87");
assert.equal(formatMovementChange(484.14), "+484.14");
assert.equal(formatMovementChange(0.0000024), "0.0000024");
assert.equal(formatMovementChange(-3486.87), "-3,486.87");

const customerLoading = renderToStaticMarkup(
  <CustomerCatalogState status="loading" searchQuery="" matchCount={0} hasCustomers={false} onRetry={() => undefined} />,
);
assert.match(customerLoading, /animate-pulse/);
assert.doesNotMatch(customerLoading, /unavailable|noCustomers|No customers/i);
const balanceLoading = renderToStaticMarkup(
  <LedgerCard name="Test Shop" amount={undefined} loading open={() => undefined}>{null}</LedgerCard>,
);
assert.match(balanceLoading, /animate-pulse/);
assert.doesNotMatch(balanceLoading, /Balance unavailable/);
const dashboardLoading = renderToStaticMarkup(
  <KPICard title="Receivables" value="€0.00" readStatus="loading" />,
);
assert.match(dashboardLoading, /animate-pulse/);
assert.doesNotMatch(dashboardLoading, /€0\.00|Unavailable/);

const page = readFileSync("src/app/page.tsx", "utf8");
assert.match(page, /const filteredSalesTransactions = filterSaleHistory\(historyTransactions/);
assert.match(page, /filteredSalesTotal = filteredSalesTransactions\.reduce/);
assert.match(page, /count=\{filteredSalesTransactions\.length\}/);
assert.match(page, /filteredSalesTransactions\.slice\(start, end\)/);
assert.match(page, /salesHistoryLoading \? \(\s*<section/, "loading hides even stale totals until the sales read completes");
assert.match(page, /productsLoading \? \(\s*<div role="status"/, "inventory shows a skeleton while products load");
assert.match(page, /supplierListLoading \? \(\s*<ul role="status"/, "suppliers show a skeleton while balances load");
assert.match(page, /aria-label="Loading supplier expenses"/, "supplier expenses do not show an empty state while loading");
assert.match(page, /aria-label="Loading supplier payment history"/, "supplier payment history does not show an empty state while loading");
assert.match(page, /inventoryTransactionsLoading \? \(\s*<div role="status"/, "inventory ledger shows a skeleton while transactions load");
assert.match(page, /<RecordHistoryPanel/, "the expandable history panel and its row actions remain");
assert.doesNotMatch(page, /SaleHistoryViews/);
assert.doesNotMatch(page, /new Date\(tx\.created_at\)\.toLocaleDateString\(\)/);

for (const path of [
  "src/components/dashboard/Sidebar.tsx",
  "src/components/dashboard/WorkspaceCustomizeDialog.tsx",
  "src/components/branding/AppFooter.tsx",
]) {
  const source = readFileSync(path, "utf8");
  assert.match(source, /new Date\(\)\.getFullYear\(\)/, `${path} computes the current year at runtime`);
  assert.doesNotMatch(source, /©\s*20\d{2}/, `${path} has no fixed copyright year`);
}

console.log("Sale History trust tests passed: period edges/timezone, one filtered dataset, loading skeletons, runtime year and EUR quantity formatting.");
