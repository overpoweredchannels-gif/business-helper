import "./validation-environment";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { NextRequest } from "next/server";
import { POST } from "../src/app/api/sales/orders/route";
import { PATCH as PATCH_ORDER } from "../src/app/api/sales/orders/[id]/route";
import { PATCH as PATCH_STATUS } from "../src/app/api/sales/orders/[id]/status/route";
import { toResponse } from "../src/lib/sales/orders-http";
import { OrderError } from "../src/lib/sales/orders-service";

// Sales Orders Slice A commit 1 — orders route tests (Claude confirmed
// patch, 6 Dec 2026). Live calls run offline: only the no-token paths reach
// a verdict without a Supabase session (resolveActor returns early on a
// missing token). Everything that needs a session is covered through source
// assertions in the repo's established style (cf.
// test-employees-settings-approvals.ts, test-leave-route.ts).

const ordersRouteSrc = readFileSync("src/app/api/sales/orders/route.ts", "utf8");
const orderIdRouteSrc = readFileSync("src/app/api/sales/orders/[id]/route.ts", "utf8");
const statusRouteSrc = readFileSync("src/app/api/sales/orders/[id]/status/route.ts", "utf8");
const ordersHttpSrc = readFileSync("src/lib/sales/orders-http.ts", "utf8");
const manifest = JSON.parse(readFileSync("DESKTOP_ROUTE_CLASSIFICATION.json", "utf8")) as {
  counts: { CLOUD: number };
  routes: Record<string, { classification?: string }>;
};

function noAuthRequest(url: string, method: string, rawBody?: string): NextRequest {
  const init: RequestInit = { method };
  if (rawBody !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = rawBody;
  }
  return new Request(url, init) as unknown as NextRequest;
}

function orderParams(id: string) {
  return { params: Promise.resolve({ id }) };
}

async function main(): Promise<void> {
  // --- Live, offline: unauthenticated POST -> 401. ---
  const postNoAuth = await POST(
    noAuthRequest("http://localhost/api/sales/orders", "POST", JSON.stringify({ customerId: "cust-1", items: [] })),
  );
  assert.equal(postNoAuth.status, 401, "POST unauthenticated returns 401");
  assert.match(
    String(((await postNoAuth.json()) as { error?: unknown }).error ?? ""),
    /Authentication required/,
    "POST 401 names authentication",
  );

  // --- Live, offline: unauthenticated PATCH [id] -> 401. ---
  const patchNoAuth = await PATCH_ORDER(
    noAuthRequest("http://localhost/api/sales/orders/order-1", "PATCH", JSON.stringify({ customerId: "cust-1", items: [] })),
    orderParams("order-1"),
  );
  assert.equal(patchNoAuth.status, 401, "PATCH [id] unauthenticated returns 401");

  // --- Live, offline: unauthenticated PATCH status -> 401. ---
  const statusNoAuth = await PATCH_STATUS(
    noAuthRequest("http://localhost/api/sales/orders/order-1/status", "PATCH", JSON.stringify({ status: "delivered" })),
    orderParams("order-1"),
  );
  assert.equal(statusNoAuth.status, 401, "PATCH status unauthenticated returns 401");

  // --- Gate runs before the body is read: malformed JSON + no auth is still
  // 401, not 400 (a route that read the body first would answer 400). ---
  const postBadJson = await POST(noAuthRequest("http://localhost/api/sales/orders", "POST", "{not json"));
  assert.equal(postBadJson.status, 401, "POST with malformed JSON and no auth still returns 401 (gate before body)");

  // --- Source: the owner gate runs before the body is read in all 3 routes. ---
  for (const [label, src] of [
    ["POST /api/sales/orders", ordersRouteSrc],
    ["PATCH /api/sales/orders/[id]", orderIdRouteSrc],
    ["PATCH /api/sales/orders/[id]/status", statusRouteSrc],
  ] as const) {
    assert.ok(src.includes("await ownerOrderContext(request)"), `${label} calls ownerOrderContext`);
    assert.ok(src.includes("if (!o.ok) return o.error;"), `${label} returns the gate error`);
    assert.ok(
      src.indexOf("ownerOrderContext(request)") < src.indexOf("readBody(request)"),
      `${label} gates before reading the body`,
    );
  }

  // --- Source: ownerOrderContext maps no-actor -> 401, actor non-owner -> 403. ---
  assert.ok(ordersHttpSrc.includes("{ status: auth.actor ? 403 : 401 }"), "ownerOrderContext returns 401 without an actor, 403 for a non-owner");
  assert.ok(ordersHttpSrc.includes("code: auth.actor ? \"forbidden\" : \"unauthenticated\""), "ownerOrderContext names the 401/403 codes");

  // --- toResponse carries the real error message and code. ---
  const orderErr = toResponse(new OrderError("customer_required", "A customer is required.", 400));
  assert.equal(orderErr.status, 400, "toResponse keeps the OrderError status");
  assert.deepEqual(await orderErr.json(), { error: "A customer is required.", code: "customer_required" }, "toResponse carries the real error string and code");
  const unexpected = toResponse(new Error("boom"));
  assert.equal(unexpected.status, 500, "toResponse maps an unexpected error to 500");
  assert.deepEqual(await unexpected.json(), { error: "Unexpected server error.", code: "unexpected" }, "toResponse hides internals for unexpected errors");

  // --- Manifest: the 3 routes are classified CLOUD. ---
  for (const route of ["/api/sales/orders", "/api/sales/orders/[id]", "/api/sales/orders/[id]/status"]) {
    assert.equal(manifest.routes[route]?.classification, "CLOUD", `manifest classifies ${route} as CLOUD`);
  }
  assert.equal(manifest.counts.CLOUD, 51, "manifest CLOUD count is 51 after adding the 3 routes");

  console.log("Orders route tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
