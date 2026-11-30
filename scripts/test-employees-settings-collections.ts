import "./validation-environment";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { GET as getCollections, POST as recordCollection } from "../src/app/api/employee-collections/route";

// Employee Settings hub, slice 3 (1 Dec 2026): employee cash collections.
// Only cash sales made BY an employee need collection. The owner opens the
// employee profile, picks a date, sees that day's cash sales, and records
// the cash received per sale. A short payment asks whether the remainder
// goes to the customer's credit balance or stays pending. Cleared sales
// turn green in the owner's main sales history; pending ones stay red.
// Storage is a NEW employee_cash_collections table (migration file
// shipped, additive): reusing public.collections would corrupt the credit
// engine — its approve RPC creates a customer_payment, allocates it
// against credit invoices and decreases outstanding_balance — or
// double-count the cash in the manager collections totals.

const read = (path: string) => readFileSync(path, "utf8");
const count = (source: string, needle: string) => source.split(needle).length - 1;

const migration = read("src/lib/migrations/employees_phase_cash_collections.sql");
const route = read("src/app/api/employee-collections/route.ts");
const cashView = read("src/components/employees/EmployeeCashCollections.tsx");
const overview = read("src/components/employees/CollectionsOverview.tsx");
const hub = read("src/components/employees/EmployeeSettingsHub.tsx");
const profile = read("src/components/employees/EmployeeProfileView.tsx");
const page = read("src/app/page.tsx");
const messages = read("src/lib/regional/messages.ts");
const manifest = JSON.parse(read("DESKTOP_ROUTE_CLASSIFICATION.json")) as {
  counts: Record<string, number>;
  ratchet: { pending_direct_cloud_fetches: number };
  routes: Record<string, Record<string, unknown>>;
};

// 1. Migration: new table, not a reuse of collections.
assert.match(migration, /create table if not exists public\.employee_cash_collections/, "1. Migration creates employee_cash_collections");
assert.match(migration, /sales_transaction_id uuid not null references public\.sales_transactions\(id\)/, "2. Migration links each receipt to its sale");
assert.match(migration, /remainder_action in \('credit', 'pending'\)/, "3. Migration constrains the remainder choice");
assert.match(migration, /enable row level security/, "4. Migration enables RLS");
assert.match(migration, /current_org_id\(\)/, "5. Migration policies are org-scoped");
assert.doesNotMatch(migration, /references public\.collections/, "6. Migration has no foreign key into the collections table (its name appears only in the header comment explaining why it is NOT reused)");

// 2. Route: owner-only, JSON-500 hardened, never the collections RPC.
assert.match(route, /requireOwner\(request\)/, "7. Collections route requires the owner");
assert.equal(count(route, "requireOwner(request)"), 2, "8. Both GET and POST require the owner");
assert.equal(count(route, "catch (err) {\n    return NextResponse.json(\n      { ok: false, error:"), 4, "9. GET + POST both answer a JSON 500 on service failure (connect + body, each)");
assert.doesNotMatch(route, /process_collection_decision/, "10. Route never calls the collections approve RPC");
assert.doesNotMatch(route, /from\("collections"\)/, "11. Route never writes the collections table");
assert.match(route, /from\("employee_cash_collections"\)/, "12. Route reads/writes employee_cash_collections");
assert.match(route, /remainderAction === "credit"/, "13. Route handles the remainder-to-credit choice");
assert.match(route, /outstanding_balance/, "14. Remainder-to-credit bumps the customer balance");
assert.match(route, /action: "employee_cash_collected"/, "15. Route logs an audit event per receipt");
assert.match(route, /mode === "day"/, "16. Route serves the per-day view");
assert.match(route, /mode === "pending"/, "17. Route serves the pending views");
assert.match(route, /mode === "states"/, "18. Route serves the sales-history states map");

