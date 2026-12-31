import assert from "node:assert";
import { allocateFifo, batchRemaining, batchValue, type BatchStock } from "../src/lib/inventory/batch-fifo";

// Purchase 50 landed 1.40 (50x1 + 20 transport), sale 20 -> remaining 30.
const b1: BatchStock = { purchaseItemId: "p1", batchNumber: "B-1", receivedQty: 50, soldQty: 0, landedUnitCost: 1.4, receivedAt: "2026-12-01" };
const a1 = allocateFifo([b1], 20);
assert.deepEqual(a1.map((a) => [a.batchNumber, a.quantity, a.unitCost]), [["B-1", 20, 1.4]]);
assert.equal(batchRemaining({ ...b1, soldQty: 20 }), 30);
assert.equal(batchValue({ ...b1, soldQty: 20 }), 42);

// Sale spanning two batches FIFO (oldest first).
const b2: BatchStock = { purchaseItemId: "p2", batchNumber: "B-2", receivedQty: 50, soldQty: 0, landedUnitCost: 2, receivedAt: "2026-12-10" };
const a2 = allocateFifo([b2, { ...b1, soldQty: 40 }], 25);
assert.deepEqual(a2.map((a) => [a.batchNumber, a.quantity]), [["B-1", 10], ["B-2", 15]]);

// Return/cancel restores same batch: soldQty net drops, remaining rises.
assert.equal(batchRemaining({ ...b1, soldQty: 20 - 5 }), 35);

// Unknown-cost legacy batch flagged, value null (never zero).
const legacy: BatchStock = { purchaseItemId: "p0", batchNumber: null, receivedQty: 10, soldQty: 0, landedUnitCost: null, receivedAt: "2026-01-01" };
const a3 = allocateFifo([legacy], 4);
assert.equal(a3[0].costUnknown, true);
assert.equal(batchValue(legacy), null);

// Oversell beyond batches -> unknown allocation remainder.
const a4 = allocateFifo([b1], 60);
assert.equal(a4.at(-1)?.quantity, 10);
assert.equal(a4.at(-1)?.costUnknown, true);

console.log("test-batch-fifo PASS");
