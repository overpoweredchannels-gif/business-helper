// Inventory valuation — the ONE cost basis for stock value.
//
// SUPERSESSION (Umair, 2026-12-31): from FIFO_VALUATION_CUTOVER the headline
// stock value basis is FIFO landed cost (computeFifoInventoryValuation
// below) — remaining stock valued at the landed unit cost (purchase price +
// allocated landed expenses) of the newest batches still on hand after
// FIFO consumption of net sales. This supersedes the 2026-10-22 M1
// decision-1 basis (stock × last purchase price) for inventory value going
// forward only: historical profit/COGS figures are NOT rewritten or
// restated. computeInventoryValuation (last-price) is retained unchanged
// for existing AI/other callers until they migrate to the FIFO function;
// do not fork either logic.
//
// Rules shared by both bases: stock with no known cost contributes 0 to
// the headline and is NEVER silently zero-valued or valued at its selling
// price (the old Dashboard rule, which overstated the figure: production
// read Rs 8,429,691.56 on the Dashboard vs Rs 6,717,241.56 in Business
// Intelligence). Unknown-cost stock is surfaced separately as a flagged
// set: product count, units, and an explicitly-labelled selling-price
// ESTIMATE. Negative stock clamps at 0 (the old Dashboard rule subtracted
// it; BI already clamped).

import { safeNumber } from "@/lib/tradeos/validators";

export interface InventoryValuationProductInput {
  productId: string | number;
  productName?: string | null;
  currentStock?: number | string | null;
  lastPurchasePrice?: number | string | null;
  defaultSellingPrice?: number | string | null;
}

export interface UnknownCostStockItem {
  productId: string;
  productName: string;
  units: number;
  /** Stock × selling price — an ESTIMATE for flagging, never part of the headline value. */
  sellingPriceEstimate: number;
}

export interface InventoryValuation {
  /** Headline cost-basis stock value (known-cost stock only, negatives clamped). */
  totalValue: number;
  unknownCostProductCount: number;
  unknownCostUnits: number;
  /** Selling-price estimate of the unknown-cost stock — display only, always labelled an estimate. */
  unknownCostSellingEstimate: number;
  unknownCostProducts: UnknownCostStockItem[];
}

export function computeInventoryValuation(
  products: readonly InventoryValuationProductInput[]
): InventoryValuation {
  let totalValue = 0;
  let unknownCostUnits = 0;
  let unknownCostSellingEstimate = 0;
  const unknownCostProducts: UnknownCostStockItem[] = [];

  for (const product of products) {
    const stock = safeNumber(product.currentStock);
    const cost = safeNumber(product.lastPurchasePrice);
    if (cost > 0) {
      totalValue += Math.max(0, stock) * cost;
      continue;
    }
    if (stock > 0) {
      const sellingPrice = Math.max(0, safeNumber(product.defaultSellingPrice));
      const estimate = stock * sellingPrice;
      unknownCostUnits += stock;
      unknownCostSellingEstimate += estimate;
      unknownCostProducts.push({
        productId: String(product.productId),
        productName: product.productName ?? "",
        units: stock,
        sellingPriceEstimate: estimate,
      });
    }
  }

  return {
    totalValue,
    unknownCostProductCount: unknownCostProducts.length,
    unknownCostUnits,
    unknownCostSellingEstimate,
    unknownCostProducts,
  };
}

// ---------------------------------------------------------------------------
// FIFO landed-cost valuation (Umair, 2026-12-31) — the going-forward basis.
// ---------------------------------------------------------------------------

/** Date from which FIFO landed cost is the inventory-value basis. Historical profit/COGS before this date is not restated. */
export const FIFO_VALUATION_CUTOVER = "2026-12-31";

/** Machine-readable basis identifier for the FIFO valuation result. */
export const FIFO_VALUATION_BASIS = "fifo-landed-cost";

/** Human-readable basis label for display next to the headline figure. */
export const FIFO_VALUATION_BASIS_LABEL = "FIFO landed cost";

export interface FifoValuationBatchInput {
  productId: string | number;
  receivedQty: number;
  /** Purchase price + allocated landed expenses per unit; null (or <= 0 / non-finite) = unknown cost. */
  landedUnitCost: number | null;
  /** ISO date/timestamp the batch was received; oldest is consumed first. */
  receivedAt: string;
}

/** Net units sold per product (sales − returns/cancellations), keyed by productId. */
export type NetSoldByProduct =
  | ReadonlyMap<string | number, number>
  | Readonly<Record<string, number | string | null | undefined>>;

export interface FifoValuationProductBreakdown {
  productId: string;
  productName: string;
  /** max(currentStock, 0) — the cap the valued remaining was limited to. */
  stockUnits: number;
  /** Units valued at a known landed cost (included in totalValue). */
  valuedUnits: number;
  value: number;
  /** On-hand units with no known-cost batch cover — flagged, never in totalValue. */
  unknownCostUnits: number;
  /** unknownCostUnits × selling price — an ESTIMATE for flagging only. */
  sellingPriceEstimate: number;
}

