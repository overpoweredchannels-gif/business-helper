import assert from "node:assert/strict";
import {
  buildBusinessRulesPayload,
  buildDrawerPayload,
  buildProfilePayload,
  parseSettingsHash,
  settingsHash,
  settingsSnapshotDirty,
} from "../src/features/business-settings/settings-route";

// Routing
assert.equal(parseSettingsHash("#settings"), "home");
assert.equal(parseSettingsHash("#business-settings"), "home");
assert.equal(parseSettingsHash("#settings/profile"), "profile");
assert.equal(parseSettingsHash("#settings/regional"), "regional");
assert.equal(parseSettingsHash("#settings/currency"), "currency");
assert.equal(parseSettingsHash("#settings/drawer"), "drawer");
assert.equal(parseSettingsHash("#settings/business-rules"), "business-rules");
assert.equal(parseSettingsHash("#settings/nonsense"), "home");
assert.equal(parseSettingsHash("#sales"), null);
assert.equal(parseSettingsHash(""), null);
assert.equal(settingsHash("home"), "#settings");
assert.equal(settingsHash("profile"), "#settings/profile");

// Profile payload scope: identity only, nothing else leaks in.
const profile = buildProfilePayload({
  name: "  OP TRADERS ",
  phone: " 0370 ",
  address: "",
  city: "Kotla",
});
assert.deepEqual(profile, {
  name: "OP TRADERS",
  phone: "0370",
  address: null,
  city: "Kotla",
});
for (const forbidden of [
  "working_hours",
  "staff_sales_mode",
  "overselling_policy",
  "invoice_footer_note",
  "default_payment_terms",
  "books_currency",
  "drawer_no_sale_staff_allowed",
]) {
  assert.ok(!(forbidden in profile), `profile payload leaked ${forbidden}`);
}

// Business rules payload: no profile/duty/drawer fields; staff mode owner-only.
const parse = (v: unknown) => (v === "direct" ? "direct" : "approval");
const rulesOwner = buildBusinessRulesPayload(
  {
    invoiceFooterNote: " thanks ",
    defaultPaymentTerms: "",
    oversellingPolicy: "block",
    staffSalesMode: "direct",
  },
  true,
  parse,
);
assert.deepEqual(rulesOwner, {
  invoice_footer_note: "thanks",
  default_payment_terms: null,
  overselling_policy: "block",
  staff_sales_mode: "direct",
});
const rulesStaff = buildBusinessRulesPayload(
  {
    invoiceFooterNote: "",
    defaultPaymentTerms: "",
    oversellingPolicy: "anything",
    staffSalesMode: "direct",
  },
  false,
  parse,
);
assert.deepEqual(rulesStaff, {
  invoice_footer_note: null,
  default_payment_terms: null,
  overselling_policy: "allow",
});
assert.ok(!("staff_sales_mode" in rulesStaff));

// Drawer payload: permission only.
assert.deepEqual(buildDrawerPayload(true), {
  drawer_no_sale_staff_allowed: true,
});

// Dirty check
assert.equal(settingsSnapshotDirty(null, { name: "x" }), false);
assert.equal(settingsSnapshotDirty({ name: "x" }, { name: "x" }), false);
assert.equal(settingsSnapshotDirty({ name: "x" }, { name: "y" }), true);

console.log("business-settings route/payload tests passed");
