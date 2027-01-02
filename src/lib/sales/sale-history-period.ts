export type SaleHistoryPeriod = "today" | "yesterday" | "week" | "month" | "last30" | "all" | "custom";

export interface SaleHistoryRange {
  startDate: string | null;
  endDateExclusive: string | null;
}

export interface SaleHistoryRecord {
  created_at: string;
  sale_date?: string | null;
  invoice_number?: string | null;
}

function datePartsInZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((value) => value.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function shiftCalendarDate(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function getSaleHistoryRange(
  period: SaleHistoryPeriod,
  from: string,
  to: string,
  now: Date,
  timeZone: string,
): SaleHistoryRange {
  if (period === "all") return { startDate: null, endDateExclusive: null };
  if (period === "custom") {
    return {
      startDate: from || null,
      endDateExclusive: to ? shiftCalendarDate(to, 1) : null,
    };
  }

  const today = datePartsInZone(now, timeZone);
  if (period === "today") {
    return { startDate: today, endDateExclusive: shiftCalendarDate(today, 1) };
  }
  if (period === "yesterday") {
    const startDate = shiftCalendarDate(today, -1);
    return { startDate, endDateExclusive: today };
  }
  if (period === "last30") {
    return { startDate: shiftCalendarDate(today, -29), endDateExclusive: shiftCalendarDate(today, 1) };
  }
  if (period === "week") {
    // The app's inventory analytics uses Monday-start calendar weeks.
    const weekday = new Date(`${today}T00:00:00.000Z`).getUTCDay();
    const daysSinceMonday = (weekday + 6) % 7;
    const startDate = shiftCalendarDate(today, -daysSinceMonday);
    return { startDate, endDateExclusive: shiftCalendarDate(startDate, 7) };
  }

  const startDate = `${today.slice(0, 7)}-01`;
  const nextMonth = new Date(`${startDate}T00:00:00.000Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  return { startDate, endDateExclusive: nextMonth.toISOString().slice(0, 10) };
}

export function saleHistoryRecordDate(record: SaleHistoryRecord, timeZone: string): string | null {
  const storedDay = record.sale_date?.slice(0, 10);
  if (storedDay && /^\d{4}-\d{2}-\d{2}$/.test(storedDay)) {
    const calendarDate = new Date(`${storedDay}T00:00:00.000Z`);
    if (Number.isFinite(calendarDate.getTime()) && calendarDate.toISOString().slice(0, 10) === storedDay) {
      return storedDay;
    }
  }
  const timestamp = new Date(record.created_at);
  if (!Number.isFinite(timestamp.getTime())) return null;
  return datePartsInZone(timestamp, timeZone);
}

export function isSaleHistoryRecordInRange(
  record: SaleHistoryRecord,
  range: SaleHistoryRange,
  timeZone: string,
): boolean {
  // Calendar days in the business timezone form [start, endExclusive).
  const day = saleHistoryRecordDate(record, timeZone);
  if (!day) return false;
  return (!range.startDate || day >= range.startDate)
    && (!range.endDateExclusive || day < range.endDateExclusive);
}

export function filterSaleHistory<T extends SaleHistoryRecord>(
  records: readonly T[],
  options: {
    range: SaleHistoryRange;
    timeZone: string;
    statusFilter: string;
    statusOf: (record: T) => string;
    matchesSearch: (record: T) => boolean;
  },
): T[] {
  return records
    .filter((record) =>
      isSaleHistoryRecordInRange(record, options.range, options.timeZone)
      && (options.statusFilter === "all" || options.statusOf(record) === options.statusFilter)
      && options.matchesSearch(record))
    .sort((a, b) =>
      (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0)
      || (b.invoice_number ?? "").localeCompare(a.invoice_number ?? "", undefined, { numeric: true }));
}
