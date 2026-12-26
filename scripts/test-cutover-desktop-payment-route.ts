import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { GET, OPTIONS, PATCH, POST } from "../src/app/api/identity/organization/payment-accounts/route";
import { GET as getSalesOptions } from "../src/app/api/identity/staff/sales-options/route";
import { employeePostingInput } from "../src/lib/identity/employee-posting-input";

async function verifyMergedTransport() {
  const accountPath = "/api/identity/organization/payment-accounts";
  const manifest = readFileSync("DESKTOP_ROUTE_CLASSIFICATION.json", "utf8");
  assert.equal(manifest.split(`"${accountPath}":`).length - 1, 1, "One desktop classification survives the rebase");
  assert.equal(JSON.parse(manifest).routes[accountPath].migrated, true);
  const loopback = "http://127.0.0.1:49152";
  const request = (origin: string, method: string, token?: string) => new NextRequest(`https://app.example.test${accountPath}`, {
    method,
    headers: { Origin: origin, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const preflight = OPTIONS(request(loopback, "OPTIONS"));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-methods"), "GET, POST, PATCH, OPTIONS");
  assert.equal(preflight.headers.get("access-control-allow-origin"), loopback);
  assert.equal(OPTIONS(request("https://unrelated.example", "OPTIONS")).headers.get("access-control-allow-origin"), null);
  for (const [method, handler] of [["GET", GET], ["POST", POST], ["PATCH", PATCH]] as const) {
    const response = await handler(request(loopback, method));
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("access-control-allow-origin"), loopback);
  }

  const fixture = {
    NEXT_PUBLIC_SUPABASE_URL: "https://payment-accounts-fixture.example",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-anon",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-server",
  };
  const previous = Object.fromEntries(Object.keys(fixture).map(key => [key, process.env[key]]));
  const previousCutover = process.env.EMPLOYEE_ACTION_CUTOVER;
  const realFetch = globalThis.fetch;
  let actor = "owner";
  let picker = false;
  try {
    Object.assign(process.env, fixture);
    globalThis.fetch = async (input, init) => {
      const call = new Request(input, init);
      const url = new URL(call.url);
      assert.equal(url.origin, fixture.NEXT_PUBLIC_SUPABASE_URL);
      assert.equal(call.method, picker && url.pathname === "/rest/v1/rpc/current_employee_action_grant" ? "POST" : "GET");
      if (url.pathname === "/auth/v1/user") return Response.json({ id: actor });
      if (url.pathname === "/rest/v1/profiles") return Response.json({ id: actor, organization_id: "fixture-org", role: actor, is_active: true });
      if (url.pathname === "/rest/v1/staff_permissions" || url.pathname === "/rest/v1/roles") return Response.json([]);
      if (picker && url.pathname === "/rest/v1/rpc/current_employee_action_grant") {
        return Response.json({ employee: { id: "employee", status: "active", is_active: true },
          grant: { settings: { customer_scope: "assigned", auto_approve: false } } });
      }
      if (picker && url.pathname === "/rest/v1/employees") {
        return Response.json({ id: "employee", status: "active", is_active: true, customer_assignment_mode: "selected" });
      }
      if (picker && url.pathname === "/rest/v1/customers") return Response.json([]);
      assert.equal(url.pathname, "/rest/v1/payment_accounts");
      assert.equal(url.searchParams.get("organization_id"), "eq.fixture-org");
      if (picker) {
        assert.equal(url.searchParams.get("select"), "id,account_type,display_name,currency,account_number,iban,wallet_number");
        assert.equal(url.searchParams.get("is_enabled"), "eq.true");
        assert.equal(url.searchParams.get("archived_at"), "is.null");
        return Response.json([{ id: "1", account_type: "bank", display_name: "Bank 0012345678", currency: "PKR",
          account_number: "0012345678", opening_balance: 999, balance: 1000 }]);
      }
      assert.equal(url.searchParams.get("select")?.includes("include_in_payment_messages"), actor === "owner");
      assert.equal(url.searchParams.get("is_enabled"), actor === "owner" ? null : "eq.true");
      assert.equal(url.searchParams.get("archived_at"), actor === "owner" ? null : "is.null");
      return Response.json([{ id: "1", account_type: "bank", display_name: "Bank", currency: "PKR",
        account_number: "0012345678", opening_balance: 999, include_in_payment_messages: false }]);
    };
    for (const role of ["owner", "employee"]) {
      actor = role;
      const response = await GET(request(loopback, "GET", "fixture-user"));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("access-control-allow-origin"), loopback);
      const body = await response.json();
      assert.equal(body.canManage, role === "owner");
      if (role === "owner") {
        assert.equal(body.accounts[0].accountNumber, "0012345678");
      } else {
        assert.equal(body.accounts[0].maskedIdentifier, "••••5678");
        assert.equal(body.accounts[0].accountNumber, undefined);
        assert.equal(body.accounts[0].openingBalance, undefined);
      }
    }
    for (const [method, handler] of [["POST", POST], ["PATCH", PATCH]] as const) {
      const response = await handler(request(loopback, method, "fixture-user"));
      assert.equal(response.status, 403);
      assert.equal(response.headers.get("access-control-allow-origin"), loopback);
    }
    picker = true;
    process.env.EMPLOYEE_ACTION_CUTOVER = "1";
    for (const role of ["owner", "employee"]) {
      actor = role;
      const response = await getSalesOptions(new NextRequest("https://app.example.test/api/identity/staff/sales-options?view=account-picker", {
        headers: { Authorization: "Bearer fixture-user", Origin: loopback },
      }));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.deepEqual(await response.json(), { canManage: false, accounts: [{
        id: "1", accountType: "bank", displayName: "Bank ••••5678", currency: "PKR", maskedIdentifier: "••••5678",
      }] });
    }
  } finally {
    if (previousCutover === undefined) delete process.env.EMPLOYEE_ACTION_CUTOVER;
    else process.env.EMPLOYEE_ACTION_CUTOVER = previousCutover;
    globalThis.fetch = realFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const selected = { paymentAccountId: "selected", accountCurrency: "PKR" };
for (const extra of [{ splitPayments: [] }, { payments: [selected, selected] }, { payment_account_ids: ["a", "b"] },
  { accountAmount: [1, 2] }, { items: [{ productId: "one", paymentAccountId: "second" }] }]) {
  assert.throws(() => employeePostingInput({ ...selected, ...extra }), /Split or multiple payments/);
}
assert.throws(() => employeePostingInput({ ...selected, payment_account_id: "different" }), /Conflicting payment account/);

verifyMergedTransport().then(() => {
  console.log("Payment Accounts transport and auth, masked salesman picker (2 actors), and single-account input checks passed.");
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
