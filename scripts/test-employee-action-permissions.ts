import "./validation-environment";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { can, evaluateAction, type ActionActor } from "../src/lib/identity/action-authorization";
import { actionDefinition, delegableActions, isActionId, PERMISSION_ACTIONS, type ActionId } from "../src/lib/identity/permission-actions";
import { observePermission, shadowObservation } from "../src/lib/identity/permission-shadow";
import { generatePermissionReport } from "./report-employee-permissions";

const org = "10000000-0000-4000-8000-000000000001";
const otherOrg = "10000000-0000-4000-8000-000000000002";
const employeeId = "20000000-0000-4000-8000-000000000001";
const employee = { id: employeeId, status: "active", is_active: true, designation: "owner" };
const actor: ActionActor = { organizationId: org, profileId: "fixture-profile", isOwner: false, isActive: true };
const samples = { customer_scope: "assigned", collection_scope: "own", auto_approve: false } as const;
const all = Object.keys(PERMISSION_ACTIONS) as ActionId[];
for (const action of all) {
  const definition = actionDefinition(action);
  const settings = Object.fromEntries(definition.access === "delegable"
    ? (definition.settings ?? []).map((setting) => [setting, samples[setting]])
    : []);
  const scope = { customerRange: "assigned", collectionRange: "own" } as const;
  assert.equal(evaluateAction({ ...actor, isOwner: true }, action, null, null).allowed, true, `owner ${action}`);
  assert.equal(evaluateAction(actor, action, employee, null, scope).allowed, definition.access === "intrinsic", `no grant ${action}`);
  assert.equal(evaluateAction(actor, action, employee, { settings }, scope).allowed, definition.access !== "owner", `granted ${action}`);
  assert.equal(evaluateAction(actor, action, { ...employee, status: "inactive" }, { settings }, scope).allowed, false);
  assert.equal(evaluateAction(actor, action, null, { settings }, scope).allowed, false);
}
assert.deepEqual(delegableActions(), all.filter((action) => actionDefinition(action).access === "delegable"));
assert.deepEqual(delegableActions("collections"), ["collections.view", "collections.create"]);
assert.deepEqual(delegableActions("notifications"), []);
assert.equal(isActionId("constructor"), false);
assert.equal(evaluateAction(actor, "sales.create", employee, { settings: { auto_approve: true } }).reason, "invalid_settings");
assert.equal(evaluateAction(actor, "sales.create", employee, { settings: { customer_scope: "assigned", auto_approve: false } }).reason, "scope_missing");
assert.equal(evaluateAction(actor, "sales.view_all", employee, { settings: { customer_scope: "assigned" } }, { customerRange: "all" }).reason, "scope_denied");
assert.equal(evaluateAction(actor, "collections.view", employee, { settings: { collection_scope: "own" } }, { collectionRange: "all" }).reason, "scope_denied");
assert.equal(evaluateAction(actor, "collections.create", employee, { settings: { collection_scope: "all", auto_approve: false } }, { collectionRange: "all" }).allowed, true);
assert.equal(evaluateAction(actor, "collections.view", employee, { settings: { collection_scope: "own", auto_approve: false } }, { collectionRange: "own" }).reason, "invalid_settings");

