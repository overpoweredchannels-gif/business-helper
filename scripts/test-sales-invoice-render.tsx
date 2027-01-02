import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { cloneDefaultTemplate } from "../src/lib/print/default-templates";
import { SalesInvoiceDocument } from "../src/lib/sales/sales-invoice-render";
import { buildSalesInvoicePreviewRowsHtml } from "../src/lib/sales/sales-invoice-preview";
import type { SalesInvoiceDoc } from "../src/lib/sales/sales-invoice-service";

// The A4 sales invoice must separate quantity and unit the way the POS
// receipt does: numeral alone in the Qty column, unit as its own line
// under the product name — never glued ("1Piece", QA regression
// 2026-10-23). The doc's quantity_text still carries the combined
// string, so the renderer must not use it for the quantity cell.

const doc: SalesInvoiceDoc = {
  transaction_id: "tx-1",
  invoice_number: "S-100001",
  sale_date: "2026-10-23",
  payment_type: "cash",
  total_amount: 300,
  discount_amount: 0,
  tax_rate: 0,
  tax_amount: 0,
  credit_due_date: null,
  customer_id: "c1",
  customer_name: "QA Customer",
  shop_name: null,
  customer_city: null,
  customer_area: null,
  customer_phone: null,
  salesman_id: null,
  salesman_name: "",
  delivery_status: "undelivered",
  loaded_at: null,
  delivered_at: null,
  load_vehicle_number: null,
  load_driver_name: null,
  org_name: "QA Org",
  org_address: "",
  org_phone: "",
  grand_total: 300,
  discount_total: 0,
  tax_total: 0,
  lines: [
    {
      product_id: "p1",
      product_name: "QA Widget",
      unit_type: "Piece",
      subunit_type: "Box",
      main_unit_label: "Piece",
      subunit_unit_label: "Box",
      unit_mode: "main",
      quantity: 1,
      quantity_text: "1 Piece",
      selling_price: 100,
      discount: 0,
      line_total: 100,
    },
    {
      product_id: "p2",
      product_name: "QA Gadget",
      unit_type: "Piece",
      subunit_type: "Box",
      main_unit_label: "Piece",
      subunit_unit_label: "Box",
      unit_mode: "subunit",
      quantity: 2.5,
      quantity_text: "2.5 Box",
      selling_price: 80,
      discount: 0,
      line_total: 200,
    },
  ],
};

const html = renderToStaticMarkup(<SalesInvoiceDocument doc={doc} template={cloneDefaultTemplate("sales_invoice")} />);

assert.ok(!html.includes("1Piece"), "quantity and unit must never render glued");
assert.ok(!html.includes("1 Piece"), "the combined quantity_text must not appear in the quantity cell");
assert.ok(!html.includes("2.5 Box"), "subunit quantity_text must not appear glued either");
assert.ok(html.includes("QA Widget"), "product name renders");
assert.ok(html.includes(">Piece<"), "unit renders as its own element under the product name");
assert.ok(html.includes(">Box<"), "subunit label renders as its own element");
assert.ok(html.includes(">1<"), "quantity numeral renders on its own");
assert.ok(html.includes(">2.5<"), "fractional quantity numeral renders on its own");

// ---- Sales History → Print Invoice PREVIEW surface ----
// The preview is a separate HTML-string renderer (page.tsx's
// handlePrintSalesInvoice → print-preview dialog), NOT
// SalesInvoiceDocument — the original fix never reached it and the
// preview kept gluing "1Piece" (QA regression 2026-10-23, round 2).
// Its rows come from buildSalesInvoicePreviewRowsHtml and must follow
// the same separation: bare numeral cell, unit as a .unit-line span
// under the product name.
const previewHtml = buildSalesInvoicePreviewRowsHtml(
  [
    { productName: "QA Widget", quantity: 1, unit: "Piece", priceText: "Rs 100", totalText: "Rs 100" },
    { productName: "QA Gadget", quantity: 2.5, unit: "Box", priceText: "Rs 80", totalText: "Rs 200" },
  ],
  ["No line items found", "-", "Rs 0", "Rs 0"],
);
assert.ok(!previewHtml.includes("1Piece"), "preview: quantity and unit must never render glued");
assert.ok(!previewHtml.includes("1 Piece"), "preview: the combined quantity string must not appear");
assert.ok(!previewHtml.includes("2.5 Box"), "preview: subunit quantity must not appear glued either");
assert.ok(previewHtml.includes("<td>1</td>"), "preview: quantity numeral is its own cell");
assert.ok(previewHtml.includes("<td>2.5</td>"), "preview: fractional quantity numeral is its own cell");
assert.ok(
  previewHtml.includes('QA Widget<span class="unit-line">Piece</span>'),
  "preview: unit renders as a small second line under the product name",
);
assert.ok(
  previewHtml.includes('QA Gadget<span class="unit-line">Box</span>'),
  "preview: subunit label renders as a small second line under the product name",
);

const emptyPreviewHtml = buildSalesInvoicePreviewRowsHtml([], ["No line items found", "-", "Rs 0", "Rs 0"]);
assert.ok(emptyPreviewHtml.includes("No line items found"), "preview: empty invoice keeps its fallback row");


