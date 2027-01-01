// Inventory analytics — pure functions, no I/O, no imports.
//
// Period semantics (shared by both functions): `period` selects a lookback
// window AND the trend bucket size, ending with the bucket that contains
// the anchor date (`now`):
//   "day"   -> last 30 days,   one bucket per day
//   "week"  -> last 12 weeks,  one bucket per week (weeks start Monday)
//   "month" -> last 12 months, one bucket per calendar month
// Ranked totals cover only lines inside that window. Trend buckets are
// zero-filled and chronological; bucket `end` is exclusive.
//
// Dates may be Date objects or strings. A date-only string ("2026-12-31")
// is read as local midnight; other strings go through `new Date(...)`.
// Lines/movements with an unparseable date are skipped. Negative
// quantity/amount lines (returns) net against the totals they belong to.
// Amounts are rounded to 2dp, quantities to 3dp, shares to 1dp.

import { quantityToMainUnits } from "../tradeos/units";

export type AnalyticsPeriod = "day" | "week" | "month";

export interface SaleLineInput {
  productId: string | number;
  quantity: number;
  amount: number;
  date: string | Date;
  customerId?: string | number | null;
  customerName?: string | null;
}

export interface AnalyticsProductInput {
  id: string | number;
  name: string;
  brand_id?: string | number | null;
  brandId?: string | number | null;
  category_id?: string | number | null;
  categoryId?: string | number | null;
}

export interface AnalyticsNamedInput {
  id: string | number;
  name: string;
}

export interface MovementInput {
  productId: string | number;
  quantityDelta: number;
  date: string | Date;
  movementType: string;
}

export interface InventorySalesTransactionInput {
  id: string | number;
  customerId?: string | number | null;
  customerName?: string | null;
  saleDate?: string | null;
  createdAt?: string | null;
  status?: string | null;
  discountAmount?: number | string | null;
}

export interface InventorySalesItemInput {
  salesTransactionId: string | number;
  productId: string | number;
  quantity: number | string;
  sellingPrice: number | string | null;
  discount?: number | string | null;
  unitMode?: "main" | "subunit" | null;
}

export interface InventorySalesReturnInput {
  id: string | number;
  salesTransactionId?: string | number | null;
  customerId?: string | number | null;
  customerName?: string | null;
  returnDate?: string | null;
  createdAt?: string | null;
  status?: string | null;
}

export interface InventorySalesReturnItemInput {
  salesReturnId: string | number;
  productId: string | number;
  quantity: number | string;
  unitPrice: number | string | null;
  discount?: number | string | null;
  unitMode?: "main" | "subunit" | null;
}

export interface InventoryProductUnitInput {
  id: string | number;
  units_per_pack?: number | null;
}

export interface RankedTotal {
  id: string;
  name: string;
  quantity: number;
  amount: number;
  lineCount: number;
  /** Share of the window's total amount, percent, 1dp (0 when total is 0). */
  sharePercent: number;
}

export interface ProductRankedTotal extends RankedTotal {
  categoryId: string;
  categoryName: string;
  brandId: string;
  brandName: string;
}

export interface CustomerProductTotal {
  customerId: string | null;
  customerName: string;
  productId: string;
  productName: string;
  quantity: number;
  amount: number;
  lineCount: number;
  /** ISO timestamp of the most recent line in this group. */
  lastDate: string;
}

export interface TrendBucket {
  /** "2026-12-31" (day), Monday's date (week), or "2026-12" (month). */
  key: string;
  /** Same as `key`; formatting for display is the caller's job. */
  label: string;
  /** Bucket start, ISO timestamp. */
  start: string;
  /** Bucket end (exclusive), ISO timestamp. */
  end: string;
  quantity: number;
  amount: number;
  lineCount: number;
}

