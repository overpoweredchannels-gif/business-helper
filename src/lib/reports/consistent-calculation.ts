/**
 * One shared sales/profit calculation for Dashboard, BI, P&L, Sales
 * Report and AI (Umair approved 2026-12-12, paired with Payables fix).
 *
 * Labelled bases, never mixed silently:
 * - grossSalesInclTax: invoice totals as billed (tax included).
 * - taxAmount: tax billed on those invoices.
 * - returnsInclTax: value of non-cancelled sales returns in period.
 * - netSalesInclTax = gross - returns.
 * - netRevenueExclTax = netSalesInclTax - (tax - tax reversed by
 *   returns, proportional to returned share of each invoice).
 * - cogs: FIFO landed cost where batch allocations are supplied,
 *   otherwise line cost snapshot net of returned quantity; lines with
 *   no known cost are counted, never valued at zero silently.
 * - grossProfit = netRevenueExclTax - cogs (all revenue; when
 *   unknown-cost lines exist it overstates, so profit surfaces use
 *   grossProfitCostedLines = costedNetRevenueExclTax - cogs, the
 *   honest split: unknown-cost revenue excluded and disclosed).
 * - netProfit = grossProfit - operatingExpenses (capitalised landed
 *   purchase expenses excluded; they reach profit through COGS).
 * Cancelled/voided sales and returns are excluded everywhere.
 */

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const isCancelled = (r: Record<string, unknown>): boolean =>
  r.is_cancelled === true || r.cancelled === true ||
  String(r.status ?? "").toLowerCase() === "cancelled" ||
  String(r.status ?? "").toLowerCase() === "voided" ||
  r.voided_at != null;

export interface SalesSummary {
  invoiceCount: number;
  grossSalesInclTax: number;
  taxAmount: number;
  returnsInclTax: number;
  netSalesInclTax: number;
  netRevenueExclTax: number;
  cogs: number;
  cogsBasis: "fifo-landed-cost" | "line-cost-snapshot" | "fifo-allocations-with-snapshot-fallback";
  unknownCostLineCount: number;
  /** Net-of-returns line value of unknown-cost lines (excl. tax share). */
  unknownCostSalesValue: number;
  /** netRevenueExclTax minus the unknown-cost lines' proportional share. */
  costedNetRevenueExclTax: number;
  grossProfit: number;
  /** costedNetRevenueExclTax - cogs: profit on costed lines only. */
  grossProfitCostedLines: number;
  operatingExpenses: number;
  netProfit: number;
  basisLabel: string;
}

export interface SalesSummaryInput {
  transactions: readonly Record<string, unknown>[];
  items: readonly Record<string, unknown>[];
  returns?: readonly Record<string, unknown>[];
  returnItems?: readonly Record<string, unknown>[];
  expenses?: readonly Record<string, unknown>[];
  /** FIFO batch allocations for the period sales: landed cost total. */
  fifoCogs?: number | null;
  /** Per-line COGS resolver (main-units aware); null = unknown cost. */
  lineCogs?: (item: Record<string, unknown>) => number | null;
  /** Label for what lineCogs actually resolves (default snapshot). The
   *  app's fifoLineCogs reads inventory_batch_allocations first and
   *  falls back to the line snapshot, so BI/P&L pass that basis. */
  cogsBasis?: SalesSummary["cogsBasis"];
  /** Item-scoped view (product/category/search filter active): gross is
   *  the selected lines' total plus their proportional share of invoice
   *  tax, never the whole invoice total for a subset of its lines. */
  itemScoped?: boolean;
}

