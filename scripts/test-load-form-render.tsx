import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { cloneDefaultTemplate } from "../src/lib/print/default-templates";
import {
  COLUMN_PALETTE,
  getInvoicePaper,
  getInvoiceSheetWidthMm,
  normalizeInvoicePaper,
} from "../src/lib/print/print-template-types";
import { LoadFormDocument } from "../src/lib/sales/load-form-render";
import type { LoadFormSummary } from "../src/lib/sales/load-form-service";

// Paper model + thermal load-form layout (2026-10-29): A3/A4 sheets and
// thermal rolls are all selectable papers for invoice and load-form
// templates; thermal load forms stack their lines like thermal invoices
// instead of squeezing the table, and old templates stay on A4.

assert.equal(normalizeInvoicePaper("a3"), "a3");
assert.equal(normalizeInvoicePaper("a4"), "a4");
assert.equal(normalizeInvoicePaper(80), 80);
assert.equal(normalizeInvoicePaper(undefined), "a4");
assert.equal(normalizeInvoicePaper("letter"), "a4");

const a3Template = cloneDefaultTemplate("load_form");
a3Template.invoicePaper = "a3";
assert.equal(getInvoicePaper(a3Template), "a3");
assert.equal(getInvoiceSheetWidthMm(a3Template), 297);
const a4Template = cloneDefaultTemplate("load_form");
assert.equal(getInvoicePaper(a4Template), "a4");
assert.equal(getInvoiceSheetWidthMm(a4Template), 210);

const summary: LoadFormSummary = {
  org_name: "QA Org",
  org_address: "Main Bazaar",
  org_phone: "0300-1234567",
  groupBy: "brand",
  groupBySalesman: true,
  salesmen: [
    {
      salesman_id: "s1",
      salesman_name: "Mohammad Aslam",
      customers: [],
      brands: [
        {
          brand_id: "b1",
          brand_name: "QA Brand",
          lines: [
            {
              product_id: "p1",
              product_name: "QA Widget",
              units_per_pack: null,
              unit_type: "Cotton",
              subunit_type: "Boxes",
              main_qty: 2,
              subunit_qty: 3,
              bonus_main_qty: 0,
              bonus_subunit_qty: 1,
              total_value: 300,
              bonus_value: 50,
            },
          ],
          total_value: 300,
          bonus_value: 50,
        },
      ],
      total_value: 300,
      bonus_value: 50,
    },
  ],
  grand_total: 300,
  grand_bonus: 50,
  grand_net: 350,
};

const thermalTemplate = cloneDefaultTemplate("load_form");
thermalTemplate.invoicePaper = 80;
const thermalHtml = renderToStaticMarkup(
  <LoadFormDocument summary={summary} template={thermalTemplate} />,
);
assert.ok(thermalHtml.includes('data-invoice-paper="80mm"'), "thermal load form marks its paper size");
assert.ok(thermalHtml.includes("width:80mm"), "thermal load form renders at the true paper width");
assert.ok(thermalHtml.includes("data-thermal-line"), "thermal load form stacks its lines");
assert.ok(thermalHtml.includes("QA Widget"), "thermal load form keeps the product name");
assert.doesNotMatch(thermalHtml, />PRODUCT NAME</, "thermal load form drops the wide table header");

const sheetHtml = renderToStaticMarkup(
  <LoadFormDocument summary={summary} template={a4Template} />,
);
assert.ok(sheetHtml.includes('data-invoice-paper="a4"'), "a template without invoicePaper stays on A4");
assert.ok(sheetHtml.includes(">PRODUCT NAME<"), "A4 load form keeps the classic table header");

// Field palette (2026-10-29): every key the palette offers must be a key the
// renderer understands, and the new load-form split columns must render the
// main and subunit quantities as separate cells, not the combined label.
assert.deepEqual(
  COLUMN_PALETTE.load_form.map((c) => c.key),
  ["quantity", "bonus", "main_qty", "subunit_qty"],
);
assert.deepEqual(
  COLUMN_PALETTE.retail_receipt.map((c) => c.key),
  ["quantity", "price", "discount", "bonus", "total"],
);
assert.ok(!COLUMN_PALETTE.sales_invoice.some((c) => c.key === "bonus"), "invoices have no bonus line data, so no bonus key");

