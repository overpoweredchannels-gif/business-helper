import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { GET, OPTIONS, PATCH, POST } from "../src/app/api/identity/organization/payment-accounts/route";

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
  const realFetch = globalThis.fetch;
  let actor = "owner";
  try {
    Object.assign(process.env, fixture);
    globalThis.fetch = async (input, init) => {
      const call = new Request(input, init);
      const url = new URL(call.url);
      assert.equal(url.origin, fixture.NEXT_PUBLIC_SUPABASE_URL);
      assert.equal(call.method, "GET");
      if (url.pathname === "/auth/v1/user") return Response.json({ id: actor });
      if (url.pathname === "/rest/v1/profiles") return Response.json({ id: actor, organization_id: "fixture-org", role: actor, is_active: true });
      if (url.pathname === "/rest/v1/staff_permissions" || url.pathname === "/rest/v1/roles") return Response.json([]);
      assert.equal(url.pathname, "/rest/v1/payment_accounts");
      assert.equal(url.searchParams.get("organization_id"), "eq.fixture-org");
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
  } finally {
    globalThis.fetch = realFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

verifyMergedTransport().then(() => {
  console.log("payment-accounts: assertions passed, including 9 desktop/auth route cases");
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