export function summarizeSales(input: SalesSummaryInput): SalesSummary {
  const txs = input.transactions.filter((t) => !isCancelled(t));
  const txIds = new Set(txs.map((t) => String(t.id)));
  const items = input.items.filter((i) => txIds.has(String(i.sales_transaction_id)));
  const lineTotal = (i: Record<string, unknown>) =>
    num(i.quantity) * num(i.selling_price) - num(i.discount);

  let gross = 0, tax = 0;
  const txGross = new Map<string, number>(), txTax = new Map<string, number>();
  for (const tx of txs) {
    const selectedLineNet = items
      .filter((i) => String(i.sales_transaction_id) === String(tx.id))
      .reduce((s, i) => s + lineTotal(i), 0);
    let total: number, txTaxAmount = num(tx.tax_amount);
    if (input.itemScoped) {
      // Selected lines only, plus their share of the invoice tax (share
      // of the billed excl.-tax total the selected lines represent).
      const billedExclTax = tx.total_amount != null ? num(tx.total_amount) - txTaxAmount : 0;
      const share = billedExclTax > 0 ? Math.min(1, Math.max(0, selectedLineNet / billedExclTax)) : 0;
      txTaxAmount = txTaxAmount * share;
      total = selectedLineNet + txTaxAmount;
    } else {
      total = tx.total_amount != null ? num(tx.total_amount) : selectedLineNet;
    }
    gross += total; tax += txTaxAmount;
    txGross.set(String(tx.id), total); txTax.set(String(tx.id), txTaxAmount);
  }

  const returns = (input.returns ?? []).filter((r) => !isCancelled(r));
  const returnIds = new Set(returns.map((r) => String(r.id)));
  const returnItems = (input.returnItems ?? []).filter(
    (i) => returnIds.has(String(i.sales_return_id ?? i.return_id)));
  let returnsInclTax = 0, returnsTax = 0;
  const returnedQtyByItem = new Map<string, number>();
  const returnedQtyByInvoiceProduct = new Map<string, number>();
  for (const r of returns) {
    const lines = returnItems.filter(
      (i) => String(i.sales_return_id ?? i.return_id) === String(r.id));
    const value = lines.length
      ? lines.reduce((s, i) => s + Math.max(0, num(i.quantity) * num(i.unit_price) - num(i.discount)), 0)
      : num(r.return_value ?? r.refund_amount);
    returnsInclTax += value;
    const srcId = String(r.sales_transaction_id ?? r.original_sale_id ?? "");
    const srcGross = txGross.get(srcId) ?? 0;
    if (srcGross > 0) returnsTax += (txTax.get(srcId) ?? 0) * Math.min(1, value / srcGross);
    for (const i of lines) {
      const key = String(i.sales_item_id ?? i.original_item_id ?? "");
      if (key) returnedQtyByItem.set(key, (returnedQtyByItem.get(key) ?? 0) + num(i.quantity));
      // Return rows do not store sales_item_id: match the source invoice
      // + product (same unit mode) so COGS is net of returns, not gross.
      if (srcId && i.product_id != null) {
        const pk = `${srcId}:${String(i.product_id)}:${String(i.unit_mode ?? "main")}`;
        returnedQtyByInvoiceProduct.set(pk, (returnedQtyByInvoiceProduct.get(pk) ?? 0) + num(i.quantity));
      }
    }
  }

  let cogs = 0, unknownCount = 0, unknownValue = 0;
  const fifo = input.fifoCogs != null && Number.isFinite(input.fifoCogs);
  if (fifo) {
    cogs = num(input.fifoCogs);
  } else if (input.lineCogs) {
    for (const item of items) {
      const returned = returnedQtyByItem.get(String(item.id)) ??
        returnedQtyByInvoiceProduct.get(`${String(item.sales_transaction_id)}:${String(item.product_id)}:${String(item.unit_mode ?? "main")}`) ?? 0;
      const netQty = Math.max(0, num(item.quantity) - returned);
      if (netQty === 0) continue;
      const full = input.lineCogs(item);
      if (full === null) {
        unknownCount += 1;
        // Net of the returned share, like COGS — a fully returned
        // unknown-cost line discloses nothing.
        unknownValue += num(item.quantity) > 0
          ? lineTotal(item) * (netQty / num(item.quantity)) : lineTotal(item);
      } else cogs += num(item.quantity) > 0 ? full * (netQty / num(item.quantity)) : full;
    }
  }

  const operatingExpenses = (input.expenses ?? [])
    .filter((e) => !isCancelled(e) && !e.purchase_transaction_id && !e.voided_at)
    .reduce((s, e) => s + num(e.amount), 0);

  const netSalesInclTax = gross - returnsInclTax;
  const netRevenueExclTax = netSalesInclTax - (tax - returnsTax);
  const grossProfit = netRevenueExclTax - cogs;
  // Costed-lines split: unknown-cost lines carry their proportional
  // share of net revenue out of the profit figure (share of selected
  // line value), so profit never counts their revenue as pure profit.
  const totalLineNet = items.reduce((s, i) => s + lineTotal(i), 0);
  const unknownShare = totalLineNet > 0 ? Math.min(1, Math.max(0, unknownValue / totalLineNet)) : 0;
  const costedNetRevenueExclTax = netRevenueExclTax * (1 - unknownShare);
  const cogsBasis = fifo ? "fifo-landed-cost" : (input.cogsBasis ?? "line-cost-snapshot");
  return {
    invoiceCount: txs.length,
    grossSalesInclTax: gross, taxAmount: tax, returnsInclTax,
    netSalesInclTax, netRevenueExclTax, cogs,
    cogsBasis,
    unknownCostLineCount: unknownCount, unknownCostSalesValue: unknownValue,
    costedNetRevenueExclTax,
    grossProfit, grossProfitCostedLines: costedNetRevenueExclTax - cogs,
    operatingExpenses, netProfit: grossProfit - operatingExpenses,
    basisLabel: "Net sales excl. tax, after returns · COGS " +
      (cogsBasis === "fifo-landed-cost" ? "FIFO landed cost"
        : cogsBasis === "fifo-allocations-with-snapshot-fallback"
          ? "FIFO batch allocations (line snapshot where no allocation)"
          : "line cost snapshot"),
  };
}

