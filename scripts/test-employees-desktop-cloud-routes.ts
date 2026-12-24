import "./validation-environment";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { GET as getCustomers, POST as postCustomer, OPTIONS as customersPreflight } from "../src/app/api/customers/route";
import { OPTIONS as employeesPreflight } from "../src/app/api/identity/employees/route";
import { OPTIONS as employeePreflight } from "../src/app/api/identity/employees/[id]/route";
import { OPTIONS as assignmentPreflight } from "../src/app/api/identity/employees/[id]/assignment/route";
import { GET as getSummaries } from "../src/app/api/identity/employees/summaries/route";
import { GET as getAssignmentOptions } from "../src/app/api/customers/assignment-options/route";
import { GET as getCollections, POST as postCollection, OPTIONS as collectionsPreflight } from "../src/app/api/collections/route";

const read = (path: string) => readFileSync(path, "utf8");
const request = (origin: string, method = "OPTIONS") => new NextRequest("https://app.example.test/api/customers", {
  method, headers: { Origin: origin },
});

async function checkMissingServiceKey() {
  const originalFetch = globalThis.fetch;
  const token = "fixture-owner-token";
  // This test script runs in its own process, so keep the key absent until exit.
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  // Authenticate a fixture owner without a live Supabase request. The handlers
  // still construct their real service clients with the service key absent.
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    assert.equal(url.origin, process.env.NEXT_PUBLIC_SUPABASE_URL);
    assert.equal(request.method, "GET");
    assert.equal(request.headers.get("authorization"), `Bearer ${token}`);
    if (url.pathname === "/auth/v1/user") {
      return Response.json({ id: "fixture-owner", email: "owner@example.test" });
    }
    if (url.pathname === "/rest/v1/profiles") {
      return Response.json({ id: "fixture-owner", organization_id: "fixture-org", role: "owner", is_active: true });
    }
    throw new Error(`Unexpected fixture request to ${url.pathname}`);
  };

  try {
    const routes = [
      ["/api/identity/employees/summaries", getSummaries],
      ["/api/customers/assignment-options", getAssignmentOptions],
      ["/api/customers", getCustomers],
      ["/api/collections", getCollections],
    ] as const;
    const results = await Promise.allSettled(routes.map(async ([path, handler]) => {
      const response = await handler(new NextRequest(`https://app.example.test${path}`, {
        headers: { Authorization: `Bearer ${token}`, Origin: "http://localhost:49543" },
      }));
      assert.equal(response.status, 500, path);
      assert.match(response.headers.get("content-type") ?? "", /^application\/json\b/i, path);
      const body = await response.json();
      assert.ok(typeof body?.error === "string" && body.error.trim(), `${path} returned an error message`);
    }));
    const failures = results.flatMap((result, index) => result.status === "rejected"
      ? [`${routes[index][0]}: ${String(result.reason)}`]
      : []);
    assert.deepEqual(failures, [], "T1: every GET returns a non-empty JSON 500 with the service key missing");
    console.log("T1: every GET handler returned a non-empty JSON 500 with the service key missing");
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function main() {
  await checkMissingServiceKey();
  for (const [preflight, methods] of [
    [customersPreflight, "GET, POST, OPTIONS"],
    [employeesPreflight, "GET, POST, OPTIONS"],
    [employeePreflight, "GET, PATCH, DELETE, OPTIONS"],
    [assignmentPreflight, "PATCH, OPTIONS"],
    [collectionsPreflight, "GET, POST, OPTIONS"],
  ] as const) {
    const response = preflight(request("http://127.0.0.1:49152"));
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-methods"), methods);
    assert.equal(response.headers.get("access-control-allow-origin"), "http://127.0.0.1:49152");
    assert.equal(preflight(request("https://other.example.test")).headers.get("access-control-allow-origin"), null);
  }
  const forbidden = await getCustomers(request("http://localhost:49543", "GET"));
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.headers.get("access-control-allow-origin"), "http://localhost:49543");
  assert.equal(typeof (await forbidden.json()).error, "string");
  const forbiddenCreate = await postCustomer(request("http://localhost:49543", "POST"));
  assert.equal(forbiddenCreate.status, 403);
  assert.equal(forbiddenCreate.headers.get("access-control-allow-origin"), "http://localhost:49543");

  for (const [method, handler] of [["GET", getCollections], ["POST", postCollection]] as const) {
    const collection = await handler(new NextRequest("https://app.example.test/api/collections", {
      method, headers: { Origin: "http://localhost:49543" },
    }));
    assert.equal(collection.status, 403);
    assert.equal(collection.headers.get("access-control-allow-origin"), "http://localhost:49543");
  }
  for (const file of ["src/app/salesman/collections/page.tsx", "src/app/manager/collections/page.tsx", "src/app/manager/page.tsx"]) {
    assert.match(read(file), /cloudFetch\("\/api\/collections/);
    assert.doesNotMatch(read(file), /authorizedFetch\("\/api\/collections/);
  }

  const employee = read("src/components/fsm/EmployeeManagement.tsx");
  assert.match(employee, /\/api\/identity\/employees\?cards=1/);
  assert.match(employee, /readApiResponse\(await cloudFetch\(url\)/);
  assert.match(employee, /cloudFetch\(employee \? `\/api\/identity\/employees\//);
  assert.doesNotMatch(employee, /\bauthorizedFetch\(/);
  assert.doesNotMatch(employee, /\.json\(\)/);
  const history = read("src/components/sales/CustomerHistory.tsx");
  assert.match(history, /cloudFetch\("\/api\/customers\/assignment-options"\)[\s\S]*?readJsonBody\(response\)/);
  assert.match(history, /cloudFetch\(`\/api\/identity\/employees\/[\s\S]*?readJsonBody\(response\)/);
  const customers = read("src/app/api/customers/route.ts");
  assert.match(customers, /async function runPOST[\s\S]*?createSupabaseUserClient\(getAccessToken/);
  const manifest = JSON.parse(read("DESKTOP_ROUTE_CLASSIFICATION.json"));
  for (const route of [
    "/api/customers", "/api/customers/assignment-options", "/api/identity/employees",
    "/api/identity/employees/summaries", "/api/identity/employees/[id]",
    "/api/identity/employees/[id]/assignment", "/api/identity/staff/invite", "/api/collections",
  ]) {
    assert.equal(manifest.routes[route].classification, "CLOUD");
    assert.equal(manifest.routes[route].migrated, true);
  }
  assert.equal(manifest.routes["/api/customers"].local_methods, undefined);
  assert.match(read("src/app/page.tsx"), /cloudFetch\("\/api\/customers",\s*\{\s*method: "POST"/);
  assert.equal(manifest.routes["/api/identity/employees/[id]/ledger"].migrated, true);
  assert.equal(manifest.routes["/api/identity/employees/[id]/reset-password"].migrated, true);
  console.log("Employees desktop CLOUD routing, authorization, and customer create preflight passed");
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
