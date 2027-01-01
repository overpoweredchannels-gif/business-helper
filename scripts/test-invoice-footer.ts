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

// POS customize preview + thermal precedence (live fix 31 Dec 2026)
import { buildPrintableReceiptHtml, resolveReceiptFooterText } from "../src/lib/print/retail-receipt";
import { cloneDefaultTemplate } from "../src/lib/print/default-templates";
assert.equal(resolveReceiptFooterText("ZZ owner thanks", "Template Footer Note"), "ZZ owner thanks");
assert.equal(resolveReceiptFooterText("  ", "Template Footer Note"), "Template Footer Note");
assert.equal(resolveReceiptFooterText(null, "  "), null);
const receipt = {
  scope: "test", number: "S-1", date: "2026-12-31", business: "Shop",
  customer: "Walk-in customer", total: 10, tendered: 10, changeDue: 0,
  lines: [{ name: "Item", quantity: "1", price: 10, discount: 0, amount: 10 }],
} as never;
const tpl = cloneDefaultTemplate("retail_receipt");
tpl.footer.footnoteText = "Template Footer Note";
const thermalOwner = buildPrintableReceiptHtml(receipt, tpl, undefined, undefined, "ZZ owner thanks");
assert.ok(thermalOwner.includes("ZZ owner thanks") && !thermalOwner.includes("Template Footer Note"));
assert.ok(thermalOwner.includes(AANKH_FOOTER_LINE) && thermalOwner.includes(OPPRESSO_FOOTER_LINE));
const thermalEmpty = buildPrintableReceiptHtml(receipt, tpl, undefined, undefined, "  ");
assert.ok(thermalEmpty.includes("Template Footer Note"));
tpl.footer.showFootnote = false;
const thermalOff = buildPrintableReceiptHtml(receipt, tpl, undefined, undefined, "ZZ owner thanks");
assert.ok(!thermalOff.includes("ZZ owner thanks"));
assert.ok(thermalOff.includes(AANKH_FOOTER_LINE) && thermalOff.includes(OPPRESSO_FOOTER_LINE));
console.log("PASS POS footer precedence preview/thermal/branding");
