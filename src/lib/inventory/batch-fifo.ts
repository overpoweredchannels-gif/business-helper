// FIFO batch consumption (Umair, 31 Dec 2026): oldest received batch
// first; batch cost = purchase price + allocated landed expenses.
// Unknown cost is flagged, never silently zero.
export interface BatchStock {
  purchaseItemId: string;
  batchNumber: string | null;
  receivedQty: number;
  soldQty: number; // net of returns/cancellations
  landedUnitCost: number | null; // null = unknown cost
  receivedAt: string;
}
export interface BatchAllocation {
  purchaseItemId: string | null;
  batchNumber: string | null;
  quantity: number;
  unitCost: number | null;
  costUnknown: boolean;
}
export const batchRemaining = (b: BatchStock) => Math.max(0, b.receivedQty - b.soldQty);
export const batchValue = (b: BatchStock): number | null =>
  b.landedUnitCost == null ? null : batchRemaining(b) * b.landedUnitCost;

export function allocateFifo(batches: readonly BatchStock[], quantity: number): BatchAllocation[] {
  let left = Math.max(0, quantity);
  const out: BatchAllocation[] = [];
  const ordered = [...batches].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  for (const batch of ordered) {
    if (left <= 0) break;
    const take = Math.min(batchRemaining(batch), left);
    if (take <= 0) continue;
    out.push({
      purchaseItemId: batch.purchaseItemId, batchNumber: batch.batchNumber,
      quantity: take, unitCost: batch.landedUnitCost,
      costUnknown: batch.landedUnitCost == null,
    });
    left -= take;
  }
  if (left > 0) {
    // Oversell / legacy stock with no purchase batch: flagged unknown.
    out.push({ purchaseItemId: null, batchNumber: null, quantity: left, unitCost: null, costUnknown: true });
  }
  return out;
}