// Each wired method advertises its action IDs, and every source annotation is
// covered, including dynamic own/team choices and requireEmployee options.
const manifest = JSON.parse(readFileSync("DESKTOP_ROUTE_CLASSIFICATION.json", "utf8")) as {
  routes: Record<string, { methods: string; shadow_actions?: Record<string, string[]> }>;
};
let wiredRoutes = 0;
for (const [route, entry] of Object.entries(manifest.routes)) {
  const src = readFileSync(`src/app${route}/route.ts`, "utf8");
  const annotations = [...src.matchAll(/\{ route: "(\/api\/[^"]+)", method: "(\w+)", action: ([^}]+)\}/g)];
  if (!entry.shadow_actions) {
    assert.equal(annotations.length, 0, route);
    continue;
  }
  wiredRoutes++;
  const seen = new Map<string, Set<string>>();
  for (const [, annotatedRoute, method, expression] of annotations) {
    assert.equal(annotatedRoute, route);
    const actions = seen.get(method) ?? new Set<string>();
    for (const [, action] of expression.matchAll(/"([^"]+)"/g)) actions.add(action);
    seen.set(method, actions);
  }
  assert.equal(seen.size, Object.keys(entry.shadow_actions).length, route);
  for (const [method, actions] of Object.entries(entry.shadow_actions)) {
    assert.ok(entry.methods.split(",").map((value) => value.trim()).includes(method), route);
    assert.ok(actions.every(isActionId), route);
    assert.deepEqual(seen.get(method), new Set(actions), `${method} ${route}`);
  }
}
assert.ok(wiredRoutes > 0);

const location = { route: "/api/collections/[id]", method: "PATCH", action: "approvals.collections_review" } as const;
const gain = shadowObservation(location, org, false, { allowed: true, reason: "allowed", employeeId });
const loss = shadowObservation(location, org, true, { allowed: false, reason: "no_grant", employeeId });
const ambiguous = shadowObservation(location, org, true, { allowed: false, reason: "lookup_failed", ambiguous: true, employeeId });
assert.ok(gain && loss && ambiguous);
assert.equal(shadowObservation(location, org, false, { allowed: false, reason: "no_grant" }), null);
const report = generatePermissionReport({
  employees: [{ organization_id: org, employee_id: employeeId, granted_sections: ["sales", "sales:invoice", "sales:configured", "collections"] }],
  observations: [gain, gain, loss, ambiguous],
});
assert.equal(report.employees[0].gains.length, 1);
assert.equal(report.employees[0].loses.length, 1);
assert.equal(report.employees[0].ambiguous.length, 1);
assert.deepEqual(report.employees[0].ticksForReview, [{ tick: "sales:invoice", candidates: ["sales.create"] }]);
assert.equal(report.employees[0].unmappedTickCount, 1);

async function checkServiceLookup() {
  const previous = globalThis.fetch;
  const envKey = "SUPABASE_SERVICE_ROLE_KEY";
  const previousKey = process.env[envKey];
  const previousFlag = process.env.EMPLOYEE_PERMISSION_SHADOW;
  delete process.env.EMPLOYEE_PERMISSION_SHADOW;
  process.env[envKey] = "fixture-only-service-key";
  let calls = 0;
  globalThis.fetch = async (input) => {
    calls++;
    const url = new URL(input instanceof Request ? input.url : input);
    assert.equal(url.origin, process.env.NEXT_PUBLIC_SUPABASE_URL);
    assert.equal(url.searchParams.get("organization_id"), `eq.${org}`);
    if (url.pathname.endsWith("/employees")) {
      assert.equal(url.searchParams.get("profile_id"), `eq.${actor.profileId}`);
      return Response.json([{ id: employeeId, status: "active", is_active: true }]);
    }
    assert.equal(url.pathname, "/rest/v1/employee_action_grants");
    assert.equal(url.searchParams.get("employee_id"), `eq.${employeeId}`);
    assert.equal(url.searchParams.get("action_id"), "eq.collections.view");
    return Response.json([{ settings: { collection_scope: "own" } }]);
  };
  try {
    observePermission(location, { allowed: false, actor });
    assert.equal(calls, 0, "shadow defaults off");
    assert.equal((await can(actor, "collections.view", { collectionRange: "own" })).allowed, true);
    assert.equal(calls, 2);
    assert.equal((await can(actor, "notifications.read_own")).allowed, true);
    assert.equal(calls, 3, "intrinsic action does not look up a grant");
    globalThis.fetch = async () => Response.json({ code: "42P01", message: "fixture missing table" }, { status: 404 });
    assert.equal((await can(actor, "collections.view", { collectionRange: "own" })).reason, "lookup_failed");
  } finally {
    globalThis.fetch = previous;
    if (previousKey === undefined) delete process.env[envKey];
    else process.env[envKey] = previousKey;
    if (previousFlag !== undefined) process.env.EMPLOYEE_PERMISSION_SHADOW = previousFlag;
  }
}

async function checkSql() {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      create table public.organizations (id uuid primary key);
      create table public.employees (organization_id uuid, id uuid primary key);
      insert into public.organizations values ('${org}'), ('${otherOrg}');
      insert into public.employees values ('${org}', '${employeeId}');
    `);
    await db.exec(readFileSync("src/lib/migrations/20261213_employee_action_permissions.sql", "utf8"));
    for (const table of ["employee_action_grants", "employee_permission_shadow_log"]) {
      const result = await db.query<{ relrowsecurity: boolean; policies: number }>(`
        select relrowsecurity, (select count(*)::int from pg_policies where schemaname = 'public' and tablename = $1) as policies
        from pg_class where oid = ('public.' || $1)::regclass
      `, [table]);
      assert.deepEqual(result.rows, [{ relrowsecurity: true, policies: 0 }]);
      for (const role of ["anon", "authenticated"]) {
        for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE"]) {
          const grant = await db.query<{ allowed: boolean }>(
            "select has_table_privilege($1, $2, $3) as allowed", [role, `public.${table}`, privilege],
          );
          assert.equal(grant.rows[0].allowed, false, `${role} ${privilege} ${table}`);
        }
      }
    }
    await assert.rejects(db.exec(`insert into public.employee_action_grants values
      ('${otherOrg}', '${employeeId}', 'collections.view', '{"collection_scope":"own"}')`), { code: "23503" });
    const counts = await db.query<{ count: number }>("select count(*)::int from public.employee_action_grants");
    assert.equal(counts.rows[0].count, 0, "migration contains no backfill");
    await db.exec("set role service_role");
    await db.exec("select settings from public.employee_action_grants");
    await assert.rejects(db.exec("delete from public.employee_action_grants"), { code: "42501" });
    await db.query(`insert into public.employee_permission_shadow_log
      (organization_id, employee_id, action_id, route, method, legacy_allowed, proposed_allowed, reason)
      values ($1, $2, $3, $4, $5, false, true, 'allowed')`, [org, employeeId, location.action, location.route, location.method]);
    await assert.rejects(db.exec("select * from public.employee_permission_shadow_log"), { code: "42501" });
  } finally {
    await db.close();
  }
}

async function main() {
  await checkServiceLookup();
  await checkSql();
  console.log(`PASS employee permissions: ${all.length} action matrix, ${wiredRoutes} shadow routes, report, and SQL privileges`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
