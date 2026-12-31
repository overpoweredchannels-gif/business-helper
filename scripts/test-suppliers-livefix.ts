import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeRefundSettlement } from "../src/lib/sales/refund-settlement";
import { computeGrossReturnedValueBySalesTransaction, computeReturnedValueBySalesTransaction } from "../src/lib/sales/returns-offset";
import { accountRows, empty, totals } from "../src/lib/sales/customer-accounts";

// D: pre-save refund display must be excess only (1000 paid 400 return 800 -> 200).
assert.equal(computeRefundSettlement({ invoiceTotal: 1000, paidAllocated: 400, priorReturnOffset: 0, returnValue: 800, method: "cash" }).refundPayable, 200);

// E: cash-refunded return gross 350, receivable offset 0; profile Returns shows gross.
const returns = [{ id: "r1", customer_id: "c1", sales_transaction_id: "tx1", status: "confirmed", refund_method: "cash", refund_amount: 350, refund_status: "recorded" }];
const items = [{ sales_return_id: "r1", quantity: 7, unit_price: 50, discount: 0 }];
assert.equal(computeGrossReturnedValueBySalesTransaction(returns, items).tx1, 350);
assert.equal(computeReturnedValueBySalesTransaction(returns, items).tx1, 0);
const rows = accountRows({
  ...empty,
  transactions: [{ id: "tx1", customer_id: "c1", invoice_number: "S-1", total_amount: 1000, payment_type: "cash", status: "paid", created_at: "2026-12-31" }],
  salesReturns: returns, salesReturnItems: items,
});
assert.equal(totals(rows, "2026-12-31").returned, 350);

// A: cancel reversal movement must be stamped now(), not item created_at.
const migration = readFileSync("src/lib/migrations/20261231_return_movement_timestamp_fix.sql", "utf8");
assert.ok(migration.includes("'created_at', pg_catalog.now()"));
assert.ok(!migration.includes("'created_at', i.created_at"));

console.log("PASS suppliers livefix: refund excess, gross returns, cancel timestamp");

// Duplicate purchase expense popup (Umair 31 Dec): OK adds again,
// Cancel does not create; no popup when not a duplicate.
import { confirmDuplicatePurchaseExpense, duplicateExpensePopupText, resolveInlineDuplicateExpenseLines } from "../src/lib/purchases/duplicate-expense";
const existing = [{ purchase_transaction_id: "p1", expense_type: "Purchase Transport", amount: 20, notes: "ZZ" }];
const candidate = { expense_type: "purchase transport", amount: 20, notes: "ZZ" };
let popup = "";
assert.equal(confirmDuplicatePurchaseExpense(existing, candidate, "p1", "€20.00", (m) => { popup = m; return true; }), true);
assert.ok(popup.includes("already added this expense") && popup.includes("OK = add again. Cancel = do not create it."));
assert.equal(confirmDuplicatePurchaseExpense(existing, candidate, "p1", "€20.00", () => false), false);
assert.equal(confirmDuplicatePurchaseExpense(existing, { ...candidate, amount: 25 }, "p1", "€25.00", () => { throw new Error("popup must not show"); }), true);
assert.equal(confirmDuplicatePurchaseExpense(existing, candidate, "other-purchase", "€20.00", () => { throw new Error("popup must not show"); }), true);
// Notes distinguish only when entered: blank notes still matches type+amount.
assert.equal(confirmDuplicatePurchaseExpense(existing, { expense_type: "Purchase Transport", amount: 20, notes: "" }, "p1", "€20.00", () => false), false);
assert.equal(confirmDuplicatePurchaseExpense(existing, { expense_type: "Purchase Transport", amount: 20, notes: "second trip" }, "p1", "€20.00", () => { throw new Error("popup must not show"); }), true);
// Inline: OK keeps both identical lines, Cancel keeps only the first.
const lines = [
  { expense_type: "Purchase Transport", amount: "20", notes: "" },
  { expense_type: "Purchase Transport", amount: "20", notes: "" },
];
assert.equal(resolveInlineDuplicateExpenseLines(lines, () => "€20.00", () => true).length, 2);
assert.equal(resolveInlineDuplicateExpenseLines(lines, () => "€20.00", () => false).length, 1);
assert.ok(duplicateExpensePopupText(candidate, "€20.00").startsWith("You have already added this expense to this purchase invoice:"));
console.log("PASS duplicate expense popup: OK adds again, Cancel does not create");
