import assert from "node:assert/strict";
import { cloneDefaultTemplate } from "../src/lib/print/default-templates";
import { buildAtomicSaleReceipt, buildOfflineSaleReceipt, buildPrintableReceiptHtml, getReceiptCreditRows, getReceiptSummaryRows, normalizeReceiptCreditBalance, type Receipt } from "../src/lib/print/retail-receipt";
import { formatAvailableStock } from "../src/lib/products/stock-display";

const confirmedReceipt = buildAtomicSaleReceipt({
  customer_name: "Walk-in",
  transaction: {
    invoice_number: "S-100126", sale_date: "2026-09-26", payment_type: "cash",
    discount_amount: "5.00", tax_rate: "10.00", tax_amount: "12.00",
    total_amount: "131.99", cash_received: "135.00", change_due: "3.01",
  },
  items: [{ product_name: "Small Pack", quantity: "0.125", selling_price: "1000.00", discount: "0.01", bonus: "0.000", unit_mode: "main", unit_type: "Case" }],
}, { scope: "org:owner", business: "Corner Shop", fallbackDate: "today", fallbackPayment: "credit" });
assert.equal(confirmedReceipt.lines[0]?.quantity, "0.125");
assert.equal(confirmedReceipt.date, "26-Sept-2026", "saved sale dates use the app's Pakistan date format");
assert.equal(confirmedReceipt.lineSubtotal, 125);
assert.equal(confirmedReceipt.lineDiscount, 0.01);
assert.equal(confirmedReceipt.subtotal, 124.99);
assert.deepEqual(getReceiptSummaryRows(confirmedReceipt).map(row => row.amount), [125, 0.01, 124.99, 5, 12, 131.99, 135, 3.01]);

const shortReceipt: Receipt = {
  scope: "test-org:test-owner",
  business: "Corner Shop",
  number: "S-100125",
  date: "26 Sep 2026",
  customer: "Walk-in",
  lineSubtotal: 150,
  lineDiscount: 5,
  subtotal: 145,
  invoiceDiscount: 10,
  tax: 12.15,
  taxRate: 9,
  total: 147.15,
  received: 200,
  change: 52.85,
  payment: "cash",
  lines: [{ name: "Cooking Oil 1L", quantity: "3", unit: "Bottle", price: "50", discount: "5", bonus: "1" }],
};

const summary = getReceiptSummaryRows(shortReceipt);
assert.deepEqual(summary.map(row => row.label), [
  "Items subtotal", "Line discounts", "Subtotal", "Invoice discount", "Tax (9%)", "Total", "Tendered", "Change due",
]);
assert.equal(summary.find(row => row.label === "Total")?.amount, 147.15);
assert.equal(summary.find(row => row.label === "Change due")?.amount, 52.85);
assert.equal(formatAvailableStock(0), "0", "available stock keeps explicit zero visible");
assert.equal(formatAvailableStock(0.125), "0.125", "available stock keeps fractional quantity visible");
assert.equal(formatAvailableStock(null), "0", "missing stock uses the existing zero fallback");
assert.equal(formatAvailableStock("0.125"), "0.125");
assert.equal(formatAvailableStock(-0.125), "-0.125");
assert.equal(formatAvailableStock(Number.NaN), "0");
assert.equal(formatAvailableStock(Infinity), "0");

const smallTemplate = cloneDefaultTemplate("retail_receipt");
smallTemplate.receiptWidthMm = 58;
const smallHtml = buildPrintableReceiptHtml(shortReceipt, smallTemplate);
const fractionalSmallHtml = buildPrintableReceiptHtml(confirmedReceipt, smallTemplate);
assert.match(smallHtml, /@page\{size:58mm auto;margin:0\}/);
assert.match(smallHtml, /data-receipt-paper-width="58mm"/);
for (const value of ["Items subtotal", "Line discounts", "Invoice discount", "Tax (9%)", "Tendered", "Change due", "Rs"]){
  assert.ok(smallHtml.includes(value), `Printed receipt includes ${value}`);
}
assert.match(smallHtml, /Cooking Oil 1L/);
assert.match(fractionalSmallHtml, />0\.125</, "58mm receipt quantity cell preserves the three-decimal quantity numeral");
assert.ok(fractionalSmallHtml.includes("Case"), "58mm receipt shows the unit under the product name");
assert.doesNotMatch(fractionalSmallHtml, /0\.125 Case/, "58mm receipt quantity cell no longer glues the unit to the numeral");
assert.doesNotMatch(smallHtml, /window\.onload|window\.print/);