// --- Thermal invoice paper (2026-10-29): stacked layout at true width. ---
const thermalTemplate = cloneDefaultTemplate("sales_invoice");
thermalTemplate.invoicePaper = 80;
const thermalHtml = renderToStaticMarkup(<SalesInvoiceDocument doc={doc} template={thermalTemplate} />);
assert.ok(thermalHtml.includes('data-invoice-paper="80mm"'), "thermal invoice marks its paper size");
assert.ok(thermalHtml.includes("width:80mm"), "thermal invoice renders at the true paper width");
assert.ok(thermalHtml.includes("data-thermal-line"), "thermal invoice stacks its lines");
assert.ok(thermalHtml.includes("QA Widget"), "thermal invoice keeps the product name");
assert.doesNotMatch(thermalHtml, />PRODUCT</, "thermal invoice drops the wide table header");
const a4Template = cloneDefaultTemplate("sales_invoice");
const a4Html = renderToStaticMarkup(<SalesInvoiceDocument doc={doc} template={a4Template} />);
assert.ok(a4Html.includes('data-invoice-paper="a4"'), "a template without invoicePaper stays on A4");
assert.ok(a4Html.includes(">PRODUCT<"), "A4 invoice keeps the classic table header");


// --- A3 sheet paper (2026-10-29): same table, wider sheet. ---
const a3InvoiceTemplate = cloneDefaultTemplate("sales_invoice");
a3InvoiceTemplate.invoicePaper = "a3";
const a3Html = renderToStaticMarkup(<SalesInvoiceDocument doc={doc} template={a3InvoiceTemplate} />);
assert.ok(a3Html.includes('data-invoice-paper="a3"'), "A3 invoice marks its paper size");
assert.ok(a3Html.includes(">PRODUCT<"), "A3 invoice keeps the classic table header");
assert.doesNotMatch(a3Html, /data-thermal-line/, "A3 invoice does not stack its lines");

// --- Slice 05: organization footer note + payment terms stop
// rendering. Even a stale doc still carrying the old fields must not
// print them; the template's own footnote is preserved.
const orgDoc = Object.assign({ ...doc }, {
  org_footer_note: "Thank you, please visit again.",
  org_payment_terms: "Due on receipt",
}) as SalesInvoiceDoc;
const orgHtml = renderToStaticMarkup(<SalesInvoiceDocument doc={orgDoc} template={cloneDefaultTemplate("sales_invoice")} />);
assert.ok(orgHtml.includes("generated by Aankh"), "always-on Aankh branding still renders");
assert.ok(!orgHtml.includes("Payment Terms:"), "payment terms label no longer renders");
assert.ok(!orgHtml.includes("Due on receipt"), "stored payment terms no longer render");
assert.ok(!orgHtml.includes("Thank you, please visit again."), "stored footer note no longer renders");
assert.ok(!html.includes("Payment Terms:"), "unset terms render nothing");
assert.ok(!html.includes("Thank you, please visit again."), "unset footer note renders nothing");
const noFootnoteTemplate = cloneDefaultTemplate("sales_invoice");
noFootnoteTemplate.footer.showFootnote = false;
const noFootnoteHtml = renderToStaticMarkup(<SalesInvoiceDocument doc={orgDoc} template={noFootnoteTemplate} />);
assert.ok(!noFootnoteHtml.includes("Goods once sold"), "template footnote off hides the template text");
assert.ok(!noFootnoteHtml.includes("Due on receipt"), "org terms stay gone with the template footnote off");
assert.ok(!noFootnoteHtml.includes("Thank you, please visit again."), "org footer note stays gone with the template footnote off");


// --- Totals footing (2027-01-02): grand_total is the payable already
// (after discount, incl. tax). Subtotal 25,000 + Tax 725 (2.9%) must
// preview Net Total 25,725 — never 26,450 from applying tax twice, and
// the tax row is labelled Tax, not Net Total.
const taxedDoc: SalesInvoiceDoc = {
  ...doc, total_amount: 25725, grand_total: 25725,
  discount_amount: 0, discount_total: 0, tax_rate: 2.9, tax_amount: 725, tax_total: 725,
};
const taxedHtml = renderToStaticMarkup(<SalesInvoiceDocument doc={taxedDoc} template={cloneDefaultTemplate("sales_invoice")} />);
assert.ok(taxedHtml.includes("Subtotal"), "first totals row is the subtotal");
assert.ok(taxedHtml.includes("25,000.00"), "subtotal excludes tax");
assert.ok(taxedHtml.includes("Tax (2.9%)"), "tax row is labelled Tax with its rate");
assert.ok(taxedHtml.includes("+725.00"), "tax amount shows as an addition");
assert.ok(taxedHtml.includes("25,725.00"), "net total is the payable");
assert.ok(!taxedHtml.includes("26,450"), "tax is never applied twice");
// Discount + flat tax: 10,000 - 500 + 300 flat = 9,800; flat tax amount
// stored in tax_rate must not print as a percent.
const flatDoc: SalesInvoiceDoc = {
  ...doc, total_amount: 9800, grand_total: 9800,
  discount_amount: 500, discount_total: 500, tax_rate: 300, tax_amount: 300, tax_total: 300,
};
const flatHtml = renderToStaticMarkup(<SalesInvoiceDocument doc={flatDoc} template={cloneDefaultTemplate("sales_invoice")} />);
assert.ok(flatHtml.includes("10,000.00") && flatHtml.includes("-500.00") && flatHtml.includes("+300.00") && flatHtml.includes("9,800.00"), "discount and flat tax foot to the payable");
assert.ok(!flatHtml.includes("(300%)"), "flat tax is not labelled as a percent");

console.log("test-sales-invoice-render: all assertions passed");
