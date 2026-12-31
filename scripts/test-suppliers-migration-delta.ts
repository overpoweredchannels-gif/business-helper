import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

// PGlite stub: only the objects the final-choices delta references,
// shaped as in the earlier migration/base. Applies the delta twice,
// then exercises damaged returns, late transport, unresolved queue,
// direct-batch FIFO and the settle/recovery RPCs.
const ORG = "11111111-1111-1111-1111-111111111111";
const PROD = "22222222-2222-2222-2222-222222222222";
const ACCT = "33333333-3333-3333-3333-333333333333";
const PURCH = "44444444-4444-4444-4444-444444444444";
const SALE = "55555555-5555-5555-5555-555555555555";
const RET = "66666666-6666-6666-6666-666666666666";
const RET2 = "77777777-7777-7777-7777-777777777777";

async function main() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create table public.organizations(id uuid primary key);
    create table public.profiles(id uuid primary key, organization_id uuid, role text, is_active boolean);
    create table public.products(id uuid primary key, organization_id uuid, current_stock numeric);
    create table public.payment_accounts(id uuid, organization_id uuid, currency text,
      is_enabled boolean default true, archived_at timestamptz, unique(organization_id,id));
    create table public.purchase_transactions(id uuid primary key, organization_id uuid);
    create table public.purchase_items(id uuid primary key default gen_random_uuid(),
      purchase_transaction_id uuid, product_id uuid, batch_number text, quantity numeric,
      purchase_price numeric, landed_unit_cost numeric, created_at timestamptz default now());
    create table public.sales_transactions(id uuid primary key, organization_id uuid, status text default 'completed');
    create table public.sales_items(id uuid primary key default gen_random_uuid(),
      sales_transaction_id uuid, product_id uuid, quantity numeric);
    create table public.sales_returns(id uuid primary key, organization_id uuid,
      return_number text, return_date date, status text default 'confirmed',
      sales_transaction_id uuid, refund_status text, refund_amount numeric,
      refund_method text, refund_recovery_status text, created_at timestamptz default now());
    create table public.sales_return_items(id uuid primary key default gen_random_uuid(),
      sales_return_id uuid, organization_id uuid, product_id uuid, quantity numeric,
      unit_mode text default 'main', batch_number text, expiry_date date,
      condition text not null default 'sellable', created_at timestamptz default now());
    create table public.inventory_transactions(id uuid primary key default gen_random_uuid(),
      organization_id uuid, product_id uuid, movement_type text, quantity_delta numeric,
      batch_number text, expiry_date date, reason text, reference_type text,
      reference_id uuid, created_at timestamptz default now());
    create table public.inventory_batch_allocations(id uuid primary key default gen_random_uuid(),
      organization_id uuid, product_id uuid, purchase_item_id uuid, batch_number text,
      sales_item_id uuid, sales_transaction_id uuid, quantity numeric,
      quantity_restored numeric not null default 0, unit_cost numeric,
      cost_unknown boolean not null default false, created_at timestamptz default now());
    create table public.refund_settlements(id uuid primary key default gen_random_uuid(),
      organization_id uuid, sales_return_id uuid, amount numeric, method text,
      status text default 'recorded', recovery_status text not null default 'not_applicable');
    create table public.expenses(id uuid primary key default gen_random_uuid(),
      organization_id uuid, amount numeric, purchase_transaction_id uuid,
      payee_type text, reimbursement_status text, capitalised boolean not null default false,
      payment_account_id uuid, account_currency text, account_amount numeric,
      exchange_rate numeric, created_at timestamptz default now());
    create view public.direct_stock_batches as
      select organization_id, product_id, batch_number, quantity_delta as received_qty,
        expiry_date, reason, created_at as received_at
      from public.inventory_transactions
      where movement_type='adjustment_in' and quantity_delta>0 and batch_number is not null;
    -- Stub of the 20260928 writer: zero deltas change nothing, no movement.
    create function public.apply_sales_return_inventory_changes(p_changes jsonb)
    returns void language plpgsql as $$
    declare c record;
    begin
      for c in select * from jsonb_to_recordset(p_changes) as x(
        organization_id uuid, product_id uuid, reference_id uuid,
        signed_quantity numeric, unit_mode text, batch_number text,
        expiry_date date, created_at timestamptz) loop
        if c.signed_quantity <> 0 then
          update public.products set current_stock = current_stock + c.signed_quantity
            where id = c.product_id and organization_id = c.organization_id;
          insert into public.inventory_transactions(organization_id, product_id,
            movement_type, quantity_delta, batch_number, reference_type, reference_id)
          values(c.organization_id, c.product_id, 'return_in', c.signed_quantity,
            c.batch_number, 'sales_return', c.reference_id);
        end if;
      end loop;
    end $$;
    insert into public.organizations values('${ORG}');
    insert into public.products values('${PROD}','${ORG}',100);
    insert into public.payment_accounts values('${ACCT}','${ORG}','PKR',true,null);
    insert into public.purchase_transactions values('${PURCH}','${ORG}');
    insert into public.purchase_items(purchase_transaction_id,product_id,batch_number,quantity,purchase_price,created_at)
      values('${PURCH}','${PROD}','B-1',50,1,'2026-12-02');
    insert into public.inventory_transactions(organization_id,product_id,movement_type,quantity_delta,batch_number,reason,created_at)
      values('${ORG}','${PROD}','adjustment_in',10,'ADJ-1','opening','2026-12-01');
    insert into public.sales_transactions values('${SALE}','${ORG}','completed');
  `);

  const sql = readFileSync(
    "src/lib/migrations/20261231_refund_traceability_landed_cost.sql", "utf8");
  const marker = "-- ── Final choices delta (Umair approved 31 Dec 2026) ──";
  const delta = sql.slice(sql.indexOf(marker));
  assert.ok(delta.length > 1000, "delta section found");
  await db.exec(delta);
  await db.exec(delta); // idempotent re-apply

  const q = async (s: string) => (await db.query(s)).rows as Record<string, unknown>[];
  const one = async (s: string) => (await q(s))[0];

  // 4) Direct batch (older) consumed before purchase batch, cost unknown.
  await db.exec(`insert into public.sales_items(sales_transaction_id,product_id,quantity)
    values('${SALE}','${PROD}',15)`);
  const allocs = await q(`select batch_number, quantity::float8 q, unit_cost::float8 c,
    cost_unknown, purchase_item_id is null as no_purchase
    from public.inventory_batch_allocations order by created_at, batch_number`);
  assert.deepEqual(allocs.map((a) => [a.batch_number, a.q]), [["ADJ-1", 10], ["B-1", 5]]);
  assert.equal(allocs[0].c, null); assert.equal(allocs[0].cost_unknown, true);
  assert.equal(allocs[0].no_purchase, true); assert.equal(allocs[1].c, 1);

  // 2) Late transport: 5 of 50 sold -> 20 splits 18 remaining / 2 sold COGS.
  await db.exec(`insert into public.expenses(organization_id,amount,purchase_transaction_id,capitalised,payee_type)
    values('${ORG}',20,'${PURCH}',true,'transporter_paid')`);
  await db.exec(`insert into public.expenses(organization_id,amount,purchase_transaction_id,capitalised)
    values('${ORG}',99,'${PURCH}',false)`);
  const adj = await q(`select total_amount::float8 t, remaining_stock_amount::float8 r,
    sold_cogs_amount::float8 s from public.purchase_cost_adjustments`);
  assert.deepEqual(adj, [{ t: 20, r: 18, s: 2 }]);

  // 1) Damaged return line adds no sellable stock, restores no batch.
  await db.exec(`insert into public.sales_returns(id,organization_id,return_number,return_date,sales_transaction_id,refund_recovery_status)
    values('${RET}','${ORG}','SR-1','2026-12-31','${SALE}','pending')`);
  await db.exec(`insert into public.sales_return_items(sales_return_id,organization_id,product_id,quantity,batch_number,condition)
    values('${RET}','${ORG}','${PROD}',3,'B-1','sellable'),('${RET}','${ORG}','${PROD}',2,'B-1','damaged')`);
  assert.equal((await one(`select current_stock::float8 s from public.products`)).s, 103);
  assert.equal((await one(`select sum(quantity_restored)::float8 r from public.inventory_batch_allocations`)).r, 3);
  assert.deepEqual(await q(`select batch_number, qty::float8 q, return_number
    from public.damaged_return_stock`), [{ batch_number: "B-1", q: 2, return_number: "SR-1" }]);

  // Condition flip sellable<->damaged moves stock both ways.
  await db.exec(`update public.sales_return_items set condition='sellable' where condition='damaged'`);
  assert.equal((await one(`select current_stock::float8 s from public.products`)).s, 105);
  await db.exec(`update public.sales_return_items set condition='damaged' where quantity=2`);
  assert.equal((await one(`select current_stock::float8 s from public.products`)).s, 103);

  // Cancel reverses sellable only; damaged view empties; delete is inert.
  await db.exec(`update public.sales_returns set status='cancelled' where id='${RET}'`);
  assert.equal((await one(`select current_stock::float8 s from public.products`)).s, 100);
  assert.equal((await q(`select * from public.damaged_return_stock`)).length, 0);
  await db.exec(`delete from public.sales_return_items where sales_return_id='${RET}'`);
  assert.equal((await one(`select current_stock::float8 s from public.products`)).s, 100);

  // Delete on a confirmed return reverses sellable only.
  await db.exec(`insert into public.sales_returns(id,organization_id,return_number,return_date,sales_transaction_id)
    values('${RET2}','${ORG}','SR-2','2026-12-31','${SALE}')`);
  await db.exec(`insert into public.sales_return_items(sales_return_id,organization_id,product_id,quantity,condition)
    values('${RET2}','${ORG}','${PROD}',1,'sellable'),('${RET2}','${ORG}','${PROD}',1,'damaged')`);
  assert.equal((await one(`select current_stock::float8 s from public.products`)).s, 101);
  await db.exec(`delete from public.sales_return_items where sales_return_id='${RET2}'`);
  assert.equal((await one(`select current_stock::float8 s from public.products`)).s, 100);

  // 3) Oversell remainder queues as unresolved; direct batch already there.
  await db.exec(`insert into public.sales_items(sales_transaction_id,product_id,quantity)
    values('${SALE}','${PROD}',100)`);
  const unres = await one(`select qty::float8 q from public.unresolved_cost_sales
    where sales_transaction_id='${SALE}'`);
  // ADJ-1 net 10-3 restored+... restored 3+1=4 against oldest allocations;
  // unresolved = direct net + oversell remainder beyond B-1 remaining.
  assert.ok(Number(unres.q) > 50, `unresolved queue holds oversell, got ${unres.q}`);

  // 5) Recovery + settle RPCs (service path: auth.uid() null).
  await db.exec(`insert into public.refund_settlements(organization_id,sales_return_id,amount,method,status,recovery_status)
    values('${ORG}','${RET}',500,'cash','reversed','pending')`);
  assert.equal((await one(`select public.mark_refund_recovered('${ORG}','${RET}') ok`)).ok, true);
  assert.equal((await one(`select public.mark_refund_recovered('${ORG}','${RET}') ok`)).ok, true);
  assert.equal((await one(`select refund_recovery_status s from public.sales_returns where id='${RET}'`)).s, "recovered");
  assert.equal((await one(`select recovery_status s from public.refund_settlements`)).s, "recovered");

  const emp = await one(`insert into public.expenses(organization_id,amount,payee_type,reimbursement_status,capitalised)
    values('${ORG}',700,'employee_paid','pending',true) returning id`);
  assert.equal((await one(`select public.settle_purchase_expense('${ORG}','${emp.id}','${ACCT}') ok`)).ok, true);
  const empRow = await one(`select reimbursement_status r, payment_account_id a,
    account_currency c, account_amount::float8 amt, settled_at is not null as settled
    from public.expenses where id='${emp.id}'`);
  assert.deepEqual(empRow, { r: "paid", a: ACCT, c: "PKR", amt: 700, settled: true });

  const trn = await one(`insert into public.expenses(organization_id,amount,payee_type,capitalised)
    values('${ORG}',900,'transporter_invoiced',true) returning id`);
  assert.equal((await one(`select public.settle_purchase_expense('${ORG}','${trn.id}',null) ok`)).ok, true);
  const trnRow = await one(`select payee_type p, payment_account_id a,
    settled_at is not null as settled from public.expenses where id='${trn.id}'`);
  assert.deepEqual(trnRow, { p: "transporter_invoiced", a: null, settled: true });

  const sup = await one(`insert into public.expenses(organization_id,amount,payee_type,capitalised)
    values('${ORG}',100,'supplier_billed',true) returning id`);
  await assert.rejects(db.query(`select public.settle_purchase_expense('${ORG}','${sup.id}',null)`));

  // Delta re-apply after data: no duplicate adjustment, objects intact.
  await db.exec(delta);
  assert.equal((await q(`select * from public.purchase_cost_adjustments`)).length, 1);

  await db.close();
  console.log("test-suppliers-migration-delta PASS: delta double-applies; damaged returns add no sellable stock/batch restore; late transport 20 = 18 remaining + 2 sold COGS; direct batch FIFO first at unknown cost; oversell queued unresolved; recovery/settle RPCs idempotent.");
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
