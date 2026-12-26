import "./validation-environment";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { GET as getDrafts, POST as createDraft } from "../src/app/api/sales/drafts/route";
import { POST as actDraft } from "../src/app/api/sales/drafts/[id]/route";
import { GET as getLeave, PATCH as patchLeave } from "../src/app/api/leave/route";
import { POST as resetPassword } from "../src/app/api/identity/employees/[id]/reset-password/route";

// Employee Settings hub, slice 2 (30 Nov 2026): draft + leave approvals
// move from /manager/drafts + /manager/leaves into the hub Approvals tab.
// Approvals are owner-only (server enforces it with requireOwner) until
// UMAIR answers whether a granted employee may approve. The two /manager
// pages are deleted and their nav entries removed. The drafts routes stay
// USER-JWT — hardened with the try/catch -> JSON 500 pattern instead of a
// CLOUD flip, because flipping would force migrating their direct call
// sites (manager overview drafts list, page.tsx draft create x2, salesman
// draft create); that migration is a later slice. The leave route flipped
// to CLOUD on 6 Dec 2026 (leave fix): salesman/leave list + create now
// use cloudFetch and GET/POST use requireEmployee instead of field_sales.
// Reset-password gains its audit event + inactive rejection (audit F5).

const read = (path: string) => readFileSync(path, "utf8");
const count = (source: string, needle: string) => source.split(needle).length - 1;

const hub = read("src/components/employees/EmployeeSettingsHub.tsx");
const draftsView = read("src/components/employees/DraftApprovalsView.tsx");
const leavesView = read("src/components/employees/LeaveApprovalsView.tsx");
const page = read("src/app/page.tsx");
const draftsIdRoute = read("src/app/api/sales/drafts/[id]/route.ts");
const draftsRoute = read("src/app/api/sales/drafts/route.ts");
const leaveRoute = read("src/app/api/leave/route.ts");
const resetRoute = read("src/app/api/identity/employees/[id]/reset-password/route.ts");
const ownerLayout = read("src/components/salesman/OwnerFsmLayout.tsx");
const managerOverview = read("src/app/manager/page.tsx");
const manifest = JSON.parse(read("DESKTOP_ROUTE_CLASSIFICATION.json")) as {
  counts: Record<string, number>;
  ratchet: { pending_direct_cloud_fetches: number };
  routes: Record<string, Record<string, unknown>>;
};

assert.match(hub, /<DraftApprovalsView profileId=\{employee.profile_id\} currency=\{currency\} \/>/);
assert.match(hub, /<LeaveApprovalsView employeeId=\{employee.id\} \/>/);
assert.match(hub, /if \(!isOwner\) return null/);
assert.match(hub, /view === "approvals" && <EmployeeApprovals employee=\{employee\}/);

