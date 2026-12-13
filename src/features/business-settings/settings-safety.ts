/** Slice 02 — Business Settings safety: explicit per-page field
 * allowlists + server-side validation + optimistic-concurrency shape.
 *
 * The profile / business-rules / drawer saves used to be direct client
 * Supabase updates on `organizations` (RLS was the only boundary, and an
 * RLS-blocked update returns zero rows with NO error, so a non-owner
 * save looked successful while writing nothing). They now go through
 * PATCH /api/identity/organization/settings-page, which validates with
 * this module, requires the owner, and only writes when the stored
 * values still equal the `expected` values the form was loaded with —
 * a stale tab gets a 409 instead of silently overwriting.
 *
 * Pure module: shared by the route and the unit tests. */

export type SettingsSavePage = "profile" | "business-rules" | "drawer";

export type SettingsFieldValue = string | boolean | null;

interface FieldSpec {
  kind: "string" | "boolean" | "enum";
  /** string fields: trimmed; empty becomes null unless required. */
  required?: boolean;
  maxLength?: number;
  values?: readonly string[];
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
  },
  "business-rules": {
    invoice_footer_note: { kind: "string", maxLength: 1000 },
    default_payment_terms: { kind: "string", maxLength: 1000 },
    overselling_policy: { kind: "enum", values: ["allow", "block"] },
    staff_sales_mode: { kind: "enum", values: ["direct", "approval"] },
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
  if (page !== "profile" && page !== "business-rules" && page !== "drawer") {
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

  return { ok: true, save: { page, fields: fields.values, expected: expected.values } };
}
