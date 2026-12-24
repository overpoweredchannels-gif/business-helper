import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readCustomerCredit } from "../src/lib/accounting/customer-credit-read";
import { scopeBusinessCustomerData } from "../src/lib/brain/supabase-loader";
import type { MemoryWriterRawData } from "../src/lib/brain/contracts/memory";
import { customerReadScope, intersectCustomerIds, readCustomerBatches } from "../src/lib/sales/customer-read-scope";

async function main() {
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
  } finally {
    await db.close();
  }
  console.log("Customer Credit scope passed: employee 2 of 29, owner 29, unassigned account empty, payment and allocation scope, and direct balance function access denied.");
}

void main().catch(error => { console.error(error); process.exitCode = 1; });