export interface InventoryAnalytics {
  period: AnalyticsPeriod;
  /** Window start (inclusive), ISO timestamp. */
  from: string;
  /** Window end (exclusive), ISO timestamp. */
  to: string;
  totals: {
    quantity: number;
    amount: number;
    lineCount: number;
    productCount: number;
    customerCount: number;
  };
  /** Only categories with sales in the window, ranked. "__none" = No category. */
  categories: RankedTotal[];
  /** Only brands with sales in the window, ranked. "__none" = No brand. */
  brands: RankedTotal[];
  /** Only products with sales in the window, ranked. Unknown ids keep their id, name "Unknown product". */
  products: ProductRankedTotal[];
  /** Ranked customer x product pairs. Null customerId = walk-in, grouped by name. */
  customerProducts: CustomerProductTotal[];
  trend: TrendBucket[];
}

export interface MovementTrendBucket {
  key: string;
  label: string;
  start: string;
  end: string;
  /** Sum of positive quantityDeltas. */
  inQuantity: number;
  /** Sum of negative quantityDeltas as a positive number. */
  outQuantity: number;
  /** inQuantity - outQuantity. */
  netQuantity: number;
  movementCount: number;
  /** Net quantityDelta per movementType present in this bucket. */
  byType: Record<string, number>;
}

const BUCKET_COUNT: Record<AnalyticsPeriod, number> = { day: 30, week: 12, month: 12 };
const NONE_ID = "__none";
const CONFIRMED_SALE_STATUSES = new Set(["confirmed", "paid", "partially_paid"]);

const round = (value: number, dp: number) => {
  const factor = 10 ** dp;
  return Math.round((value + Number.EPSILON) * factor) / factor;
};
const money = (value: number) => round(value, 2);
const qty = (value: number) => round(value, 3);
const finiteNumber = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

export function isInventorySaleIncluded(status?: string | null): boolean {
  const normalized = String(status ?? "").trim().toLowerCase();
  return CONFIRMED_SALE_STATUSES.has(normalized);
}

/** Build net sales lines using persisted sale discounts and confirmed returns. */
export function inventoryAnalyticsLines(
  transactions: readonly InventorySalesTransactionInput[],
  saleItems: readonly InventorySalesItemInput[],
  returns: readonly InventorySalesReturnInput[],
  returnItems: readonly InventorySalesReturnItemInput[],
  products: readonly InventoryProductUnitInput[] = [],
): SaleLineInput[] {
  const unitsPerPackByProduct = new Map(
    products.map((product) => [String(product.id), product.units_per_pack]),
  );
  const toMainQuantity = (productId: string | number, quantity: number | string, unitMode?: "main" | "subunit" | null) =>
    quantityToMainUnits(
      finiteNumber(quantity),
      unitMode === "subunit" ? "subunit" : "main",
      unitsPerPackByProduct.get(String(productId)),
    );
  const allTransactionsById = new Map(transactions.map((tx) => [String(tx.id), tx]));
  const includedTransactions = new Map(
    transactions.filter((tx) => isInventorySaleIncluded(tx.status)).map((tx) => [String(tx.id), tx]),
  );
  const itemsByTransaction = new Map<string, InventorySalesItemInput[]>();
  for (const item of saleItems) {
    const transactionId = String(item.salesTransactionId);
    if (!includedTransactions.has(transactionId)) continue;
    const list = itemsByTransaction.get(transactionId);
    if (list) list.push(item);
    else itemsByTransaction.set(transactionId, [item]);
  }

  const lines: SaleLineInput[] = [];
  const invoiceNetFactors = new Map<string, number>();
  for (const [transactionId, transaction] of includedTransactions) {
    const items = itemsByTransaction.get(transactionId) ?? [];
    const lineAmounts = items.map((item) => Math.max(
      0,
      finiteNumber(item.quantity) * finiteNumber(item.sellingPrice) - finiteNumber(item.discount),
    ));
    const subtotal = lineAmounts.reduce((sum, amount) => sum + amount, 0);
    const invoiceDiscount = Math.min(subtotal, Math.max(0, finiteNumber(transaction.discountAmount)));
    invoiceNetFactors.set(transactionId, subtotal > 0 ? (subtotal - invoiceDiscount) / subtotal : 1);
    const netInvoiceAmount = money(subtotal - invoiceDiscount);
    let allocatedAmount = 0;

    items.forEach((item, index) => {
      const amount = index === items.length - 1
        ? money(netInvoiceAmount - allocatedAmount)
        : money(lineAmounts[index] * (subtotal > 0 ? (subtotal - invoiceDiscount) / subtotal : 1));
      allocatedAmount += amount;
      lines.push({
        productId: item.productId,
        quantity: toMainQuantity(item.productId, item.quantity, item.unitMode),
        amount,
        date: transaction.saleDate || transaction.createdAt || "",
        customerId: transaction.customerId ?? null,
        customerName: transaction.customerName ?? null,
      });
    });
  }

  const returnsById = new Map(returns.map((salesReturn) => [String(salesReturn.id), salesReturn]));
  for (const item of returnItems) {
    const salesReturn = returnsById.get(String(item.salesReturnId));
    if (!salesReturn || String(salesReturn.status ?? "").trim().toLowerCase() !== "confirmed") continue;
    const transactionId = salesReturn.salesTransactionId == null ? null : String(salesReturn.salesTransactionId);
    if (transactionId && allTransactionsById.has(transactionId) && !includedTransactions.has(transactionId)) continue;
    const transaction = transactionId ? includedTransactions.get(transactionId) : undefined;
    const returnAmount = Math.max(
      0,
      finiteNumber(item.quantity) * finiteNumber(item.unitPrice) - finiteNumber(item.discount),
    );
    const netFactor = transactionId ? invoiceNetFactors.get(transactionId) ?? 1 : 1;
    lines.push({
      productId: item.productId,
      quantity: -Math.abs(toMainQuantity(item.productId, item.quantity, item.unitMode)),
      amount: -money(returnAmount * netFactor),
      date: salesReturn.returnDate || salesReturn.createdAt || transaction?.saleDate || transaction?.createdAt || "",
      customerId: salesReturn.customerId ?? transaction?.customerId ?? null,
      customerName: salesReturn.customerName ?? transaction?.customerName ?? null,
    });
  }

  return lines;
}

