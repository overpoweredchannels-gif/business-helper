import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const uid = (n: number) => `82000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [org, otherOrg, owner, otherOwner, actor, employee, supplier, product, invoice] =
  [1, 2, 3, 4, 5, 6, 7, 8, 9].map(uid);

async function main() {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
      create table organizations(id uuid primary key);
      create table profiles(id uuid primary key,organization_id uuid,role text,is_active boolean default true);
      create table employees(id uuid primary key,organization_id uuid,profile_id uuid,status text,is_active boolean,action_access_revision integer);
      alter table employees add column assigned_route_id uuid, add column assigned_territory_id uuid, add column customer_assignment_mode text;
      create table staff_permissions(profile_id uuid,organization_id uuid,granted_sections text[]);
      create table products(id uuid primary key default gen_random_uuid(),organization_id uuid,name text,unit_type text,is_active boolean default true,
        units_per_pack int,current_stock numeric default 0,updated_at timestamptz default now());
      create table expenses(id uuid primary key default gen_random_uuid(),organization_id uuid,expense_type text,amount numeric,request_key uuid,
        supplier_id uuid,customer_id uuid,purchase_transaction_id uuid,sales_transaction_id uuid);
      create table suppliers(id uuid primary key default gen_random_uuid(),organization_id uuid,supplier_name text, is_active boolean default true);
      create table brands(id uuid primary key,organization_id uuid);
      create table categories(id uuid primary key,organization_id uuid);
      create table customers(id uuid primary key default gen_random_uuid(),organization_id uuid,customer_name text,assigned_salesman_id uuid,assigned_territory_id uuid);
      create table territories(id uuid primary key default gen_random_uuid(),organization_id uuid,name text);
      create table sales_routes(id uuid primary key default gen_random_uuid(),organization_id uuid,territory_id uuid,name text,assigned_salesman_id uuid,is_active boolean default true);
      create table sales_route_stops(id uuid primary key,organization_id uuid,route_id uuid,customer_id uuid);
      create table purchase_orders(id uuid primary key default gen_random_uuid(),organization_id uuid,po_number text,supplier_id uuid,
        order_date date,expected_date date,notes text,status text,created_by_profile_id uuid);
      create table purchase_order_items(id uuid primary key default gen_random_uuid(),purchase_order_id uuid,product_id uuid,
        quantity_ordered numeric,unit_price numeric,unit_mode text,batch_number text,expiry_date date);
      create table sales_transactions(id uuid primary key,organization_id uuid,customer_id uuid);
      create table purchase_transactions(id uuid primary key default gen_random_uuid(),organization_id uuid,created_by_profile_id uuid,
        supplier_id uuid,status text, request_key text);
      create table purchase_items(id uuid primary key default gen_random_uuid(),organization_id uuid,purchase_transaction_id uuid,
        product_id uuid,quantity numeric,unit_mode text);
      create table purchase_returns(id uuid primary key default gen_random_uuid(),organization_id uuid,created_by_profile_id uuid,supplier_id uuid,
        purchase_transaction_id uuid,return_number text,status text,return_date date,reason text,request_key uuid,request_fingerprint text,updated_at timestamptz);
      create table purchase_return_items(id uuid primary key default gen_random_uuid(),organization_id uuid,purchase_return_id uuid,
        product_id uuid,quantity numeric,unit_mode text,unit_price numeric,batch_number text,expiry_date date,created_at timestamptz default now());
      create table inventory_transactions(organization_id uuid,product_id uuid,movement_type text,quantity_delta numeric,reason text,batch_number text,expiry_date date,
        reference_type text,reference_id uuid,created_at timestamptz);
      create table audit_logs(organization_id uuid,actor_profile_id uuid,action text,entity_type text,entity_id uuid,description text,
        entity_label text,old_values jsonb,new_values jsonb);
      create table notifications(organization_id uuid,recipient_profile_id uuid,category text,title text,body text,entity_type text,entity_id uuid,channel text,is_read boolean);
      create sequence invoice_seq;
      create function next_invoice_number(uuid,text) returns int language sql as $$select nextval('public.invoice_seq')::int$$;
      create function purchases_create_allowed(uuid) returns boolean language sql as $$select true$$;
      create function employee_sales_customer_allowed(uuid,text,uuid) returns boolean language sql as $$select false$$;
      create function may_read_assigned_customer(uuid,uuid) returns boolean language sql as $$select false$$;
      create function fixture_stock() returns trigger language plpgsql set search_path='public' as $$
        begin
          update products set current_stock=current_stock-(case when new.unit_mode='subunit' then new.quantity/units_per_pack else new.quantity end)
          where id=new.product_id; return new;
        end
      $$;
      create trigger fixture_stock after insert on purchase_return_items for each row execute function fixture_stock();
      create function create_purchase_atomic(p_org uuid,p_actor uuid,p_input jsonb) returns jsonb language plpgsql as $$
        declare v_row public.purchase_transactions%rowtype;
        begin
          select * into v_row from public.purchase_transactions where organization_id=p_org and request_key=p_input->>'request_key';
          if not found then
            insert into public.purchase_transactions(organization_id,created_by_profile_id,supplier_id,status,request_key)
            values(p_org,p_actor,(p_input->>'supplier_id')::uuid,'confirmed',p_input->>'request_key') returning * into v_row;
          end if;
          return jsonb_build_object('transaction',to_jsonb(v_row),'items','[]'::jsonb);
        end
      $$;
      insert into organizations values ('${org}'),('${otherOrg}');
      insert into profiles values ('${owner}','${org}','owner',true),('${actor}','${org}','employee',true),('${otherOwner}','${otherOrg}','owner',true);
      insert into employees(id,organization_id,profile_id,status,is_active,action_access_revision) values ('${employee}','${org}','${actor}','active',true,1);
      insert into suppliers(id,organization_id,supplier_name) values ('${supplier}','${org}','Supplier');
      insert into products(id,organization_id,name,unit_type,units_per_pack,current_stock) values ('${product}','${org}','Item','box',10,2);
      insert into purchase_transactions values ('${invoice}','${org}','${owner}','${supplier}','confirmed',null);
      insert into purchase_items(organization_id,purchase_transaction_id,product_id,quantity,unit_mode) values ('${org}','${invoice}','${product}',1,'main');
      alter table purchase_returns enable row level security;
      create policy legacy_return on purchase_returns for all to authenticated using(true) with check(true);
      grant select,insert on purchase_returns to authenticated;
    `);
    const migration = (file: string) => readFileSync(`src/lib/migrations/${file}.sql`, "utf8");
    const cancel = migration("production_phase20_returns_cancel");
    await db.exec(cancel.slice(cancel.indexOf("create or replace function public.cancel_purchase_return_atomic"), cancel.indexOf("-- Verification:")));
    const status = migration("returns_expenses_idempotency");
    await db.exec(status.slice(status.indexOf("create or replace function public.get_purchase_return_request_status"), status.indexOf("revoke all on function public.get_sales_return_request_status")));
    const purchases = migration("get_purchase_request_status");
    await db.exec(purchases.slice(purchases.indexOf("create or replace function public.get_purchase_request_status"), purchases.indexOf("revoke all on function public.get_purchase_request_status")));
    for (const file of [
      "20261213_employee_action_permissions", "20261226_employee_action_route_cutover", "20261228_employee_action_purchase_returns",
      "20261229_employee_create_approvals", "20261230_employee_browser_write_guards",
    ]) await db.exec(migration(file));
    const become = (profile: string, role = "authenticated") => db.exec(`reset role; set role ${role}; select set_config('test.actor','${profile}',false)`);
    const result = async <T>(sql: string, params: unknown[] = []) => (await db.query<{ data: T }>(sql, params)).rows[0].data;
    const lines: Array<{ product_id: string; quantity: number; unit_mode: string; expiry_date?: string }> = [
      { product_id: product, quantity: 2.5, unit_mode: "subunit" },
    ];
    const post = (key: string, input = lines) => result<{ returnId: string; replayed?: boolean }>(
      "select post_employee_purchase_return($1,$2,$3,'2026-12-29',null,$4) data", [key, supplier, invoice, JSON.stringify(input)],
    );
    await become(actor);
    await assert.rejects(post(uid(20)), { code: "42501" });
    await db.exec(`reset role; insert into employee_action_cutover_orgs values('${org}')`);
    await become(actor);
    await assert.rejects(post(uid(20)), { code: "42501" });
    await assert.rejects(db.query("insert into purchase_returns(organization_id) values($1)", [org]), { code: "42501" });
    await db.exec(`reset role; insert into employee_action_grants values ('${org}','${employee}','purchases.return','{}')`);
    await become(actor);
    const posted = await post(uid(20));
    assert.equal((await post(uid(20))).replayed, true);
    await assert.rejects(post(uid(21), [{ ...lines[0], quantity: 8 }]), { code: "22023" });
    await assert.rejects(post(uid(21), [{ ...lines[0], quantity: 0.005 }]), { code: "22023" });
    await assert.rejects(post(uid(21), [{ ...lines[0], expiry_date: "2026-12-28" }]), { code: "22023" });
    await db.exec("reset role");
    assert.equal(await result("select current_stock::float8 data from products where id=$1", [product]), 1.75);
    await become(actor);
    assert.equal((await result<{ status: string }>("select get_purchase_return_request_status($1) data", [uid(20)])).status, "confirmed");
    assert.equal((await result<{ status: string }>("select cancel_purchase_return_atomic($1) data", [posted.returnId])).status, "cancelled");
    await db.exec("reset role; delete from employee_action_grants");
    assert.equal(await result("select current_stock::float8 data from products where id=$1", [product]), 2);
    await become(actor);
    assert.deepEqual(await result("select get_purchase_return_request_status($1) data", [uid(20)]), { status: "unknown" });

    const cases = [
      ["purchases.create", { supplier_id: supplier, lines: [{ product_id: product, quantity: 1, purchase_price: 1 }] }],
      ["customers.create", { customer_name: "New customer" }], ["suppliers.create", { supplier_name: "New supplier" }],
      ["territories.create", { name: "New territory" }], ["routes.create", { name: "New route" }],
      ["products.create", { name: "New product", unit_type: "box" }], ["expenses.create", { expense_type: "Fuel", amount: 10 }],
    ] as const;
    for (const [index, [action, payload]] of cases.entries()) {
      const key = uid(100 + index);
      const submit = () => result<{ status: string; approvalRequestId: string }>(
        "select submit_employee_create_request($1,$2,$3,$4,$5) data", [org, actor, action, key, JSON.stringify(payload)],
      );
      await become(actor);
      await assert.rejects(submit(), { code: "42501" });
      await assert.rejects(db.query("select * from employee_create_requests"), { code: "42501" });
      await db.exec("reset role");
      await db.query(`insert into employee_action_grants values($1,$2,$3,'{"auto_approve":false}')`, [org, employee, action]);
      await become(actor, "service_role");
      if (action === "purchases.create" || action === "expenses.create") {
        await assert.rejects(result("select submit_employee_create_request($1,$2,$3,$4,$5) data",
          [org, actor, action, key, JSON.stringify({ ...payload, payment_account_id: uid(400) })]),
        { code: "22023", message: /Account-backed purchase or expense/ });
      }
      const receipt = await submit();
      assert.equal(receipt.status, "pending_approval");
      assert.deepEqual(await submit(), receipt);
      if (action === "purchases.create") {
        await become(actor);
        assert.deepEqual(await result("select get_purchase_request_status($1) data", [key]), { status: "pending_approval" });
      }
      const review = (approve = true) => result<{ status: string }>(
        "select review_employee_create_request($1,$2,$3) data", [employee, receipt.approvalRequestId, approve],
      );
      await become(otherOwner);
      await assert.rejects(review(), { code: "42501" });
      await become(owner);
      assert.equal((await db.query("select id from list_employee_create_requests($1)", [employee])).rows.length, 1);
      assert.equal((await review()).status, "approved");
      assert.equal((await review(false)).status, "approved", "A repeated decision never reapplies a create");
      assert.equal((await db.query("select id from list_employee_create_requests($1)", [employee])).rows.length, 0);
    }
    await db.exec("reset role");
    assert.deepEqual((await db.query("select created_by_profile_id from expenses")).rows, [{ created_by_profile_id: actor }]);
    assert.equal(await result("select count(*)::int data from notifications where recipient_profile_id=$1", [actor]), cases.length);
    await db.exec(`update employee_action_grants set settings='{"auto_approve":true}' where action_id='products.create'`);
    await become(actor);
    const direct = () => result<{ id: string }>("select request_browser_create_approval($1,'products.create',$2,$3) data",
      [org, uid(202), JSON.stringify({ name: "Auto-approved product", unit_type: "box", current_stock: 15, organization_id: otherOrg })]);
    const productReceipt = await direct();
    assert.deepEqual(await direct(), productReceipt);
    await db.exec("reset role");
    assert.deepEqual((await db.query("select organization_id,current_stock::int from products where id=$1", [productReceipt.id])).rows,
      [{ organization_id: org, current_stock: 0 }]);
    await become(actor);
    await assert.rejects(db.query("select process_employee_create_request(null,$1,true,true)", [uid(202)]), { code: "42501" });
    const orderInput = { operation: "purchase_order", supplier_id: supplier, lines: [{ product_id: product, quantity: 2 }] };
    const order = await result<{ approvalRequestId: string }>("select request_browser_create_approval($1,'purchases.create',$2,$3) data",
      [org, uid(203), JSON.stringify(orderInput)]);
    await become(owner);
    assert.equal((await result<{ status: string }>("select review_employee_create_request($1,$2,true) data", [employee, order.approvalRequestId])).status, "approved");
    await db.exec("reset role");
    assert.deepEqual((await db.query("select quantity_ordered::int from purchase_order_items")).rows, [{ quantity_ordered: 2 }]);
    console.log("Purchase return and non-sales create approval SQL passed.");
  } finally {
    await db.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
