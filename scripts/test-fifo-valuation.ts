import assert from "node:assert/strict";
import {
  computeFifoInventoryValuation,
  computeInventoryValuation,
  FIFO_VALUATION_BASIS,
  FIFO_VALUATION_BASIS_LABEL,
  FIFO_VALUATION_CUTOVER,
} from "../src/lib/inventory/valuation";

// Cutover / basis constants (Umair, 31 Dec 2026).
assert.equal(FIFO_VALUATION_CUTOVER, "2026-12-31");
assert.equal(FIFO_VALUATION_BASIS, "fifo-landed-cost");
assert.equal(FIFO_VALUATION_BASIS_LABEL, "FIFO landed cost");

// Umair's example: 50 received at landed 1.40 (50x1 + 20 transport),
// 20 sold, 30 on hand -> headline 42.
const ex = computeFifoInventoryValuation(
  [{ productId: "p1", productName: "Widget", currentStock: 30, defaultSellingPrice: 5 }],
  [{ productId: "p1", receivedQty: 50, landedUnitCost: 1.4, receivedAt: "2026-12-01" }],
  { p1: 20 }
);
assert.equal(ex.totalValue, 42);
assert.equal(ex.valuedUnits, 30);
assert.equal(ex.unknownCostUnits, 0);
assert.equal(ex.unknownCostProductCount, 0);
assert.equal(ex.basis, FIFO_VALUATION_BASIS);
assert.equal(ex.cutover, FIFO_VALUATION_CUTOVER);

// Two batches: net sold FIFO-consumes the oldest, remaining carries the
// newest batch's landed cost (not last-price, not average).
// 50@1 (old) + 50@2 (new), sold 60, stock 40 -> remaining 40@2 = 80.
const two = computeFifoInventoryValuation(
  [{ productId: "p1", currentStock: 40, defaultSellingPrice: 9 }],
  [
    { productId: "p1", receivedQty: 50, landedUnitCost: 2, receivedAt: "2026-12-10" },
    { productId: "p1", receivedQty: 50, landedUnitCost: 1, receivedAt: "2026-12-01" },
  ],
  new Map([["p1", 60]])
);
assert.equal(two.totalValue, 80);
assert.equal(two.unknownCostUnits, 0);

// Partial span: sold 30 of 50@1 + 50@2, stock 70 -> 20@1 + 50@2 = 120.
const span = computeFifoInventoryValuation(
  [{ productId: "p1", currentStock: 70 }],
  [
    { productId: "p1", receivedQty: 50, landedUnitCost: 1, receivedAt: "2026-12-01" },
    { productId: "p1", receivedQty: 50, landedUnitCost: 2, receivedAt: "2026-12-10" },
  ],
  { p1: 30 }
);
assert.equal(span.totalValue, 120);

// Unknown-cost batch: flagged with selling estimate, never in headline,
// never silently zero-valued. Stock 30 = 10 unknown (newest) + 20@1.4.
const unknown = computeFifoInventoryValuation(
  [{ productId: "p1", productName: "Widget", currentStock: 30, defaultSellingPrice: 5 }],
  [
    { productId: "p1", receivedQty: 20, landedUnitCost: 1.4, receivedAt: "2026-12-01" },
    { productId: "p1", receivedQty: 10, landedUnitCost: null, receivedAt: "2026-12-10" },
  ],
  { p1: 0 }
);
assert.equal(unknown.totalValue, 28);
assert.equal(unknown.unknownCostUnits, 10);
assert.equal(unknown.unknownCostProductCount, 1);
assert.equal(unknown.unknownCostSellingEstimate, 50);
assert.deepEqual(unknown.unknownCostProducts, [
  { productId: "p1", productName: "Widget", units: 10, sellingPriceEstimate: 50 },
]);

// Stock with no batch cover at all is unknown-cost too.
const noBatch = computeFifoInventoryValuation(
  [{ productId: "p1", currentStock: 7, defaultSellingPrice: 3 }],
  [],
  {}
);
assert.equal(noBatch.totalValue, 0);
assert.equal(noBatch.unknownCostUnits, 7);
assert.equal(noBatch.unknownCostSellingEstimate, 21);

// Stock cap: batch remaining (100) exceeds on-hand stock (30) -> value
// only the newest 30 units: 30@2 = 60, nothing flagged unknown.
const cap = computeFifoInventoryValuation(
  [{ productId: "p1", currentStock: 30, defaultSellingPrice: 9 }],
  [
    { productId: "p1", receivedQty: 50, landedUnitCost: 1, receivedAt: "2026-12-01" },
    { productId: "p1", receivedQty: 50, landedUnitCost: 2, receivedAt: "2026-12-10" },
  ],
  { p1: 0 }
);
assert.equal(cap.totalValue, 60);
assert.equal(cap.valuedUnits, 30);
assert.equal(cap.unknownCostUnits, 0);

// Oversell / negative stock clamps at 0: no negative value, no unknown.
const oversell = computeFifoInventoryValuation(
  [{ productId: "p1", currentStock: -15, defaultSellingPrice: 5 }],
  [{ productId: "p1", receivedQty: 50, landedUnitCost: 1.4, receivedAt: "2026-12-01" }],
  { p1: 65 }
);
assert.equal(oversell.totalValue, 0);
assert.equal(oversell.valuedUnits, 0);
assert.equal(oversell.unknownCostUnits, 0);
assert.equal(oversell.products[0].stockUnits, 0);

// Legacy last-price function unchanged for existing callers.
const legacy = computeInventoryValuation([
  { productId: "p1", currentStock: 30, lastPurchasePrice: 1.4, defaultSellingPrice: 5 },
  { productId: "p2", productName: "NoCost", currentStock: 10, lastPurchasePrice: 0, defaultSellingPrice: 5 },
  { productId: "p3", currentStock: -4, lastPurchasePrice: 2, defaultSellingPrice: 5 },
]);
assert.equal(legacy.totalValue, 42);
assert.equal(legacy.unknownCostUnits, 10);
assert.equal(legacy.unknownCostProductCount, 1);
assert.equal(legacy.unknownCostSellingEstimate, 50);

console.log("test-fifo-valuation PASS");