function parseDate(value: string | Date): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : new Date(value);
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  const parsed = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function startOfBucket(date: Date, period: AnalyticsPeriod): Date {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  if (period === "month") start.setDate(1);
  if (period === "week") start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}

function addBuckets(start: Date, period: AnalyticsPeriod, count: number): Date {
  const next = new Date(start);
  if (period === "month") next.setMonth(next.getMonth() + count);
  else next.setDate(next.getDate() + count * (period === "week" ? 7 : 1));
  return next;
}

function bucketKey(start: Date, period: AnalyticsPeriod): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const month = `${start.getFullYear()}-${pad(start.getMonth() + 1)}`;
  return period === "month" ? month : `${month}-${pad(start.getDate())}`;
}

/** Bucket starts for the window ending with the bucket containing `anchor`. */
function windowBuckets(period: AnalyticsPeriod, anchor: Date): Date[] {
  const first = addBuckets(startOfBucket(anchor, period), period, -(BUCKET_COUNT[period] - 1));
  return Array.from({ length: BUCKET_COUNT[period] }, (_, i) => addBuckets(first, period, i));
}

function bucketIndex(starts: Date[], period: AnalyticsPeriod, date: Date): number {
  const start = startOfBucket(date, period).getTime();
  return starts.findIndex((s) => s.getTime() === start);
}

interface Accumulator {
  quantity: number;
  amount: number;
  lineCount: number;
}

const newAccumulator = (): Accumulator => ({ quantity: 0, amount: 0, lineCount: 0 });

function addLine(acc: Accumulator, line: SaleLineInput) {
  acc.quantity += Number(line.quantity) || 0;
  acc.amount += Number(line.amount) || 0;
  acc.lineCount += 1;
}