/** Receivables scoped to a period: outstanding on invoices dated in it. */
export function receivablesInPeriod(
  invoices: readonly { date: string | null; outstanding: number }[],
  start: string, end: string,
): { total: number; invoiceCount: number; basisLabel: string } {
  const inPeriod = invoices.filter((i) => i.date && i.date >= start && i.date <= end && i.outstanding > 0);
  return {
    total: inPeriod.reduce((s, i) => s + i.outstanding, 0),
    invoiceCount: inPeriod.length,
    basisLabel: `Outstanding on invoices dated ${start} to ${end}`,
  };
}

/** Payables footing identity — every column labelled, rows must foot. */
export interface PayablesFooting {
  totalPurchases: number; landedBilled: number; paidAtEntry: number;
  returnsCredited: number; paymentsApplied: number; advance: number;
  remainingPayable: number; foots: boolean;
}
export function payablesFooting(p: Omit<PayablesFooting, "foots">): PayablesFooting {
  const lhs = p.totalPurchases + p.landedBilled;
  const rhs = p.paidAtEntry + p.returnsCredited + p.paymentsApplied + p.remainingPayable;
  return { ...p, foots: Math.abs(lhs - rhs) < 0.005 };
}

export interface AgingBuckets {
  current: number; days1To30: number; days31To60: number;
  days61To90: number; over90: number; noTerms: number; total: number;
}
/** Overdue aging by days past due date; no due date = noTerms, never 0-overdue silently. */
export function agingBuckets(
  open: readonly { remaining: number; dueDate: string | null }[],
  today: string,
): AgingBuckets {
  const b: AgingBuckets = { current: 0, days1To30: 0, days31To60: 0, days61To90: 0, over90: 0, noTerms: 0, total: 0 };
  const todayMs = Date.parse(today);
  for (const row of open) {
    if (!(row.remaining > 0)) continue;
    b.total += row.remaining;
    if (!row.dueDate) { b.noTerms += row.remaining; continue; }
    const days = Math.floor((todayMs - Date.parse(row.dueDate)) / 86400000);
    if (days <= 0) b.current += row.remaining;
    else if (days <= 30) b.days1To30 += row.remaining;
    else if (days <= 60) b.days31To60 += row.remaining;
    else if (days <= 90) b.days61To90 += row.remaining;
    else b.over90 += row.remaining;
  }
  return b;
}

