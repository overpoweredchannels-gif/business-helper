import assert from "node:assert/strict";
import {
  SETTINGS_PAGE_FIELDS,
  validateSettingsSave,
} from "../src/features/business-settings/settings-safety";

// Valid profile save: trims, empty optional -> null, expected preserved.
const PROFILE_NULL_EXTRAS = {
  logo_url: null, whatsapp_number: null, email: null, google_maps_url: null,
  latitude: null, longitude: null, ntn: null, strn: null,
  invoice_footer_note: null, purchase_footer_note: null,
};
const ok = validateSettingsSave({
  page: "profile",
  fields: { name: "  OP TRADERS ", phone: "", address: "Main St", city: "Kotla", ...PROFILE_NULL_EXTRAS, email: " shop@example.com ", latitude: "31.52040001", longitude: 74.3587, ntn: "1234567-8" },
  expected: { name: "OP TRADERS", phone: null, address: null, city: "Old", ...PROFILE_NULL_EXTRAS },
});
assert.equal(ok.ok, true);
if (ok.ok) {
  assert.deepEqual(ok.save.fields, {
    name: "OP TRADERS",
    phone: null,
    address: "Main St",
    city: "Kotla",
    ...PROFILE_NULL_EXTRAS,
    email: "shop@example.com",
    latitude: 31.5204,
    longitude: 74.3587,
    ntn: "1234567-8",
  });
}

// Slice 03 field-format validation: bad email / maps host / coords / tax id
// are field-level rejections, never silent writes.
const profileWith = (patch: Record<string, unknown>) => validateSettingsSave({
  page: "profile",
  fields: { name: "X", phone: null, address: null, city: null, ...PROFILE_NULL_EXTRAS, ...patch },
  expected: { name: "X", phone: null, address: null, city: null, ...PROFILE_NULL_EXTRAS },
});
for (const [patch, key] of [
  [{ email: "not-an-email" }, "email"],
  [{ whatsapp_number: "abc" }, "whatsapp_number"],
  [{ google_maps_url: "https://example.com/maps" }, "google_maps_url"],
  [{ google_maps_url: "http://maps.app.goo.gl/x" }, "google_maps_url"],
  [{ logo_url: "javascript:alert(1)" }, "logo_url"],
  [{ latitude: 91, longitude: 74 }, "latitude"],
  [{ latitude: "north", longitude: 74 }, "latitude"],
  [{ latitude: 31.5 }, "longitude"],
  [{ ntn: "12 34" }, "ntn"],
  [{ strn: "!" }, "strn"],
] as Array<[Record<string, unknown>, string]>) {
  const rejected = profileWith(patch);
  assert.equal(rejected.ok, false, `${key} accepted ${JSON.stringify(patch)}`);
  if (!rejected.ok) assert.ok(rejected.rejection.fieldErrors[key], `${key} missing field error`);
}
assert.equal(profileWith({ google_maps_url: "https://www.google.com/maps/place/X" }).ok, true);

// Unexpected top-level field (e.g. smuggled organization id) rejected.
assert.equal(
  validateSettingsSave({
    page: "profile",
    organizationId: "other-org",
    fields: { name: "X", phone: null, address: null, city: null, ...PROFILE_NULL_EXTRAS },
    expected: { name: "X", phone: null, address: null, city: null, ...PROFILE_NULL_EXTRAS },
  }).ok,
  false,
);

// Cross-page / sensitive columns rejected on every page.
for (const page of ["profile", "drawer"] as const) {
  const fields = Object.fromEntries(
    Object.keys(SETTINGS_PAGE_FIELDS[page]).map((key) => [
      key,
      key === "drawer_no_sale_staff_allowed"
        ? true
        : key === "latitude"
          ? 31.5
          : key === "longitude"
            ? 74.3
            : key === "email"
              ? "shop@example.com"
              : key === "whatsapp_number"
                ? "+923001234567"
                : key === "logo_url"
                  ? "https://example.com/logo.png"
                  : key === "google_maps_url"
                    ? "https://maps.app.goo.gl/abc"
                    : key === "ntn" || key === "strn"
                      ? "1234567-8"
                      : "x",
    ]),
  );
  for (const forbidden of [
    "books_currency",
    "working_hours",
    "regional_preferences",
    "id",
    "settings",
    // Slice 05 legacy columns: rejected on every remaining page.
    // (invoice_footer_note/purchase_footer_note are profile-allowlisted
    // since 31 Dec 2026 footer customization.)
    "default_payment_terms",
    "overselling_policy",
    "staff_sales_mode",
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
  fields: { name: "   ", phone: null, address: null, city: null, ...PROFILE_NULL_EXTRAS },
  expected: { name: "X", phone: null, address: null, city: null, ...PROFILE_NULL_EXTRAS },
});
assert.equal(blankName.ok, false);
if (!blankName.ok) assert.ok(blankName.rejection.fieldErrors.name);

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

// Slice 05: a stale client PATCHing the removed Business Rules page
// is rejected (unknown page -> 400 at the route), whatever it carries.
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
  false,
);
assert.deepEqual(Object.keys(SETTINGS_PAGE_FIELDS).sort(), ["drawer", "profile"]);

// Legacy null stored values are valid `expected` snapshots.
assert.equal(
  validateSettingsSave({
    page: "drawer",
    fields: { drawer_no_sale_staff_allowed: true },
    expected: { drawer_no_sale_staff_allowed: null },
  }).ok,
  true,
);

// Maps pin auto-extract (server backstop): link set + both coords
// empty fills from the link pin; manual coords win; short links and
// name-only links leave coords empty.
{
  const filled = profileWith({
    google_maps_url: "https://www.google.com/maps/place/X/@31.5204,74.3587,17z/data=!8m2!3d31.5212345!4d74.3598765",
  });
  assert.equal(filled.ok, true);
  if (filled.ok) {
    assert.equal(filled.save.fields.latitude, 31.5212345);
    assert.equal(filled.save.fields.longitude, 74.3598765);
  }
  const manual = profileWith({
    google_maps_url: "https://www.google.com/maps/@31.5204,74.3587,17z",
    latitude: 30.1,
    longitude: 70.2,
  });
  assert.equal(manual.ok, true);
  if (manual.ok) {
    assert.equal(manual.save.fields.latitude, 30.1, "manual coordinates win over the link");
    assert.equal(manual.save.fields.longitude, 70.2);
  }
  const short = profileWith({ google_maps_url: "https://maps.app.goo.gl/abc123" });
  assert.equal(short.ok, true);
  if (short.ok) {
    assert.equal(short.save.fields.latitude, null, "short link cannot auto-fill server-side");
    assert.equal(short.save.fields.longitude, null);
  }
}

console.log("business-settings-safety: all assertions passed");
