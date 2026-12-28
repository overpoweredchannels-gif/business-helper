import "./validation-environment";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { NextRequest } from "next/server";
import { GET, POST, PATCH, OPTIONS } from "../src/app/api/leave/route";
import { decideEmployeeAccess } from "../src/lib/identity/require-employee";
import type { ActorContext } from "../src/lib/identity/types";

// Leave route tests (Leave fix, Claude revised patch 6 Dec 2026 —
// canSeeAll is owner-only; there are no admin/supervisor roles and
// field_sales is not a leave grant).
// Live calls run offline: only the no-token paths reach a verdict without
// a Supabase session (resolveActor returns early on a missing token).
// Everything that needs an employee row is covered through the pure
// decideEmployeeAccess export (same logic the route runs), plus source
// assertions in the repo's established style (cf.
// test-employees-settings-approvals.ts).

const routeSrc = readFileSync("src/app/api/leave/route.ts", "utf8");

function noAuthRequest(url: string, method: string, body?: unknown): NextRequest {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  return new Request(url, init) as unknown as NextRequest;
}

// Desktop loopback origin (C0 smoke origin) and a non-loopback origin that
// must never receive CORS headers.
const LOOPBACK_ORIGIN = "http://127.0.0.1:54321";
const EVIL_ORIGIN = "https://evil.example.com";

function originRequest(url: string, method: string, origin: string, body?: unknown): NextRequest {
  const headers: Record<string, string> = { Origin: origin };
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  return new Request(url, init) as unknown as NextRequest;
}

const supervisorWithFieldSales: ActorContext = {
  profileId: "profile-sup",
  organizationId: "org-1",
  email: "sup@example.test",
  role: "supervisor",
  isOwner: false,
  isActive: true,
  permissions: ["field_sales"],
};
const adminActor: ActorContext = {
  ...supervisorWithFieldSales,
  profileId: "profile-admin",
  role: "admin",
  permissions: [],
};
const activeRow = { id: "emp-1", status: "active", is_active: true };