const splitTemplate = cloneDefaultTemplate("load_form");
splitTemplate.columns.labels = [
  { key: "product", label: "Product Name", widthPct: 40 },
  { key: "main_qty", label: "Main Qty", widthPct: 30 },
  { key: "subunit_qty", label: "Subunit Qty", widthPct: 30 },
];
const splitHtml = renderToStaticMarkup(
  <LoadFormDocument summary={summary} template={splitTemplate} />,
);
assert.ok(splitHtml.includes("2 Cotton"), "split columns render the main quantity");
assert.ok(splitHtml.includes("3 Boxes"), "split columns render the subunit quantity");
assert.ok(!splitHtml.includes("2 Cotton + 3 Boxes"), "split columns never render the combined quantity label");

// --- Slice 05: organization footer note + payment terms stop
// rendering. Even a stale summary still carrying the old fields must
// not print them; the template's own footnote is preserved.
const orgSummary = Object.assign({ ...summary }, {
  org_footer_note: "Thank you, please visit again.",
  org_payment_terms: "Due on receipt",
}) as LoadFormSummary;
const orgHtml = renderToStaticMarkup(
  <LoadFormDocument summary={orgSummary} template={cloneDefaultTemplate("load_form")} />,
);
assert.ok(orgHtml.includes("generated by Aankh"), "always-on Aankh branding still renders");
assert.ok(!orgHtml.includes("Payment Terms:"), "payment terms label no longer renders");
assert.ok(!orgHtml.includes("Due on receipt"), "stored payment terms no longer render");
assert.ok(!orgHtml.includes("Thank you, please visit again."), "stored footer note no longer renders");
assert.ok(!sheetHtml.includes("Payment Terms:"), "unset terms render nothing");
assert.ok(!sheetHtml.includes("Thank you, please visit again."), "unset footer note renders nothing");
const noFootnoteLoadTemplate = cloneDefaultTemplate("load_form");
noFootnoteLoadTemplate.footer.showFootnote = false;
const noFootnoteLoadHtml = renderToStaticMarkup(
  <LoadFormDocument summary={orgSummary} template={noFootnoteLoadTemplate} />,
);
assert.ok(noFootnoteLoadHtml.includes("generated by Aankh"), "Aankh branding stays even with the template footnote off");
assert.ok(!noFootnoteLoadHtml.includes("Due on receipt"), "org terms stay gone with the template footnote off");
assert.ok(!noFootnoteLoadHtml.includes("Thank you, please visit again."), "org footer note stays gone with the template footnote off");

// Vehicle/driver/signature + invoice numbers (2027-01-01): typed values
// print in the header, signature lines always print, blank vehicle/driver
// print hand-fill lines, and customer groups list their invoice numbers.
const vehicleHtml = renderToStaticMarkup(
  <LoadFormDocument summary={summary} template={a4Template} vehicleNumber="LEA-1234" driverName="Rashid Ahmed" />,
);
assert.ok(vehicleHtml.includes("Vehicle No"), "load form prints a vehicle field");
assert.ok(vehicleHtml.includes("LEA-1234"), "typed vehicle number prints");
assert.ok(vehicleHtml.includes("Rashid Ahmed"), "typed driver prints");
assert.ok(vehicleHtml.includes("Driver Signature"), "driver signature line prints");
assert.ok(vehicleHtml.includes("Loaded By (Signature)"), "loaded-by signature line prints");
assert.ok(vehicleHtml.includes("Received By (Signature)"), "received-by signature line prints");
const blankHtml = renderToStaticMarkup(<LoadFormDocument summary={summary} template={a4Template} />);
assert.ok(blankHtml.includes("________________"), "blank vehicle/driver print hand-fill lines");
assert.ok(blankHtml.includes("Driver Signature"), "signature lines print even when blank");

const customerSummary: LoadFormSummary = {
  ...summary,
  groupBy: "customer",
  groupBySalesman: false,
  salesmen: [{
    salesman_id: "all", salesman_name: "", brands: [], total_value: 300, bonus_value: 50,
    customers: [{
      customer_id: "c1", customer_name: "QA Shop", invoice_numbers: ["S-100001", "S-100002"],
      lines: summary.salesmen[0].brands[0].lines, total_value: 300, bonus_value: 50,
    }],
  }],
};
const customerHtml = renderToStaticMarkup(<LoadFormDocument summary={customerSummary} template={a4Template} />);
assert.ok(customerHtml.includes("Invoices: S-100001, S-100002"), "customer group prints its invoice numbers");

console.log("test-load-form-render: all assertions passed");
