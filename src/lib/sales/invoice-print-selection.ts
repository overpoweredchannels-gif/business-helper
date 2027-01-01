// Invoice Generator: tick-selection, already-printed marks and the load
// summary that prints together with the ticked invoices.
//
// Pure helpers only (no React, no fetch, no storage access) so the selection
// maths and the load aggregation are unit-testable and shared between the
// Invoice Generator and the Load Form generator, which previously carried
// its own copy of the ticked-invoice aggregation (and dropped bonus lines).

import type {
  LoadFormCustomerGroup,
  LoadFormLine,
  LoadFormSalesmanGroup,
  LoadFormSummary,
} from "./load-form-service";

/** Structural minimum of an invoice document the load summary needs. Both
 * SalesInvoiceDoc and the Load Form's recent-invoice rows satisfy this. */
export interface InvoiceDocForLoad {
  transaction_id: string;
  customer_id: string | null;
  customer_name: string;
  shop_name: string | null;
  salesman_id: string | null;
  salesman_name: string;
  org_name?: string;
  org_address?: string;
  org_phone?: string;
  lines: {
    product_id: string | number;
    product_name: string;
    unit_type: string | null;
    subunit_type: string | null;
    unit_mode: "main" | "subunit" | null;
    quantity: number;
    line_total: number;
    /** Free/bonus quantity in the same unit mode as the line. */
    bonus?: number;
    selling_price?: number;
  }[];
}

export interface PrintedMarkSource {
  transaction_id: string;
  /** Persisted mark (sales_transactions.invoice_printed_at), when the
   * additive migration has been applied. */
  printed_at?: string | null;
  print_count?: number;
}

/** Device-local printed marks: transaction_id -> ISO timestamp. Used until
 * the printed-mark migration is applied (and as an immediate optimistic mark
 * afterwards), so "already printed" still works on this device. */
export type LocalPrintedMarks = Record<string, string>;

export const LOCAL_PRINTED_MARKS_KEY = "aankh:invoice-printed:v1";
const MAX_LOCAL_MARKS = 2000;

export function parseLocalPrintedMarks(raw: string | null): LocalPrintedMarks {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const marks: LocalPrintedMarks = {};
    for (const [id, at] of Object.entries(parsed as Record<string, unknown>)) {
      if (id && typeof at === "string" && at) marks[id] = at;
    }
    return marks;
  } catch {
    return {};
  }
}

export function serializeLocalPrintedMarks(marks: LocalPrintedMarks): string {
  const entries = Object.entries(marks).sort((a, b) => a[1].localeCompare(b[1]));
  // Keep the newest marks only; the persisted column is the real record once
  // the migration lands, this is a device fallback.
  return JSON.stringify(Object.fromEntries(entries.slice(-MAX_LOCAL_MARKS)));
}

export function isInvoicePrinted(doc: PrintedMarkSource, local: LocalPrintedMarks): boolean {
  return Boolean(doc.printed_at) || (doc.print_count ?? 0) > 0 || Boolean(local[doc.transaction_id]);
}

/** When it was printed, for the badge. Persisted mark wins over local. */
export function invoicePrintedAt(doc: PrintedMarkSource, local: LocalPrintedMarks): string | null {
  return doc.printed_at ?? local[doc.transaction_id] ?? null;
}

export interface SelectionSummary {
  selectedCount: number;
  selectedTotal: number;
  selectedPrintedCount: number;
  unprintedIds: string[];
  printedIds: string[];
}

export function summarizeSelection<T extends PrintedMarkSource & { grand_total: number }>(
  docs: T[],
  selectedIds: readonly string[],
  local: LocalPrintedMarks,
): SelectionSummary {
  const selected = new Set(selectedIds);
  let selectedTotal = 0;
  let selectedPrintedCount = 0;
  const unprintedIds: string[] = [];
  const printedIds: string[] = [];
  for (const doc of docs) {
    const printed = isInvoicePrinted(doc, local);
    (printed ? printedIds : unprintedIds).push(doc.transaction_id);
    if (selected.has(doc.transaction_id)) {
      selectedTotal += doc.grand_total || 0;
      if (printed) selectedPrintedCount += 1;
    }
  }
  return {
    selectedCount: docs.filter((d) => selected.has(d.transaction_id)).length,
    selectedTotal: round2(selectedTotal),
    selectedPrintedCount,
    unprintedIds,
    printedIds,
  };
}

/** Tick/untick a whole group (one salesman's invoices) without touching
 * ticks outside the group. */
