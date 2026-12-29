import "./validation-environment";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { GET as getEmployeePerformance } from "../src/app/api/identity/staff/performance/route";
import { GET as getEmployeeOverview } from "../src/app/api/identity/staff/overview/route";
import { GET as getStaffMe } from "../src/app/api/identity/staff/me/route";
import { POST as adjustInventory } from "../src/app/api/inventory/adjust/route";
import { accessWizardExtraGroups, accessWizardMenus, actionLabels, wizardLanding, wizardSaleToolAllowed, wizardSectionAllowed } from "../src/lib/identity/workspace-access";
import { navigationItems } from "../src/lib/tradeos/constants";
import { personalSalesCustomerScope } from "../src/lib/sales/authorization";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { can, evaluateAction, type ActionActor } from "../src/lib/identity/action-authorization";
import { requireWizardAction } from "../src/lib/identity/action-cutover";
import { browserCreateAttempt } from "../src/lib/identity/browser-create-approval";
import type { ActorContext } from "../src/lib/identity/types";
import { newEmployeeGrant } from "../src/lib/identity/employee-access-grants";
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

// Access wizard menu detail: every sidebar menu is listed, every delegable
// registry action is tickable exactly once (under its menu or an extra
// group), every action has a plain label, and each menu tick opens that
// menu — purchases view/create/return/review and expenses view/create
// included.
assert.deepEqual(accessWizardMenus.map((menu) => menu.section), navigationItems.map((item) => item.id),
  "Wizard lists every sidebar menu in sidebar order");
const wizardActions = [
  ...accessWizardMenus.flatMap((menu) => menu.actions),
  ...accessWizardExtraGroups.flatMap((group) => group.actions),
];
assert.deepEqual([...wizardActions].sort(), [...delegableActions()].sort(),
  "Every delegable action appears in the wizard exactly once");
for (const action of delegableActions()) {
  assert.ok(actionLabels[action], `Wizard label for ${action}`);
}
const menuBySection = new Map(accessWizardMenus.map((menu) => [menu.section, menu]));
assert.deepEqual(menuBySection.get("purchases")?.actions,
  ["purchases.view", "purchases.create", "purchases.return", "purchases.review_expenses"]);
assert.deepEqual(menuBySection.get("expenses")?.actions, ["expenses.view", "expenses.create"]);
for (const menu of accessWizardMenus) {
  if (menu.alwaysVisible) {
    assert.equal(wizardSectionAllowed([], menu.section), true, `${menu.label} always visible`);
  } else if (menu.ownerOnly) {
    assert.deepEqual(menu.actions, [], `${menu.label} is owner-only with no ticks`);
    assert.equal(wizardSectionAllowed(delegableActions(), menu.section), false, `${menu.label} never opens for an employee`);
  } else if (menu.actions.length > 0) {
    assert.equal(wizardSectionAllowed([], menu.section), false, `${menu.label} closed with no ticks`);
    for (const action of menu.actions) {
      assert.equal(wizardSectionAllowed([action], menu.section), true, `${action} opens ${menu.label}`);
    }
  }
}
assert.equal(wizardSectionAllowed(["customers.view"], "customer-credit"), true, "Customer Credit opens with Customers view");
assert.equal(wizardSectionAllowed(["products.view"], "inventory"), true, "Existing Products view grant still opens Inventory");
assert.equal(wizardSectionAllowed(["expenses.view"], "expenses"), true, "Expenses view tick opens Expenses without create");
assert.equal(wizardLanding(["brands.view"]), "/", "A menu-only grant lands in the main workspace");
assert.equal(evaluateAction(actor, "sales.create", employee, { settings: { auto_approve: true } }).reason, "invalid_settings");
assert.equal(evaluateAction(actor, "sales.create", employee, { settings: { customer_scope: "assigned", auto_approve: false } }).reason, "scope_missing");
assert.equal(evaluateAction(actor, "sales.view_all", employee, { settings: { customer_scope: "assigned" } }, { customerRange: "all" }).reason, "scope_denied");
assert.equal(evaluateAction(actor, "collections.view", employee, { settings: { collection_scope: "own" } }, { collectionRange: "all" }).reason, "scope_denied");
assert.equal(evaluateAction(actor, "collections.create", employee, { settings: { collection_scope: "all", auto_approve: false } }, { collectionRange: "all" }).allowed, true);
assert.equal(evaluateAction(actor, "collections.view", employee, { settings: { collection_scope: "own", auto_approve: false } }, { collectionRange: "own" }).reason, "invalid_settings");

