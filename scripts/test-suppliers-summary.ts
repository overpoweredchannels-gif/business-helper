import assert from "node:assert";
import { computeSuppliersSummary, allocateOldestDueFirst, ledgerPeriod, dueDateOf } from "../src/lib/suppliers/summary";
// Advance of supplier B never nets supplier A's payable.
const s = computeSuppliersSummary({ today: "2026-12-31",
  openInvoices: [
    { supplierId: "A", remainingPayable: 1000, purchaseDate: "2026-12-01", creditDays: 15 }, // due Dec 16 overdue
    { supplierId: "A", remainingPayable: 500, purchaseDate: "2026-12-28", creditDays: 7 },   // due Jan 4, within 7
    { supplierId: "B", remainingPayable: 200, purchaseDate: "2026-12-30", creditDays: null }, // unclassified
  ],
  advanceBySupplier: { B: 300, C: 50 } });
assert.deepEqual(s, { totalPayable: 1700, overdue: 1000, dueIn7Days: 500, advances: 350 });
assert.equal(dueDateOf({ supplierId: "A", remainingPayable: 1, purchaseDate: "2026-12-28", creditDays: 7 }), "2027-01-04");
// Oldest due first; overpayment becomes explicit advance.
const a = allocateOldestDueFirst({ amount: 1200, openInvoices: [
  { id: "new", remainingPayable: 500, dueDate: "2027-01-04", purchaseDate: "2026-12-28" },
  { id: "old", remainingPayable: 1000, dueDate: "2026-12-16", purchaseDate: "2026-12-01" },
]});
assert.deepEqual(a.allocations, [{ id: "old", amount: 1000 }, { id: "new", amount: 200 }]);
assert.equal(allocateOldestDueFirst({ amount: 2000, openInvoices: [
  { id: "old", remainingPayable: 1000, dueDate: "2026-12-16", purchaseDate: null }] }).advance, 1000);
// Ledger opening + movement = closing.
const l = ledgerPeriod([
  { date: "2026-11-15", debit: 1000, credit: 0 },
  { date: "2026-11-20", debit: 0, credit: 400 },
  { date: "2026-12-05", debit: 500, credit: 0 },
  { date: "2026-12-10", debit: 0, credit: 200 },
], "2026-12-01", "2026-12-31");
assert.equal(l.opening, 600); assert.equal(l.movement, 300); assert.equal(l.closing, 900);
assert.equal(l.periodEntries.length, 2);
console.log("test-suppliers-summary PASS");
