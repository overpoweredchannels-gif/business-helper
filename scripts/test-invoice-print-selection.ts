import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildLoadSummaryFromInvoiceDocs,
  invoicePrintedAt,
  isInvoicePrinted,
  parseLocalPrintedMarks,
  serializeLocalPrintedMarks,
  summarizeSelection,
  toggleGroupSelection,
  type InvoiceDocForLoad,
} from "../src/lib/sales/invoice-print-selection";
import {
  historicalSalesInvoiceLineTotal,
  isMissingPrintedMarkColumn,
} from "../src/lib/sales/sales-invoice-service";

// Invoice Generator tick-select + already-printed mark + combined load
// summary (1 Jan 2027). Pure helpers + source guards for the wiring that
// cannot run without a database/browser.

const doc = (over: Partial<InvoiceDocForLoad> & { transaction_id: string }): InvoiceDocForLoad => ({
  customer_id: "c1",
  customer_name: "Ali",
  shop_name: "Ali Store",
  salesman_id: "s1",
  salesman_name: "Aslam",
  org_name: "QA Org",
  org_address: "Main Bazaar",
  org_phone: "0300",
  lines: [],
  ...over,
});

const inv1 = doc({
  transaction_id: "t1",
  lines: [
    { product_id: 1, product_name: "Widget", unit_type: "Cotton", subunit_type: "Box", unit_mode: "main", quantity: 2, bonus: 1, selling_price: 100, line_total: 200 },
    { product_id: 2, product_name: "Gadget", unit_type: "Bag", subunit_type: "Pouch", unit_mode: "subunit", quantity: 3, bonus: 0, selling_price: 50, line_total: 150 },
  ],
});
const inv2 = doc({
  transaction_id: "t2",
  lines: [
    { product_id: 1, product_name: "Widget", unit_type: "Cotton", subunit_type: "Box", unit_mode: "subunit", quantity: 5, bonus: 2, selling_price: 10, line_total: 50 },
  ],
});
const inv3 = doc({
  transaction_id: "t3",
  customer_id: "c2",
  customer_name: "Babar",
  shop_name: null,
  salesman_id: "s2",
  salesman_name: "Bilal",
  lines: [
    { product_id: 1, product_name: "Widget", unit_type: "Cotton", subunit_type: "Box", unit_mode: "main", quantity: 1, selling_price: 100, line_total: 100 },
  ],
});

// --- Load summary aggregates exactly the ticked invoices ---
const summary = buildLoadSummaryFromInvoiceDocs([inv1, inv2, inv3]);
assert.equal(summary.groupBy, "customer");
assert.equal(summary.groupBySalesman, true);
assert.equal(summary.salesmen.length, 2, "one section per salesman");
assert.equal(summary.org_name, "QA Org");
const aslam = summary.salesmen.find((s) => s.salesman_id === "s1")!;
assert.equal(aslam.customers.length, 1, "same customer across invoices is one group");
assert.equal(aslam.customers[0]!.customer_name, "Ali Store (Ali)");
const widget = aslam.customers[0]!.lines.find((l) => l.product_name === "Widget")!;
assert.equal(widget.main_qty, 2);
assert.equal(widget.subunit_qty, 5, "main and subunit quantities stay apart");
assert.equal(widget.bonus_main_qty, 1);
assert.equal(widget.bonus_subunit_qty, 2, "bonus follows the line unit mode");
assert.equal(widget.total_value, 250);
assert.equal(widget.bonus_value, 120, "bonus value = bonus qty x selling price (100 + 2x10)");
assert.equal(aslam.total_value, 400);
assert.equal(summary.grand_total, 500);
assert.equal(summary.grand_bonus, 120);
assert.equal(summary.grand_net, 380, "net matches load-form-service: total - bonus");
assert.deepEqual(
  buildLoadSummaryFromInvoiceDocs([]).salesmen,
  [],
  "no ticked invoices, no load sections",
);
const ungrouped = buildLoadSummaryFromInvoiceDocs([inv1, inv3], { groupBySalesman: false });
assert.equal(ungrouped.salesmen.length, 1, "Load Form generator can still collapse salesmen");
assert.equal(ungrouped.groupBySalesman, false);