export interface FifoInventoryValuation extends InventoryValuation {
  basis: typeof FIFO_VALUATION_BASIS;
  basisLabel: typeof FIFO_VALUATION_BASIS_LABEL;
  cutover: typeof FIFO_VALUATION_CUTOVER;
  /** Total units valued at a known landed cost across all products. */
  valuedUnits: number;
  products: FifoValuationProductBreakdown[];
}

function netSoldFor(netSoldByProduct: NetSoldByProduct, productId: string | number): number {
  const raw =
    netSoldByProduct instanceof Map
      ? netSoldByProduct.get(productId) ?? netSoldByProduct.get(String(productId))
      : (netSoldByProduct as Readonly<Record<string, unknown>>)[String(productId)];
  // Negative net sold (returns exceeding recorded sales) consumes nothing.
  return Math.max(0, safeNumber(raw));
}

/**
 * FIFO landed-cost stock value.
 *
 * Per product: net sold units are FIFO-consumed from the oldest batches,
 * so the remaining batches are the newest. The valued remaining is then
 * capped at max(currentStock, 0), taking the newest remaining units first
 * (batch records can overstate on-hand stock after adjustments/damage;
 * currentStock is the on-hand truth). Headline totalValue =
 * Σ capped remaining × landedUnitCost over known-cost batches only.
 * On-hand units not covered by a known-cost batch (unknown-cost batch, or
 * no batch at all) are flagged as unknownCost units/products with a
 * selling-price estimate — never silently zero-valued and never in the
 * headline. Negative stock clamps at 0. Batches whose productId is not in
 * `products` are ignored; `lastPurchasePrice` is not used on this basis.
 */
export function computeFifoInventoryValuation(
  products: readonly InventoryValuationProductInput[],
  batches: readonly FifoValuationBatchInput[],
  netSoldByProduct: NetSoldByProduct
): FifoInventoryValuation {
  const batchesByProduct = new Map<string, FifoValuationBatchInput[]>();
  for (const batch of batches) {
    const key = String(batch.productId);
    const list = batchesByProduct.get(key);
    if (list) list.push(batch);
    else batchesByProduct.set(key, [batch]);
  }

  let totalValue = 0;
  let valuedUnitsTotal = 0;
  let unknownCostUnits = 0;
  let unknownCostSellingEstimate = 0;
  const unknownCostProducts: UnknownCostStockItem[] = [];
  const breakdown: FifoValuationProductBreakdown[] = [];

  for (const product of products) {
    const productId = String(product.productId);
    const stockCap = Math.max(0, safeNumber(product.currentStock));

    // Oldest first (stable for equal receivedAt: input order wins).
    const ordered = (batchesByProduct.get(productId) ?? [])
      .map((batch, index) => ({ batch, index }))
      .sort(
        (a, b) =>
          String(a.batch.receivedAt ?? "").localeCompare(String(b.batch.receivedAt ?? "")) ||
          a.index - b.index
      )
      .map(({ batch }) => batch);

    // FIFO-consume net sold from the oldest batches.
    let toConsume = netSoldFor(netSoldByProduct, product.productId);
    const remaining = ordered.map((batch) => {
      const received = Math.max(0, safeNumber(batch.receivedQty));
      const consumed = Math.min(received, toConsume);
      toConsume -= consumed;
      return { batch, units: received - consumed };
    });

    // Cap valued remaining at on-hand stock, newest remaining first.
    let capLeft = stockCap;
    let value = 0;
    let valuedUnits = 0;
    let unknownUnits = 0;
    for (let i = remaining.length - 1; i >= 0 && capLeft > 0; i--) {
      const take = Math.min(remaining[i].units, capLeft);
      if (take <= 0) continue;
      capLeft -= take;
      const cost = remaining[i].batch.landedUnitCost;
      if (cost != null && Number.isFinite(cost) && cost > 0) {
        value += take * cost;
        valuedUnits += take;
      } else {
        unknownUnits += take;
      }
    }
    // On-hand stock no remaining batch covers is unknown-cost, flagged.
    if (capLeft > 0) unknownUnits += capLeft;

    const sellingPrice = Math.max(0, safeNumber(product.defaultSellingPrice));
    const estimate = unknownUnits * sellingPrice;

    totalValue += value;
    valuedUnitsTotal += valuedUnits;
    unknownCostUnits += unknownUnits;
    unknownCostSellingEstimate += estimate;
    if (unknownUnits > 0) {
      unknownCostProducts.push({
        productId,
        productName: product.productName ?? "",
        units: unknownUnits,
        sellingPriceEstimate: estimate,
      });
    }
    breakdown.push({
      productId,
      productName: product.productName ?? "",
      stockUnits: stockCap,
      valuedUnits,
      value,
      unknownCostUnits: unknownUnits,
      sellingPriceEstimate: estimate,
    });
  }

  return {
    totalValue,
    unknownCostProductCount: unknownCostProducts.length,
    unknownCostUnits,
    unknownCostSellingEstimate,
    unknownCostProducts,
    basis: FIFO_VALUATION_BASIS,
    basisLabel: FIFO_VALUATION_BASIS_LABEL,
    cutover: FIFO_VALUATION_CUTOVER,
    valuedUnits: valuedUnitsTotal,
    products: breakdown,
  };
}