async function main(): Promise<void> {
  // --- Live, offline: unauthenticated GET/POST -> 401. ---
  const getNoAuth = await GET(noAuthRequest("http://localhost/api/leave?scope=mine", "GET"));
  assert.equal(getNoAuth.status, 401, "GET unauthenticated returns 401");
  assert.match(
    String((await getNoAuth.json() as { error?: unknown }).error ?? ""),
    /Authentication required/,
    "GET 401 names authentication",
  );

  const postNoAuth = await POST(
    noAuthRequest("http://localhost/api/leave", "POST", {
      leave_type: "annual",
      start_date: "2026-12-10",
      end_date: "2026-12-11",
    }),
  );
  assert.equal(postNoAuth.status, 401, "POST unauthenticated returns 401");

  // --- Live, offline: PATCH without a session is refused (requireOwner). ---
  const patchNoAuth = await PATCH(
    noAuthRequest("http://localhost/api/leave?id=leave-1", "PATCH", { status: "approved" }),
  );
  assert.equal(patchNoAuth.status, 403, "PATCH unauthenticated returns 403");

  // --- Commit 6 CORS: preflight + CORS headers on every response. ---
  const preflight = await OPTIONS(originRequest("http://localhost/api/leave", "OPTIONS", LOOPBACK_ORIGIN));
  assert.ok(preflight.status >= 200 && preflight.status < 300, "OPTIONS preflight from loopback returns 2xx");
  assert.match(
    preflight.headers.get("access-control-allow-methods") ?? "",
    /PATCH/,
    "preflight Allow-Methods includes PATCH",
  );
  assert.equal(
    preflight.headers.get("access-control-allow-origin"),
    LOOPBACK_ORIGIN,
    "preflight reflects the loopback origin",
  );
  assert.match(
    preflight.headers.get("access-control-allow-headers") ?? "",
    /authorization/i,
    "preflight Allow-Headers includes authorization",
  );

  const getLoopback = await GET(originRequest("http://localhost/api/leave?scope=mine", "GET", LOOPBACK_ORIGIN));
  assert.equal(getLoopback.status, 401, "GET unauthenticated from loopback returns 401");
  assert.equal(
    getLoopback.headers.get("access-control-allow-origin"),
    LOOPBACK_ORIGIN,
    "GET 401 carries CORS headers for a loopback origin",
  );

  const patchLoopback = await PATCH(
    originRequest("http://localhost/api/leave?id=leave-1", "PATCH", LOOPBACK_ORIGIN, { status: "approved" }),
  );
  assert.equal(patchLoopback.status, 403, "PATCH without an owner session from loopback returns 403");
  assert.equal(
    patchLoopback.headers.get("access-control-allow-origin"),
    LOOPBACK_ORIGIN,
    "PATCH 403 carries CORS headers for a loopback origin",
  );

  const getEvil = await GET(originRequest("http://localhost/api/leave?scope=mine", "GET", EVIL_ORIGIN));
  assert.equal(getEvil.status, 401, "GET unauthenticated from a non-loopback origin returns 401");
  assert.equal(
    getEvil.headers.get("access-control-allow-origin"),
    null,
    "GET from a non-loopback origin carries no CORS headers",
  );

  // A throw inside the auth lookup (resolveActor) is converted by
  // requireEmployee into a 500 result; the wrapper must still return it as
  // JSON with CORS headers instead of a bare failure. The withCors catch
  // clause itself (for a throw escaping a handler) is asserted from source
  // below — no offline input reaches it, because the auth helpers convert
  // every pre-auth failure into a result.
  const throwingHeaders = {
    get(name: string): string | null {
      if (name.toLowerCase() === "origin") return LOOPBACK_ORIGIN;
      throw new Error("boom");
    },
  };
  const throwingRequest = {
    url: "http://localhost/api/leave?scope=mine",
    headers: throwingHeaders,
  } as unknown as NextRequest;
  const deepFail = await GET(throwingRequest);
  assert.equal(deepFail.status, 500, "deep auth failure returns a 500 JSON response");
  assert.equal(
    (await deepFail.json() as { ok?: unknown }).ok,
    false,
    "deep auth failure body is a JSON error",
  );
  assert.equal(
    deepFail.headers.get("access-control-allow-origin"),
    LOOPBACK_ORIGIN,
    "500 carries CORS headers for a loopback origin",
  );
  assert.ok(
    routeSrc.includes("} catch (err) {") &&
      routeSrc.includes('error: err instanceof Error ? err.message : "Internal error"'),
    "withCors catch returns a 500 JSON with the real message",
  );
  assert.ok(
    routeSrc.includes("return applyCors(\n      NextResponse.json({ ok: false, error: err instanceof Error"),
    "withCors catch wraps the 500 in applyCors",
  );

  // --- Revised canSeeAll: non-owner never sees other employees' requests,
  // regardless of role or permissions. The route forces scope=mine for
  // non-owners and filters by the session employee id; the helper admits
  // the actor (active employee) but the route's canSeeAll is owner-only. ---
  const supDecision = decideEmployeeAccess(supervisorWithFieldSales, activeRow, null);
  assert.equal(supDecision.allowed, true, "supervisor with field_sales is an active employee (helper admits)");
  assert.deepEqual(
    decideEmployeeAccess(adminActor, activeRow, null),
    { allowed: true, employee: activeRow },
    "admin role is admitted as an employee, not as a see-all role",
  );
  assert.match(routeSrc, /scope !== "mine" && await wizardActorAllows\(request, actor, "approvals.leave_review", actor.isOwner\)/,
    "GET uses the leave review grant with an owner-only legacy path");
  assert.ok(!routeSrc.includes("requirePermission"), "route no longer uses a permission gate anywhere");
  assert.ok(!routeSrc.includes('permissions?.includes("field_sales")'), "old field_sales canSeeAll is gone");
  assert.ok(!routeSrc.includes("actor.permissions"), "route no longer reads actor.permissions anywhere");
  assert.ok(
    routeSrc.includes('if (scope === "mine" || !canSeeAll)'),
    "GET forces scope=mine for non-canSeeAll actors",
  );
  assert.ok(
    routeSrc.includes("query = query.eq(\"employee_id\", emp.id);"),
    "GET filters non-canSeeAll actors by the session employee id",
  );

  // --- GET employee with zero permissions returns only own requests:
  // helper admits (zero permissions are irrelevant to the rights check)
  // and the route scopes the query to emp.id (asserted above). ---
  assert.deepEqual(
    decideEmployeeAccess(
      { ...supervisorWithFieldSales, role: "salesman", permissions: [] },
      activeRow,
      null,
    ),
    { allowed: true, employee: activeRow },
    "employee with zero permissions is allowed by the helper",
  );

  // --- GET inactive employee returns 403 (helper). ---
  assert.deepEqual(
    decideEmployeeAccess(supervisorWithFieldSales, { id: "e", status: "inactive", is_active: true }, null),
    { allowed: false, status: 403, reason: "Active employee record required" },
    "inactive employee gets 403",
  );

  // --- GET owner with no employee row and scope=mine returns empty list. ---
  assert.ok(
    routeSrc.includes("if (!emp) return NextResponse.json({ ok: true, requests: [] });"),
    "GET returns an empty list when the owner has no employee row and scope is mine",
  );

  // --- GET owner scope=all returns only own-org requests. ---
  assert.ok(
    routeSrc.includes('.eq("organization_id", actor.organizationId)'),
    "GET scopes every query to the actor's organization",
  );

  // --- POST ignores body status, employee_id, organization_id, reviewed_by. ---
  const insertBlock = routeSrc.slice(routeSrc.indexOf(".insert({"), routeSrc.indexOf("})", routeSrc.indexOf(".insert({")) + 2);
  assert.ok(insertBlock.includes('status: "pending"'), "POST forces status pending");
  assert.ok(!insertBlock.includes("body."), "POST insert takes nothing from the body except leave fields");
  assert.ok(insertBlock.includes("employee_id: emp.id"), "POST employee_id comes from the session employee");
  assert.ok(insertBlock.includes("organization_id: actor.organizationId"), "POST organization_id comes from the session actor");
  assert.ok(!/approved_by|decided_at|reviewed_by/.test(insertBlock), "POST insert ignores status/approval body fields");

  // --- POST validation present before the insert (live check needs a
  // session, so this asserts the code path, in repo style). ---
  assert.ok(routeSrc.includes('error: "start_date is required"'), "POST requires start_date");
  assert.ok(routeSrc.includes('error: "end_date cannot be before start_date"'), "POST rejects end before start");
  assert.ok(
    routeSrc.indexOf('start_date is required') < routeSrc.indexOf(".insert({"),
    "POST validation runs before the insert",
  );

  // --- POST owner without employee row returns 400 no employee record. ---
  assert.ok(
    routeSrc.includes('error: "No employee record linked to this profile"'),
    "POST without an employee row answers 400, not a permission error",
  );

  // --- PATCH reviews through the registered action. ---
  assert.match(routeSrc, /requireWizardAction\(request, "approvals.leave_review", async \(\) => await requireOwner\(request\)\)/, "PATCH uses the review action with an owner-only legacy path");
  assert.ok(routeSrc.includes("reviewed_by: submittedBy?.id ?? null"), "PATCH sets reviewed_by");
  assert.ok(
    routeSrc.includes('if (status !== "approved" && status !== "rejected")'),
    "PATCH rejects statuses other than approved/rejected",
  );

  console.log("Leave route tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
