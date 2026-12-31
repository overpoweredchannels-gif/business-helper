import assert from "node:assert";
import { computeRefundSettlement } from "../src/lib/sales/refund-settlement";
// Invoice 1000 paid 400 return 800: 600 clears outstanding, 200 excess.
assert.deepEqual(
  computeRefundSettlement({ invoiceTotal: 1000, paidAllocated: 400, priorReturnOffset: 0, returnValue: 800, method: "cash" }),
  { outstandingBefore: 600, appliedToOutstanding: 600, excess: 200, refundPayable: 200 });
// Fully paid: all excess refundable. Unpaid: nothing refundable.
assert.equal(computeRefundSettlement({ invoiceTotal: 100, paidAllocated: 100, priorReturnOffset: 0, returnValue: 40, method: "cash" }).refundPayable, 40);
assert.equal(computeRefundSettlement({ invoiceTotal: 100, paidAllocated: 0, priorReturnOffset: 0, returnValue: 40, method: "cash" }).refundPayable, 0);
console.log("test-refund-settlement PASS");
import { refundLedgerPostings } from "../src/lib/sales/refund-settlement";
// Cash excess posts outflow to Cash; bank excess to selected account.
assert.deepEqual(refundLedgerPostings({ method: "cash", amount: 50, status: "recorded" }),
  [{ direction: "out", kind: "sales_refund", amount: 50, accountId: null, date: null }]);
assert.equal(refundLedgerPostings({ method: "bank", amount: 50, status: "recorded", paymentAccountId: "acc1", accountAmount: 50 })[0].accountId, "acc1");
assert.equal(refundLedgerPostings({ method: "card", amount: 50, status: "recorded", paymentAccountId: "acc1" })[0].kind, "sales_refund");
// credit_adjust and zero excess never move cash.
assert.deepEqual(refundLedgerPostings({ method: "credit_adjust", amount: 50, status: "recorded" }), []);
assert.deepEqual(refundLedgerPostings({ method: "cash", amount: 0, status: "recorded" }), []);
// Cancelled: recovery pending keeps outflow; recovered adds reversal (net 0).
const pending = refundLedgerPostings({ method: "cash", amount: 50, status: "reversed", recoveryStatus: "pending" });
assert.equal(pending.length, 1); assert.equal(pending[0].kind, "sales_refund_recovery_pending");
const recovered = refundLedgerPostings({ method: "cash", amount: 50, status: "reversed", recoveryStatus: "recovered" });
assert.equal(recovered.reduce((a, p) => a + (p.direction === "in" ? p.amount : -p.amount), 0), 0);
console.log("test-refund-ledger-postings PASS");
