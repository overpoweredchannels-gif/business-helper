import { safeNumber } from "./validators";
import { formatCalendarDate } from "@/lib/regional/dates";
import { isCurrency, parseTimeZone, type Currency, type RegionalLocale } from "@/lib/regional/settings";
import { formatBooksAmount } from "@/lib/books/format";

/** Number locale for formatted amounts. The RegionalProvider pushes
 * the UI language's locale here; components re-render via the
 * provider when it changes. */
let activeNumberLocale = "en-PK";

/**
 * Legacy display-currency state. There is no separate display
 * currency any more: every amount is denominated in the
 * organization's books currency and formatted in it (formatBooksMoney
 * below). These setters/getters survive only so the RegionalProvider
 * and older call sites keep compiling — the values are recorded for
 * the provider's snap-to-books logic but NEVER consulted when
 * formatting: no FX division, no 1:1 relabelling, ever. That was the
 * old formatPKR contract, and it mislabelled books amounts whenever
 * a stale display cookie differed from the books currency.
 */
let activeCurrency: Currency = "PKR";

export function setActiveCurrency(currency: Currency, numberLocale?: string) {
  activeCurrency = currency;
  if (numberLocale) activeNumberLocale = numberLocale;
}

export function getActiveCurrency(): Currency {
  return activeCurrency;
}

/** Legacy display FX rate (PKR per 1 unit). Recorded, never applied
 * to formatting — see setActiveCurrency above. Workspace shifts use an explicit owner-entered rate. */
let activeRatePkrPerUnit: number | null = null;

export function setActiveFxRate(ratePkrPerUnit: number | null) {
  activeRatePkrPerUnit =
    typeof ratePkrPerUnit === "number" && Number.isFinite(ratePkrPerUnit) && ratePkrPerUnit > 0
      ? ratePkrPerUnit
      : null;
}

export function getActiveFxRate(): number | null {
  return activeRatePkrPerUnit;
}

/** App-wide display time zone: the organisation's saved time zone. Null
 * means "no saved zone" — event times render in the device-local zone,
 * exactly as before. The main page and the manager/salesman layouts push
 * the saved zone here when the organisation loads; the regional panel
 * pushes it on save. Calendar/invoice dates never use this (see
 * formatDate, which pins date-only values to UTC). */
let activeTimeZone: string | null = null;

export function setActiveTimeZone(timeZone: string | null | undefined) {
  activeTimeZone = parseTimeZone(timeZone);
}

export function getActiveTimeZone(): string | null {
  return activeTimeZone;
}

export const toDateInputValue = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const getMonthRange = (monthOffset = 0) => {
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
  const end = new Date(today.getFullYear(), today.getMonth() + monthOffset + 1, 0);
  return {
    start: toDateInputValue(start),
    end: toDateInputValue(end),
  };
};

export const getDateOnly = (dateValue: string | null | undefined) => {
  if (!dateValue) return null;
  return dateValue.slice(0, 10);
};

export const isDateInRange = (dateValue: string | null | undefined, startDate: string, endDate: string) => {
  const dateOnly = getDateOnly(dateValue);
  if (!dateOnly) return false;
  if (startDate && dateOnly < startDate) return false;
  if (endDate && dateOnly > endDate) return false;
  return true;
};