const longReceipt: Receipt = {
  ...shortReceipt,
  business: "The Very Long Neighborhood Wholesale and Retail Grocery Trading Company Limited",
  customer: "Customer With A Long Name For A Large Invoice",
  lineSubtotal: 9876543210.75,
  lineDiscount: 3210.75,
  subtotal: 9876540000,
  invoiceDiscount: 123456.78,
  tax: 987654.32,
  taxRate: 10,
  total: 9877404197.54,
  received: 10000000000,
  change: 122595802.46,
  lines: Array.from({ length: 40 }, (_, index) => ({
    name: `Long Product Name ${index + 1} With Extra Packaging Details And Variant Description`,
    quantity: "0.125",
    unit: "Small Consumer Pack",
    price: "1000.00",
    discount: "0.25",
  })),
};
const wideTemplate = cloneDefaultTemplate("retail_receipt");
wideTemplate.receiptWidthMm = 80;
const longHtml = buildPrintableReceiptHtml(longReceipt, wideTemplate);
const fractionalWideHtml = buildPrintableReceiptHtml(confirmedReceipt, wideTemplate);
assert.match(longHtml, /@page\{size:80mm auto;margin:0\}/);
assert.match(longHtml, /data-receipt-paper-width="80mm"/);
assert.equal((longHtml.match(/<tr data-receipt-line=/g) ?? []).length, 40, "Long receipts keep every product line");
assert.match(longHtml, /overflow-wrap:anywhere/);
assert.match(fractionalWideHtml, />0\.125</, "80mm receipt quantity cell preserves the three-decimal quantity numeral");
assert.ok(fractionalWideHtml.includes("Case"), "80mm receipt shows the unit under the product name");
assert.doesNotMatch(fractionalWideHtml, /0\.125 Case/, "80mm receipt quantity cell no longer glues the unit to the numeral");
assert.match(longHtml, /Rs 9,877,404,197\.54|Rs 9,877,404,197\.54/);

const creditRows = getReceiptSummaryRows({ ...shortReceipt, payment: "credit" });
assert.equal(creditRows.some(row => row.label === "Tendered" || row.label === "Change due"), false);

// --- Slice 05: organization footer note + payment terms are removed
// from Business Settings and stop rendering everywhere. Even a stale
// receipt object still carrying the old fields must not print them;
// the template's own footnote is preserved.
const orgReceipt = Object.assign({ ...shortReceipt }, {
  footerNote: "Thank you, please visit again.",
  paymentTerms: "Due on receipt",
}) as Receipt;
const orgHtml = buildPrintableReceiptHtml(orgReceipt, smallTemplate);
assert.ok(orgHtml.includes("Thank you for your business."), "template footnote still renders");
assert.ok(!orgHtml.includes("Payment Terms:"), "payment terms label no longer renders");
assert.ok(!orgHtml.includes("Due on receipt"), "stored payment terms no longer render");
assert.ok(!orgHtml.includes("Thank you, please visit again."), "stored footer note no longer renders");
assert.ok(!smallHtml.includes("Payment Terms:"), "unset terms render nothing");
assert.ok(!smallHtml.includes("Thank you, please visit again."), "unset footer note renders nothing");
const noFootnoteReceiptTemplate = cloneDefaultTemplate("retail_receipt");
noFootnoteReceiptTemplate.footer.showFootnote = false;
const noFootnoteReceiptHtml = buildPrintableReceiptHtml(orgReceipt, noFootnoteReceiptTemplate);
assert.ok(!noFootnoteReceiptHtml.includes("Thank you for your business."), "template footnote off hides the template text");
assert.ok(!noFootnoteReceiptHtml.includes("Due on receipt"), "org terms stay gone with the template footnote off");
assert.ok(!noFootnoteReceiptHtml.includes("Thank you, please visit again."), "org footer note stays gone with the template footnote off");
// Neither receipt builder carries the removed fields through, even if
// a stale caller still passes them.
const orgConfirmed = buildAtomicSaleReceipt({
  customer_name: "Walk-in",
  transaction: {
    invoice_number: "S-100126", sale_date: "2026-09-26", payment_type: "cash",
    discount_amount: "5.00", tax_rate: "10.00", tax_amount: "12.00",
    total_amount: "131.99", cash_received: "135.00", change_due: "3.01",
  },
  items: [{ product_name: "Small Pack", quantity: "0.125", selling_price: "1000.00", discount: "0.01", bonus: "0.000", unit_mode: "main", unit_type: "Case" }],
}, Object.assign({ scope: "org:owner", business: "Corner Shop", fallbackDate: "today", fallbackPayment: "credit" }, { footerNote: "Thank you, please visit again.", paymentTerms: "Due on receipt" }));
assert.ok(!("footerNote" in orgConfirmed), "confirmed builder drops the footer note");
assert.ok(!("paymentTerms" in orgConfirmed), "confirmed builder drops the payment terms");
const orgOffline = buildOfflineSaleReceipt(
  { customer_id: "c1", sale_date: "2026-09-26", payment_type: "cash", invoice_discount: 0, invoice_discount_type: "flat", tax_rate: 0, cash_received: 200, credit_override_confirmed: false, lines: [{ product_id: "p1", quantity: 1, selling_price: 100, discount: 0, bonus: 0, unit_mode: "main" }] },
  Object.assign({ scope: "org:owner", business: "Corner Shop", pendingLabel: "Pending sync", customerName: "Walk-in", productById: () => ({ name: "Sample", unit_type: "Pcs" }) }, { footerNote: "Thank you, please visit again.", paymentTerms: "Due on receipt" }),
);
assert.ok(!("footerNote" in orgOffline), "offline builder drops the footer note");
assert.ok(!("paymentTerms" in orgOffline), "offline builder drops the payment terms");

