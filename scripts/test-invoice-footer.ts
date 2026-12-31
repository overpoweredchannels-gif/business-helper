import assert from "node:assert/strict";
import {
  AANKH_FOOTER_LINE,
  DEFAULT_PURCHASE_FOOTER_TEXT,
  DEFAULT_SALE_FOOTER_TEXT,
  OPPRESSO_FOOTER_LINE,
  invoiceFooterHtml,
  resolveInvoiceFooterText,
} from "../src/lib/print/invoice-footer";
import { validateSettingsSave } from "../src/features/business-settings/settings-safety";
import { buildProfilePayload } from "../src/features/business-settings/settings-route";

// Defaults (Umair, 31 Dec 2026)
assert.equal(resolveInvoiceFooterText("sale", null), DEFAULT_SALE_FOOTER_TEXT);
assert.equal(resolveInvoiceFooterText("sale", "  "), "Thank you for shopping with us.");
assert.equal(resolveInvoiceFooterText("purchase", undefined), DEFAULT_PURCHASE_FOOTER_TEXT);
assert.equal(resolveInvoiceFooterText("purchase", ""), "Thank you for your business.");
// Owner custom text wins, trimmed
assert.equal(resolveInvoiceFooterText("sale", "  Shukriya!  "), "Shukriya!");
assert.equal(resolveInvoiceFooterText("purchase", "Goods received, thanks."), "Goods received, thanks.");

// Branding always present with both logos, custom text escaped
const html = invoiceFooterHtml("sale", "<b>Thanks</b>");
assert.ok(html.includes("&lt;b&gt;Thanks&lt;/b&gt;"));
assert.ok(html.includes(AANKH_FOOTER_LINE));
assert.ok(html.includes(OPPRESSO_FOOTER_LINE));
assert.ok(html.includes("/aankh-app-eye.png"));
assert.ok(html.includes("/oppresso-footer.png"));
const purchaseHtml = invoiceFooterHtml("purchase", null);
assert.ok(purchaseHtml.includes(DEFAULT_PURCHASE_FOOTER_TEXT));
assert.ok(purchaseHtml.includes(AANKH_FOOTER_LINE));

// Settings payload carries both footer columns
const payload = buildProfilePayload({
  name: "Shop", phone: "", address: "", city: "", logoUrl: "",
  whatsappNumber: "", email: "", googleMapsUrl: "", latitude: "",
  longitude: "", ntn: "", strn: "",
  saleFooterText: " Thank you for shopping! ",
  purchaseFooterText: "",
});
assert.equal(payload.invoice_footer_note, "Thank you for shopping!");
assert.equal(payload.purchase_footer_note, null);

// Server allowlist accepts both, rejects overlong
const fields = { ...payload };
const ok = validateSettingsSave({ page: "profile", fields, expected: { ...fields, name: "Old" } });
assert.equal(ok.ok, true);
const tooLong = validateSettingsSave({
  page: "profile",
  fields: { ...fields, invoice_footer_note: "x".repeat(301) },
  expected: fields,
});
assert.equal(tooLong.ok, false);

console.log("PASS invoice footer defaults/custom/branding/settings");
