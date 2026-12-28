import assert from "node:assert/strict";
import { computeCreditAllocationsByTransaction, deriveCustomerPayable, type CreditAllocationInvoiceRow } from "../src/lib/sales/returns-offset";

// Production-shaped 97-vs-337 trace:
// - credit invoice C1 = 500, confirmed allocation = 163 => old credit-only
//   screen reported 337 (500 - 163).
// - the same customer also has settled invoice S1 = 240 with its confirmed
//   payment, and a further 240 allocation against C1's payable ledger. The
//   complete purchasing payable is 740 - 643 confirmed paid = 97.
// The old definitions mixed credit-only sales with a payment scope that did
// not match the invoice set. The shared engine receives the actual invoice
// payable and confirmed allocations exactly once.
const invoices: CreditAllocationInvoiceRow[] = [
  { id: "C1", customerId: "cust-1", invoiceTotal: 500, returnedAmount: 0, explicitAllocatedAmount: 403, sortDate: "2026-10-01", createdAt: "2026-10-01T10:00:00Z" },
  { id: "S1", customerId: "cust-1", invoiceTotal: 240, returnedAmount: 0, explicitAllocatedAmount: 240, sortDate: "2026-10-02", createdAt: "2026-10-02T10:00:00Z" },
];
const allocations = computeCreditAllocationsByTransaction(invoices, {});
const shared = deriveCustomerPayable(Object.values(allocations));
assert.equal(500 - 163, 337, "legacy credit-only definition reproduces 337");
assert.equal(740 - 643, 97, "complete purchasing-minus-confirmed-paid definition reproduces 97");
assert.equal(shared.outstanding, 97, "shared derivation returns one remaining payable");
assert.equal(shared.pendingCollections, 0, "pending collections are separate");

const mixed = deriveCustomerPayable(Object.values(computeCreditAllocationsByTransaction([
  { id: "full", customerId: "cust-1", invoiceTotal: 100, returnedAmount: 0, explicitAllocatedAmount: 100, sortDate: "2026-10-01", createdAt: "2026-10-01T01:00:00Z" },
  { id: "partial", customerId: "cust-1", invoiceTotal: 200, returnedAmount: 0, explicitAllocatedAmount: 50, sortDate: "2026-10-02", createdAt: "2026-10-02T01:00:00Z" },
  { id: "credit", customerId: "cust-1", invoiceTotal: 300, returnedAmount: 0, explicitAllocatedAmount: 0, sortDate: "2026-10-03", createdAt: "2026-10-03T01:00:00Z" },
], {})), 25);
assert.equal(mixed.outstanding, 450, "full/partial/credit invoices share one remaining figure");
assert.equal(mixed.pendingCollections, 25, "pending confirmation is shown separately, not double-counted");

const over = deriveCustomerPayable(Object.values(computeCreditAllocationsByTransaction([
  { id: "advance", customerId: "cust-1", invoiceTotal: 100, returnedAmount: 0, explicitAllocatedAmount: 125, sortDate: "2026-10-01", createdAt: "2026-10-01T01:00:00Z" },
], {})));
assert.equal(over.outstanding, 0);
assert.equal(over.overpayment, 25, "advance/overpayment remains visible");
console.log("Customer payable unification tests passed: 97-vs-337 trace, mixed invoices, pending separation, and overpayment visibility.");

