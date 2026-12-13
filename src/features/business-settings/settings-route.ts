/** Slice 01 — Business Settings hub routing + page-specific save payloads.
 * Pure helpers so navigation and payload scope are unit-testable without
 * rendering the 32k-line page shell. */

export type SettingsPage =
  | "home"
  | "profile"
  | "regional"
  | "currency"
  | "drawer"
  | "business-rules";

export const SETTINGS_PAGES: readonly SettingsPage[] = [
  "home",
  "profile",
  "regional",
  "currency",
  "drawer",
  "business-rules",
];

/** Parse a location hash into a settings page.
 * Returns null when the hash is not a settings route at all.
 * "#settings" and the legacy "#business-settings" open the hub;
 * "#settings/<page>" opens a subpage; an unknown settings sub-route
 * falls back to the hub (never a blank screen). */
export function parseSettingsHash(hash: string): SettingsPage | null {
  const clean = hash.replace(/^#/, "").trim().toLowerCase();
  if (clean === "settings" || clean === "business-settings") return "home";
  if (!clean.startsWith("settings/")) return null;
  const sub = clean.slice("settings/".length);
  return (SETTINGS_PAGES as readonly string[]).includes(sub)
    ? (sub as SettingsPage)
    : "home";
}

export function settingsHash(page: SettingsPage): string {
  return page === "home" ? "#settings" : `#settings/${page}`;
}

const optional = (value: string) => {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

export interface ProfileFields {
  name: string;
  phone: string;
  address: string;
  city: string;
  logoUrl: string;
  whatsappNumber: string;
  email: string;
  googleMapsUrl: string;
  latitude: string;
  longitude: string;
  ntn: string;
  strn: string;
}

const optionalNumber = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : trimmed;
};

/** Profile page payload — identity fields ONLY. Must never carry
 * working_hours, staff_sales_mode, overselling, footer/terms or currency.
 * Slice 03 extras ride the same allowlisted save so stale-tab protection,
 * audit and Discard cover them exactly like name/phone. A non-numeric
 * latitude/longitude is passed through as text so the server returns a
 * field-level error instead of the client silently dropping it. */
export function buildProfilePayload(fields: ProfileFields) {
  return {
    name: fields.name.trim(),
    phone: optional(fields.phone),
    address: optional(fields.address),
    city: optional(fields.city),
    logo_url: optional(fields.logoUrl),
    whatsapp_number: optional(fields.whatsappNumber),
    email: optional(fields.email),
    google_maps_url: optional(fields.googleMapsUrl),
    latitude: optionalNumber(fields.latitude),
    longitude: optionalNumber(fields.longitude),
    ntn: optional(fields.ntn),
    strn: optional(fields.strn),
  };
}

export interface BusinessRulesFields {
  invoiceFooterNote: string;
  defaultPaymentTerms: string;
  oversellingPolicy: string;
  staffSalesMode: string;
}

/** Temporary Business Rules payload (awaiting relocation slices).
 * staff_sales_mode is owner-only: omitted for non-owners so a granted
 * settings editor can never overwrite it. */
export function buildBusinessRulesPayload(
  fields: BusinessRulesFields,
  isOwner: boolean,
  parseStaffSalesMode: (value: unknown) => string,
) {
  return {
    invoice_footer_note: optional(fields.invoiceFooterNote),
    default_payment_terms: optional(fields.defaultPaymentTerms),
    overselling_policy: fields.oversellingPolicy === "block" ? "block" : "allow",
    ...(isOwner
      ? { staff_sales_mode: parseStaffSalesMode(fields.staffSalesMode) }
      : {}),
  };
}

/** Cash Drawer page payload — the No Sale permission ONLY. */
export function buildDrawerPayload(drawerNoSaleStaffAllowed: boolean) {
  return { drawer_no_sale_staff_allowed: drawerNoSaleStaffAllowed };
}

/** Shallow dirty check over flat snapshot objects. */
export function settingsSnapshotDirty(
  baseline: Record<string, unknown> | null,
  current: Record<string, unknown>,
): boolean {
  if (!baseline) return false;
  return Object.keys(current).some((key) => baseline[key] !== current[key]);
}