// --- Already-printed: persisted mark, count, or device-local fallback ---
assert.equal(isInvoicePrinted({ transaction_id: "a", printed_at: "2027-01-01T00:00:00Z" }, {}), true);
assert.equal(isInvoicePrinted({ transaction_id: "a", print_count: 2 }, {}), true);
assert.equal(isInvoicePrinted({ transaction_id: "a", printed_at: null, print_count: 0 }, { a: "2027-01-01" }), true, "local fallback marks before the migration");
assert.equal(isInvoicePrinted({ transaction_id: "a", printed_at: null, print_count: 0 }, {}), false);
assert.equal(
  invoicePrintedAt({ transaction_id: "a", printed_at: "2027-01-02" }, { a: "2027-01-01" }),
  "2027-01-02",
  "persisted mark wins over the local one",
);
assert.deepEqual(parseLocalPrintedMarks(null), {});
assert.deepEqual(parseLocalPrintedMarks("not json"), {});
assert.deepEqual(parseLocalPrintedMarks('{"a":"2027-01-01","b":3}'), { a: "2027-01-01" });
assert.deepEqual(parseLocalPrintedMarks(serializeLocalPrintedMarks({ a: "2027-01-01" })), { a: "2027-01-01" });

// --- Selection summary + group tick ---
const docs = [
  { transaction_id: "t1", grand_total: 350, printed_at: null, print_count: 0 },
  { transaction_id: "t2", grand_total: 50, printed_at: "2027-01-01T00:00:00Z", print_count: 1 },
  { transaction_id: "t3", grand_total: 100, printed_at: null, print_count: 0 },
];
const sel = summarizeSelection(docs, ["t1", "t2", "gone"], {});
assert.equal(sel.selectedCount, 2, "stale ticked ids do not count");
assert.equal(sel.selectedTotal, 400);
assert.equal(sel.selectedPrintedCount, 1);
assert.deepEqual(sel.unprintedIds, ["t1", "t3"]);
assert.deepEqual(sel.printedIds, ["t2"]);
assert.deepEqual(toggleGroupSelection(["t1"], ["t1", "t2"]), ["t1", "t2"], "partial group ticks the rest");
assert.deepEqual(toggleGroupSelection(["t1", "t2", "t3"], ["t1", "t2"]), ["t3"], "full group unticks only itself");

// --- Pre-migration fallback detection ---
assert.equal(isMissingPrintedMarkColumn('column sales_transactions.invoice_printed_at does not exist'), true);
assert.equal(isMissingPrintedMarkColumn("Could not find the 'invoice_print_count' column"), true);
assert.equal(isMissingPrintedMarkColumn("permission denied for table sales_transactions"), false);

// --- Today + no customer must not fail on a legacy zero-quantity line ---
assert.equal(
  historicalSalesInvoiceLineTotal({ quantity: 0, sellingPrice: 100, discount: 0 }),
  0,
  "zero-quantity historical line prints at zero instead of failing Generate",
);
assert.equal(
  historicalSalesInvoiceLineTotal({ quantity: 2, sellingPrice: 100, discount: 25 }),
  175,
  "valid historical line total is unchanged",
);

// --- Wiring guards (no DB/browser in this gate) ---
const root = join(__dirname, "..");
const generator = readFileSync(join(root, "src/components/sales/SalesInvoiceGenerator.tsx"), "utf8");
assert.match(generator, /Print selected \+ load summary/, "combined print button exists");
assert.match(generator, /Already printed/, "printed badge exists");
assert.match(generator, /buildLoadSummaryFromInvoiceDocs\(list/, "combined print builds the load summary from the printed set");
assert.match(generator, /markPrinted\(printDocs, true\)/, "printing marks the printed invoices");
assert.match(generator, /\/api\/sales\/invoices\/printed/, "marks persist through the API");
assert.match(
  generator,
  /useState\(\(\) => toDateInputValue\(new Date\(\)\)\)/,
  "Today default starts with today's local dates, not an all-history blank range",
);
assert.doesNotMatch(generator, /toISOString\(\)\.slice\(0, 10\)/, "range dates use local calendar day, not UTC");
const service = readFileSync(join(root, "src/lib/sales/sales-invoice-service.ts"), "utf8");
assert.match(service, /customer_id, created_by_profile_id, invoice_printed_at/, "query selects customer + printed mark");
assert.match(service, /printed_marks_persisted/, "query reports whether marks persist");
const migration = readFileSync(join(root, "src/lib/migrations/20270101_invoice_printed_mark.sql"), "utf8");
assert.match(migration, /add column if not exists invoice_printed_at/, "migration is additive/idempotent");
assert.doesNotMatch(migration, /drop|delete|update\s+public/i, "migration destroys nothing");
const route = readFileSync(join(root, "src/app/api/sales/invoices/printed/route.ts"), "utf8");
assert.match(route, /requireSaleRead\(request, "invoices"\)/, "mark route uses the generator's read gate");
assert.match(route, /persisted: false/, "mark route falls back before the migration instead of erroring");

console.log("test-invoice-print-selection: PASS");