export function toggleGroupSelection(
  selectedIds: readonly string[],
  groupIds: readonly string[],
): string[] {
  const group = new Set(groupIds);
  const allTicked = groupIds.length > 0 && groupIds.every((id) => selectedIds.includes(id));
  if (allTicked) return selectedIds.filter((id) => !group.has(id));
  return [...selectedIds, ...groupIds.filter((id) => !selectedIds.includes(id))];
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Load summary for exactly the ticked invoices: salesman sections, customer
 * groups inside them, product quantities aggregated across invoices with
 * main/subunit and bonus kept apart (same aggregation rules as
 * load-form-service: bonus value = bonus qty x selling price, grand net =
 * grand total - bonus value, matching the printed load-form footer).
 */
export function buildLoadSummaryFromInvoiceDocs(
  docs: InvoiceDocForLoad[],
  options: {
    org?: { name?: string; address?: string; city?: string; phone?: string } | null;
    /** Default true: one section per salesman on the ticked invoices. */
    groupBySalesman?: boolean;
  } = {},
): LoadFormSummary {
  const groupBySalesman = options.groupBySalesman ?? true;
  const bySalesman = new Map<string, { name: string; customers: Map<string, LoadFormCustomerGroup> }>();

  for (const doc of docs) {
    const smId = groupBySalesman ? (doc.salesman_id ?? "unassigned") : "__all__";
    let sm = bySalesman.get(smId);
    if (!sm) {
      sm = { name: doc.salesman_name || "Salesman", customers: new Map() };
      bySalesman.set(smId, sm);
    }
    const custKey = doc.customer_id ?? doc.customer_name;
    let grp = sm.customers.get(custKey);
    if (!grp) {
      grp = {
        customer_id: doc.customer_id,
        customer_name: doc.shop_name ? `${doc.shop_name} (${doc.customer_name})` : doc.customer_name,
        lines: [],
        total_value: 0,
        bonus_value: 0,
      };
      sm.customers.set(custKey, grp);
    }
    for (const line of doc.lines) {
      let agg = grp.lines.find((l) => String(l.product_id) === String(line.product_id));
      if (!agg) {
        agg = {
          product_id: line.product_id,
          product_name: line.product_name,
          units_per_pack: null,
          unit_type: line.unit_type,
          subunit_type: line.subunit_type,
          main_qty: 0,
          subunit_qty: 0,
          bonus_main_qty: 0,
          bonus_subunit_qty: 0,
          total_value: 0,
          bonus_value: 0,
        } satisfies LoadFormLine;
        grp.lines.push(agg);
      }
      const qty = Number(line.quantity) || 0;
      const bonus = Number(line.bonus) || 0;
      if (line.unit_mode === "subunit") {
        agg.subunit_qty += qty;
        agg.bonus_subunit_qty += bonus;
      } else {
        agg.main_qty += qty;
        agg.bonus_main_qty += bonus;
      }
      agg.total_value = round2(agg.total_value + (Number(line.line_total) || 0));
      agg.bonus_value = round2(agg.bonus_value + bonus * (Number(line.selling_price) || 0));
    }
  }

  const salesmen: LoadFormSalesmanGroup[] = [...bySalesman.entries()].map(([id, sm]) => {
    const customers = [...sm.customers.values()].map((grp) => ({
      ...grp,
      lines: [...grp.lines].sort((a, b) => a.product_name.localeCompare(b.product_name)),
      total_value: round2(grp.lines.reduce((s, l) => s + l.total_value, 0)),
      bonus_value: round2(grp.lines.reduce((s, l) => s + l.bonus_value, 0)),
    }));
    return {
      salesman_id: id,
      salesman_name: sm.name,
      customers,
      brands: [],
      total_value: round2(customers.reduce((s, c) => s + c.total_value, 0)),
      bonus_value: round2(customers.reduce((s, c) => s + c.bonus_value, 0)),
    };
  });

  const grandTotal = round2(salesmen.reduce((s, sm) => s + sm.total_value, 0));
  const grandBonus = round2(salesmen.reduce((s, sm) => s + sm.bonus_value, 0));
  const first = docs[0];
  return {
    org_name: options.org?.name?.trim() || first?.org_name || "",
    org_address:
      [options.org?.address?.trim(), options.org?.city?.trim()].filter(Boolean).join(", ") ||
      first?.org_address ||
      "",
    org_phone: options.org?.phone?.trim() || first?.org_phone || "",
    // Invoice documents carry no brand, so a ticked-invoice load summary
    // groups by customer inside each salesman section.
    groupBy: "customer",
    groupBySalesman,
    salesmen,
    grand_total: grandTotal,
    grand_bonus: grandBonus,
    grand_net: round2(grandTotal - grandBonus),
  };
}
