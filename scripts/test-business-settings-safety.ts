import assert from "node:assert/strict";
import {
  SETTINGS_PAGE_FIELDS,
  validateSettingsSave,
} from "../src/features/business-settings/settings-safety";

// Valid profile save: trims, empty optional -> null, expected preserved.
const ok = validateSettingsSave({
  page: "profile",
  fields: { name: "  OP TRADERS ", phone: "", address: "Main St", city: "Kotla" },
  expected: { name: "OP TRADERS", phone: null, address: null, city: "Old" },
});
assert.equal(ok.ok, true);
if (ok.ok) {
  assert.deepEqual(ok.save.fields, {
    name: "OP TRADERS",
    phone: null,
    address: "Main St",
    city: "Kotla",
  });
}

// Unexpected top-level field (e.g. smuggled organization id) rejected.
assert.equal(
  validateSettingsSave({
    page: "profile",
    organizationId: "other-org",
    fields: { name: "X", phone: null, address: null, city: null },
    expected: { name: "X", phone: null, address: null, city: null },
  }).ok,
  false,
);

// Cross-page / sensitive columns rejected on every page.
for (const page of ["profile", "business-rules", "drawer"] as const) {
  const fields = Object.fromEntries(
    Object.keys(SETTINGS_PAGE_FIELDS[page]).map((key) => [
      key,
      key === "drawer_no_sale_staff_allowed"
        ? true
        : key === "overselling_policy"
          ? "allow"
          : key === "staff_sales_mode"
            ? "direct"
            : "x",
    ]),
  );
  for (const forbidden of [
    "books_currency",
    "working_hours",
    "regional_preferences",
    "id",
    "settings",
  ]) {
    assert.equal(
      validateSettingsSave({
        page,
        fields: { ...fields, [forbidden]: "EUR" },
        expected: fields,
      }).ok,
      false,
      `${page} accepted ${forbidden}`,
    );
  }
  // Missing allowlisted field rejected (no partial silent writes).
  const partial = { ...fields };
  delete partial[Object.keys(partial)[0]];
  assert.equal(
    validateSettingsSave({ page, fields: partial, expected: fields }).ok,
    false,
  );
}

// Server-side validation: required name, enums, boolean, lengths, types.
const blankName = validateSettingsSave({
  page: "profile",
  fields: { name: "   ", phone: null, address: null, city: null },
  expected: { name: "X", phone: null, address: null, city: null },
});
assert.equal(blankName.ok, false);
if (!blankName.ok) assert.ok(blankName.rejection.fieldErrors.name);

assert.equal(
  validateSettingsSave({
    page: "business-rules",
    fields: {
      invoice_footer_note: null,
      default_payment_terms: null,
      overselling_policy: "sometimes",
      staff_sales_mode: "direct",
    },
    expected: {
      invoice_footer_note: null,
      default_payment_terms: null,
      overselling_policy: "allow",
      staff_sales_mode: "direct",
    },
  }).ok,
  false,
);
assert.equal(
  validateSettingsSave({
    page: "drawer",
    fields: { drawer_no_sale_staff_allowed: "yes" },
    expected: { drawer_no_sale_staff_allowed: false },
  }).ok,
  false,
);
assert.equal(
  validateSettingsSave({
    page: "profile",
    fields: { name: "x".repeat(201), phone: null, address: null, city: null },
    expected: { name: "X", phone: null, address: null, city: null },
  }).ok,
  false,
);
assert.equal(validateSettingsSave(null).ok, false);
assert.equal(validateSettingsSave({ page: "currency", fields: {}, expected: {} }).ok, false);

// Legacy null stored values are valid `expected` snapshots.
assert.equal(
  validateSettingsSave({
    page: "business-rules",
    fields: {
      invoice_footer_note: "Thanks",
      default_payment_terms: null,
      overselling_policy: "block",
      staff_sales_mode: "approval",
    },
    expected: {
      invoice_footer_note: null,
      default_payment_terms: null,
      overselling_policy: null,
      staff_sales_mode: null,
    },
  }).ok,
  true,
);

console.log("business-settings-safety: all assertions passed");