const browserInput = { organization_id: org, name: "Fixture product" };
const firstBrowserAttempt = browserCreateAttempt(null, actor.profileId, browserInput);
assert.equal(browserCreateAttempt(firstBrowserAttempt, actor.profileId, { ...browserInput, updated_at: "2026-12-24T12:00:00Z" }).key, firstBrowserAttempt.key);
assert.notEqual(browserCreateAttempt(firstBrowserAttempt, actor.profileId, { ...browserInput, name: "Updated" }).key, firstBrowserAttempt.key);
assert.notEqual(browserCreateAttempt(firstBrowserAttempt, "other-profile", browserInput).key, firstBrowserAttempt.key);
assert.notEqual(browserCreateAttempt(null, actor.profileId, browserInput).key, firstBrowserAttempt.key);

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

async function checkHttpGrants() {
  const previousFetch = globalThis.fetch;
  const previousFlag = process.env.EMPLOYEE_ACTION_CUTOVER;
  const salesman: ActorContext = { ...actor, email: "employee@example.test", role: "salesman" };
  const legacy = async () => { throw new Error("Enforced routes must not fall back to legacy permissions."); };
  let mode: "no-grant" | "granted" | "owner" | "unavailable" | "all-customers" = "no-grant";
  process.env.EMPLOYEE_ACTION_CUTOVER = "1";
  try {
    globalThis.fetch = async (input, init) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      assert.equal(url.origin, process.env.NEXT_PUBLIC_SUPABASE_URL);
      if (url.pathname === "/auth/v1/user") return Response.json({ id: actor.profileId });
      if (url.pathname === "/rest/v1/profiles") {
        return Response.json({ id: actor.profileId, organization_id: org, is_active: true, role: mode === "owner" ? "owner" : "salesman" });
      }
      assert.equal(url.pathname, "/rest/v1/rpc/current_employee_action_grant");
      assert.equal(req.headers.get("authorization"), "Bearer fixture-token");
      const payload = await req.json() as { p_org: string; p_action: ActionId };
      assert.equal(payload.p_org, org);
      if (mode === "unavailable") return Response.json({ code: "PGRST202", message: "Fixture RPC unavailable" }, { status: 404 });
      const grant = mode === "granted" ? newEmployeeGrant(payload.p_action) :
        mode === "all-customers" && payload.p_action === "sales.view_own" ? { settings: { customer_scope: "all" } } : null;
      return Response.json({ employee, grant });
    };
    for (const action of all) {
      for (mode of ["no-grant", "granted", "owner"] as const) {
        const request = new Request("https://example.test/api/action", { headers: { Authorization: "Bearer fixture-token" } });
        const result = await requireWizardAction(request, action, legacy, { customerRange: "assigned", collectionRange: "own" });
        const access = actionDefinition(action).access;
        assert.equal(result.allowed, mode === "owner" || access === "intrinsic" || (mode === "granted" && access === "delegable"), `${mode} ${action}`);
      }
    }
    mode = "unavailable";
    const missing = await requireWizardAction(new Request("https://example.test/api/action", {
      headers: { Authorization: "Bearer fixture-token" },
    }), "customers.view", legacy);
    assert.equal(missing.allowed, false);
    assert.equal(missing.status, 503);
    const request = (path: string) => new NextRequest(`https://example.test${path}`, { headers: { Authorization: "Bearer fixture-token" } });
    mode = "no-grant";
    assert.deepEqual(await (await getEmployeeOverview(request("/api/identity/staff/overview?view=customers"))).json(), { ok: true, customers: [] });
    assert.deepEqual(await (await getEmployeePerformance(request("/api/identity/staff/performance"))).json(), { ok: true, sales: [], customers: [] });
    assert.equal(await personalSalesCustomerScope(request("/api/identity/staff/overview"), salesman), "none");
    mode = "granted";
    assert.equal(await personalSalesCustomerScope(request("/api/identity/staff/overview"), salesman), "assigned");
    mode = "all-customers";
    assert.equal(await personalSalesCustomerScope(request("/api/identity/staff/overview"), salesman), "all");
  } finally {
    globalThis.fetch = previousFetch;
    if (previousFlag === undefined) delete process.env.EMPLOYEE_ACTION_CUTOVER;
    else process.env.EMPLOYEE_ACTION_CUTOVER = previousFlag;
  }
}

