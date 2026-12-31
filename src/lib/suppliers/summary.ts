// Suppliers summary + ledger period math (Umair, 31 Dec 2026).
// Advances are per supplier and are NEVER netted across suppliers:
// one supplier's advance does not hide another supplier's payable.
const r3 = (n: number) => Math.round(n * 1000) / 1000;
export interface SupplierOpenInvoice {
  supplierId: string; remainingPayable: number;
  purchaseDate: string | null; creditDays: number | null;
}
export interface SuppliersSummary {
  totalPayable: number; overdue: number; dueIn7Days: number;
  advances: number; // sum of per-supplier advances, not netted
}
export function dueDateOf(invoice: SupplierOpenInvoice): string | null {
  if (!invoice.purchaseDate || invoice.creditDays == null) return null;
  const d = new Date(`${invoice.purchaseDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + Math.max(0, Math.floor(invoice.creditDays)));
  return d.toISOString().slice(0, 10);
}
export function computeSuppliersSummary(input: {
  openInvoices: SupplierOpenInvoice[];
  advanceBySupplier: Record<string, number>;
  today: string; // yyyy-mm-dd
}): SuppliersSummary {
  const in7 = new Date(`${input.today}T00:00:00Z`);
  in7.setUTCDate(in7.getUTCDate() + 7);
  const in7Str = in7.toISOString().slice(0, 10);
  let totalPayable = 0, overdue = 0, dueIn7Days = 0;
  for (const inv of input.openInvoices) {
    const remaining = Math.max(0, Number(inv.remainingPayable) || 0);
    if (remaining <= 0) continue;
    totalPayable += remaining;
    const due = dueDateOf(inv);
    if (!due) continue; // no credit terms: payable, not classified
    if (due < input.today) overdue += remaining;
    else if (due <= in7Str) dueIn7Days += remaining;
  }
  const advances = Object.values(input.advanceBySupplier)
    .reduce((sum, v) => sum + Math.max(0, Number(v) || 0), 0);
  return { totalPayable: r3(totalPayable), overdue: r3(overdue),
    dueIn7Days: r3(dueIn7Days), advances: r3(advances) };
}
// Oldest-due-first allocation preview for a supplier payment.
// Manual override stays possible in the existing allocation UI;
// whatever is left over is an explicit advance, never lost.
export function allocateOldestDueFirst(input: {
  amount: number;
  openInvoices: Array<{ id: string; remainingPayable: number; dueDate: string | null; purchaseDate: string | null }>;
}): { allocations: Array<{ id: string; amount: number }>; advance: number } {
  let left = Math.max(0, r3(Number(input.amount) || 0));
  const sorted = [...input.openInvoices]
    .filter((i) => i.remainingPayable > 0)
    .sort((a, b) => (a.dueDate ?? a.purchaseDate ?? "9999")
      .localeCompare(b.dueDate ?? b.purchaseDate ?? "9999"));
  const allocations: Array<{ id: string; amount: number }> = [];
  for (const inv of sorted) {
    if (left <= 0) break;
    const take = r3(Math.min(left, inv.remainingPayable));
    if (take > 0) { allocations.push({ id: inv.id, amount: take }); left = r3(left - take); }
  }
  return { allocations, advance: left };
}
// Ledger period: opening (net before period) + movement = closing.
export function ledgerPeriod<T extends { date: string | null; debit: number; credit: number }>(
  entries: T[], startDate: string | null, endDate: string | null,
): { opening: number; periodEntries: T[]; movement: number; closing: number } {
  const net = (e: T) => (Number(e.debit) || 0) - (Number(e.credit) || 0);
  const opening = r3(entries
    .filter((e) => startDate && e.date && e.date < startDate)
    .reduce((sum, e) => sum + net(e), 0));
  const periodEntries = entries.filter((e) =>
    (!startDate || (e.date && e.date >= startDate)) &&
    (!endDate || (e.date && e.date <= endDate)));
  const movement = r3(periodEntries.reduce((sum, e) => sum + net(e), 0));
  return { opening, periodEntries, movement, closing: r3(opening + movement) };
}
