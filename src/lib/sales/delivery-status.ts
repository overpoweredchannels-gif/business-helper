// Load Form delivery tracking (2027-01-01).
//
// A confirmed sale starts UNDELIVERED (goods still in the store). When its
// invoice is put on a load form and the owner confirms the vehicle is
// loaded, it becomes LOADED; when the goods reach the customer it becomes
// DELIVERED. Rows created before the additive migration
// (20270101_load_form_delivery_status.sql) have delivery_status NULL and
// read as undelivered everywhere, so no backfill is needed and a
// pre-migration database keeps working (reads fall back, only the
// mark-loaded write reports setup-needed).

export type DeliveryStatus = "undelivered" | "loaded" | "delivered";
export type DeliveryStatusFilter = DeliveryStatus | "all";

export function normalizeDeliveryStatus(value: unknown): DeliveryStatus {
  return value === "loaded" || value === "delivered" ? value : "undelivered";
}

export function parseDeliveryStatusFilter(value: string | null | undefined): DeliveryStatusFilter {
  return value === "loaded" || value === "delivered" || value === "all" ? value : "undelivered";
}

export function deliveryStatusMatches(value: unknown, filter: DeliveryStatusFilter): boolean {
  return filter === "all" || normalizeDeliveryStatus(value) === filter;
}

export function deliveryStatusLabel(status: DeliveryStatus): string {
  return status === "loaded" ? "Loaded" : status === "delivered" ? "Delivered" : "Undelivered";
}

/** True for Postgres/PostgREST "column does not exist" (pre-migration DB). */
export function isMissingDeliveryColumnError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  return /column\b.*\bdoes not exist/i.test(error.message ?? "")
    || /could not find the '\w+' column/i.test(error.message ?? "");
}

/** Dedupe option rows by id, keeping the first (options endpoints could
 * return the same customer/salesman twice, which showed as duplicate
 * tick rows and duplicate React keys). */
export function dedupeById<T extends { id: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (!row.id || seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
}

/** Local YYYY-MM-DD (never toISOString: in PKT the UTC date is still
 * yesterday until 5am, which blanked/shifted the load-form dates). */
export function localDateKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export interface LoadFormGenerateSelection {
  customers: number;
  salesmen: number;
  brands: number;
  tickedInvoices: number;
  dateFrom: string;
  dateTo: string;
}

/** Generate stays disabled with nothing selected (it used to build an
 * all-customers/all-time form) and with a blank or reversed date range. */
export function canGenerateLoadForm(selection: LoadFormGenerateSelection): boolean {
  const hasSelection =
    selection.customers > 0 || selection.salesmen > 0 || selection.brands > 0 || selection.tickedInvoices > 0;
  if (!hasSelection) return false;
  if (!selection.dateFrom || !selection.dateTo) return false;
  return selection.dateFrom <= selection.dateTo;
}
