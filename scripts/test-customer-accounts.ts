import assert from "node:assert/strict";
import { collectionMethod, creditCollections, creditStatement, customerScope, ledgerPayments, accountRows, empty, present, totals, validCollection } from "../src/lib/sales/customer-accounts";
import { formatBooksAmount } from "../src/lib/books/format";

const day = "2026-12-29";
const base = { customer_id: "fixture", created_at: day, payment_type: "credit", credit_due_date: "2026-12-28" };
const tx = { ...base, id: "invoice", invoice_number: "INV", total_amount: 1588.90 };
const data = {
  ...empty,
  transactions: [tx, { ...tx, id: "cancelled", status: "cancelled" }],
  salesReturns: [{ id: "return", customer_id: "fixture", sales_transaction_id: tx.id, status: "confirmed" }],
  salesReturnItems: [{ sales_return_id: "return", quantity: 1, unit_price: 19.43 }],
  payments: [
    { ...base, id: "paid", amount: 1568.14 },
    { ...base, id: "void", amount: 1.33, voided_at: day },
  ],
  allocations: [{ customer_payment_id: "void", sales_transaction_id: tx.id, amount: 1.33 }],
};
const receipts = { ...empty, payments: [
  { ...base, id: "last", amount: 1, payment_date: day, payment_method: "bank" },
  { ...base, id: "old", amount: 1, payment_date: "2026-12-01", payment_method: "card" },
  { ...base, id: "void", amount: 1, payment_date: "2026-12-30", payment_method: "other", voided_at: day },
] };
assert.equal(collectionMethod(receipts, "fixture", "card"), "card");
assert.equal(collectionMethod(receipts, "fixture", "credit"), "bank");
assert.equal(collectionMethod(receipts, "fixture"), "bank");
assert.equal(collectionMethod(receipts, "different"), "cash");

const balance = totals(accountRows(data), day);
assert.deepEqual([balance.rows.length, balance.total, balance.paid, balance.returned, balance.outstanding, balance.overdue, balance.late], [1, 1588.9, 1568.14, 19.43, 1.33, 1.33, 1]);
for (const currency of ["EUR", "PKR", "USD", "GBP"] as const) {
  const factor = currency === "PKR" ? 300 : currency === "USD" ? 1.1 : currency === "GBP" ? 0.85 : 1;
  const convert = (n: number) => Number((n * factor).toFixed(2));
  const rows = accountRows({
    ...empty,
    transactions: [
      { ...tx, total_amount: convert(737.15) },
      { ...tx, id: "settled", total_amount: convert(0.13), payment_type: "cash" },
    ],
    payments: [{ ...base, id: "partial", amount: convert(251.47) }],
    allocations: [{ customer_payment_id: "partial", sales_transaction_id: tx.id, amount: convert(251.47) }],
  });
  const b = totals(rows, day);
  assert.equal(b.due.length, 1);
  assert.equal(b.outstanding, Number((convert(737.15) - convert(251.47)).toFixed(2)));
  assert.equal(formatBooksAmount(b.outstanding, currency, "en-US"), formatBooksAmount(b.due[0].remaining, currency, "en-US"));
  assert.equal(Math.round((b.total - b.paid - b.returned - b.adjustment) * 100), Math.round(b.outstanding * 100));
}
assert.equal(accountRows({ ...empty, transactions: [{ ...tx, total_amount: 0, discount_amount: 3, tax_amount: 1 }],
  salesItems: [{ sales_transaction_id: tx.id, product_id: "p", quantity: 2, selling_price: 10, discount: 2, created_at: day }] })[0].remaining, 16);
for (const value of ["", "0", "-1", "1.331", "1.34", "NaN", "Infinity"]) assert.equal(validCollection(value, 1.33), false);
for (const value of ["0.01", "1", "1.33"]) assert.equal(validCollection(value, 1.33), true);
for (const value of ["None", " none ", null, ""]) assert.equal(present(value), "—");
console.log("PASS customer account fixtures, reconciliation, four currencies and collection bounds");

const customers = Array.from({ length: 31 }, (_, i) => ({
  id: i === 0 ? "fixture" : String(i), customer_name: String(i), is_active: i < 13,
}));
const ledger = { ...data, customers, payments: [...data.payments, { ...base, id: "old", customer_id: "30", amount: 7 }] };
assert.equal(customerScope(customers).active.length, 13);
assert.equal(customerScope(customers).archivedCount, 18);
assert.deepEqual(ledgerPayments(ledger).map(p => p.id), ["paid"]);
customers[0].is_active = false;
assert.equal(customerScope(customers).active.length, 12);
assert.equal(ledgerPayments(ledger).length, 0);
assert.equal(ledgerPayments(ledger, "fixture")[0].amount, 1568.14);
assert.equal(totals(accountRows(ledger), day).outstanding, 1.33);
customers[0].is_active = true;
assert.equal(ledgerPayments(ledger).length, 1);
assert.equal(customerScope([{ id: "legacy", is_active: null }]).active.length, 1);

const later = day + "T15:00:00Z";
const mixed = {
  ...data, customers,
  transactions: [tx, { ...tx, id: "cash", payment_type: "cash", total_amount: 25 }],
  payments: [
    { ...base, id: "checkout", amount: 25 },
    { ...base, id: "first", amount: 100, created_at: later },
    { ...base, id: "second", amount: 50, created_at: "2026-12-30" },
    { ...data.payments[1], created_at: later },
  ],
  allocations: [
    ...data.allocations,
    { customer_payment_id: "checkout", sales_transaction_id: "cash", amount: 25 },
    { customer_payment_id: "first", sales_transaction_id: tx.id, amount: 100 },
    { customer_payment_id: "second", sales_transaction_id: tx.id, amount: 50 },
  ],
  salesReturns: [{ ...data.salesReturns[0], return_date: "2026-12-31" }],
};
const invoices = accountRows(mixed);
assert.deepEqual(creditCollections(mixed, invoices, "fixture").map(p => p.id), ["first", "second"]);
const statement = creditStatement(mixed, invoices, "fixture");
assert.deepEqual(statement.entries.map(e => [e.before, e.paid, e.remaining]), [
  [0, 0, 158890], [158890, 10000, 148890], [148890, 5000, 143890], [143890, 0, 141947],
]);
assert.equal(statement.summary.outstanding, 1419.47);
assert.equal(creditStatement(data, balance.rows, "fixture").entries.at(-1)?.remaining, 133);
