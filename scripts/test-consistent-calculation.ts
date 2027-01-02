import assert from "node:assert";
import { summarizeSales, receivablesInPeriod, payablesFooting, agingBuckets, purchaseDueDate, zeroFillDailySeries, returnAdjustmentsByKey } from "../src/lib/reports/consistent-calculation";

// Gross 1050 incl 50 tax, return 210 (20% => 10 tax reversed), FIFO cogs 600, opex 100 (landed 999 excluded)
const s = summarizeSales({
  transactions: [{ id: "1", total_amount: 1050, tax_amount: 50 }, { id: "2", total_amount: 500, tax_amount: 0, status: "cancelled" }],
  items: [{ id: "i1", sales_transaction_id: "1", quantity: 10, selling_price: 100, discount: 0 }],
  returns: [{ id: "r1", sales_transaction_id: "1" }],
  returnItems: [{ sales_return_id: "r1", sales_item_id: "i1", quantity: 2, unit_price: 105 }],
  expenses: [{ amount: 100 }, { amount: 999, purchase_transaction_id: "p1" }],
  fifoCogs: 600,
});
assert.equal(s.grossSalesInclTax, 1050);
assert.equal(s.returnsInclTax, 210);
assert.equal(s.netSalesInclTax, 840);
assert.equal(s.netRevenueExclTax, 800); // 840 - (50-10)
assert.equal(s.grossProfit, 200);
assert.equal(s.netProfit, 100);
assert.equal(s.cogsBasis, "fifo-landed-cost");

// Snapshot COGS net of returned qty; unknown cost counted not zeroed silently
const s2 = summarizeSales({
  transactions: [{ id: "1", total_amount: 1000, tax_amount: 0 }],
  items: [
    { id: "i1", sales_transaction_id: "1", quantity: 10, selling_price: 50 },
    { id: "i2", sales_transaction_id: "1", quantity: 5, selling_price: 100 },
  ],
  returns: [{ id: "r1", sales_transaction_id: "1" }],
  returnItems: [{ sales_return_id: "r1", sales_item_id: "i1", quantity: 4, unit_price: 50 }],
  lineCogs: (i) => (i.id === "i1" ? 300 : null),
});
assert.equal(s2.cogs, 180); // 300 * 6/10
assert.equal(s2.unknownCostLineCount, 1);

const rec = receivablesInPeriod(
  [{ date: "2026-12-05", outstanding: 100 }, { date: "2026-11-01", outstanding: 999 }],
  "2026-12-01", "2026-12-31");
assert.equal(rec.total, 100);

assert.equal(payablesFooting({ totalPurchases: 1000, landedBilled: 50, paidAtEntry: 400, returnsCredited: 100, paymentsApplied: 300, advance: 25, remainingPayable: 250 }).foots, true);
assert.equal(payablesFooting({ totalPurchases: 1000, landedBilled: 0, paidAtEntry: 0, returnsCredited: 0, paymentsApplied: 300, advance: 0, remainingPayable: 250 }).foots, false);

const aging = agingBuckets([
  { remaining: 10, dueDate: "2027-01-10" }, { remaining: 20, dueDate: "2026-12-20" },
  { remaining: 30, dueDate: "2026-11-15" }, { remaining: 40, dueDate: "2026-10-20" },
  { remaining: 50, dueDate: "2026-08-01" }, { remaining: 60, dueDate: null },
], "2027-01-01");
assert.deepEqual([aging.current, aging.days1To30, aging.days31To60, aging.days61To90, aging.over90, aging.noTerms, aging.total],
  [10, 20, 30, 40, 50, 60, 210]);

assert.equal(purchaseDueDate({ purchase_date: "2026-12-01" }, 30), "2026-12-31");
assert.equal(purchaseDueDate({ credit_due_date: "2027-02-01", purchase_date: "2026-12-01" }, 30), "2027-02-01");
assert.equal(purchaseDueDate({ purchase_date: "2026-12-01" }, null), null);
// Return rows have no sales_item_id: invoice+product match nets COGS.
const s3 = summarizeSales({
  transactions: [{ id: "1", total_amount: 500, tax_amount: 0 }],
  items: [{ id: "i1", sales_transaction_id: "1", product_id: "p1", quantity: 10, selling_price: 50, unit_mode: "main" }],
  returns: [{ id: "r1", sales_transaction_id: "1" }],
  returnItems: [{ sales_return_id: "r1", product_id: "p1", quantity: 4, unit_price: 50, unit_mode: "main" }],
  lineCogs: () => 300,
});
assert.equal(s3.cogs, 180);
assert.equal(s3.returnsInclTax, 200);

