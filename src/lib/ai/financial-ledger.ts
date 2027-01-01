import type { MemoryWriterRawData } from "../brain/contracts/memory";
import { excludeVoidedPayments } from "../payments/voided-payments";
import { isPayablePurchasePaymentType } from "../purchases/returns-offset";
import { buildCustomerLedger } from "./customer-ledger";
import { buildSupplierLedger } from "./supplier-ledger";

/**
 * Financial ledger — a derived, authoritative financial view over the raw
 * business data (the same architecture as the customer and supplier ledgers).
 *
 * Everything here is computed from the raw transactions, never from the
 * Business Brain's in-memory summaries, so the numbers are independently
 * verifiable. The Brain layers themselves are not touched.
 *
 * Semantics documented up front:
 * - Cash balance = cash sales revenue + customer payments - cash purchases
 *   - supplier payments - expenses. The data contract has no opening bank
 *   balance, so "bank balance" is reported as not tracked. Supplier
 *   payments explicitly allocated to paid-at-entry (cash/card) purchases
 *   are NOT counted again here — the cash purchase total already counts
 *   that money once (see ignoredCashPurchasePayments).
 * - Gross profit per sale item = (selling price - cost) * quantity, where cost
 *   is the purchase_price_snapshot, falling back to the product's last
 *   purchase price when no snapshot was recorded.
 * - Net profit = gross profit - expenses (period-matched).
 * - Inventory value = FIFO landed cost (2026-12-31 cutover, same as
 *   Dashboard/BI): oldest purchase batches sell first, remaining units
 *   valued at their batch landed cost. Revenue/profit are net of
 *   non-cancelled sales returns (shared consistent calculation).
 * - Receivables/payables reuse the customer and supplier ledgers (already
 *   proven in the earlier missions).
 */

export type FinancialPeriod = "today" | "thisWeek" | "thisMonth" | "lastMonth" | "last30Days" | "allTime";

export interface FinancialPeriodSummary {
  revenue: number;
  cashRevenue: number;
  creditRevenue: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
  invoiceCount: number;
  itemsSold: number;
}

export interface FinancialRankItem {
  key: string;
  name: string;
  revenue: number;
  profit: number;
  quantity: number;
  marginPct: number | null;
}

export interface FinancialLedger {
  generatedAt: string;
  cash: {
    balance: number;
    cashIn: number;
    cashOut: number;
    bankTracked: boolean;
    bankBalance: number | null;
    // Cash vs credit (2026-11-25): supplier payments recorded against
    // paid-at-entry (cash/card) purchases. They are ignored in cashOut
    // (the cash purchase total already counts that money once) and
    // reported here so the anomaly stays visible instead of vanishing.
    ignoredCashPurchasePayments: { count: number; amount: number };
  };
  receivables: { total: number; overdue: number; count: number };
  payables: { total: number; overdue: number; count: number };
  periods: Record<FinancialPeriod, FinancialPeriodSummary>;
  inventory: { value: number; units: number; productCount: number; costPerUnit: Map<string, number> };
  byCategory: Record<string, FinancialRankItem>;
  byBrand: Record<string, FinancialRankItem>;
  byProduct: FinancialRankItem[];
  topProducts: FinancialRankItem[];
}

const PERIODS: FinancialPeriod[] = ["today", "thisWeek", "thisMonth", "lastMonth", "last30Days", "allTime"];

function isInPeriod(dateStr: string, period: FinancialPeriod, now: Date): boolean {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return false;
  const todayStr = now.toISOString().split("T")[0];
  const dateOnly = d.toISOString().split("T")[0];
  switch (period) {
    case "today":
      return dateOnly === todayStr;
    case "thisWeek": {
      const sw = new Date(now);
      sw.setDate(now.getDate() - now.getDay());
      return d >= sw;
    }
    case "thisMonth":
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    case "lastMonth": {
      const lm = new Date(now);
      lm.setMonth(lm.getMonth() - 1);
      return d.getMonth() === lm.getMonth() && d.getFullYear() === lm.getFullYear();
    }
    case "last30Days": {
      const td = new Date(now);
      td.setDate(td.getDate() - 30);
      return d >= td;
    }
    case "allTime":
      return true;
    default:
      return false;
  }
}

function toNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function dateOf(value: string | null | undefined, fallback: string): string {
  return value ? String(value) : fallback;
}

