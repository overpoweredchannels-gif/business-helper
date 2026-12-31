/** Slice 02 — Business Settings safety: explicit per-page field
 * allowlists + server-side validation + optimistic-concurrency shape.
 *
 * The profile / drawer saves used to be direct client
 * Supabase updates on `organizations` (RLS was the only boundary, and an
 * RLS-blocked update returns zero rows with NO error, so a non-owner
 * save looked successful while writing nothing). They now go through
 * PATCH /api/identity/organization/settings-page, which validates with
 * this module, requires the owner, and only writes when the stored
 * values still equal the `expected` values the form was loaded with —
 * a stale tab gets a 409 instead of silently overwriting.
 *
 * Pure module: shared by the route and the unit tests. */
import { extractMapsPin } from "../../lib/maps/maps-pin";

// Slice 05: the Business Rules page is gone — a stale client PATCHing
// page "business-rules" is rejected as an unknown page (400).
export type SettingsSavePage = "profile" | "drawer";

export type SettingsFieldValue = string | boolean | number | null;

interface FieldSpec {
  kind: "string" | "boolean" | "enum" | "number";
  /** string fields: trimmed; empty becomes null unless required. */
  required?: boolean;
  maxLength?: number;
  values?: readonly string[];
  /** number fields: inclusive range. */
  min?: number;
  max?: number;
  /** string fields: format check on the trimmed non-empty value;
   * returns an error message or null when valid. */
  validate?: (value: string) => string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9][0-9\s-]{5,18}$/;
const TAX_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{2,19}$/;

function httpsUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** DB column allowlist per settings page. Anything not listed here is
 * rejected — a settings save can never carry books_currency,
 * working_hours, regional_preferences, organization id, etc. */
export const SETTINGS_PAGE_FIELDS: Record<SettingsSavePage, Record<string, FieldSpec>> = {
  profile: {
    name: { kind: "string", required: true, maxLength: 200 },
    phone: { kind: "string", maxLength: 40 },
    address: { kind: "string", maxLength: 500 },
    city: { kind: "string", maxLength: 120 },
    // Slice 03 profile extras (migration 20261213_business_profile_fields).
    logo_url: {
      kind: "string",
      maxLength: 1000,
      validate: (value) =>
        httpsUrl(value) ? null : "Logo must be an https image link.",
    },
    whatsapp_number: {
      kind: "string",
      maxLength: 40,
      validate: (value) =>
        PHONE_RE.test(value) ? null : "Enter a valid WhatsApp number.",
    },
    email: {
      kind: "string",
      maxLength: 254,
      validate: (value) =>
        EMAIL_RE.test(value) ? null : "Enter a valid email address.",
    },
    google_maps_url: {
      kind: "string",
      maxLength: 1000,
      validate: (value) => {
        const url = httpsUrl(value);
        if (!url) return "Paste a Google Maps link (https).";
        const host = url.hostname.toLowerCase();
        const isGoogleMaps =
          host === "maps.app.goo.gl" ||
          host === "goo.gl" ||
          host === "maps.google.com" ||
          (host.startsWith("www.google.") && url.pathname.startsWith("/maps")) ||
          (host.startsWith("google.") && url.pathname.startsWith("/maps"));
        return isGoogleMaps ? null : "Paste a Google Maps link.";
      },
    },
    latitude: { kind: "number", min: -90, max: 90 },
    longitude: { kind: "number", min: -180, max: 180 },
    ntn: {
      kind: "string",
      maxLength: 20,
      validate: (value) =>
        TAX_ID_RE.test(value) ? null : "Enter a valid NTN (letters, digits, hyphens).",
    },
    strn: {
      kind: "string",
      maxLength: 20,
      validate: (value) =>
        TAX_ID_RE.test(value) ? null : "Enter a valid STRN/GST number (letters, digits, hyphens).",
    },
    // Invoice footer customization (Umair, 31 Dec 2026): separate
    // owner texts for sale invoices and purchase receipts.
    invoice_footer_note: { kind: "string", maxLength: 300 },
    purchase_footer_note: { kind: "string", maxLength: 300 },
  },
  drawer: {
    drawer_no_sale_staff_allowed: { kind: "boolean" },
  },
};

export interface ValidatedSettingsSave {
  page: SettingsSavePage;
  fields: Record<string, SettingsFieldValue>;
  expected: Record<string, SettingsFieldValue>;
}

export interface SettingsSaveRejection {
  error: string;
  fieldErrors: Record<string, string>;
}

