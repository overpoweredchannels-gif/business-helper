import assert from "node:assert";
import { allocateLandedCost } from "../src/lib/purchases/landed-cost";

// Umair's example: 50 items at Rs1 = Rs50, transport Rs20, total Rs70.
const [only] = allocateLandedCost([{ quantity: 50, purchase_price: 1 }], 20);
assert.equal(only.allocatedExpense, 20);
assert.equal(only.landedUnitCost, 1.4);

// By value: 10x100 + 10x300, expense 40 -> 10 / 30.
const two = allocateLandedCost(
  [{ quantity: 10, purchase_price: 100 }, { quantity: 10, purchase_price: 300 }], 40);
assert.deepEqual(two.map((a) => a.allocatedExpense), [10, 30]);
assert.equal(two[0].landedUnitCost, 101);
assert.equal(two[1].landedUnitCost, 303);

// Shares always foot to the expense total (rounding remainder).
const three = allocateLandedCost(
  [{ quantity: 1, purchase_price: 10 }, { quantity: 1, purchase_price: 10 }, { quantity: 1, purchase_price: 10 }], 10);
assert.equal(Math.round(three.reduce((s, a) => s + a.allocatedExpense, 0) * 1000) / 1000, 10);

// Zero-value invoice falls back to quantity.
const zero = allocateLandedCost(
  [{ quantity: 30, purchase_price: 0 }, { quantity: 10, purchase_price: 0 }], 8);
assert.deepEqual(zero.map((a) => a.allocatedExpense), [6, 2]);
assert.equal(zero[0].basis, "quantity");

console.log("test-landed-cost PASS");
import { resolveLandedPayee } from "../src/lib/purchases/landed-cost";
assert.equal(resolveLandedPayee({ payeeType: "supplier_billed", supplierId: "s1" }).supplierId, "s1");
const tp = resolveLandedPayee({ payeeType: "transporter_paid", supplierId: "s1", paymentAccountId: "a1" });
assert.equal(tp.supplierId, null); assert.equal(tp.paymentAccountId, "a1");
const ep = resolveLandedPayee({ payeeType: "employee_paid", supplierId: "s1", actorProfileId: "p1" });
assert.equal(ep.supplierId, null); assert.equal(ep.reimbursementStatus, "pending"); assert.equal(ep.payeeProfileId, "p1");
assert.equal(resolveLandedPayee({ payeeType: "transporter_invoiced", supplierId: "s1" }).paymentAccountId, null);
assert.equal(resolveLandedPayee({ supplierId: "s1" }).payeeType, "transporter_paid");
console.log("test-landed-payee PASS");