// --- Customer credit balance on the receipt: previous remaining +
// credit added this sale = total remaining; hidden for walk-in and
// when nothing is owed.
const creditReceipt: Receipt = {
  ...shortReceipt,
  customer: "Ali Traders",
  payment: "credit",
  creditBalance: { previousRemaining: 1250.5, currentCreditAdded: 147.15, totalRemaining: 9999 },
};
assert.deepEqual(getReceiptCreditRows(creditReceipt).map(row => [row.key, row.amount]), [
  ["previousCredit", 1250.5],
  ["currentCreditAdded", 147.15],
  ["totalCreditRemaining", 1397.65],
], "credit total is previous + current, never the caller-supplied figure");
assert.deepEqual(getReceiptCreditRows({ ...creditReceipt, customer: "Walk-in customer" }), [], "walk-in never shows credit");
assert.deepEqual(getReceiptCreditRows({ ...creditReceipt, creditBalance: { previousRemaining: 0, currentCreditAdded: 0, totalRemaining: 0 } }), [], "no credit owed hides the section");
assert.equal(normalizeReceiptCreditBalance({ previousRemaining: -5, currentCreditAdded: 10, totalRemaining: 5 })?.totalRemaining, 10, "negative previous clamps to zero");
const creditHtml = buildPrintableReceiptHtml(creditReceipt, cloneDefaultTemplate("retail_receipt"));
for (const value of ["Customer credit balance", "Previous credit remaining", "Credit added this sale", "Total credit remaining"]) {
  assert.ok(creditHtml.includes(value), `Printed credit receipt includes ${value}`);
}
assert.ok(!buildPrintableReceiptHtml(shortReceipt, cloneDefaultTemplate("retail_receipt")).includes("Previous credit remaining"), "cash walk-in receipt has no credit section");
const builderCredit = buildAtomicSaleReceipt({
  customer_name: "Ali Traders",
  transaction: { invoice_number: "S-100127", sale_date: "2026-09-26", payment_type: "credit", total_amount: "300" },
  items: [{ product_name: "Pack", quantity: "1", selling_price: "300", discount: "0", bonus: "0", unit_mode: "main", unit_type: "Pcs" }],
}, { scope: "org:owner", business: "Corner Shop", fallbackDate: "today", fallbackPayment: "credit", creditBalance: { previousRemaining: 700, currentCreditAdded: 300, totalRemaining: 1000 } });
assert.equal(builderCredit.creditBalance?.totalRemaining, 1000, "atomic builder carries the credit snapshot");

// --- Receipt language + business name from the template: Urdu labels
// print in Urdu script (RTL) even with English UI labels passed in, and
// the template business name replaces the organization name.
const urduTemplate = cloneDefaultTemplate("retail_receipt");
urduTemplate.receiptLanguage = "ur";
urduTemplate.receiptBusinessName = "Ali General Store";
const urduHtml = buildPrintableReceiptHtml(creditReceipt, urduTemplate);
assert.match(urduHtml, /<html lang="ur" dir="rtl">/, "Urdu receipt is RTL");
for (const value of ["فروخت کی رسید", "پچھلا باقی ادھار", "اس فروخت کا شامل ادھار", "کل باقی ادھار", "Ali General Store"]) {
  assert.ok(urduHtml.includes(value), `Urdu receipt includes ${value}`);
}
assert.ok(!urduHtml.includes("Previous credit remaining"), "Urdu receipt does not fall back to English credit labels");
assert.ok(!urduHtml.includes("Corner Shop"), "template business name replaces the organization name");
const spanishTemplate = cloneDefaultTemplate("retail_receipt");
spanishTemplate.receiptLanguage = "es";
assert.ok(buildPrintableReceiptHtml(creditReceipt, spanishTemplate).includes("Crédito anterior pendiente"), "Spanish receipt labels");
const italianTemplate = cloneDefaultTemplate("retail_receipt");
italianTemplate.receiptLanguage = "it";
assert.ok(buildPrintableReceiptHtml(creditReceipt, italianTemplate).includes("Credito precedente residuo"), "Italian receipt labels");

console.log("POS receipt tests passed: confirmed amounts, 58mm/80mm layouts, wrapping, short/long content, tender/change, Slice 05 footer/terms removal, customer credit balance, and receipt language/business name.");
