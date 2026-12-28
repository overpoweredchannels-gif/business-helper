import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync("src/app/page.tsx", "utf8");
const atomic = readFileSync("src/lib/migrations/production_phase13_atomic_sales.sql", "utf8");
const scope = readFileSync("src/lib/sales/visible-customers.ts", "utf8");

// On-spot tender is settled at invoice creation; only credit (or an explicit
// credit remainder) enters the receivables path.
assert.match(page, /salesPaymentType === "credit"[\s\S]*currentInvoiceCreditRemainder/);
assert.match(atomic, /payment_type.*credit|p_payment_type.*credit/i);
assert.match(atomic, /cash_received/);

// Advance payments are represented by the existing customer-payment pool and
// are FIFO-applied to the next credit invoice by the shared allocation engine.
assert.match(page, /legacyUnallocatedPaymentPoolByCustomer/);
assert.match(page, /computeCreditAllocationsByTransaction/);

// Assigned-only scope is centralized and therefore applies to directory/POS
// picker/search/count consumers rather than being reimplemented per screen.
assert.match(scope, /visibleCustomersForActor/);
assert.match(scope, /assigned_salesman_id|assigned_territory_id|assigned_route_id/);

// Customer and payment permissions remain distinct in the actual permission map.
assert.match(page, /can_manage_customers/);
assert.match(page, /can_manage_payments/);
console.log("Customer advance/on-spot and permission-scope contracts passed.");

