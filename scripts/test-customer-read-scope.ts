import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pinAssignment, routePins, withinTerritoryRadius } from "../src/lib/sales/route-pins";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readCustomerCredit } from "../src/lib/accounting/customer-credit-read";
import { scopeBusinessCustomerData } from "../src/lib/brain/supabase-loader";
import type { MemoryWriterRawData } from "../src/lib/brain/contracts/memory";
import { customerReadScope, intersectCustomerIds, readCustomerBatches } from "../src/lib/sales/customer-read-scope";
import { routeCustomersForAssignmentScope } from "../src/lib/sales/salesman-workspace-service";
import { newEmployeeGrant, parseEmployeeGrants } from "../src/lib/identity/employee-access-grants";
import { delegableActions } from "../src/lib/identity/permission-actions";
import { assignmentRepairOptions, resolveDirectoryTerritories, effectiveEmployeeTerritory, groupCustomersByArea, savedCustomerPin } from "../src/lib/sales/employee-territory";

async function main() {
  const kharian = { id: "k", name: "KHARIAN CHOWK" };
  const lalamusa = { id: "l", name: "Lalamusa" };
  const route = { id: "r", territory_id: lalamusa.id, assigned_salesman_id: "employee", is_active: true };
  const assignment = { id: "employee", assigned_territory_id: kharian.id, assigned_route_id: route.id };
  const directoryArea = (row: typeof assignment & { customer_assignment_mode?: string }, routes = [route]) =>
    resolveDirectoryTerritories([row], [kharian, lalamusa], routes).get(row.id);
  assert.deepEqual(directoryArea(assignment), effectiveEmployeeTerritory(kharian, lalamusa));
  assert.deepEqual(assignmentRepairOptions(kharian.id, route, lalamusa), { mismatch: true, matchingTerritory: lalamusa });
  assert.equal(assignmentRepairOptions(lalamusa.id, route, lalamusa).mismatch, false);
  assert.equal(assignmentRepairOptions(kharian.id, undefined, undefined).mismatch, false);
  assert.equal(assignmentRepairOptions("", route, lalamusa).mismatch, true);
  assert.deepEqual(groupCustomersByArea([{ id: "two", area: "Market", city: "Lalamusa" }, { id: "seven", area: "Station", city: "Lalamusa" }, { id: "three", area: " market ", city: "Lalamusa" }]).map(group => [group.name, group.customers.map(customer => customer.id)]),
    [["Market, Lalamusa", ["two", "three"]], ["Station, Lalamusa", ["seven"]]]);
  assert.equal(savedCustomerPin(32.7, 73.9), "https://www.google.com/maps/search/?api=1&query=32.7%2C73.9");
  assert.equal(savedCustomerPin(0, 0), "https://www.google.com/maps/search/?api=1&query=0%2C0");
  const area = { centerLat: 32.7, centerLng: 73.9, radiusKm: 3 };
  assert.equal(withinTerritoryRadius(area, 32.71, 73.91), true, "pin inside 3 km territory radius");
  assert.equal(withinTerritoryRadius(area, 32.8, 74.0), false, "pin outside territory radius is rejected");
  assert.equal(withinTerritoryRadius({ ...area, radiusKm: 2 }, 32.72, 73.9), false, "2 km radius is tighter");
  assert.equal(savedCustomerPin(null, 73.9), null);
  assert.equal(savedCustomerPin(93, 73.9), null);
  assert.deepEqual(directoryArea({ ...assignment, assigned_territory_id: "", assigned_route_id: "" }), lalamusa);
  assert.equal(directoryArea({ ...assignment, assigned_territory_id: "", assigned_route_id: "", customer_assignment_mode: "selected" }), null);
  assert.equal(directoryArea({ ...assignment, assigned_territory_id: "", assigned_route_id: "" }, [route, { ...route, id: "another" }]), null);
  assert.deepEqual(routeCustomersForAssignmentScope([], ["two", "seven"], "selected"), []);
  assert.deepEqual(routeCustomersForAssignmentScope([], ["two", "seven"]), ["two", "seven"]);
  assert.deepEqual(parseEmployeeGrants(delegableActions().map(action => newEmployeeGrant(action)))?.length, delegableActions().length);
  assert.equal(parseEmployeeGrants([{ action_id: "permissions.manage", settings: {} }]), null);
  assert.equal(parseEmployeeGrants([{ action_id: "collections.create", settings: { collection_scope: "own" } }]), null);
  assert.equal(parseEmployeeGrants([newEmployeeGrant("collections.view"), newEmployeeGrant("collections.view")]), null);
  const employee = { isOwner: false, profileId: "employee", organizationId: "workspace" };
  const loader = async () => ({ employee: { status: "active" }, eligibleCustomerIds: ["two", "seven"], customers: [], territory: null, routeTerritory: null, route: null, stops: [] });
  assert.deepEqual(await customerReadScope(employee, loader), ["two", "seven"]);
  assert.equal(await customerReadScope({ ...employee, isOwner: true }, async () => { throw new Error("Owner must not use assignment lookup"); }), null);
  assert.deepEqual(await customerReadScope(employee, async () => null), []);
  assert.deepEqual(await customerReadScope(employee, async () => ({ ...await loader(), employee: { status: "inactive" } })), []);
  assert.deepEqual(intersectCustomerIds(["two", "seven"], ["one", "two"]), ["two"]);
  assert.deepEqual(intersectCustomerIds(["two", "seven"], ["one"]), []);
  assert.deepEqual(await readCustomerBatches([], () => { throw new Error("Empty scope must never query"); }), { data: [], error: null });

  const ledger = {
    customers: [{ id: "two", organization_id: "workspace", customer_name: "Assigned" }, { id: "one", organization_id: "workspace", customer_name: "Hidden" }],
    sales_transactions: [{ id: "invoice", organization_id: "workspace", customer_id: "two", total_amount: 150, payment_type: "credit", status: "confirmed", created_at: "2026-12-23" }, { id: "other", organization_id: "workspace", customer_id: "one", total_amount: 500, payment_type: "credit" }],
    customer_payments: [{ id: "payment", organization_id: "workspace", customer_id: "two", amount: 50 }],
    sales_returns: [], customer_payment_allocations: [], sales_return_items: [],
  } satisfies Record<string, Array<Record<string, unknown>>>;
  const service = { from(table: keyof typeof ledger) {
    let rows: Array<Record<string, unknown>> = ledger[table];
    const query = {
      select() { return query; }, order() { return query; },
      eq(column: string, value: unknown) { rows = rows.filter(row => row[column] === value); return query; },
      in(column: string, values: unknown[]) { rows = rows.filter(row => values.includes(row[column])); return query; },
      range(from: number, to: number) { return Promise.resolve({ data: rows.slice(from, to + 1), error: null }); },
    };
    return query;
  } } as unknown as SupabaseClient;
  const credit = await readCustomerCredit(service, "workspace", ["two", "seven"]);
  assert.deepEqual(credit.map(({ customerId, outstanding }) => [customerId, outstanding]), [["two", 100]]);
  const snapshot = { customers: ledger.customers, salesTransactions: ledger.sales_transactions, customerPayments: ledger.customer_payments, salesItems: [{ sales_transaction_id: "other" }, { sales_transaction_id: "invoice" }], expenses: [{ customer_id: "one" }, { customer_id: "two" }], alerts: [{ title: "Hidden customer" }] } as unknown as MemoryWriterRawData;
  const scopedSnapshot = scopeBusinessCustomerData(snapshot, ["two"]);
  assert.deepEqual(scopedSnapshot.customers.map(row => row.id), ["two"]);
  assert.deepEqual(scopedSnapshot.salesItems.map(row => row.sales_transaction_id), ["invoice"]);
  assert.deepEqual(scopedSnapshot.expenses.map(row => row.customer_id), ["two"]);
  assert.deepEqual(scopedSnapshot.alerts, []);
  assert.equal(scopeBusinessCustomerData(snapshot, null), snapshot);

  const db = new PGlite();
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  try {
    await db.exec(`create role authenticated; create role anon; create role service_role;
      create schema auth; grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
      create table profiles(id uuid, organization_id uuid, role text, is_active boolean);
      create table employees(id uuid, organization_id uuid, profile_id uuid, status text, is_active boolean, assigned_territory_id uuid, assigned_route_id uuid);
      create table sales_routes(id uuid, organization_id uuid, assigned_salesman_id uuid, is_active boolean);
      create table sales_route_stops(route_id uuid, organization_id uuid, customer_id uuid);
      create table customers(id uuid, organization_id uuid, assigned_salesman_id uuid, assigned_territory_id uuid, is_active boolean);
      create table customer_payments(id uuid, organization_id uuid, customer_id uuid);
      create table customer_payment_allocations(id uuid, organization_id uuid, customer_payment_id uuid);
      create function customer_derived_outstanding(uuid) returns numeric language sql as $$ select 1::numeric $$;
      create function recompute_customer_outstanding_balance(uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;
      revoke all on function customer_derived_outstanding(uuid), recompute_customer_outstanding_balance(uuid) from public;
      grant execute on function customer_derived_outstanding(uuid), recompute_customer_outstanding_balance(uuid) to authenticated;
      insert into profiles values ('${id(300)}','${id(200)}','owner',true), ('${id(301)}','${id(200)}','salesman',true), ('${id(302)}','${id(200)}','salesman',true);
      insert into employees values ('${id(401)}','${id(200)}','${id(301)}','active',true,null,null);
      insert into customers select ('00000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,'${id(200)}',case when n in (2,7) then '${id(401)}'::uuid end,null,true from generate_series(1,29) n;
      insert into customers values ('${id(30)}','${id(201)}','${id(401)}',null,true);
      insert into customer_payments select id,organization_id,id from customers;
      insert into customer_payment_allocations select id,organization_id,id from customer_payments;
      ${["customers", "customer_payments", "customer_payment_allocations"].map(table => `alter table ${table} enable row level security;
        grant select on ${table} to authenticated; create policy legacy_tenant_read on ${table} for select to authenticated using (organization_id='${id(200)}');`).join("\n")}
    `);
    await db.exec(readFileSync("src/lib/migrations/20261224_customer_assignment_reads.sql", "utf8"));
    await db.exec(`set role authenticated; set test.uid='${id(301)}'`);
    for (const table of ["customers", "customer_payments", "customer_payment_allocations"]) {
      assert.deepEqual((await db.query(`select id from ${table} order by id`)).rows, [{ id: id(2) }, { id: id(7) }]);
    }
    await assert.rejects(() => db.query(`select customer_derived_outstanding('${id(1)}')`), { code: "42501" });
    await db.exec(`set test.uid='${id(300)}'`);
    assert.equal((await db.query("select id from customers")).rows.length, 29);
    await db.exec(`set test.uid='${id(302)}'`);
    assert.equal((await db.query("select id from customers")).rows.length, 0);
    await db.exec(`reset role;
      create table organizations(id uuid primary key);
      insert into organizations values ('${id(200)}'), ('${id(201)}');
      create table territories(id uuid, organization_id uuid);
      insert into territories values ('${id(500)}','${id(200)}');
      alter table employees add updated_at timestamptz;
      alter table sales_routes add territory_id uuid, add updated_at timestamptz;
      alter table customers add updated_at timestamptz, add outstanding_balance numeric;
      update customers set assigned_territory_id='${id(500)}', outstanding_balance=100 where organization_id='${id(200)}';
      insert into sales_routes (id,organization_id,assigned_salesman_id,is_active,territory_id) values ('${id(501)}','${id(200)}','${id(401)}',true,'${id(500)}');
      insert into sales_route_stops values ('${id(501)}','${id(200)}','${id(2)}'), ('${id(501)}','${id(200)}','${id(7)}');
      alter table customer_payments alter column id set default gen_random_uuid(),
        add amount numeric check (amount <= 100), add payment_date date, add payment_method text, add notes text;
      alter table customer_payment_allocations add sales_transaction_id uuid, add amount numeric;
      create table sales_transactions(id uuid,organization_id uuid,customer_id uuid,total_amount numeric,payment_type text,status text,sale_date date,created_at timestamptz);
      create table customer_visits(id uuid,organization_id uuid,employee_id uuid,customer_id uuid);
      create table collections(id uuid primary key default gen_random_uuid(),organization_id uuid,employee_id uuid,customer_id uuid,visit_id uuid,
        amount numeric,method text,reference_number text,cheque_date date,cheque_bank text,bank_transfer_ref text,
        notes text,status text,approved_at timestamptz,approved_by uuid,updated_at timestamptz);
      grant select, insert, update on collections to authenticated;
      create policy fixture_legacy_collections on collections for all to authenticated using (true) with check (true);
    `);
    for (const path of ["20261213_employee_action_permissions.sql", "20261225_employee_assignment_selection.sql",
      "production_phase9_atomic_collections.sql", "20261225_employee_access_wizard.sql"]) {
      await db.exec(readFileSync(`src/lib/migrations/${path}`, "utf8"));
    }
    // Kotla Arab Ali Khan / 15 villages. Hamza can lose one or all customers
    // without removing any pins from the owner's route.
    await db.exec("begin");
    const pins = routePins(id(501), id(500), [
      ...[2, 7, 7, 8, 9].map(n => ({ route_id: id(501), customer_id: id(n) })),
      { route_id: id(501), customer_id: null }, { route_id: id(502), customer_id: id(3) },
    ], [2, 3, 7, 8, 9].map(n => ({
      id: id(n), customer_name: String(n), assigned_salesman_id: null,
      assigned_territory_id: id(n === 8 ? 502 : 500), is_active: n !== 9,
    })));
    assert.deepEqual(pins.map(pin => pin.id), [id(2), id(7)]);
    for (const excluded of [[], [id(2)], [id(2), id(7)]]) {
      const payload = pinAssignment(pins, excluded);
      assert.equal(payload.assignment_scope, "selected");
      await db.query("select save_employee_assignment($1,$2,$3,$4,$5,$6::uuid[])",
        [id(200), id(401), id(500), id(501), payload.assignment_scope, payload.customer_ids]);
      assert.deepEqual((await db.query("select id from customers where assigned_salesman_id=$1 and organization_id=$2 order by id",
        [id(401), id(200)])).rows, pins.filter(pin => !excluded.includes(pin.id)).map(({ id }) => ({ id })));
      assert.equal((await db.query("select * from sales_route_stops")).rows.length, 2);
      await db.exec(`set local role authenticated; set local test.uid='${id(301)}'`);
      for (const table of ["customers", "customer_payments", "customer_payment_allocations"]) {
        assert.deepEqual((await db.query(`select id from ${table} order by id`)).rows,
          payload.customer_ids.map(id => ({ id })), "Hamza must only read checked customers in " + table);
      }
      await db.exec("reset role");
    }
    await db.exec("rollback");
    const assign = (customers: string[]) => db.query("select save_employee_assignment($1,$2,$3,$4,'selected',$5::uuid[])",
      [id(200), id(401), id(500), id(501), customers]);
    // Hamza-shaped mismatch fixture. Territory 502 models KHARIAN CHOWK,
    // territory 500 models Lalamusa, which owns the lalmusa route.
    await db.exec(`begin;
      insert into territories values ('${id(502)}','${id(200)}');
      update employees set assigned_territory_id='${id(502)}', assigned_route_id='${id(501)}' where id='${id(401)}';
      insert into employees(id,organization_id,profile_id,status,is_active)
      values ('${id(402)}','${id(200)}','${id(302)}','active',true);`);
    await assert.rejects(db.exec(`savepoint wrong_territory;
      select save_employee_assignment('${id(200)}','${id(401)}','${id(502)}','${id(501)}','selected','{}');`), { code: "22023" });
    await db.exec("rollback to savepoint wrong_territory");
    await assign([id(2), id(7)]);
    await db.query("select save_employee_assignment($1,$2,$3,null,'selected',$4::uuid[])",
      [id(200), id(402), id(500), [id(5)]]);
    assert.deepEqual((await db.query("select assigned_territory_id, assigned_route_id from employees order by id")).rows,
      [{ assigned_territory_id: id(500), assigned_route_id: id(501) }, { assigned_territory_id: id(500), assigned_route_id: null }]);
    await db.exec(`set local role authenticated; set local test.uid='${id(301)}'`);
    assert.deepEqual((await db.query("select id from customers order by id")).rows, [{ id: id(2) }, { id: id(7) }]);
    await db.exec(`set local test.uid='${id(302)}'`);
    assert.deepEqual((await db.query("select id from customers order by id")).rows, [{ id: id(5) }]);
    await db.exec("rollback");
    await db.exec("grant update on employees to authenticated");
    await assert.rejects(assign([id(30)]), { code: "22023" });
    await assign([]);
    await db.exec(`set role authenticated; set test.uid='${id(301)}'`);
    assert.deepEqual((await db.query("select id from customers")).rows, []);
    await assert.rejects(db.query("update employees set customer_assignment_mode='route_only'"), { code: "42501" });
    await assert.rejects(db.query("update employees set action_access_revision=1"), { code: "42501" });
    await assert.rejects(db.query("select id from collections"), { code: "42501" });
    await assert.rejects(db.query("insert into collections (amount,method) values (25,'cash')"), { code: "42501" });
    await assert.rejects(db.query("select save_employee_action_access($1,$2,0,'[]')", [id(200),id(401)]), { code: "42501" });
    await assert.rejects(db.query("select save_employee_assignment($1,$2,null,null,'selected','{}')", [id(200),id(401)]), { code: "42501" });
    await db.exec("reset role");
    assert.deepEqual((await db.query("select assigned_route_id,customer_assignment_mode from employees")).rows,
      [{ assigned_route_id: id(501), customer_assignment_mode: "selected" }]);
    await assign([id(2)]);
    const save = (revision: number, grants: unknown[]) => db.query("select save_employee_action_access($1,$2,$3,$4::jsonb) as revision",
      [id(200), id(401), revision, JSON.stringify(grants)]);
    const collectionGrant = (auto: boolean, scope = "own") => ({ action_id: "collections.create", settings: { collection_scope: scope, auto_approve: auto } });
    assert.deepEqual((await save(0, [collectionGrant(false)])).rows, [{ revision: 1 }]);
    assert.deepEqual((await save(0, [])).rows, [{ revision: null }]);
    const record = (customer: string, amount = 20) => db.query<{ record: { status: string } }>(
      "select record_granted_collection($1,$2::jsonb) as record", [id(301), JSON.stringify({
        organization_id: id(200), employee_id: id(401), customer_id: customer, amount, method: "cash",
      })]);
    await assert.rejects(record(id(7)), { code: "42501" });
    assert.equal((await record(id(2))).rows[0].record.status, "pending");
    await save(1, [collectionGrant(true, "all")]);
    assert.equal((await record(id(7))).rows[0].record.status, "approved");
    await assert.rejects(record(id(7), 101), { code: "23514" });
    assert.deepEqual((await db.query("select status, count(*)::int as count from collections group by status order by status")).rows,
      [{ status: "approved", count: 1 }, { status: "pending", count: 1 }]);
    await save(2, []);
    await assert.rejects(record(id(2)), { code: "42501" });
  } finally {
    await db.close();
  }
  console.log("Customer Credit and employee sign-off SQL passed: role scope, explicit empty assignments, stale grant writes, and atomic collection approvals.");
}

void main().catch(error => { console.error(error); process.exitCode = 1; });