// 2. Moved views: cloudFetch + readJsonBody, never a raw fetch that can
//    throw the empty-body JSON error on desktop.
for (const [name, view] of [["DraftApprovalsView", draftsView], ["LeaveApprovalsView", leavesView]] as const) {
  assert.match(view, /cloudFetch\(/, `7. ${name} fetches through cloudFetch`);
  assert.match(view, /readJsonBody\(res\)/, `8. ${name} parses with readJsonBody`);
  assert.doesNotMatch(view, /authorizedFetch/, `9. ${name} has no authorizedFetch left`);
  assert.doesNotMatch(view, /\.json\(\)/, `10. ${name} has no raw .json() call left`);
}
assert.match(draftsView, /query\.set\("createdBy", profileId\)/);
assert.match(draftsView, /status: "pending_approval"[\s\S]*cloudFetch\(`\/api\/sales\/drafts\?\$\{query\}/);
assert.match(draftsView, /cloudFetch\(`\/api\/sales\/drafts\/\$\{id\}`/, "12. Draft view acts through the drafts [id] route");
assert.match(leavesView, /scope: "all"[\s\S]*query\.set\("employee_id", employeeId\)[\s\S]*cloudFetch\(`\/api\/leave\?\$\{query\}/);
assert.match(leavesView, /cloudFetch\(`\/api\/leave\?id=\$\{id\}`/, "14. Leave view reviews through the leave route");

// 3. Drafts [id] route: owner-only + JSON-500 hardening.
assert.match(draftsIdRoute, /requireOwner\(request\)/, "15. Draft approve/reject requires the owner");
assert.doesNotMatch(draftsIdRoute, /requirePermission\(request, "draft_approval"\)/, "16. Draft approve/reject no longer takes the supervisor's draft_approval");
assert.equal(count(draftsIdRoute, "catch (err) {\n      return NextResponse.json({ ok: false, error:"), 2, "17. Draft approve + reject both answer a JSON 500 on service failure");

// 4. Drafts list route: JSON-500 hardening on list + create.
assert.equal(count(draftsRoute, "catch (err) {\n    return NextResponse.json({ ok: false, error:"), 2, "18. Draft list + create both answer a JSON 500 on service failure");

// 5. Leave route: owner-only PATCH + JSON-500 hardening on PATCH.
//    GET/POST no longer wrap createSupabaseService themselves (6 Dec 2026
//    leave fix): the service client comes from requireEmployee.
assert.match(leaveRoute, /requireOwner\(request\)/, "19. Leave review requires the owner");
assert.doesNotMatch(leaveRoute, /canManage/, "20. Leave review no longer has the owner/admin/supervisor check");
assert.equal(count(leaveRoute, "try {\n    supabase = createSupabaseService();"), 1, "21. Leave PATCH still wraps createSupabaseService in try/catch");
assert.doesNotMatch(leaveRoute, /requirePermission\(request, "draft_approval"\)/, "22. Leave review no longer takes draft_approval");

// 6. Reset-password route: audit event + inactive/archived rejection (F5).
assert.match(resetRoute, /logAuditEvent\(/, "23. Reset-password logs an audit event");
assert.match(resetRoute, /action: "staff_password_reset"/, "24. Reset-password audit action is staff_password_reset");
assert.match(resetRoute, /is_active/, "25. Reset-password reads is_active");
assert.match(resetRoute, /employee\.status !== "active"/, "26. Reset-password rejects inactive/archived employees");

// 7. Manifest: /api/leave flipped to CLOUD on 6 Dec 2026 (leave fix:
//    salesman/leave list + create now use cloudFetch; requireEmployee
//    replaces the field_sales gate). Drafts stay USER-JWT; counts move
//    48/61 to 49/60.
assert.equal(manifest.routes["/api/collections/[id]"].classification, "CLOUD");
assert.equal(manifest.routes["/api/collections/[id]"].migrated, true);
const baseline = manifest.ratchet.pending_direct_cloud_fetches;
assert.ok(Number.isInteger(baseline) && baseline >= 0 && baseline <= 7, "28. Ratchet can only shrink from 7");
for (const route of ["/api/sales/drafts", "/api/sales/drafts/[id]"]) {
  assert.equal(manifest.routes[route].classification, "USER-JWT", `29. ${route} stays USER-JWT`);
  assert.match(String(manifest.routes[route].notes), /Slice 2/, `30. ${route} note records slice 2`);
}
assert.equal(manifest.routes["/api/leave"].classification, "CLOUD", "29b. /api/leave flipped to CLOUD");
assert.equal(manifest.routes["/api/leave"].migrated, true, "29c. /api/leave is marked migrated");
assert.match(String(manifest.routes["/api/leave"].notes), /6 Dec 2026/, "30b. /api/leave note records the 6 Dec 2026 flip");
assert.equal(manifest.routes["/api/identity/employees/[id]/reset-password"].classification, "CLOUD", "31. Reset-password stays CLOUD");
assert.match(String(manifest.routes["/api/identity/employees/[id]/reset-password"].notes), /Slice 2/, "32. Reset-password note records slice 2");

// 8. The /manager pages are gone; their nav entries are gone; the manager
//    overview repoints its drafts links at the hub.
assert.equal(existsSync("src/app/manager/drafts/page.tsx"), false, "33. /manager/drafts page is deleted");
assert.equal(existsSync("src/app/manager/leaves/page.tsx"), false, "34. /manager/leaves page is deleted");
assert.doesNotMatch(ownerLayout, /\/manager\/drafts/, "35. Owner nav drops Draft Approvals");
assert.doesNotMatch(ownerLayout, /\/manager\/leaves/, "36. Owner nav drops Leaves");
assert.equal(count(managerOverview, '"/#employees"'), 3, "37. Manager overview repoints all three drafts links to the hub");
assert.doesNotMatch(managerOverview, /\/manager\/drafts/, "38. Manager overview has no /manager/drafts link left");

// 9. Main app: the sales-orders review flow approves through cloudFetch,
//    and the hub gets the owner flag.
// (C2, 7 Dec 2026: submitDraftReview's call is multi-line now that it
// passes an explicit timeout, so match across the line break.)
const draftCloudCalls = page.match(/cloudFetch\(\s*`\/api\/sales\/drafts\/\$\{/g) ?? [];
assert.equal(draftCloudCalls.length, 2, "39. page.tsx approves drafts through cloudFetch (both review flows)");
assert.doesNotMatch(page, /authorizedFetch\(`\/api\/sales\/drafts\/\$\{/, "40. page.tsx has no direct draft-approval fetch left");
assert.match(page, /<EmployeeSettingsHub key=\{fsmReloadKey\} isOwner=\{currentProfile\?\.role === "owner"\} currency=\{booksCurrency\} \/>/, "41. page.tsx passes isOwner and the workspace books currency into the hub");

// 10. Live checks: reads/rejections/provisioning still answer JSON 500 if
//     the service key is missing. New entry and approval first run the
//     books-currency conversion guard: an unverifiable state is JSON 503,
//     a known active conversion is JSON 409, and non-owners get JSON 403
//     before any privileged access (same fixture shape as the hub tests).
const OWNER_TOKEN = "fixture-owner-token";
const SALESMAN_TOKEN = "fixture-salesman-token";

function installFixtureFetch() {
  const originalFetch = globalThis.fetch;
  let pauseState: "paused" | "unknown" | null = null;
  let pauseReads = 0;
  const unexpectedRequests: string[] = [];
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
      assert.equal(request.method, "GET");
      return Response.json(profiles[token]);
    }
    // Actor resolution also reads the existing tenant-scoped role grants
    // when a service client is configured. No extra approval grant here.
    if (url.pathname === "/rest/v1/staff_permissions") {
      assert.ok(pauseState);
      assert.equal(request.method, "GET");
      assert.equal(token, "fixture-only-service-key");
      assert.equal(url.searchParams.get("organization_id"), "eq.fixture-org");
      assert.match(url.searchParams.get("profile_id") ?? "", /^eq\.fixture-(owner|salesman)$/);
      return Response.json(null);
    }
    if (url.pathname === "/rest/v1/organizations") {
      assert.ok(pauseState, "Missing-key requests must not reach the privileged organizations query");
      assert.equal(request.method, "GET", "The guard must only read the conversion flag");
      assert.equal(token, "fixture-only-service-key");
      assert.equal(url.searchParams.get("id"), "eq.fixture-org");
      assert.equal(url.searchParams.get("select"), "books_conversion_started_at");
      pauseReads++;
      return pauseState === "paused"
        ? Response.json({ books_conversion_started_at: "2026-12-25T12:00:00Z" })
        : Response.json({ code: "42501", message: "Fixture: conversion state unavailable" }, { status: 403 });
    }
    unexpectedRequests.push(`${request.method} ${url.pathname}`);
    throw new Error(`Unexpected fixture request to ${url.pathname}`);
  };
  return {
    originalFetch,
    setPauseState(state: "paused" | "unknown") { pauseState = state; },
    pauseReads: () => pauseReads,
    unexpectedRequests,
  };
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

async function assertConversionRejection(response: Response, state: "unknown" | "paused", label: string) {
  const status = state === "unknown" ? 503 : 409;
  const code = state === "unknown" ? "books.conversionStateUnknown" : "books.conversionInProgress";
  assert.equal(response.status, status, `${label}: must fail closed with ${status}`);
  assert.match(response.headers.get("content-type") ?? "", /^application\/json\b/i);
  const body = await response.json();
  assert.equal(body.code, code, `${label}: preserve the machine-readable guard rejection`);
  assert.ok(typeof body.error === "string" && body.error.trim());
  assert.notEqual(body.ok, true);
  assert.ok(!("invoice" in body) && !("draft" in body), `${label}: no successful write result`);
  assert.doesNotMatch(body.error, /SUPABASE_SERVICE_ROLE_KEY|fixture-only-service-key/, "Do not expose service credentials/configuration in this guard response");
}

async function assertOwner403(response: Response, label: string) {
  assert.equal(response.status, 403, `${label}: salesman gets 403`);
  const body = await response.json();
  assert.match(String(body?.error ?? ""), /Owner access required/, `${label}: 403 names the owner-only rule`);
}

async function liveChecks() {
  const originalServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const fixture = installFixtureFetch();
  const draftContext = { params: Promise.resolve({ id: "fixture-draft" }) };
  const review = (token: string, action: "approve" | "reject") => actDraft(
    authed("https://app.example.test/api/sales/drafts/fixture-draft", token, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...(action === "reject" ? { reason: "Fixture rejection" } : {}) }),
    }), draftContext,
  );
  const create = () => createDraft(
    authed("https://app.example.test/api/sales/drafts", OWNER_TOKEN, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerId: "fixture-customer",
        items: [{ productId: "fixture-product", quantity: 1, unitPrice: 10 }],
        paymentType: "cash",
      }),
    }),
  );
  try {
    await assertJson500(
      await getDrafts(authed("https://app.example.test/api/sales/drafts?status=pending_approval&limit=50", OWNER_TOKEN)),
      "42. Drafts GET (owner)",
    );
    await assertJson500(
      await getLeave(authed("https://app.example.test/api/leave?scope=all&status=pending", OWNER_TOKEN)),
      "43. Leave GET (owner)",
    );
    await assertConversionRejection(await review(OWNER_TOKEN, "approve"), "unknown", "44. Draft approve (owner, missing key)");
    await assertJson500(await review(OWNER_TOKEN, "reject"), "Draft reject (owner, missing key)");
    await assertOwner403(await review(SALESMAN_TOKEN, "reject"), "Draft reject (salesman)");
    await assertOwner403(
      await actDraft(
        authed("https://app.example.test/api/sales/drafts/fixture-draft", SALESMAN_TOKEN, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "approve" }),
        }),
        { params: Promise.resolve({ id: "fixture-draft" }) },
      ),
      "45. Draft approve (salesman)",
    );
    await assertOwner403(
      await patchLeave(
        authed("https://app.example.test/api/leave?id=fixture-leave", SALESMAN_TOKEN, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "approved" }),
        }),
      ),
      "46. Leave review (salesman)",
    );
    await assertJson500(
      await patchLeave(
        authed("https://app.example.test/api/leave?id=fixture-leave", OWNER_TOKEN, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "approved" }),
        }),
      ),
      "47. Leave review (owner)",
    );
    await assertJson500(
      await resetPassword(
        authed("https://app.example.test/api/identity/employees/fixture-employee/reset-password", OWNER_TOKEN, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ employeeId: "fixture-employee", newPassword: "TestPass123" }),
        }),
        { params: Promise.resolve({ id: "fixture-employee" }) },
      ),
      "48. Reset-password (owner)",
    );
    const resetUrl = "https://app.example.test/api/identity/employees/fixture-employee/reset-password";
    const resetContext = { params: Promise.resolve({ id: "fixture-employee" }) };
    const resetRequest = (token: string) => authed(resetUrl, token, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ employeeId: "different-employee", newPassword: "TestPass123" }),
    });
    await assertOwner403(await resetPassword(resetRequest(SALESMAN_TOKEN), resetContext), "Reset-password (employee)");
    const mismatch = await resetPassword(resetRequest(OWNER_TOKEN), resetContext);
    assert.equal(mismatch.status, 400);
    assert.match((await mismatch.json()).error, /does not match/);
    await assertConversionRejection(await create(), "unknown", "49. Draft create (owner, missing key)");
    assert.equal(fixture.pauseReads(), 0, "Missing key did not permit a privileged query");

    // With a fixture-only key, both entry routes read the tenant's pause
    // state; neither may call the posting service if paused/unverifiable.
    // The stub rejects every unrecognized endpoint, including any write.
    process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-only-service-key";
    for (const state of ["paused", "unknown"] as const) {
      fixture.setPauseState(state);
      const reads = fixture.pauseReads();
      await assertOwner403(await review(SALESMAN_TOKEN, "approve"), `Non-owner approval while ${state}`);
      assert.equal(fixture.pauseReads(), reads, "Authorization precedes the privileged pause read");
      await assertConversionRejection(await review(OWNER_TOKEN, "approve"), state, `Owner approval while ${state}`);
      await assertConversionRejection(await create(), state, `Owner draft creation while ${state}`);
      assert.equal(fixture.pauseReads(), reads + 2, "Each owner request verifies the tenant's conversion state");
    }
    assert.deepEqual(fixture.unexpectedRequests, [], "No posting, draft mutation, or unexpected privileged endpoint was reached");
  } finally {
    globalThis.fetch = fixture.originalFetch;
    if (originalServiceKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalServiceKey;
  }
}

async function main() {
  await liveChecks();
  console.log("Employee Settings hub slice 2 checks passed");
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