function ranked<T extends Accumulator & { id: string; name: string }>(
  rows: T[],
  totalAmount: number,
): (Omit<T, keyof Accumulator> & RankedTotal)[] {
  return rows
    .map((row) => ({
      ...row,
      quantity: qty(row.quantity),
      amount: money(row.amount),
      sharePercent: totalAmount === 0 ? 0 : round((row.amount / totalAmount) * 100, 1),
    }))
    .sort((a, b) => b.amount - a.amount || b.quantity - a.quantity || a.name.localeCompare(b.name));
}

export function inventoryAnalytics(
  lines: SaleLineInput[],
  products: AnalyticsProductInput[],
  categories: AnalyticsNamedInput[],
  brands: AnalyticsNamedInput[],
  period: AnalyticsPeriod,
  now: Date | string = new Date(),
): InventoryAnalytics {
  const anchor = parseDate(now) ?? new Date();
  const starts = windowBuckets(period, anchor);
  const from = starts[0];
  const to = addBuckets(starts[starts.length - 1], period, 1);

  const productById = new Map(products.map((p) => [String(p.id), p]));
  const categoryById = new Map(categories.map((c) => [String(c.id), c]));
  const brandById = new Map(brands.map((b) => [String(b.id), b]));
  const resolve = (
    rawId: string | number | null | undefined,
    byId: Map<string, AnalyticsNamedInput>,
    fallbackName: string,
  ) => {
    const found = rawId === null || rawId === undefined ? undefined : byId.get(String(rawId));
    return found
      ? { id: String(found.id), name: found.name }
      : { id: NONE_ID, name: fallbackName };
  };

  const totalsAcc = newAccumulator();
  const categoryAcc = new Map<string, Accumulator & { id: string; name: string }>();
  const brandAcc = new Map<string, Accumulator & { id: string; name: string }>();
  const productAcc = new Map<
    string,
    Accumulator & {
      id: string;
      name: string;
      categoryId: string;
      categoryName: string;
      brandId: string;
      brandName: string;
    }
  >();
  const customerProductAcc = new Map<
    string,
    Accumulator & {
      customerId: string | null;
      customerName: string;
      productId: string;
      productName: string;
      lastTime: number;
    }
  >();
  const trendAcc = starts.map(() => newAccumulator());
  const customerKeys = new Set<string>();

  const ensure = <T extends Accumulator>(map: Map<string, T>, key: string, create: () => T): T => {
    let row = map.get(key);
    if (!row) {
      row = create();
      map.set(key, row);
    }
    return row;
  };

  for (const line of lines) {
    const date = parseDate(line.date);
    if (!date || date < from || date >= to) continue;

    const productId = String(line.productId);
    const product = productById.get(productId);
    const category = resolve(product?.category_id ?? product?.categoryId, categoryById, "No category");
    const brand = resolve(product?.brand_id ?? product?.brandId, brandById, "No brand");
    const productName = product?.name ?? "Unknown product";
    const customerId =
      line.customerId === null || line.customerId === undefined ? null : String(line.customerId);
    const customerName = line.customerName?.trim() || "Walk-in";
    const customerKey = customerId ?? `name:${customerName.toLowerCase()}`;
    customerKeys.add(customerKey);

    addLine(totalsAcc, line);
    addLine(
      ensure(categoryAcc, category.id, () => ({ ...newAccumulator(), ...category })),
      line,
    );
    addLine(ensure(brandAcc, brand.id, () => ({ ...newAccumulator(), ...brand })), line);
    addLine(
      ensure(productAcc, productId, () => ({
        ...newAccumulator(),
        id: productId,
        name: productName,
        categoryId: category.id,
        categoryName: category.name,
        brandId: brand.id,
        brandName: brand.name,
      })),
      line,
    );
    const pair = ensure(customerProductAcc, JSON.stringify([customerKey, productId]), () => ({
      ...newAccumulator(),
      customerId,
      customerName,
      productId,
      productName,
      lastTime: 0,
    }));
    addLine(pair, line);
    pair.lastTime = Math.max(pair.lastTime, date.getTime());

    const index = bucketIndex(starts, period, date);
    if (index >= 0) addLine(trendAcc[index], line);
  }

  const totalAmount = totalsAcc.amount;
  return {
    period,
    from: from.toISOString(),
    to: to.toISOString(),
    totals: {
      quantity: qty(totalsAcc.quantity),
      amount: money(totalsAcc.amount),
      lineCount: totalsAcc.lineCount,
      productCount: productAcc.size,
      customerCount: customerKeys.size,
    },
    categories: ranked([...categoryAcc.values()], totalAmount),
    brands: ranked([...brandAcc.values()], totalAmount),
    products: ranked([...productAcc.values()], totalAmount),
    customerProducts: [...customerProductAcc.values()]
      .map((row) => ({
        customerId: row.customerId,
        customerName: row.customerName,
        productId: row.productId,
        productName: row.productName,
        quantity: qty(row.quantity),
        amount: money(row.amount),
        lineCount: row.lineCount,
        lastDate: new Date(row.lastTime).toISOString(),
      }))
      .sort(
        (a, b) =>
          b.amount - a.amount ||
          b.quantity - a.quantity ||
          a.customerName.localeCompare(b.customerName) ||
          a.productName.localeCompare(b.productName),
      ),
    trend: starts.map((start, i) => ({
      key: bucketKey(start, period),
      label: bucketKey(start, period),
      start: start.toISOString(),
      end: addBuckets(start, period, 1).toISOString(),
      quantity: qty(trendAcc[i].quantity),
      amount: money(trendAcc[i].amount),
      lineCount: trendAcc[i].lineCount,
    })),
  };
}