export const addDaysToDateInputValue = (dateValue: string, days: number) => {
  const date = new Date(`${dateValue}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  date.setDate(date.getDate() + days);
  return toDateInputValue(date);
};

export const getUsableTimestamp = (...dateValues: Array<unknown>) => {
  for (const dateValue of dateValues) {
    if (typeof dateValue !== "string" || !dateValue.trim()) continue;
    const timestamp = new Date(dateValue).getTime();
    if (Number.isFinite(timestamp)) {
      return {
        value: dateValue,
        time: timestamp,
      };
    }
  }

  return {
    value: null,
    time: 0,
  };
};

/** The active organization's books currency (organizations.books_currency,
 * resolved by the page when the organization loads — see
 * src/lib/books/currency.ts). Every stored amount is denominated in
 * this currency, so every formatted amount uses it directly:
 * formatBooksMoney NEVER divides by an FX rate and NEVER relabels.
 * Defaults to PKR, the legacy denomination, until the org loads. */
let activeBooksCurrency: Currency = (() => { try { const raw = typeof localStorage !== "undefined" ? localStorage.getItem("aankh:identity-cache:v1") : null; const c = raw ? JSON.parse(raw)?.booksCurrency : null; return isCurrency(c) ? c : "PKR"; } catch { return "PKR"; } })();
function formatQuantityNumber(value: number): string {
  if (Number.isInteger(value)) return new Intl.NumberFormat(activeNumberLocale, { maximumFractionDigits: 0 }).format(value);
  if (value !== 0 && Math.abs(value) < 0.005) {
    return new Intl.NumberFormat(activeNumberLocale, { maximumSignificantDigits: 2 }).format(value);
  }
  return new Intl.NumberFormat(activeNumberLocale, { maximumFractionDigits: 2 }).format(value);
}

export const formatQuantity = (value: unknown) => formatQuantityNumber(safeNumber(value));

export function setActiveBooksCurrency(currency: Currency) {
  if (!isCurrency(currency) || currency === activeBooksCurrency) return;
  activeBooksCurrency = currency;
  if (typeof window !== "undefined") window.dispatchEvent(new Event("tradeos-currency-change"));
}

export function getActiveBooksCurrency(): Currency {
  return activeBooksCurrency;
}

export const formatBooksMoney = (value: unknown, currency: Currency = activeBooksCurrency) =>
  formatBooksAmount(safeNumber(value), currency, activeNumberLocale);

/**
 * Deprecated aliases kept for import compatibility. They format in
 * the BOOKS currency exactly like formatBooksMoney — the historical
 * display-currency behaviour (divide by the display FX rate, or
 * silently relabel 1:1 when no rate was saved) is gone, so no caller
 * can mislabel a books amount through them. New code should call
 * formatBooksMoney.
 */
export const formatPKR = formatBooksMoney;
export const formatCurrency = formatBooksMoney;

const DATE_ONLY_VALUE = /^\d{4}-\d{2}-\d{2}$/;

export const formatDate = (value: unknown) => {
  if (typeof value !== "string" || !value.trim()) return "-";
  const trimmed = value.trim();
  if (DATE_ONLY_VALUE.test(trimmed)) {
    // A date-only value names a calendar day (sale_date, purchase_date, a
    // due date), not an instant. `new Date("2026-10-22")` parses it as UTC
    // midnight, so an unpinned render shows the previous day in every
    // timezone west of UTC. Route it through the shared calendar
    // formatter, which pins the render so the stored day is shown as-is.
    try {
      return formatCalendarDate(trimmed, activeNumberLocale as RegionalLocale);
    } catch {
      return "-";
    }
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "-";
  return date.toLocaleDateString(activeNumberLocale, {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
};

export const formatDateTime = (value: unknown) => {
  if (typeof value !== "string" || !value.trim()) return "-";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "-";
  return date.toLocaleString(activeNumberLocale, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: activeTimeZone ?? undefined,
  });
};

/** Event-time display (tracking, duty, audit, notification times). Renders
 * the instant in the organisation's saved time zone when one is set, else
 * the device-local zone — the same rule as formatDateTime. Caller options
 * are preserved; only the zone is injected. Invalid or empty values render
 * "-" like formatDateTime. */
export const formatTime = (value: unknown, options?: Intl.DateTimeFormatOptions) => {
  const date =
    value instanceof Date ? value : typeof value === "string" && value.trim() ? new Date(value) : null;
  if (!date || !Number.isFinite(date.getTime())) return "-";
  return date.toLocaleTimeString(activeNumberLocale, { ...options, timeZone: activeTimeZone ?? undefined });
};

export const formatNumber = (value: unknown) =>
  new Intl.NumberFormat(activeNumberLocale, {
    maximumFractionDigits: 2,
  }).format(safeNumber(value));

// Preserve the sign and scale when two decimal places would hide nonzero stock.
export function formatStockQty(value: unknown): string {
  if (typeof value !== "number" && !(typeof value === "string" && value.trim())) return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return formatQuantityNumber(n === 0 ? 0 : n);
}

export const formatPercent = (value: unknown) => `${formatNumber(value)}%`;

export const calculateDistanceMeters = (
  firstLatitude: number,
  firstLongitude: number,
  secondLatitude: number,
  secondLongitude: number
) => {
  const earthRadiusMeters = 6371000;
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(secondLatitude - firstLatitude);
  const longitudeDelta = toRadians(secondLongitude - firstLongitude);
  const firstLatitudeRadians = toRadians(firstLatitude);
  const secondLatitudeRadians = toRadians(secondLatitude);
  const a =
    Math.sin(latitudeDelta / 2) * Math.sin(latitudeDelta / 2) +
    Math.cos(firstLatitudeRadians) *
      Math.cos(secondLatitudeRadians) *
      Math.sin(longitudeDelta / 2) *
      Math.sin(longitudeDelta / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusMeters * c;
};

export const escapeHtml = (value: unknown) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const downloadCsv = (filename: string, rows: Array<Record<string, unknown>>) => {
  if (typeof window === "undefined" || typeof document === "undefined" || rows.length === 0) {
    return;
  }

  const headers = Object.keys(rows[0]);
  const escapeCsvCell = (value: unknown) => {
    let text = String(value ?? "");
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""').replace(/\r?\n/g, "\n")}"`;
  };
  const csv = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => headers.map((header) => escapeCsvCell(row[header])).join(",")),
  ].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
