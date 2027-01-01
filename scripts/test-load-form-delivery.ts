import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canGenerateLoadForm,
  dedupeById,
  deliveryStatusMatches,
  isMissingDeliveryColumnError,
  localDateKey,
  normalizeDeliveryStatus,
  parseDeliveryStatusFilter,
} from "../src/lib/sales/delivery-status";

// Delivery flag: pre-migration NULL and unknown values read undelivered.
assert.equal(normalizeDeliveryStatus(null), "undelivered");
assert.equal(normalizeDeliveryStatus(undefined), "undelivered");
assert.equal(normalizeDeliveryStatus("loaded"), "loaded");
assert.equal(normalizeDeliveryStatus("delivered"), "delivered");
assert.equal(normalizeDeliveryStatus("bogus"), "undelivered");
assert.equal(parseDeliveryStatusFilter(null), "undelivered");
assert.equal(parseDeliveryStatusFilter("all"), "all");
assert.equal(parseDeliveryStatusFilter("nope"), "undelivered");
assert.ok(deliveryStatusMatches(null, "undelivered"));
assert.ok(!deliveryStatusMatches(null, "loaded"));
assert.ok(deliveryStatusMatches("delivered", "all"));
assert.ok(!deliveryStatusMatches("loaded", "delivered"));

// Pre-migration fallback detection.
assert.ok(isMissingDeliveryColumnError({ code: "42703", message: "column sales_transactions.delivery_status does not exist" }));
assert.ok(isMissingDeliveryColumnError({ code: "PGRST204", message: "Could not find the 'delivery_status' column" }));
assert.ok(!isMissingDeliveryColumnError({ code: "42501", message: "permission denied" }));
assert.ok(!isMissingDeliveryColumnError(null));

// Duplicate customer/salesman/brand option rows collapse by id.
assert.deepEqual(
  dedupeById([{ id: "a", label: "Shop" }, { id: "a", label: "Shop" }, { id: "b", label: "Other" }, { id: "", label: "Blank" }]),
  [{ id: "a", label: "Shop" }, { id: "b", label: "Other" }],
);

// Local date key never shifts to the UTC yesterday.
assert.equal(localDateKey(new Date(2027, 0, 1, 0, 30)), "2027-01-01");
assert.equal(localDateKey(new Date(2026, 11, 31, 23, 59)), "2026-12-31");

// Generate disabled with nothing selected / blank or reversed dates.
const base = { customers: 0, salesmen: 0, brands: 0, tickedInvoices: 0, dateFrom: "2027-01-01", dateTo: "2027-01-01" };
assert.equal(canGenerateLoadForm(base), false);
assert.equal(canGenerateLoadForm({ ...base, customers: 1 }), true);
assert.equal(canGenerateLoadForm({ ...base, tickedInvoices: 2 }), true);
assert.equal(canGenerateLoadForm({ ...base, customers: 1, dateFrom: "" }), false);
assert.equal(canGenerateLoadForm({ ...base, customers: 1, dateFrom: "2027-01-02" }), false);

// Migration is additive/idempotent and covers every persisted field.
const migration = readFileSync("src/lib/migrations/20270101_load_form_delivery_status.sql", "utf8");
for (const column of [
  "delivery_status", "loaded_at", "loaded_by_profile_id",
  "delivered_at", "delivered_by_profile_id", "load_vehicle_number", "load_driver_name",
]) {
  assert.ok(migration.includes(`add column if not exists ${column}`), `migration adds ${column} additively`);
}
assert.doesNotMatch(migration, /drop\s+(table|column)|delete\s+from|truncate/i, "migration is never destructive");

// Wiring: invoice docs carry customer_id (duplicate/merged customer fix),
// the mark-loaded route is scope-checked, and the generator gates Generate.
const invoiceService = readFileSync("src/lib/sales/sales-invoice-service.ts", "utf8");
assert.ok(invoiceService.includes("customer_id, created_by_profile_id"), "invoice select includes customer_id");
assert.ok(invoiceService.includes("SALES_TRANSACTION_SELECT_FLOOR"), "invoice read has a pre-migration floor select");
const markRoute = readFileSync("src/app/api/sales/load-form/mark-loaded/route.ts", "utf8");
assert.ok(markRoute.includes('requireSaleRead(request, "loadform")'), "mark-loaded requires load-form access");
assert.ok(markRoute.includes("setupNeeded"), "mark-loaded reports setup-needed pre-migration");
const generator = readFileSync("src/components/sales/LoadFormGenerator.tsx", "utf8");
assert.ok(generator.includes("disabled={loading || !generateReady}"), "Generate is disabled when nothing is selected");
assert.ok(generator.includes("requestMarkLoaded"), "generator offers mark-loaded after confirmation");
assert.ok(generator.includes("vehicleNumber={vehicleNumber}"), "vehicle number reaches the print document");

console.log("test-load-form-delivery: all assertions passed");