/**
 * Stock-movement trend. With `now`, uses the same window as
 * inventoryAnalytics (so the two charts line up). Without `now`, buckets
 * every movement from the earliest to the latest, zero-filled between.
 */
export function movementTrend(
  movements: MovementInput[],
  period: AnalyticsPeriod,
  now?: Date | string,
): MovementTrendBucket[] {
  const dated = movements
    .map((movement) => ({ movement, date: parseDate(movement.date) }))
    .filter((entry): entry is { movement: MovementInput; date: Date } => entry.date !== null);
  if (dated.length === 0 && now === undefined) return [];

  let starts: Date[];
  if (now !== undefined) {
    starts = windowBuckets(period, parseDate(now) ?? new Date());
  } else {
    const times = dated.map((entry) => startOfBucket(entry.date, period).getTime());
    const first = new Date(Math.min(...times));
    const last = new Date(Math.max(...times));
    starts = [];
    for (let start = first; start <= last; start = addBuckets(start, period, 1)) {
      starts.push(start);
    }
  }
  const from = starts[0];
  const to = addBuckets(starts[starts.length - 1], period, 1);

  const buckets: MovementTrendBucket[] = starts.map((start) => ({
    key: bucketKey(start, period),
    label: bucketKey(start, period),
    start: start.toISOString(),
    end: addBuckets(start, period, 1).toISOString(),
    inQuantity: 0,
    outQuantity: 0,
    netQuantity: 0,
    movementCount: 0,
    byType: {},
  }));

  for (const { movement, date } of dated) {
    if (date < from || date >= to) continue;
    const index = bucketIndex(starts, period, date);
    if (index < 0) continue;
    const bucket = buckets[index];
    const delta = Number(movement.quantityDelta) || 0;
    if (delta > 0) bucket.inQuantity += delta;
    else bucket.outQuantity += -delta;
    bucket.netQuantity += delta;
    bucket.movementCount += 1;
    bucket.byType[movement.movementType] =
      (bucket.byType[movement.movementType] ?? 0) + delta;
  }

  for (const bucket of buckets) {
    bucket.inQuantity = qty(bucket.inQuantity);
    bucket.outQuantity = qty(bucket.outQuantity);
    bucket.netQuantity = qty(bucket.netQuantity);
    for (const type of Object.keys(bucket.byType)) {
      bucket.byType[type] = qty(bucket.byType[type]);
    }
  }
  return buckets;
}