// Dashboard Today's Sales basis (2027-01-02): invoice payable 25,725
// (25,000 + 725 tax), return 500 today => KPI netSalesInclTax 25,225,
// the same incl.-tax basis as the invoice; excl.-tax revenue stays
// available for profit and is a different, labelled number.
const dash = summarizeSales({
  transactions: [{ id: "1", total_amount: 25725, tax_amount: 725 }],
  items: [{ id: "i1", sales_transaction_id: "1", quantity: 1, selling_price: 25000, discount: 0 }],
  returns: [{ id: "r1", sales_transaction_id: "1" }],
  returnItems: [{ sales_return_id: "r1", quantity: 1, unit_price: 500 }],
});
assert.equal(dash.netSalesInclTax, 25225);
assert.ok(dash.netRevenueExclTax < dash.netSalesInclTax);
// Item-scoped BI view: only selected lines + their tax share, never the
// whole invoice. Invoice 1100 incl 100 tax; selected line 500 of 1000
// excl-tax billed => gross 550, tax 50.
const scoped = summarizeSales({
  transactions: [{ id: "1", total_amount: 1100, tax_amount: 100 }],
  items: [{ id: "i1", sales_transaction_id: "1", quantity: 5, selling_price: 100, discount: 0 }],
  itemScoped: true,
  cogsBasis: "fifo-allocations-with-snapshot-fallback",
  lineCogs: () => 300,
});
assert.equal(scoped.grossSalesInclTax, 550);
assert.equal(scoped.taxAmount, 50);
assert.equal(scoped.netRevenueExclTax, 500);
assert.equal(scoped.cogsBasis, "fifo-allocations-with-snapshot-fallback");
assert.match(scoped.basisLabel, /FIFO batch allocations/);

// Costed-lines split: unknown-cost revenue excluded from profit.
// Lines 500 costed (cogs 300) + 500 unknown => costed revenue 500,
// grossProfitCostedLines 200, unknown value net of returns.
const split = summarizeSales({
  transactions: [{ id: "1", total_amount: 1000, tax_amount: 0 }],
  items: [
    { id: "i1", sales_transaction_id: "1", product_id: "p1", quantity: 10, selling_price: 50 },
    { id: "i2", sales_transaction_id: "1", product_id: "p2", quantity: 10, selling_price: 50 },
  ],
  returns: [{ id: "r1", sales_transaction_id: "1" }],
  returnItems: [{ sales_return_id: "r1", product_id: "p2", quantity: 5, unit_price: 50 }],
  lineCogs: (i) => (i.id === "i1" ? 300 : null),
});
assert.equal(split.unknownCostSalesValue, 250); // half returned
assert.equal(split.netRevenueExclTax, 750);
assert.equal(split.costedNetRevenueExclTax, 562.5); // 750 * (1 - 250/1000)
assert.equal(split.grossProfitCostedLines, 262.5);

// Zero-fill: quiet days appear as 0, bounds honoured, span fallback.
const filled = zeroFillDailySeries(
  [{ date: "2027-01-01", sales: 10 }, { date: "2027-01-04", sales: 40 }],
  "2027-01-01", "2027-01-05", (date) => ({ date, sales: 0 }));
assert.deepEqual(filled.map((d) => [d.date, d.sales]),
  [["2027-01-01", 10], ["2027-01-02", 0], ["2027-01-03", 0], ["2027-01-04", 40], ["2027-01-05", 0]]);
assert.equal(zeroFillDailySeries(filled, null, null, (date) => ({ date, sales: 0 })).length, 5);
assert.equal(zeroFillDailySeries([], "2027-01-01", "2027-01-03", (date) => ({ date, sales: 0 })).length, 3);

// Return adjustments by product/customer key; cancelled never nets.
const adj = returnAdjustmentsByKey(
  [{ id: "r1", sales_transaction_id: "1" }, { id: "r2", sales_transaction_id: "1", status: "cancelled" }],
  [
    { sales_return_id: "r1", product_id: "p1", quantity: 2, unit_price: 50, discount: 10 },
    { sales_return_id: "r2", product_id: "p1", quantity: 9, unit_price: 50 },
  ],
  (_row, item) => String(item.product_id));
assert.deepEqual(adj.get("p1"), { quantity: 2, value: 90 });

console.log("consistent-calculation PASS");