async function checkWorkspaceGrantSurfaces() {
  const previousFetch = globalThis.fetch;
  const previousFlag = process.env.EMPLOYEE_ACTION_CUTOVER;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  Object.assign(process.env, { SUPABASE_SERVICE_ROLE_KEY: "fixture-server-key" });
  process.env.EMPLOYEE_ACTION_CUTOVER = "1";
  let granted = false;
  let stockWrites = 0;
  try {
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      assert.equal(url.origin, process.env.NEXT_PUBLIC_SUPABASE_URL);
      switch (url.pathname) {
        case "/auth/v1/user": return Response.json({ id: actor.profileId });
        case "/rest/v1/profiles": return Response.json({ id: actor.profileId, organization_id: org, is_active: true, role: "salesman" });
        case "/rest/v1/employees": return Response.json({ ...employee, action_access_revision: 0 });
        case "/rest/v1/organizations": return Response.json({ name: "Fixture" });
        case "/rest/v1/staff_permissions":
          return Response.json({ granted_sections: granted ? [] : ["sales", "purchases", "inventory"], can_manage_inventory: !granted });
        case "/rest/v1/employee_action_grants":
          assert.equal(url.searchParams.get("organization_id"), `eq.${org}`);
          assert.equal(url.searchParams.get("employee_id"), `eq.${employee.id}`);
          return Response.json(granted ? [newEmployeeGrant("sales.create"), newEmployeeGrant("sales.view_own"), newEmployeeGrant("inventory.adjust")] : []);
        case "/rest/v1/rpc/current_employee_action_grant":
          return Response.json({ employee, grant: granted ? newEmployeeGrant("inventory.adjust") : null });
        case "/rest/v1/rpc/adjust_inventory":
          assert.equal((await request.json()).p_organization_id, org);
          stockWrites += 1;
          return Response.json("fixture-adjustment");
        default: throw new Error(`Unexpected fixture request: ${url.pathname}`);
      }
    };
    const request = (path: string, body?: Record<string, unknown>) => new NextRequest(`https://example.test${path}`, {
      headers: { Authorization: "Bearer fixture-token" }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
    for (granted of [false, true]) {
      const response = await getStaffMe(request("/api/identity/staff/me"));
      assert.equal(response.status, 200);
      const { me } = await response.json();
      assert.equal(me.permissions, null);
      assert.equal(me.workspaceAccess.mode, "wizard");
      const { actions } = me.workspaceAccess;
      assert.equal(wizardSectionAllowed(actions, "sales"), granted, "Main sidebar reads wizard grants");
      assert.equal(wizardSectionAllowed(actions, "inventory"), granted, "Inventory sidebar reads wizard grants");
      assert.equal(wizardSectionAllowed(actions, "purchases"), false, "A legacy Purchases tick does not open Purchases");
      assert.equal(wizardSaleToolAllowed(actions, "invoice"), granted, "Invoice tab reads the create grant");
      assert.equal(wizardSaleToolAllowed(actions, "history"), granted, "History reads the view grant");
      assert.equal(wizardSaleToolAllowed(actions, "returns"), false, "Returns need their own grant");
      assert.equal(wizardLanding(actions), granted ? "/" : "/salesman", "Landing reads the same business grants");
      const adjust = await adjustInventory(request("/api/inventory/adjust", { productId: employeeId, quantityDelta: 1, reason: "Opening stock" }));
      assert.equal(adjust.status, granted ? 200 : 403);
    }
    assert.equal(stockWrites, 1);
    assert.equal(wizardSaleToolAllowed(["sales.view_all"], "invoice"), false);
    assert.equal(wizardSaleToolAllowed(["sales.create"], "history"), false);
    assert.equal(wizardLanding(["attendance.view_own", "routes.view_own"]), "/salesman", "Personal grants keep the employee landing");
    const home = readFileSync("src/app/page.tsx", "utf8");
    assert.match(home, /wizardLanding\(workspaceAccess\.actions\)/);
    assert.match(home, /wizardSectionAllowed\(workspaceAccess\.actions, sectionId\)/);
    assert.match(home, /wizardSaleToolAllowed\(workspaceAccess\.actions, tool\)/);
    assert.match(home, /openingStock > 0 && !canManageInventory/);
    console.log("Wizard sidebar, Sales tabs, landing and opening-stock grant/deny checks passed.");
  } finally {
    globalThis.fetch = previousFetch;
    if (previousFlag === undefined) delete process.env.EMPLOYEE_ACTION_CUTOVER;
    else process.env.EMPLOYEE_ACTION_CUTOVER = previousFlag;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else Object.assign(process.env, { SUPABASE_SERVICE_ROLE_KEY: previousKey });
  }
}

async function checkCutoverSql() {
  const db = new PGlite();
  const profile = "30000000-0000-4000-8000-000000000001";
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select current_setting('test.profile')::uuid $$;
      create table organizations(id uuid primary key);
      create table profiles(id uuid, organization_id uuid, role text, is_active boolean);
      create table employees(id uuid, organization_id uuid, profile_id uuid, status text, is_active boolean, action_access_revision integer);
      create table staff_permissions(profile_id uuid, organization_id uuid, granted_sections text[],can_create_sales boolean);
      create table products(id int, organization_id uuid, is_active boolean default true);
      create table expenses(id int, organization_id uuid);
      alter table products enable row level security; alter table expenses enable row level security;
      create policy products_legacy on products for all to authenticated using(true) with check(true);
      create policy expenses_legacy on expenses for all to authenticated using(true) with check(true);
      grant select,insert,update,delete on products,expenses to authenticated;
      insert into organizations values ('${org}'), ('${otherOrg}');
      insert into profiles values ('${profile}','${org}','salesman',true);
      insert into employees values ('${employeeId}','${org}','${profile}','active',true,1);
      insert into staff_permissions values ('${profile}','${org}',array['sales','sales:configured','sales:invoice','customer-credit'],false);
      insert into products (id,organization_id) values (1,'${org}');
    `);
    await db.exec(readFileSync("src/lib/migrations/20261213_employee_action_permissions.sql", "utf8"));
    await db.exec(readFileSync("src/lib/migrations/20261226_employee_action_route_cutover.sql", "utf8"));
    const map = (await db.query<{ action_id: string }>("select action_id from employee_legacy_grant_candidates")).rows.map(row => row.action_id);
    assert.deepEqual(map.sort(), ["customers.view", "sales.create"]);
    await db.exec("update staff_permissions set granted_sections = '{}', can_create_sales = true");
    assert.deepEqual((await db.query("select action_id from employee_legacy_grant_candidates")).rows, []);
    await db.exec("update staff_permissions set granted_sections = array['sales','sales:configured','sales:invoice','customer-credit']");
    await assert.rejects(db.query("select apply_reviewed_legacy_employee_grants($1,$2,1,array['customers.delete'])", [org, employeeId]), { code: "22023" });
    await db.exec(`set role authenticated; set test.profile='${profile}'`);
    assert.equal((await db.query("select id from products")).rows.length, 1, "pilot off preserves legacy reads");
    assert.deepEqual((await db.query("select current_employee_action_grant($1,'products.view') as grant", [otherOrg])).rows, [{ grant: null }]);
    await assert.rejects(db.query("select * from employee_legacy_grant_candidates"), { code: "42501" });
    await assert.rejects(db.query("select apply_reviewed_legacy_employee_grants($1,$2,1,array['sales.create'])", [org, employeeId]), { code: "42501" });
    await db.exec("reset role");
    await db.query("insert into employee_action_cutover_orgs values ($1)", [org]);
    await db.exec("set role authenticated");
    assert.equal((await db.query("select id from products")).rows.length, 0);
    await assert.rejects(db.query("insert into products (id,organization_id) values (2,$1)", [org]), { code: "42501" });
    await db.exec("reset role");
    await db.query("insert into employee_action_grants values ($1,$2,'products.view','{}'),($1,$2,'products.create','{\"auto_approve\":false}')", [org, employeeId]);
    await db.exec("set role authenticated");
    assert.equal((await db.query("select id from products")).rows.length, 1);
    await assert.rejects(db.query("insert into products (id,organization_id) values (2,$1)", [org]), { code: "42501" });
    await db.exec("reset role");
    await db.query("insert into employee_action_grants values ($1,$2,'products.delete','{}')", [org, employeeId]);
    await db.exec("set role authenticated");
    await assert.rejects(db.query("update products set id=2, is_active=false where id=1"), { code: "42501" });
    assert.deepEqual((await db.query("update products set is_active=false where id=1 returning id")).rows, [{ id: 1 }]);
  } finally {
    await db.close();
  }
}

async function main() {
  await checkServiceLookup();
  await checkHttpGrants();
  await checkWorkspaceGrantSurfaces();
  await checkSql();
  await checkCutoverSql();
  console.log(`PASS employee permissions: ${all.length} action matrix, ${wiredRoutes} shadow routes, report, and SQL privileges`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