function emptyPeriod(): FinancialPeriodSummary {
  return {
    revenue: 0,
    cashRevenue: 0,
    creditRevenue: 0,
    grossProfit: 0,
    expenses: 0,
    netProfit: 0,
    invoiceCount: 0,
    itemsSold: 0,
  };
}

function sortRanks(ranks: FinancialRankItem[]): FinancialRankItem[] {
  return ranks.slice().sort((a, b) => b.revenue - a.revenue);
}

export function buildFinancialLedger(data: MemoryWriterRawData, now: Date = new Date()): FinancialLedger {
  const products = data.products ?? [];
  const salesTransactions = data.salesTransactions ?? [];
  const salesItems = data.salesItems ?? [];
  const purchaseTransactions = data.purchaseTransactions ?? [];
  const purchaseItems = data.purchaseItems ?? [];
  const expenses = data.expenses ?? [];
  const customerPayments = data.customerPayments ?? [];
  const supplierPayments = data.supplierPayments ?? [];

  const productInfo = new Map<string, { name: string; category: string | null; brand: string | null }>();
  for (const p of products) {
    productInfo.set(String(p.id), {
      name: String(p.name ?? "Unknown product"),
      category: p.category_name ? String(p.category_name) : p.category_id != null ? `Category ${p.category_id}` : null,
      brand: p.brand_name ? String(p.brand_name) : p.brand_id != null ? `Brand ${p.brand_id}` : null,
    });
  }

  const saleItemsByTx = new Map<string, Array<{ productId: string; quantity: number; sellingPrice: number; cost: number }>>();
  for (const item of salesItems) {
    const txId = String(item.sales_transaction_id);
    const list = saleItemsByTx.get(txId) ?? [];
    const productId = String(item.product_id);
    const cost =
      toNumber(item.purchase_price_snapshot) ||
      toNumber(products.find((p) => String(p.id) === productId)?.last_purchase_price) ||
      0;
    list.push({ productId, quantity: toNumber(item.quantity), sellingPrice: toNumber(item.selling_price), cost });
    saleItemsByTx.set(txId, list);
  }

  const periods: Record<FinancialPeriod, FinancialPeriodSummary> = {
    today: emptyPeriod(),
    thisWeek: emptyPeriod(),
    thisMonth: emptyPeriod(),
    lastMonth: emptyPeriod(),
    last30Days: emptyPeriod(),
    allTime: emptyPeriod(),
  };

  const byCategory: Record<string, FinancialRankItem> = {};
  const byBrand: Record<string, FinancialRankItem> = {};
  const byProduct: Record<string, FinancialRankItem> = {};

  const upsertRank = (map: Record<string, FinancialRankItem>, key: string, name: string): FinancialRankItem => {
    let entry = map[key];
    if (!entry) {
      entry = { key, name, revenue: 0, profit: 0, quantity: 0, marginPct: null };
      map[key] = entry;
    }
    return entry;
  };

  // Returns netting: value of non-cancelled returns per original sale.
  const returnValueByTx = new Map<string, number>();
  {
    const activeReturns = new Map((data.salesReturns ?? [])
      .filter((r) => String(r.status ?? "").toLowerCase() !== "cancelled")
      .map((r) => [String(r.id), r]));
    for (const item of data.salesReturnItems ?? []) {
      const ret = activeReturns.get(String(item.sales_return_id));
      if (!ret?.sales_transaction_id) continue;
      const v = Math.max(0, toNumber(item.quantity) * toNumber(item.unit_price) - toNumber(item.discount));
      returnValueByTx.set(String(ret.sales_transaction_id),
        (returnValueByTx.get(String(ret.sales_transaction_id)) ?? 0) + v);
    }
  }
  let cashIn = 0;
  let cashOut = 0;

  for (const tx of salesTransactions) {
    const items = saleItemsByTx.get(String(tx.id)) ?? [];
    const isCash = String(tx.payment_type ?? "").toLowerCase() === "cash";
    const dateStr = dateOf(tx.sale_date, tx.created_at);
    const totals = items.reduce(
      (acc, it) => {
        acc.revenue += it.sellingPrice * it.quantity;
        acc.profit += (it.sellingPrice - it.cost) * it.quantity;
        acc.qty += it.quantity;
        return acc;
      },
      { revenue: 0, profit: 0, qty: 0 }
    );
    const returnedValue = Math.min(totals.revenue, returnValueByTx.get(String(tx.id)) ?? 0);
    if (returnedValue > 0 && totals.revenue > 0) {
      totals.profit -= totals.profit * (returnedValue / totals.revenue);
      totals.revenue -= returnedValue;
    }
    for (const p of PERIODS) {
      if (!isInPeriod(dateStr, p, now)) continue;
      const pd = periods[p];
      pd.revenue += totals.revenue;
      pd.grossProfit += totals.profit;
      pd.invoiceCount += 1;
      pd.itemsSold += totals.qty;
      if (isCash) pd.cashRevenue += totals.revenue;
      else pd.creditRevenue += totals.revenue;
    }
    if (isCash) cashIn += totals.revenue;

    for (const it of items) {
      const info = productInfo.get(it.productId);
      const revenue = it.sellingPrice * it.quantity;
      const profit = (it.sellingPrice - it.cost) * it.quantity;
      if (info?.category) {
        const e = upsertRank(byCategory, info.category, info.category);
        e.revenue += revenue;
        e.profit += profit;
        e.quantity += it.quantity;
      }
      if (info?.brand) {
        const e = upsertRank(byBrand, info.brand, info.brand);
        e.revenue += revenue;
        e.profit += profit;
        e.quantity += it.quantity;
      }
      const pe = upsertRank(byProduct, it.productId, info?.name ?? `Product ${it.productId}`);
      pe.revenue += revenue;
      pe.profit += profit;
      pe.quantity += it.quantity;
    }
  }

  for (const p of PERIODS) {
    periods[p].netProfit = periods[p].grossProfit - periods[p].expenses;
  }

  // FIFO landed-cost inventory: batches oldest first, sold units
  // consume oldest batches; remaining valued at batch landed cost.
  const soldByProduct = new Map<string, number>();
  for (const item of salesItems) {
    soldByProduct.set(String(item.product_id),
      (soldByProduct.get(String(item.product_id)) ?? 0) + toNumber(item.quantity));
  }
  const batchesByProduct = new Map<string, Array<{ qty: number; cost: number; date: string }>>();
  for (const item of purchaseItems) {
    const productId = String(item.product_id);
    const cost = toNumber((item as { landed_unit_cost?: unknown }).landed_unit_cost) || toNumber(item.purchase_price);
    const list = batchesByProduct.get(productId) ?? [];
    list.push({ qty: toNumber(item.quantity), cost, date: dateOf(item.created_at, "") });
    batchesByProduct.set(productId, list);
  }
  let inventoryValue = 0, inventoryUnits = 0, inventoryProductCount = 0;
  const costPerUnit = new Map<string, number>();
  for (const [productId, batches] of batchesByProduct) {
    batches.sort((a, b) => a.date.localeCompare(b.date));
    let toConsume = soldByProduct.get(productId) ?? 0;
    let units = 0, value = 0;
    for (const batch of batches) {
      const consumed = Math.min(batch.qty, toConsume);
      toConsume -= consumed;
      const remaining = batch.qty - consumed;
      units += remaining; value += remaining * batch.cost;
      if (remaining > 0 && batch.cost > 0) costPerUnit.set(productId, batch.cost);
    }
    if (units > 0) { inventoryValue += value; inventoryUnits += units; inventoryProductCount += 1; }
  }

  const expenseByPeriod: Record<FinancialPeriod, number> = {
    today: 0,
    thisWeek: 0,
    thisMonth: 0,
    lastMonth: 0,
    last30Days: 0,
    allTime: 0,
  };
  let totalExpenseOut = 0;
  for (const e of expenses) {
    const amount = toNumber(e.amount);
    const dateStr = dateOf(e.expense_date, e.created_at ?? "");
    totalExpenseOut += amount;
    for (const p of PERIODS) {
      if (isInPeriod(dateStr, p, now)) expenseByPeriod[p] += amount;
    }
  }
  for (const p of PERIODS) {
    periods[p].expenses = expenseByPeriod[p];
    periods[p].netProfit = periods[p].grossProfit - expenseByPeriod[p];
  }

  // Voided payments count toward nothing: a voided customer payment is
  // not cash in, and a voided supplier payment is not cash out. (The
  // customer/supplier ledgers below apply the same exclusion to their
  // FIFO pools, so the cash balance and the ledger balances agree.)
  for (const cp of excludeVoidedPayments(customerPayments)) {
    cashIn += toNumber(cp.amount);
  }
  // Cash vs credit (2026-11-25): a payment recorded against a
  // paid-at-entry (cash/card) purchase is money already counted — the
  // cash purchase totals below add it once. Counting the payment row
  // too double-counts it. Only the part of each payment explicitly
  // allocated to paid-at-entry purchases is ignored; the rest (credit
  // invoices, and the unallocated legacy pool, which cannot be tied to
  // any invoice) still counts as cash out. The ignored allocations are
  // reported, not hidden: on production they are 8 allocations /
  // €663.48 — the supplier-payment screen used to invite recording them.
  const paidAtEntryPurchaseIds = new Set(
    purchaseTransactions
      .filter((tx) => !isPayablePurchasePaymentType(tx.payment_type ?? null))
      .map((tx) => String(tx.id))
  );
  const voidedSupplierPaymentIds = new Set(
    supplierPayments.filter((payment) => payment.voided_at).map((payment) => String(payment.id))
  );
  let ignoredCashPurchasePaymentCount = 0;
  let ignoredCashPurchasePaymentAmount = 0;
  const ignoredByPaymentId = new Map<string, number>();
  for (const allocation of data.supplierPaymentAllocations ?? []) {
    if (voidedSupplierPaymentIds.has(String(allocation.supplier_payment_id ?? ""))) continue;
    if (!paidAtEntryPurchaseIds.has(String(allocation.purchase_transaction_id ?? ""))) continue;
    const amount = Math.max(0, toNumber(allocation.amount));
    ignoredCashPurchasePaymentCount += 1;
    ignoredCashPurchasePaymentAmount += amount;
    const paymentId = String(allocation.supplier_payment_id ?? "");
    ignoredByPaymentId.set(paymentId, (ignoredByPaymentId.get(paymentId) ?? 0) + amount);
  }
  for (const sp of excludeVoidedPayments(supplierPayments)) {
    cashOut += Math.max(
      0,
      toNumber(sp.amount) - (ignoredByPaymentId.get(String(sp.id)) ?? 0)
    );
  }
  for (const tx of purchaseTransactions) {
    if (String(tx.payment_type ?? "").toLowerCase() === "cash") {
      const items = purchaseItems.filter((i) => String(i.purchase_transaction_id) === String(tx.id));
      const total = items.reduce((s, i) => s + toNumber(i.purchase_price) * toNumber(i.quantity), 0);
      cashOut += total;
    }
  }

  const customerLedger = buildCustomerLedger(data, now);
  const supplierLedger = buildSupplierLedger(data, now);

  const topProducts = sortRanks(Object.values(byProduct))
    .slice(0, 5)
    .map((e) => ({
      ...e,
      marginPct: e.revenue > 0 ? Math.round((e.profit / e.revenue) * 1000) / 10 : null,
    }));
  for (const e of Object.values(byCategory)) {
    e.marginPct = e.revenue > 0 ? Math.round((e.profit / e.revenue) * 1000) / 10 : null;
  }
  for (const e of Object.values(byBrand)) {
    e.marginPct = e.revenue > 0 ? Math.round((e.profit / e.revenue) * 1000) / 10 : null;
  }

  return {
    generatedAt: now.toISOString(),
    cash: {
      balance: cashIn - cashOut - totalExpenseOut,
      cashIn,
      cashOut: cashOut + totalExpenseOut,
      bankTracked: false,
      bankBalance: null,
      ignoredCashPurchasePayments: {
        count: ignoredCashPurchasePaymentCount,
        amount: ignoredCashPurchasePaymentAmount,
      },
    },
    receivables: {
      total: customerLedger.totals.totalOutstanding,
      overdue: customerLedger.totals.totalOverdue,
      count: customerLedger.totals.customersOwing,
    },
    payables: {
      total: supplierLedger.totals.totalPayable,
      overdue: supplierLedger.totals.totalOverdue,
      count: supplierLedger.totals.suppliersOwing,
    },
    periods,
    inventory: {
      value: inventoryValue,
      units: inventoryUnits,
      productCount: inventoryProductCount,
      costPerUnit,
    },
    byCategory,
    byBrand,
    byProduct: sortRanks(Object.values(byProduct)),
    topProducts,
  };
}