/** One due-date rule everywhere: explicit credit_due_date, else purchase_date + supplier credit_days. */
export function purchaseDueDate(
  tx: { credit_due_date?: unknown; purchase_date?: unknown; created_at?: unknown },
  creditDays: number | null | undefined,
): string | null {
  const explicit = typeof tx.credit_due_date === "string" ? tx.credit_due_date.slice(0, 10) : null;
  if (explicit) return explicit;
  if (!creditDays || creditDays <= 0) return null;
  const base = String(tx.purchase_date ?? tx.created_at ?? "").slice(0, 10);
  if (!base) return null;
  const d = new Date(`${base}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + creditDays);
  return d.toISOString().slice(0, 10);
}

const DAY_MS = 86400000;
const isDay = (v: string | null | undefined): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/**
 * Zero-fill a daily series: every calendar day in [start, end] appears
 * exactly once, missing days as `zero(date)`, oldest first — a trend
 * chart must show the quiet days, not silently compress them away.
 * Empty/invalid bounds fall back to the span of the points present.
 * Spans over 366 days fill only the last 366 days ending at `end`
 * (trend surfaces plot the recent window; filling years of zeros
 * would bury it). Points outside the filled span are kept only when
 * they fall inside [start, end] bounds actually supplied.
 */
export function zeroFillDailySeries<T extends { date: string }>(
  points: readonly T[],
  start: string | null | undefined,
  end: string | null | undefined,
  zero: (date: string) => T,
): T[] {
  const byDate = new Map<string, T>();
  for (const p of points) if (isDay(p.date)) byDate.set(p.date, p);
  const present = [...byDate.keys()].sort();
  let from = isDay(start) ? start : present[0];
  const to = isDay(end) ? end : present[present.length - 1];
  if (!from || !to || from > to) return present.map((d) => byDate.get(d) as T);
  if ((Date.parse(to) - Date.parse(from)) / DAY_MS > 365) {
    from = new Date(Date.parse(to) - 365 * DAY_MS).toISOString().slice(0, 10);
  }
  const out: T[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY_MS) {
    const date = new Date(t).toISOString().slice(0, 10);
    out.push(byDate.get(date) ?? zero(date));
  }
  return out;
}

export interface ReturnAdjustment { quantity: number; value: number; }

/**
 * Non-cancelled returns grouped by a caller key (product id, customer
 * id via the source invoice, ...): returned quantity (raw return-line
 * units) and returned value (qty x unit price - discount, floored at
 * 0 per line, the same value summarizeSales nets). Product/customer
 * analytics subtract these so their basis is NET of returns, labelled
 * as such, instead of the old line-gross figures. `keyOf` returns
 * null/undefined to skip a return line.
 */
export function returnAdjustmentsByKey(
  returns: readonly Record<string, unknown>[],
  returnItems: readonly Record<string, unknown>[],
  keyOf: (returnRow: Record<string, unknown>, item: Record<string, unknown>) => string | null | undefined,
  /** Quantity in the caller's units (e.g. main units for pack returns). */
  quantityOf: (item: Record<string, unknown>) => number = (item) => num(item.quantity),
): Map<string, ReturnAdjustment> {
  const live = new Map<string, Record<string, unknown>>();
  for (const r of returns) if (!isCancelled(r)) live.set(String(r.id), r);
  const out = new Map<string, ReturnAdjustment>();
  for (const item of returnItems) {
    const row = live.get(String(item.sales_return_id ?? item.return_id));
    if (!row) continue;
    const key = keyOf(row, item);
    if (key == null || key === "") continue;
    const adj = out.get(key) ?? { quantity: 0, value: 0 };
    adj.quantity += quantityOf(item);
    adj.value += Math.max(0, num(item.quantity) * num(item.unit_price) - num(item.discount));
    out.set(key, adj);
  }
  return out;
}