// 3. Components: cloudFetch + readJsonBody, never a raw fetch.
for (const [name, view] of [["EmployeeCashCollections", cashView], ["CollectionsOverview", overview]] as const) {
  assert.match(view, /cloudFetch\(/, `19. ${name} fetches through cloudFetch`);
  assert.match(view, /readJsonBody\(res\)/, `20. ${name} parses with readJsonBody`);
  assert.doesNotMatch(view, /authorizedFetch/, `21. ${name} has no authorizedFetch left`);
  assert.doesNotMatch(view, /\.json\(\)/, `22. ${name} has no raw .json() call left`);
}
assert.match(cashView, /mode=day&employeeId=/, "23. Cash view loads the selected day");
assert.match(cashView, /mode=pending&employeeId=/, "24. Cash view loads pending from earlier days");
assert.match(cashView, /shortTitle/, "25. Cash view asks about the short-payment remainder");
assert.match(cashView, /toCredit/, "26. Cash view offers move-to-credit");
assert.match(cashView, /keepPending/, "27. Cash view offers keep-pending");
assert.match(cashView, /pendingMark/, "28. Cash view marks pending sales red");
assert.match(cashView, /collectedMark/, "29. Cash view marks settled sales green");
assert.match(overview, /mode=pending/, "30. Overview loads org-wide pending collections");
assert.match(overview, /onOpenProfile\(employeeId\)/, "31. Overview opens the employee profile");

// 4. Hub + profile wiring.
assert.match(hub, /<CollectionsOverview onOpenProfile=\{openProfile\} \/>/, "32. Hub Collections tab renders the overview");
assert.doesNotMatch(hub, /employees\.hub\.collectionsSoon/, "33. Collections tab is no longer a placeholder");
assert.match(hub, /onCollectionsChanged\?: \(\) => void/, "34. Hub takes an onCollectionsChanged prop");
assert.match(profile, /<EmployeeCashCollections employeeId=\{employeeId\}/, "35. Profile embeds the cash collections section");
assert.match(profile, /onCollectionsChanged\?: \(\) => void/, "36. Profile takes an onCollectionsChanged prop");

// 5. Main sales history: red/green marks + refresh after collecting.
assert.match(page, /employeeCollectionStates/, "37. page.tsx holds the collection states map");
assert.match(page, /refreshEmployeeCollectionStates/, "38. page.tsx refreshes collection states");
assert.match(page, /onCollectionsChanged=\{refreshEmployeeCollectionStates\}/, "39. page.tsx passes the refresh into the hub");
assert.match(page, /collectionState\.status === "pending" \? "bg-destructive-bg text-destructive"/, "40. Sales history marks pending collections red");
assert.match(page, /"bg-success-light text-success"/, "41. Sales history marks settled collections green");
assert.match(page, /employees\.collections\.pendingMark/, "42. Sales history uses the pending mark label");

// 6. Manifest: new USER-JWT route, counts 48/62, ratchet unchanged.
assert.deepEqual(manifest.counts, { CLOUD: 48, LOCAL: 16, "USER-JWT": 62 }, "43. Manifest counts moved to 48/62");
assert.equal(manifest.ratchet.pending_direct_cloud_fetches, 7, "44. Ratchet stays at 7");
assert.equal(manifest.routes["/api/employee-collections"].classification, "USER-JWT", "45. New route is USER-JWT");
assert.match(String(manifest.routes["/api/employee-collections"].notes), /Slice 3/, "46. New route note records slice 3");

// 7. i18n: every new key exists in all four locales.
for (const key of [
  "pendingMark", "collectedMark", "dayTitle", "noCashSales", "pendingEarlier",
  "collectCash", "amountReceived", "recordCollection", "shortTitle", "toCredit",
  "keepPending", "overviewTitle", "overviewEmpty", "openProfile", "loadFailed",
  "recorded", "invalidAmount", "collectedLabel", "remainingLabel", "creditedLabel",
  "totalPending", "salesCount",
]) {
  assert.equal(count(messages, `employees.collections.${key}`), 4, `47. i18n key employees.collections.${key} exists in all 4 locales`);
}

// 8. Live checks: with the service key missing every touched route answers
//     a non-empty JSON 500 for the owner, and a JSON 403 for a salesman
//     (same fixture shape as test-employees-settings-approvals).
const OWNER_TOKEN = "fixture-owner-token";
const SALESMAN_TOKEN = "fixture-salesman-token";

function installFixtureFetch() {
  const originalFetch = globalThis.fetch;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    assert.equal(url.origin, process.env.NEXT_PUBLIC_SUPABASE_URL);
    const token = (request.headers.get("authorization") ?? "").replace("Bearer ", "");
    const profiles: Record<string, Record<string, unknown>> = {
      [OWNER_TOKEN]: { id: "fixture-owner", organization_id: "fixture-org", role: "owner", is_active: true },
      [SALESMAN_TOKEN]: { id: "fixture-salesman", organization_id: "fixture-org", role: "salesman", is_active: true },
    };
    if (url.pathname === "/auth/v1/user") {
      const id = token === SALESMAN_TOKEN ? "fixture-salesman" : "fixture-owner";
      return Response.json({ id, email: `${id}@example.test` });
    }
    if (url.pathname === "/rest/v1/profiles") {
      return Response.json(profiles[token]);
    }
    throw new Error(`Unexpected fixture request to ${url.pathname}`);
  };
  return originalFetch;
}

function authed(url: string, token: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  return new NextRequest(url, {
    method: init.method,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    body: init.body,
  });
}

async function assertJson500(response: Response, label: string) {
  assert.equal(response.status, 500, `${label}: returns 500 with the service key missing`);
  assert.match(response.headers.get("content-type") ?? "", /^application\/json\b/i, `${label}: 500 is JSON, not an empty body`);
  const body = await response.json();
  assert.ok(typeof body?.error === "string" && body.error.trim(), `${label}: 500 carries a non-empty error message`);
}

async function assertOwner403(response: Response, label: string) {
  assert.equal(response.status, 403, `${label}: salesman gets 403`);
  const body = await response.json();
  assert.match(String(body?.error ?? ""), /Owner access required/, `${label}: 403 names the owner-only rule`);
}

async function liveChecks() {
  const originalFetch = installFixtureFetch();
  try {
    await assertJson500(
      await getCollections(authed("https://app.example.test/api/employee-collections?mode=day&employeeId=fixture-employee&date=2026-11-30", OWNER_TOKEN)),
      "48. Collections day GET (owner)",
    );
    await assertJson500(
      await getCollections(authed("https://app.example.test/api/employee-collections?mode=states", OWNER_TOKEN)),
      "49. Collections states GET (owner)",
    );
    await assertJson500(
      await recordCollection(
        authed("https://app.example.test/api/employee-collections", OWNER_TOKEN, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ salesTransactionId: "fixture-sale", amountCollected: 10 }),
        }),
      ),
      "50. Collections record POST (owner)",
    );
    await assertOwner403(
      await getCollections(authed("https://app.example.test/api/employee-collections?mode=states", SALESMAN_TOKEN)),
      "51. Collections states GET (salesman)",
    );
    await assertOwner403(
      await recordCollection(
        authed("https://app.example.test/api/employee-collections", SALESMAN_TOKEN, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ salesTransactionId: "fixture-sale", amountCollected: 10 }),
        }),
      ),
      "52. Collections record POST (salesman)",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function main() {
  await liveChecks();
  console.log("Employee Settings hub slice 3 checks passed");
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