function normalizeValue(
  spec: FieldSpec,
  value: unknown,
): { ok: true; value: SettingsFieldValue } | { ok: false; message: string } {
  if (spec.kind === "boolean") {
    return typeof value === "boolean"
      ? { ok: true, value }
      : { ok: false, message: "Must be true or false." };
  }
  if (spec.kind === "number") {
    if (value === null || value === undefined || value === "") {
      return { ok: true, value: null };
    }
    const num = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(num)) {
      return { ok: false, message: "Must be a number." };
    }
    if (
      (spec.min !== undefined && num < spec.min) ||
      (spec.max !== undefined && num > spec.max)
    ) {
      return { ok: false, message: `Must be between ${spec.min} and ${spec.max}.` };
    }
    // Store at most 7dp so the expected-values equality check compares
    // exactly what numeric(10,7) persisted.
    return { ok: true, value: Math.round(num * 1e7) / 1e7 };
  }
  if (spec.kind === "enum") {
    return typeof value === "string" && spec.values?.includes(value)
      ? { ok: true, value }
      : { ok: false, message: `Must be one of: ${spec.values?.join(", ")}.` };
  }
  if (value === null || value === undefined) {
    return spec.required
      ? { ok: false, message: "This field is required." }
      : { ok: true, value: null };
  }
  if (typeof value !== "string") {
    return { ok: false, message: "Must be text." };
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return spec.required
      ? { ok: false, message: "This field is required." }
      : { ok: true, value: null };
  }
  if (spec.maxLength && trimmed.length > spec.maxLength) {
    return { ok: false, message: `Must be at most ${spec.maxLength} characters.` };
  }
  const formatError = spec.validate?.(trimmed);
  if (formatError) return { ok: false, message: formatError };
  return { ok: true, value: trimmed };
}

/** Validate a settings-page save body: exactly { page, fields, expected },
 * fields/expected carrying exactly the page's allowlisted columns.
 * `expected` is the stored-value snapshot the form loaded; the route
 * writes only if the row still matches it (stale-tab protection). */
export function validateSettingsSave(
  body: unknown,
): { ok: true; save: ValidatedSettingsSave } | { ok: false; rejection: SettingsSaveRejection } {
  const reject = (error: string, fieldErrors: Record<string, string> = {}) =>
    ({ ok: false, rejection: { error, fieldErrors } }) as const;

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return reject("Invalid request body.");
  }
  const record = body as Record<string, unknown>;
  const unknownTop = Object.keys(record).filter(
    (key) => !["page", "fields", "expected"].includes(key),
  );
  if (unknownTop.length) {
    return reject(`Unexpected field(s): ${unknownTop.join(", ")}.`);
  }
  const page = record.page;
  if (page !== "profile" && page !== "drawer") {
    return reject("Unknown settings page.");
  }
  const specs = SETTINGS_PAGE_FIELDS[page];

  const readSide = (side: "fields" | "expected") => {
    const raw = record[side];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { error: `Missing ${side}.` } as const;
    }
    const rawRecord = raw as Record<string, unknown>;
    const unknown = Object.keys(rawRecord).filter((key) => !(key in specs));
    if (unknown.length) {
      return { error: `Unexpected field(s) for ${page}: ${unknown.join(", ")}.` } as const;
    }
    const missing = Object.keys(specs).filter((key) => !(key in rawRecord));
    if (missing.length) {
      return { error: `Missing field(s) for ${page}: ${missing.join(", ")}.` } as const;
    }
    const out: Record<string, SettingsFieldValue> = {};
    const fieldErrors: Record<string, string> = {};
    for (const [key, spec] of Object.entries(specs)) {
      // `expected` mirrors stored values, which may legitimately be null
      // even for required-on-save fields (legacy rows); only shape-check it.
      if (side === "expected" && rawRecord[key] === null) {
        out[key] = null;
        continue;
      }
      const normalized = normalizeValue(spec, rawRecord[key]);
      if (!normalized.ok) fieldErrors[key] = normalized.message;
      else out[key] = normalized.value;
    }
    if (Object.keys(fieldErrors).length) {
      return { error: "Some fields are invalid.", fieldErrors } as const;
    }
    return { values: out } as const;
  };

  const fields = readSide("fields");
  if ("error" in fields && fields.error) return reject(fields.error, fields.fieldErrors ?? {});
  const expected = readSide("expected");
  if ("error" in expected && expected.error) return reject(expected.error, expected.fieldErrors ?? {});

  if (page === "profile") {
    // Maps pin auto-extract (server backstop): a full Google Maps
    // link carries its pin in the URL, so a save with the link set
    // and both coordinates empty fills them from the link. Manual
    // coordinates always win; short share links carry nothing and
    // are resolved by the client through /api/maps/resolve-pin
    // before save. Expected-values comparison is unaffected — it
    // checks the stored row, not these derived fields.
    if (
      fields.values.latitude === null &&
      fields.values.longitude === null &&
      typeof fields.values.google_maps_url === "string"
    ) {
      const pin = extractMapsPin(fields.values.google_maps_url);
      if (pin) {
        fields.values.latitude = pin.latitude;
        fields.values.longitude = pin.longitude;
      }
    }
    const hasLat = fields.values.latitude !== null;
    const hasLng = fields.values.longitude !== null;
    if (hasLat !== hasLng) {
      const key = hasLat ? "longitude" : "latitude";
      return reject("Some fields are invalid.", {
        [key]: "Enter both latitude and longitude, or leave both empty.",
      });
    }
  }

  return { ok: true, save: { page, fields: fields.values, expected: expected.values } };
}
