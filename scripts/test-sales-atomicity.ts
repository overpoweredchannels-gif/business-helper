import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAtomicSale, drainPendingSalesQueue, readPendingAtomicSale, readPendingSalesQueue, reconcilePendingAtomicSale, withSaleRequestTimeout, type AtomicSaleInput, type AtomicSaleResult } from "../src/lib/sales/atomic-sale-client";
import { buildRetailDrawerSummary } from "../src/lib/sales/retail-summary";
import { calculateSaleAmounts, roundMoney } from "../src/lib/sales/sale-amounts";
import { buildAtomicSaleReceipt, getReceiptLineRows } from "../src/lib/print/retail-receipt";
import { buildSalesInvoices } from "../src/lib/sales/sales-invoice-service";
import { salesInvoicesImportConfig } from "../src/lib/import-export/entities/sales-invoices";
import { submitEmployeeSale } from "../src/lib/sales/submit-employee-sale";
import "./validation-environment";
import { installEmployeePaymentSchema } from "./fixtures/employee-payment-schema";

const org = "10000000-0000-4000-8000-000000000001";
const otherOrg = "10000000-0000-4000-8000-000000000002";
const owner = "20000000-0000-4000-8000-000000000001";
const employee = "20000000-0000-4000-8000-000000000002";
const otherOwner = "20000000-0000-4000-8000-000000000003";
const cashCustomer = "30000000-0000-4000-8000-000000000001";
const creditCustomer = "30000000-0000-4000-8000-000000000002";
const overdueCustomer = "30000000-0000-4000-8000-000000000003";
const product = "40000000-0000-4000-8000-000000000001";
const limitedProduct = "40000000-0000-4000-8000-000000000002";
const otherProduct = "40000000-0000-4000-8000-000000000003";
const cashProduct = "40000000-0000-4000-8000-000000000004";
const fractionalProduct = "40000000-0000-4000-8000-000000000005";

async function testOfflineApprovalSubmission() {
  const values = new Map<string, string>();
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  } } });
  try {
    const input: AtomicSaleInput = {
      customer_id: cashCustomer, sale_date: "2026-09-26", payment_type: "cash",
      invoice_discount: 0, invoice_discount_type: "flat", tax_rate: 0, cash_received: 10,
      credit_override_confirmed: false,
      lines: [{ product_id: cashProduct, quantity: 1, selling_price: 10, discount: 0, bonus: 0, unit_mode: "main" }],
    };
    const scope = `${org}:${employee}`;
    const approval = { status: "submitted_for_approval", orderId: "draft", orderNumber: "SO-000001" };
    let createCalls = 0;
    let nextStatus: Record<string, unknown> = { status: "unknown" };
    const client = { rpc: async (name: string) => {
      if (name === "create_sales_invoice_atomic") {
        createCalls += 1;
        if (createCalls === 1) return { data: approval, error: null };
        throw new Error("response lost");
      }
      return { data: nextStatus, error: null };
    } } as unknown as SupabaseClient;
    assert.deepEqual(await createAtomicSale(client, scope, input), { approval, confirmedCount: 0 });
    assert.deepEqual(await readPendingSalesQueue(scope), []);
    assert.ok("queued" in await createAtomicSale(client, scope, input));
    nextStatus = approval;
    assert.equal((await reconcilePendingAtomicSale(client, scope)).result, null, "Approval recovery never creates a paid receipt");
    assert.equal(createCalls, 2, "Replay was reconciled without another posting call");
    assert.deepEqual(await readPendingSalesQueue(scope), []);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
}

async function testWizardSales(db: PGlite, input: Record<string, unknown>) {
  const employeeRow = "50000000-0000-4000-8000-000000000007";
  const localAccount = "78000000-0000-4000-8000-000000000098";
  const foreignAccount = "78000000-0000-4000-8000-000000000099";
  await db.exec(`
    alter table audit_logs add column old_values jsonb;
    alter function next_invoice_number(uuid,text) set search_path = public, pg_temp;
    create table staff_permissions(profile_id uuid,organization_id uuid,granted_sections text[]);
    create table employees(id uuid primary key,organization_id uuid,profile_id uuid,status text,is_active boolean);
    insert into employees values('${employeeRow}','${org}','${employee}','active',true);
    alter table organizations add column books_currency text default 'PKR';
    alter table purchase_transactions add column purchase_date date;
    create table expenses(id int,organization_id uuid,expense_date date);
    alter table customer_payments add column if not exists created_by_profile_id uuid;
    create table supplier_payments(id uuid primary key,organization_id uuid,payment_date date);
    create table collections(id uuid primary key,organization_id uuid,created_at timestamptz);
    create table sales_orders(id uuid primary key default gen_random_uuid(),organization_id uuid,so_number text,customer_id uuid,
      order_date date,expected_date date,notes text,status text,payment_type text,invoice_discount numeric,invoice_discount_type text,tax_rate numeric,
      cash_received numeric,credit_days integer,created_by_profile_id uuid);
    create table sales_order_items(sales_order_id uuid, product_id uuid, quantity_ordered numeric(14,2), quantity_delivered numeric(14,2),
      unit_price numeric,discount numeric,unit_mode text,bonus numeric(14,2));
    create table sales_returns(id uuid primary key default gen_random_uuid(),organization_id uuid,customer_id uuid,return_number text,
      sales_transaction_id uuid,return_date date,reason text,status text,created_by_profile_id uuid,updated_at timestamptz,request_key uuid,request_fingerprint text);
    alter table sales_return_items add column sales_return_id uuid, add column organization_id uuid, add column product_id uuid,
      add column unit_price numeric, add column discount numeric, add column unit_mode text, add column batch_number text, add column expiry_date date;
    create table notifications(organization_id uuid,recipient_profile_id uuid,category text,title text,body text,entity_type text,
      entity_id text,channel text,is_read boolean);
    create function employee_may_read_customer(uuid,uuid,uuid) returns boolean language sql stable as $$
      select $1='${org}' and $2='${cashCustomer}' and $3='${employee}'
    $$;
    create policy sales_access_read on sales_transactions as restrictive for select to authenticated using(true);
    create policy sales_access_read on sales_orders as restrictive for select to authenticated using(true);
    create policy sales_access_scope on sales_returns as restrictive for all to authenticated using(true) with check(true);
    alter table sales_transactions enable row level security;
    alter table sales_orders enable row level security;
    alter table sales_returns enable row level security;
    create policy test_sales_base on sales_transactions for select to authenticated using(organization_id='${org}');
    create policy test_orders_base on sales_orders for select to authenticated using(organization_id='${org}');
    create policy test_legacy_sales_insert on sales_transactions for insert to authenticated with check(organization_id='${org}');
    create policy test_returns_base on sales_returns for all to authenticated using(organization_id='${org}') with check(organization_id='${org}');
    grant usage on schema auth to authenticated;
    grant select,insert on sales_transactions to authenticated;
    grant select on sales_orders to authenticated;
    grant select,insert,update,delete on sales_returns to authenticated;
    update products set is_active=true, current_stock=50 where id='${cashProduct}';
    update customers set is_active=true where id='${cashCustomer}';
  `);
  await installEmployeePaymentSchema(db);
  await db.exec(`insert into payment_accounts(id,organization_id,account_type,display_name,currency)
    values ('${localAccount}','${org}','bank','Local','PKR'), ('${foreignAccount}','${org}','bank','Foreign','EUR'),
    ('${otherOrg}','${otherOrg}','bank','Other organization','EUR')`);
  const cancelMigration = readFileSync("src/lib/migrations/production_phase20_returns_cancel.sql", "utf8");
  const statusMigration = readFileSync("src/lib/migrations/returns_expenses_idempotency.sql", "utf8");
  await db.exec(cancelMigration.slice(cancelMigration.indexOf("create or replace function public.cancel_sales_return_atomic"), cancelMigration.indexOf("-- Cancel a confirmed purchase return:")));
  await db.exec(statusMigration.slice(statusMigration.indexOf("create or replace function public.get_sales_return_request_status"), statusMigration.indexOf("create or replace function public.get_purchase_return_request_status")));
  for (const file of ["20261213_employee_action_permissions", "20261226_employee_action_route_cutover", "20261227_employee_action_sales_cutover"]) {
    await db.exec(readFileSync(`src/lib/migrations/${file}.sql`, "utf8"));
  }
  // 20261227 is an idempotent completion variant: a second run after a
  // partial production application must keep existing objects and succeed.
  await db.exec(readFileSync("src/lib/migrations/20261227_employee_action_sales_cutover.sql", "utf8"));
  // Production guards are sales_tool_allowed(v_org,'owner'), not 'invoice',
  // for both RPCs. The status replacement must preserve the owner guard
  // with no widening to the 'invoice' tool.
  const definitions = (await db.query<{ status_def: string; write_def: string }>(
    `select pg_get_functiondef('public.get_sales_invoice_request_status(uuid)'::regprocedure) as status_def,
            pg_get_functiondef('public.employee_sale_write(uuid,jsonb,uuid)'::regprocedure) as write_def`,
  )).rows[0];
  assert.match(definitions.status_def, /sales_tool_allowed\(v_org,'owner'\)/);
  assert.doesNotMatch(definitions.status_def, /sales_tool_allowed\(v_org,'invoice'\)/);
  assert.match(definitions.write_def, /else public\.sales_tool_allowed\(v_org, 'owner'\) end/);
  const asEmployee = () => db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${employee}',false)`);
  const request = "78000000-0000-4000-8000-000000000091";
  const post = (payload = input, requestId = request) => db.query<{ result: Record<string, unknown> }>(
    "select create_sales_invoice_atomic($1,$2::jsonb) as result", [requestId, JSON.stringify(payload)],
  ).then(out => out.rows[0].result);
  await asEmployee();
  await assert.rejects(post(), { code: "42501" });
  await db.exec(`reset role; insert into employee_action_cutover_orgs values('${org}');`);
  await asEmployee();
  await assert.rejects(post(), { code: "42501" });
  assert.deepEqual((await db.query("select id from sales_transactions")).rows, []);
  await db.exec(`reset role; insert into employee_action_grants values
    ('${org}','${employeeRow}','sales.create','{"customer_scope":"assigned","auto_approve":false}'),
    ('${org}','${employeeRow}','sales.view_own','{"customer_scope":"assigned"}'),
    ('${org}','${employeeRow}','sales.return','{"customer_scope":"assigned"}');`);
  await asEmployee();
  await assert.rejects(post({ ...input, customer_id: creditCustomer }), { code: "42501" });
  await assert.rejects(post({ ...input, payment_account_id: otherOrg, account_currency: "EUR", account_amount: "1", exchange_rate: "10" }),
    { code: "22023", message: /enabled organization account/ });
  await assert.rejects(post({ ...input, payments: [{ account_id: localAccount }, { account_id: foreignAccount }] }),
    { code: "22023", message: /Split or multiple payments/ });
  assert.deepEqual((await db.query("select id from sales_orders")).rows, []);
  await assert.rejects(db.query(`insert into sales_transactions(organization_id,customer_id,invoice_number) values('${org}','${cashCustomer}','DIRECT')`), { code: "42501" });
  const pending = await post();
  assert.equal(pending.status, "submitted_for_approval");
  const fractional = await post({ ...input, lines: [{ product_id: cashProduct, quantity: 0.375, bonus: 0.125, selling_price: 10 }] },
    "78000000-0000-4000-8000-000000000097");
  assert.deepEqual(await post(), pending);
  assert.deepEqual((await db.query("select get_sales_invoice_request_status($1) as result", [request])).rows, [{ result: pending }]);
  await assert.rejects(post({ ...input, notes: "changed basket" }), { code: "22023" });
  await assert.rejects(db.query("select * from employee_sale_approval_requests"), { code: "42501" });
  await db.exec("reset role");
  assert.deepEqual((await db.query("select status from sales_orders where id=$1", [pending.orderId])).rows, [{ status: "pending_approval" }]);
  assert.deepEqual((await db.query("select quantity_ordered::float8 as quantity, bonus::float8 as bonus from sales_order_items where sales_order_id=$1", [fractional.orderId])).rows, [{ quantity: 0.375, bonus: 0.125 }]);
  assert.deepEqual((await db.query("select id from sales_transactions where request_id=$1", [request])).rows, []);
  assert.deepEqual((await db.query("select recipient_profile_id from notifications where entity_id=$1", [pending.orderId])).rows, [{ recipient_profile_id: owner }]);
  await db.exec("delete from employee_action_grants where action_id='sales.view_own'");
  await asEmployee();
  assert.deepEqual((await db.query("select id from sales_orders")).rows, [], "Sales Create permits a request receipt, not a browser draft list");
  assert.deepEqual((await db.query("select get_sales_invoice_request_status($1) as result", [request])).rows, [{ result: pending }]);
  await db.exec(`reset role; insert into employee_action_grants values('${org}','${employeeRow}','sales.view_own','{"customer_scope":"assigned"}')`);
  await db.exec(`update employee_action_grants set settings='{"customer_scope":"assigned","auto_approve":true}' where action_id='sales.create'`);
  await asEmployee();
  assert.deepEqual(await post(), pending, "Grant changes cannot post a sale awaiting review");
  const confirmed = await post(input, "78000000-0000-4000-8000-000000000092");
  const invoice = (confirmed.transaction as { id: string }).id;
  assert.deepEqual((await db.query("select id from sales_transactions order by id")).rows, [{ id: invoice }]);
  const returnRequest = "78000000-0000-4000-8000-000000000093";
  const submitReturn = (quantity: number, key = returnRequest) => db.query<{ result: Record<string, unknown> }>(
    "select post_employee_sales_return($1,$2,$3,'2026-09-27',null,$4) as result", [key, cashCustomer, invoice, JSON.stringify([{ product_id: cashProduct, quantity, unit_mode: "main" }])],
  ).then(out => out.rows[0].result);
  await assert.rejects(db.query(`insert into sales_returns(organization_id,customer_id,created_by_profile_id) values('${org}','${cashCustomer}','${employee}')`), { code: "42501" });
  const returned = await submitReturn(0.375);
  assert.equal(returned.ok, true);
  assert.equal((await submitReturn(0.375)).replayed, true);
  await assert.rejects(submitReturn(0.75, "78000000-0000-4000-8000-000000000094"), { code: "22023" });
  await db.query("select cancel_sales_return_atomic($1)", [returned.returnId]);
  assert.deepEqual((await db.query("select status from sales_returns where id=$1", [returned.returnId])).rows, [{ status: "cancelled" }]);
  await db.exec("reset role; delete from employee_action_grants");
  await asEmployee();
  await assert.rejects(submitReturn(0.375), { code: "42501" });
  assert.deepEqual((await db.query("select get_sales_return_request_status($1) as result", [returnRequest])).rows, [{ result: { status: "unknown" } }]);
  assert.deepEqual((await db.query("select get_sales_invoice_request_status($1) as result", [request])).rows, [{ result: { status: "access_revoked" } }]);
  await db.exec(`select set_config('request.jwt.claim.sub','${owner}',false)`);
  const ownerSale = await post(input, "78000000-0000-4000-8000-000000000095");
  assert.ok(ownerSale.transaction, "The owner can post in the pilot without an employee grant");
  await assert.rejects(post({ ...input, customer_id: "30000000-0000-4000-8000-000000000004" },
    "78000000-0000-4000-8000-000000000096"), { code: "22023" });
  await db.exec(`reset role; insert into employee_action_grants values
    ('${org}','${employeeRow}','sales.create','{"customer_scope":"assigned","auto_approve":false}')`);
  await asEmployee();
  const posKey = "78000000-0000-4000-8000-000000000101";
  const posInput = { ...input, payment_account_id: foreignAccount, account_currency: "EUR", account_amount: "1.25", exchange_rate: "10" };
  const posDraft = await post(posInput, posKey);
  assert.deepEqual(await post(posInput, posKey), posDraft);
  await assert.rejects(post({ ...posInput, payment_account_id: localAccount }, posKey), { code: "22023" });

  const salesmanKey = "78000000-0000-4000-8000-000000000102";
  const originalFetch = globalThis.fetch;
  let salesmanDraft: string | undefined;
  globalThis.fetch = async (url, init) => {
    const call = new Request(url, init);
    assert.equal(new URL(call.url).pathname, "/rest/v1/rpc/create_sales_invoice_atomic");
    const args = await call.json() as {p_input: Record<string, unknown>; p_request_id: string};
    assert.equal(args.p_input.payment_account_id, localAccount);
    return Response.json(await post(args.p_input, args.p_request_id));
  };
  try {
    const send = () => submitEmployeeSale(new Request("https://fixture.test", { headers: { Authorization: "Bearer fixture" } }), salesmanKey, {
      customerId: cashCustomer, saleDate: "2026-09-26", paymentType: "cash", cashReceived: 10,
      paymentAccountId: localAccount, accountCurrency: "PKR", accountAmount: "10", exchangeRate: "1",
      items: [{ productId: cashProduct, quantity: 1, unitPrice: 10 }],
    });
    const sent = await send();
    if (!sent.ok) assert.fail(sent.error);
    if (sent.ok && "draft" in sent) salesmanDraft = sent.draft?.id;
    assert.ok(salesmanDraft);
    assert.deepEqual(await send(), sent);
  } finally {
    globalThis.fetch = originalFetch;
  }
  const approve = async (id: unknown) => (await db.query<{ result: { transaction: {
    id: string; payment_account_id: string; account_currency: string; account_amount: number; exchange_rate: number;
  }; replayed: boolean } }>(
    "select approve_employee_sale_request($1) as result", [id],
  )).rows[0].result;
  await assert.rejects(approve(posDraft.orderId), { code: "42501" });
  await db.exec(`select set_config('request.jwt.claim.sub','${owner}',false)`);
  const postingState = () => db.query(`select
    (select count(*) from sales_transactions) as invoices,
    (select count(*) from customer_payments) as settlements,
    (select count(*) from customer_payment_allocations) as allocations,
    (select count(*) from sales_items) as lines,
    (select count(*) from audit_logs) as audits,
    (select current_stock from products where id='${cashProduct}') as stock`);
  for (const [draftId, account, currency, amount, rate] of [
    [posDraft.orderId, foreignAccount, "EUR", 1.25, 10],
    [salesmanDraft, localAccount, "PKR", 10, 1],
  ] as const) {
    await db.exec(`reset role; update payment_accounts set ${account === foreignAccount ? "archived_at=now()" : "is_enabled=false"}
      where id='${account}'`);
    const before = await postingState();
    await db.exec("set role authenticated");
    await assert.rejects(approve(draftId), { code: "22023", message: /enabled organization account/ });
    await db.exec("reset role");
    assert.deepEqual((await postingState()).rows, before.rows);
    assert.deepEqual((await db.query("select status from sales_orders where id=$1", [draftId])).rows, [{ status: "pending_approval" }]);
    // A switch to the account's currency would reject the old foreign rate
    // if the reviewer revalidated it against current books settings.
    await db.query("update organizations set books_currency=$1 where id=$2", [currency === "EUR" ? "EUR" : "USD", org]);
    await db.query("update payment_accounts set is_enabled=true,archived_at=null where id=$1", [account]);
    await db.exec("set role authenticated");
    const approved = await approve(draftId);
    assert.equal(approved.transaction.payment_account_id, account);
    assert.equal(approved.transaction.account_currency, currency);
    assert.equal(approved.transaction.account_amount, amount);
    assert.equal(approved.transaction.exchange_rate, rate);
    assert.deepEqual(await approve(draftId), { ...approved, replayed: true });
    await db.exec("reset role");
    assert.deepEqual((await db.query("select payment_account_id from sales_orders where id=$1", [draftId])).rows,
      [{ payment_account_id: account }]);
    assert.deepEqual((await db.query(`select p.payment_account_id,p.account_currency,p.account_amount::float8,p.exchange_rate::float8 from customer_payments p
      join customer_payment_allocations a on a.customer_payment_id=p.id where a.sales_transaction_id=$1`, [approved.transaction.id])).rows,
      [{ payment_account_id: account, account_currency: currency, account_amount: amount, exchange_rate: rate }]);
    await db.query("update organizations set books_currency='PKR' where id=$1", [org]);
    await db.exec("set role authenticated");
  }
  await db.exec(`reset role; update employee_action_grants set settings='{"customer_scope":"assigned","auto_approve":true}' where action_id='sales.create'`);
  await asEmployee();
  const directKey = "78000000-0000-4000-8000-000000000103";
  const direct = await post(posInput,directKey);
  assert.equal((direct.transaction as { payment_account_id: string }).payment_account_id, foreignAccount);
  assert.deepEqual(await post(posInput,directKey), { ...direct, replayed: true });
  const partKey = "78000000-0000-4000-8000-000000000108";
  const splitInput = {
    ...input, cash_received: 10,
    lines: [{ product_id: cashProduct, quantity: 1, selling_price: 10 }],
    payment_parts: [
      { amount: "6", payment_account_id: localAccount, account_currency: "PKR", account_amount: "6", exchange_rate: "1" },
      { amount: "4", payment_account_id: foreignAccount, account_currency: "EUR", account_amount: "1", exchange_rate: "4" },
    ],
  };
  const split = (payload = splitInput) => db.query<{ result: Record<string, unknown> }>(
    "select create_sales_invoice_with_parts($1,$2) as result", [partKey, JSON.stringify(payload)],
  ).then(out => out.rows[0].result);
  await db.exec("reset role");
  const beforeSplit = await postingState();
  await asEmployee();
  await assert.rejects(split({ ...splitInput, payment_parts: [
    splitInput.payment_parts[0], { ...splitInput.payment_parts[1], amount: "4.01", exchange_rate: "4.01" },
  ] }), /exact invoice total/);
  await db.exec("reset role");
  assert.deepEqual((await postingState()).rows, beforeSplit.rows);
  await db.query("update employee_action_grants set settings=jsonb_set(settings,'{auto_approve}','false') where action_id='sales.create'");
  await asEmployee();
  const splitDraft = await split();
  assert.equal(splitDraft.status, "submitted_for_approval");
  assert.deepEqual(await split(), splitDraft);
  await assert.rejects(split({ ...splitInput, payment_parts: [
    { ...splitInput.payment_parts[0], amount: "5", account_amount: "5" },
    { ...splitInput.payment_parts[1], amount: "5", exchange_rate: "5" },
  ] }), /different|already used/i);
  await db.exec(`reset role; update payment_accounts set is_enabled=false where id='${foreignAccount}';
    select set_config('request.jwt.claim.sub','${owner}',false); set role authenticated`);
  await assert.rejects(approve(splitDraft.orderId), /enabled organization account/);
  await db.exec("reset role");
  assert.deepEqual((await postingState()).rows, beforeSplit.rows);
  await db.exec(`reset role; update payment_accounts set is_enabled=true where id='${foreignAccount}'; set role authenticated`);
  const splitInvoice = await approve(splitDraft.orderId);
  assert.deepEqual(await approve(splitDraft.orderId), { ...splitInvoice, replayed: true });
  await db.exec("reset role");
  const allocations = await db.query(`select p.payment_account_id,a.amount::float8 from customer_payment_allocations a
    join customer_payments p on p.id=a.customer_payment_id where a.sales_transaction_id=$1 order by a.amount desc`,
    [splitInvoice.transaction.id]);
  assert.deepEqual(allocations.rows, [{ payment_account_id: localAccount, amount: 6 },
    { payment_account_id: foreignAccount, amount: 4 }]);
  console.log("Atomic sale split passed: exact total, approval, disabled account rollback, sealed replay and ordered postings.");
  await db.exec("reset role");
}

async function testAtomicSaleClientRetry() {
  const values = new Map<string, string>();
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  } } });
  try {
    const input: AtomicSaleInput = {
      customer_id: cashCustomer, sale_date: "2026-09-26", payment_type: "cash",
      invoice_discount: 0, invoice_discount_type: "flat", tax_rate: 0, cash_received: 10,
      credit_override_confirmed: false,
      lines: [{ product_id: cashProduct, quantity: 1, selling_price: 10, discount: 0, bonus: 0, unit_mode: "main" }],
    };
    const result: AtomicSaleResult = {
      transaction: { id: "sale-confirmed", invoice_number: "S-100001" },
      customer_name: "Cash Customer", items: [], replayed: false,
    };
    const requestIds: string[] = [];
    let createCount = 0;
    const client = {
      rpc: async (name: string, args: Record<string, unknown>) => {
        if (name === "create_sales_invoice_atomic") {
          requestIds.push(String(args.p_request_id));
          createCount += 1;
          if (createCount === 1) throw new Error("simulated response timeout");
          return { data: result, error: null };
        }
        return { data: { status: "unknown" }, error: null };
      },
    } as unknown as SupabaseClient;

    // Offline-queue contract (2026-11-02): an uncertain attempt is QUEUED
    // for the caller to show a provisional receipt, not thrown.
    const firstAttempt = await createAtomicSale(client, "org:actor", input);
    assert.ok("queued" in firstAttempt, "An uncertain attempt is queued instead of thrown");
    assert.ok(values.size > 0, "Uncertain attempt stays in local storage");
    // A re-save marked as a restored retry reuses the waiting attempt.
    await createAtomicSale(client, "org:actor", input, { isRetry: true });
    assert.equal(requestIds[0], requestIds[1], "Retry keeps the same request identifier");
    assert.equal(values.size, 0, "Confirmed sale clears the pending request");
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
}

/** Rejection surfacing (2026-11-14 production card failure): when the
 * server finally rejects the own sale — here the card sale the old
 * client sent with cash_received 0, rejected by
 * create_sales_invoice_atomic with "Cash received is less than the sale
 * total" — createAtomicSale must throw that real reason, not the generic
 * "could not be confirmed" message, which misleads the cashier into
 * retrying a sale that will fail the same way. The rejected attempt is
 * dropped from the queue, so there is nothing to reconcile. */
async function testAtomicSaleClientRejectionSurfacesReason() {
  const values = new Map<string, string>();
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  } } });
  try {
    const input: AtomicSaleInput = {
      customer_id: cashCustomer, sale_date: "2026-09-26", payment_type: "card",
      invoice_discount: 0, invoice_discount_type: "flat", tax_rate: 0, cash_received: 0,
      credit_override_confirmed: false,
      lines: [{ product_id: cashProduct, quantity: 1, selling_price: 1.13, discount: 0, bonus: 0, unit_mode: "main" }],
    };
    const client = {
      rpc: async (name: string) => {
        if (name === "create_sales_invoice_atomic") {
          return { data: null, error: { code: "22023", message: "Cash received is less than the sale total" } };
        }
        return { data: { status: "unknown" }, error: null };
      },
    } as unknown as SupabaseClient;

    let thrown: unknown;
    try {
      await createAtomicSale(client, "org:actor", input);
    } catch (caught) {
      thrown = caught;
    }
    assert.ok(thrown instanceof Error, "a server rejection throws");
    assert.match(thrown.message, /Cash received is less than the sale total/, "a server rejection surfaces its real reason");
    assert.ok(!/could not be confirmed/i.test(thrown.message), "a rejection does not hide behind the ambiguous message");
    assert.deepEqual(await readPendingSalesQueue("org:actor"), [], "a rejected attempt is dropped from the queue");
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
}

/** Waiting-to-sync poisoned head (Umair 2026-12-29 screenshot): online,
 * one sale sat "waiting to sync" and nothing recorded. A server-answered
 * refusal whose status check ALSO fails (or whose code is not five
 * characters, e.g. PGRST202) used to stay at the queue head forever,
 * blocking every later sale. It must surface its real reason, leave the
 * queue, and let the next sale record in the same drain. An expired
 * session refreshes once and resubmits instead of queueing. A parked
 * split sale must leave the queue or the drain loops on it forever. */
async function testSyncWaitingPoisonedHead() {
  const values = new Map<string, string>();
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  }, dispatchEvent: () => true } });
  try {
    const input = (price: number): AtomicSaleInput => ({
      customer_id: cashCustomer, sale_date: "2026-12-29", payment_type: "cash",
      invoice_discount: 0, invoice_discount_type: "flat", tax_rate: 0, cash_received: price,
      credit_override_confirmed: false,
      lines: [{ product_id: cashProduct, quantity: 1, selling_price: price, discount: 0, bonus: 0, unit_mode: "main" }],
    });
    const ok = (id: string) => ({ data: { transaction: { id, invoice_number: "S-100200" }, customer_name: "Walk-in", items: [], replayed: false }, error: null });

    // 1) Refused head + failing status RPC: real reason, queue emptied,
    //    and the following sale records in the same call.
    let phase: "offline" | "refuse-head" = "offline";
    const submitted: string[] = [];
    const client = {
      rpc: async (name: string, args: Record<string, unknown>) => {
        if (phase === "offline") throw new Error("network down");
        if (name === "get_sales_invoice_request_status") {
          return { data: null, error: { code: "PGRST202", message: "Could not find the function get_sales_invoice_request_status" } };
        }
        submitted.push(String(args.p_request_id));
        if (submitted.length === 1) {
          return { data: null, error: { code: "PGRST202", message: "Could not find the function create_sales_invoice_atomic" } };
        }
        return ok("sale-after-head");
      },
    } as unknown as SupabaseClient;
    const stuck = await createAtomicSale(client, "org:actor", input(0.04));
    assert.ok("queued" in stuck, "offline sale queues");
    phase = "refuse-head";
    const next = await createAtomicSale(client, "org:actor", input(10));
    assert.ok("result" in next, "the sale behind a refused head records instead of waiting forever");
    assert.deepEqual(await readPendingSalesQueue("org:actor"), [], "refused head left the queue");

    // 2) Expired session: refresh once, resubmit same key, confirm.
    let authCalls = 0;
    const authClient = {
      auth: { refreshSession: async () => ({ data: { session: { access_token: "fresh" } }, error: null }) },
      rpc: async (name: string) => {
        if (name !== "create_sales_invoice_atomic") return { data: { status: "unknown" }, error: null };
        authCalls += 1;
        if (authCalls === 1) return { data: null, error: { code: "PGRST301", message: "JWT expired" } };
        return ok("sale-after-refresh");
      },
    } as unknown as SupabaseClient;
    const refreshed = await createAtomicSale(authClient, "org:actor", input(5));
    assert.ok("result" in refreshed, "expired-session sale records after one refresh");
    assert.equal(authCalls, 2);

    // 3) Parked split sale leaves the queue (no drain loop).
    const splitClient = {
      rpc: async (name: string) => name === "create_sales_invoice_with_parts"
        ? { data: null, error: { code: "22023", message: "Payment lines must match the exact invoice total" } }
        : { data: { status: "unknown" }, error: null },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { customer_name: "Walk-in" } }) }) }) }),
    } as unknown as SupabaseClient;
    const split = await createAtomicSale(splitClient, "org:actor", {
      ...input(10),
      payment_parts: [
        { amount: "6", payment_account_id: null, account_currency: null, account_amount: null, exchange_rate: null },
        { amount: "4", payment_account_id: null, account_currency: null, account_amount: null, exchange_rate: null },
      ] as AtomicSaleInput["payment_parts"],
    });
    assert.ok("parked" in split, "refused split sale is parked, not lost");
    assert.deepEqual(await readPendingSalesQueue("org:actor"), [], "parked split sale left the queue");
    console.log("Sync waiting: refused head unblocks later sales, expired session refreshes, parked split leaves queue.");
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
}

/** Sale RPC timeout (2026-11-15): a hung network must never hold the
 * queue mutex — and the Save button's "Saving…" state — indefinitely.
 * A promise that never settles resolves as "timeout"; a fast value and
 * a fast rejection pass through unchanged. */
async function testSaleRequestTimeout() {
  assert.equal(await withSaleRequestTimeout(new Promise(() => {}), 5), "timeout", "a hung request resolves as timeout");
  assert.equal(await withSaleRequestTimeout(Promise.resolve("ok"), 5), "ok", "a fast value passes through");
  await assert.rejects(withSaleRequestTimeout(Promise.reject(new Error("boom")), 5), /boom/, "a fast rejection still propagates");
  console.log("Sale request timeout: hung requests resolve as timeout, values and rejections pass through.");
}

/** Offline queue order (2026-11-02): while the network is down, two sales
 * queue in order with positions 1 and 2; when it returns, the drain
 * confirms them oldest-first and empties the queue. A re-save marked as a
 * restored retry of the oldest waiting basket is its retry, never a third
 * sale. */
async function testOfflineQueueOrder() {
  const values = new Map<string, string>();
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  } } });
  try {
    const base = (id: string): AtomicSaleInput => ({
      customer_id: cashCustomer, sale_date: "2026-09-26", payment_type: "cash",
      invoice_discount: 0, invoice_discount_type: "flat", tax_rate: 0, cash_received: 10,
      credit_override_confirmed: false,
      lines: [{ product_id: id, quantity: 1, selling_price: 10, discount: 0, bonus: 0, unit_mode: "main" }],
    });
    let online = false;
    const submitted: string[] = [];
    const client = {
      rpc: async (name: string, args: Record<string, unknown>) => {
        if (!online) throw new Error("simulated network down");
        if (name === "create_sales_invoice_atomic") {
          submitted.push(String(args.p_request_id));
          return { data: { transaction: { id: `sale-${submitted.length}`, invoice_number: `S-1000${submitted.length}` }, customer_name: "Cash Customer", items: [], replayed: false }, error: null };
        }
        return { data: { status: "unknown" }, error: null };
      },
    } as unknown as SupabaseClient;

    const first = await createAtomicSale(client, "org:actor", base(cashProduct));
    assert.ok("queued" in first, "First offline sale is queued");
    assert.equal(first.position, 1);
    const second = await createAtomicSale(client, "org:actor", base(otherProduct));
    assert.ok("queued" in second, "Second offline sale is queued");
    assert.equal(second.position, 2);
    assert.equal((await readPendingSalesQueue("org:actor")).length, 2);

    const retry = await createAtomicSale(client, "org:actor", base(cashProduct), { isRetry: true });
    assert.ok("queued" in retry, "Retry of the oldest waiting basket stays queued");
    assert.equal(retry.position, 1, "Retry does not become a third queued sale");
    assert.equal((await readPendingSalesQueue("org:actor")).length, 2);

    online = true;
    const drained = await drainPendingSalesQueue(client, "org:actor");
    assert.equal(drained.confirmedCount, 2);
    assert.equal(drained.remaining, 0);
    assert.deepEqual(submitted, [first.attempt.requestId, second.attempt.requestId], "Drain confirms oldest-first, in queue order");
    assert.equal((await readPendingSalesQueue("org:actor")).length, 0);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
}

/** Regression (2026-11-02 production report): two IDENTICAL offline sales
 * entered fresh are two queued sales, not one. Only a save marked as a
 * restored retry may collapse into the waiting head. */
async function testOfflineIdenticalFreshSaleQueues() {
  const values = new Map<string, string>();
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  } } });
  try {
    const input: AtomicSaleInput = {
      customer_id: cashCustomer, sale_date: "2026-09-26", payment_type: "cash",
      invoice_discount: 0, invoice_discount_type: "flat", tax_rate: 0, cash_received: 10,
      credit_override_confirmed: false,
      lines: [{ product_id: cashProduct, quantity: 1, selling_price: 10, discount: 0, bonus: 0, unit_mode: "main" }],
    };
    let online = false;
    const submitted: string[] = [];
    const client = {
      rpc: async (name: string, args: Record<string, unknown>) => {
        if (!online) throw new Error("simulated network down");
        if (name === "create_sales_invoice_atomic") {
          submitted.push(String(args.p_request_id));
          return { data: { transaction: { id: `sale-${submitted.length}`, invoice_number: `S-1000${submitted.length}` }, customer_name: "Cash Customer", items: [], replayed: false }, error: null };
        }
        return { data: { status: "unknown" }, error: null };
      },
    } as unknown as SupabaseClient;

    const first = await createAtomicSale(client, "org:actor", input);
    assert.ok("queued" in first, "First identical offline sale is queued");
    assert.equal(first.position, 1);
    // Same basket again, entered fresh (no restored-retry mark): a second
    // sale, never a collapse into the first.
    const second = await createAtomicSale(client, "org:actor", input);
    assert.ok("queued" in second, "Second identical offline sale is queued");
    assert.equal(second.position, 2);
    assert.equal((await readPendingSalesQueue("org:actor")).length, 2);
    assert.notEqual(first.attempt.requestId, second.attempt.requestId, "Fresh identical sales carry distinct request identifiers");

    online = true;
    const drained = await drainPendingSalesQueue(client, "org:actor");
    assert.equal(drained.confirmedCount, 2);
    assert.equal(drained.remaining, 0);
    assert.deepEqual(submitted, [first.attempt.requestId, second.attempt.requestId], "Drain confirms both identical sales, oldest-first");
    assert.equal((await readPendingSalesQueue("org:actor")).length, 0);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
}

type SaleResult = {
  transaction: { id: string; invoice_number: string; payment_type: string; total_amount: string; discount_amount: string; tax_amount: string; cash_received: string; change_due: string; credit_due_date: string | null };
  customer_name: string;
  items: Array<{ product_name: string; quantity: string; purchase_price_snapshot: string; inventory_bonus_main: string }>;
  replayed: boolean;
};

async function main() {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create table organizations(id uuid primary key);
      create table profiles(id uuid primary key, organization_id uuid not null, role text not null, is_active boolean default true);
      create table customers(
        id uuid primary key, organization_id uuid not null, customer_name text not null,
        is_active boolean default true, credit_policy text default 'cash_only', credit_limit numeric default 0,
        credit_days integer default 0, allow_over_limit boolean default false, allow_overdue_sales boolean default false
      );
      create table products(
        id uuid primary key, organization_id uuid not null, name text not null, unit_type text default 'Case',
        subunit_type text default 'Piece', units_per_pack integer, current_stock numeric(14,2) not null default 0 check(current_stock >= 0),
        last_purchase_price numeric, is_active boolean default true, overselling_policy text default 'block', updated_at timestamptz default now()
      );
      create table invoice_sequences(organization_id uuid, invoice_type text, current_number bigint not null, primary key(organization_id, invoice_type));
      create function next_invoice_number(p_organization_id uuid, p_invoice_type text) returns bigint language plpgsql as $$
        declare v_next bigint;
        begin
          insert into invoice_sequences values(p_organization_id, p_invoice_type, 1)
          on conflict(organization_id,invoice_type) do update set current_number=invoice_sequences.current_number+1
          returning current_number into v_next;
          return v_next;
        end
      $$;
      create function sales_tool_allowed(p_org uuid, p_tool text) returns boolean language sql stable as $$
        select exists(select 1 from profiles where id=auth.uid() and organization_id=p_org and is_active is distinct from false and role in ('owner','admin'))
      $$;
      create table sales_transactions(
        id uuid primary key default gen_random_uuid(), organization_id uuid not null, customer_id uuid not null,
        invoice_number text not null, sale_date date, payment_type text, credit_due_date date,
        credit_limit_snapshot numeric, credit_days_snapshot integer, notes text, total_amount numeric(14,2),
        discount_amount numeric(14,2) default 0, tax_rate numeric(5,2) default 0, tax_amount numeric(14,2) default 0,
        status text, invoice_type text, created_by_profile_id uuid, created_at timestamptz default now()
      );
      create table sales_items(
        id uuid primary key default gen_random_uuid(), sales_transaction_id uuid not null references sales_transactions(id),
        product_id uuid not null references products(id), quantity numeric(14,2) not null, selling_price numeric(14,2) not null,
        purchase_price_snapshot numeric(14,2), discount numeric(14,2) not null default 0,
        bonus numeric(14,2) not null default 0, unit_mode text default 'main', organization_id uuid not null
      );
      create table sales_return_items(id uuid primary key default gen_random_uuid(), quantity numeric(14,2) not null);
      create table inventory_transactions(
        id uuid primary key default gen_random_uuid(), organization_id uuid not null, product_id uuid not null,
        movement_type text, quantity_delta numeric(14,2), reason text, batch_number text, expiry_date date,
        reference_type text, reference_id uuid, created_by uuid, created_at timestamptz default now()
      );
      create function resolve_overselling_policy(p_org uuid,p_product uuid) returns text language sql stable as $$
        select coalesce(overselling_policy,'allow') from products where id=p_product and organization_id=p_org
      $$;
      create function inventory_sync_sale_item() returns trigger language plpgsql as $$ begin return coalesce(new,old); end $$;
      create table purchase_transactions(id uuid primary key, organization_id uuid not null, created_at timestamptz default now());
      create table purchase_items(
        id uuid primary key default gen_random_uuid(), purchase_transaction_id uuid not null references purchase_transactions(id),
        organization_id uuid not null, product_id uuid not null references products(id), purchase_price numeric(14,2), unit_mode text default 'main'
      );
      create table customer_payments(
        id uuid primary key default gen_random_uuid(), organization_id uuid not null, customer_id uuid not null references customers(id),
        amount numeric(14,2) not null check(amount > 0), payment_date date, payment_method text, notes text
      );
      create table customer_payment_allocations(
        id uuid primary key default gen_random_uuid(), customer_payment_id uuid not null references customer_payments(id),
        sales_transaction_id uuid not null references sales_transactions(id), amount numeric(14,2) not null check(amount > 0), organization_id uuid not null
      );
      create table audit_logs(
        id uuid primary key default gen_random_uuid(), organization_id uuid not null, actor_profile_id uuid not null,
        action text, entity_type text, entity_id uuid, entity_label text, description text, new_values jsonb,
        created_at timestamptz default now()
      );
      insert into organizations values('${org}'),('${otherOrg}');
      insert into profiles values('${owner}','${org}','owner',true),('${employee}','${org}','employee',true),('${otherOwner}','${otherOrg}','owner',true);
      insert into customers values
        ('${cashCustomer}','${org}','Cash Customer',true,'cash_only',0,0,false,false),
        ('${creditCustomer}','${org}','Credit Customer',true,'limit_and_days',50,5,false,false),
        ('${overdueCustomer}','${org}','Overdue Customer',true,'days_only',0,10,false,false),
        ('30000000-0000-4000-8000-000000000004','${otherOrg}','Other Org Customer',true,'cash_only',0,0,false,false);
      insert into products values
        ('${product}','${org}','Main Product','Case','Piece',12,20,99,true,'block',now()),
        ('${limitedProduct}','${org}','Limited Product','Unit','Piece',1,3,10,true,'block',now()),
        ('${otherProduct}','${otherOrg}','Other Org Product','Unit','Piece',1,10,10,true,'block',now()),
        ('${cashProduct}','${org}','Cash Product','Unit','Piece',1,100,10,true,'block',now()),
        ('${fractionalProduct}','${org}','Fractional Product','Case','Piece',12,1,1000,true,'block',now());
      insert into purchase_transactions(id,organization_id) values('50000000-0000-4000-8000-000000000001','${org}');
      insert into purchase_items(purchase_transaction_id,organization_id,product_id,purchase_price,unit_mode)
        values('50000000-0000-4000-8000-000000000001','${org}','${product}',2,'subunit');
      insert into sales_transactions(id,organization_id,customer_id,invoice_number,sale_date,payment_type,total_amount,status,invoice_type,created_by_profile_id,credit_due_date)
        values('60000000-0000-4000-8000-000000000001','${org}','${creditCustomer}','LEGACY-CREDIT',current_date-10,'credit',20,'confirmed','sales','${owner}',current_date+10),
              ('60000000-0000-4000-8000-000000000002','${org}','${overdueCustomer}','LEGACY-OVERDUE',current_date-20,'credit',10,'confirmed','sales','${owner}',current_date-1);
      insert into customer_payments(organization_id,customer_id,amount,payment_date,payment_method,notes)
        values('${org}','${creditCustomer}',15,current_date,'cash','legacy unallocated credit payment');
    `);

    await db.exec(readFileSync("src/lib/migrations/20260917_sales_bonus_stock.sql", "utf8"));
    await db.exec(readFileSync("src/lib/migrations/production_phase13_atomic_sales.sql", "utf8"));
    await db.exec(readFileSync("src/lib/migrations/production_phase13_atomic_sales.sql", "utf8"));
    await db.exec(readFileSync("src/lib/migrations/20260926_sales_quantity_precision.sql", "utf8"));

    const precision = await db.query<{ table_name: string; column_name: string; numeric_scale: number }>(`select table_name, column_name, numeric_scale::int
      from information_schema.columns where table_schema='public' and (table_name,column_name) in
        (('sales_items','quantity'),('sales_items','bonus'),('sales_return_items','quantity'),('products','current_stock'),('inventory_transactions','quantity_delta'))
      order by table_name,column_name`);
    assert.deepEqual(precision.rows.map(row => [row.table_name, row.column_name, Number(row.numeric_scale)]), [
      ["inventory_transactions", "quantity_delta", 6], ["products", "current_stock", 6],
      ["sales_items", "bonus", 3], ["sales_items", "quantity", 3], ["sales_return_items", "quantity", 3],
    ], "The migration widens sale and return quantities and stock conversions to their documented scales");

    const setActor = (actor = owner) => db.query("select set_config('request.jwt.claim.sub',$1,false)", [actor]);
    const create = async (requestId: string, input: Record<string, unknown>, actor = owner) => {
      await setActor(actor);
      return (await db.query<{ result: SaleResult }>(
        "select public.create_sales_invoice_atomic($1,$2::jsonb) as result",
        [requestId, JSON.stringify(input)],
      )).rows[0].result;
    };
    const status = async (requestId: string, actor = owner) => {
      await setActor(actor);
      return (await db.query<{ result: { status: string; result?: SaleResult } }>(
        "select public.get_sales_invoice_request_status($1) as result", [requestId],
      )).rows[0].result;
    };
    const snapshot = async () => {
      const row = (await db.query<{
        invoices: number; items: number; movements: number; payments: number; allocations: number; audits: number;
        main_stock: string; limited_stock: string;
      }>(`select (select count(*)::int from sales_transactions) invoices,
        (select count(*)::int from sales_items) items,
        (select count(*)::int from inventory_transactions) movements,
        (select count(*)::int from customer_payments) payments,
        (select count(*)::int from customer_payment_allocations) allocations,
        (select count(*)::int from audit_logs) audits,
        (select current_stock from products where id='${product}') main_stock,
        (select current_stock from products where id='${limitedProduct}') limited_stock`)).rows[0];
      return { ...row, main_stock: Number(row.main_stock), limited_stock: Number(row.limited_stock) };
    };
    // Derive fixture dates from the database clock (not a hard-coded calendar
    // date): the credit fixture's sale date sits 4 days in the past so its due
    // date (credit_days=5) lands tomorrow — the first credit invoice is never
    // overdue when the later override path is exercised, on any run date.
    const testDates = (await db.query<{ sale_date: string; due_date: string }>(
      "select (current_date - 4)::text as sale_date, (current_date + 1)::text as due_date",
    )).rows[0];
    const base = (extra: Record<string, unknown> = {}) => ({
      customer_id: cashCustomer,
      sale_date: testDates.sale_date,
      payment_type: "cash",
      invoice_discount: 0,
      invoice_discount_type: "flat",
      tax_rate: 0,
      cash_received: 10,
      credit_override_confirmed: false,
        lines: [{ product_id: cashProduct, quantity: 1, selling_price: 10, discount: 0, bonus: 0, unit_mode: "main" }],
      ...extra,
    });

    const cash = await create("70000000-0000-4000-8000-000000000001", base({
      cash_received: 210,
      invoice_discount: 5,
      tax_rate: 10,
      lines: [{ product_id: product, quantity: 2, selling_price: 100, discount: 10, bonus: 1, unit_mode: "main" }],
    }));
    assert.equal(cash.transaction.invoice_number, "S-100001");
    assert.equal(Number(cash.transaction.total_amount), 203.5);
    assert.equal(Number(cash.transaction.cash_received), 210);
    assert.equal(Number(cash.transaction.change_due), 6.5);
    assert.equal(Number(cash.items[0].purchase_price_snapshot), 24, "Subunit purchase cost snapshot is normalized to main units");
    assert.equal(Number(cash.items[0].inventory_bonus_main), 1);
    let state = await snapshot();
    assert.deepEqual(state, { invoices: 3, items: 1, movements: 1, payments: 2, allocations: 1, audits: 1, main_stock: 17, limited_stock: 3 });
    assert.deepEqual((await db.query<{ amount: string }>("select amount from customer_payments where customer_id=$1 and notes like 'Payment received against invoice%'", [cashCustomer])).rows.map(row => Number(row.amount)), [203.5]);
    assert.equal(Number((await db.query<{ amount: string }>("select amount from customer_payment_allocations a join sales_transactions s on s.id=a.sales_transaction_id where s.id=$1", [cash.transaction.id])).rows[0]?.amount ?? 0), 203.5);

    const replay = await create("70000000-0000-4000-8000-000000000001", base({
      cash_received: 210, invoice_discount: 5, tax_rate: 10,
      lines: [{ product_id: product, quantity: 2, selling_price: 100, discount: 10, bonus: 1, unit_mode: "main" }],
    }));
    assert.equal(replay.replayed, true);
    assert.equal(replay.transaction.id, cash.transaction.id);
    assert.deepEqual(await snapshot(), state, "Identical retry does not duplicate any record or stock movement");
    await assert.rejects(create("70000000-0000-4000-8000-000000000001", base({ cash_received: 11 })), /different sale contents/);

    const exact = await create("70000000-0000-4000-8000-000000000002", base({ cash_received: 10 }));
    assert.equal(Number(exact.transaction.change_due), 0, "Exact tender produces zero change");
    const excess = await create("70000000-0000-4000-8000-000000000003", base({ cash_received: 15 }));
    assert.equal(Number(excess.transaction.change_due), 5, "Excess tender records change due");
    const subunit = await create("70000000-0000-4000-8000-000000000004", base({
      customer_id: cashCustomer, cash_received: 20,
      lines: [{ product_id: product, quantity: 12, selling_price: 1, discount: 0, bonus: 6, unit_mode: "subunit" }],
    }));
    assert.equal(Number(subunit.items[0].inventory_bonus_main), 0.5);
    assert.equal(Number((await db.query<{ current_stock: string }>("select current_stock from products where id=$1", [product])).rows[0].current_stock), 15.5);

    const fractionalMain = await create("70000000-0000-4000-8000-000000000044", base({
      cash_received: 135, invoice_discount: 5, invoice_discount_type: "percent", tax_rate: 10,
      lines: [{ product_id: fractionalProduct, quantity: 0.125, selling_price: 1000, discount: 0.01, bonus: 0, unit_mode: "main" }],
    }));
    assert.equal(Number(fractionalMain.items[0].quantity), 0.125, "The persisted line keeps the cashier's 0.125 quantity");
    assert.equal(Number(fractionalMain.transaction.total_amount), 130.61, "0.125 × 1000 uses the same line, invoice discount, tax, and total rounding");
    assert.equal(Number(fractionalMain.transaction.change_due), 4.39);
    assert.equal(Number((await db.query<{ quantity_delta: string }>("select quantity_delta from inventory_transactions where reference_id=$1", [fractionalMain.transaction.id])).rows[0].quantity_delta), -0.125);
    assert.equal(Number((await db.query<{ current_stock: string }>("select current_stock from products where id=$1", [fractionalProduct])).rows[0].current_stock), 0.875);

    const sqlHalfCentLine = await create("70000000-0000-4000-8000-000000000048", base({
      cash_received: 10.08,
      lines: [{ product_id: cashProduct, quantity: 0.125, selling_price: 80.60, discount: 0, bonus: 0, unit_mode: "main" }],
    }));
    const jsHalfCentLine = calculateSaleAmounts([{ quantity: 0.125, sellingPrice: 80.60 }]);
    assert.equal(Number(sqlHalfCentLine.transaction.total_amount), 10.08, "PostgreSQL NUMERIC rounds 0.125 × 80.60 (10.075) half away from zero");
    assert.equal(jsHalfCentLine.total, Number(sqlHalfCentLine.transaction.total_amount), "JavaScript sale totals match the actual atomic SQL result");
    assert.equal(Number(sqlHalfCentLine.transaction.change_due), 0);
    const sqlReceipt = buildAtomicSaleReceipt(sqlHalfCentLine, {
      scope: "test-org:test-owner", business: "Test Shop", fallbackDate: "today", fallbackPayment: "cash",
    });
    assert.equal(getReceiptLineRows(sqlReceipt)[0]?.amount, Number(sqlHalfCentLine.transaction.total_amount), "Receipt line amount matches the SQL sale amount");
    assert.equal(sqlReceipt.total, Number(sqlHalfCentLine.transaction.total_amount), "Receipt total retains the SQL amount");

    const historyTransaction = (await db.query<{ row: Record<string, unknown> }>(
      `select json_build_object('id',st.id,'invoice_number',st.invoice_number,'sale_date',st.sale_date,'payment_type',st.payment_type,'credit_due_date',st.credit_due_date,'total_amount',st.total_amount::text,'discount_amount',st.discount_amount::text,'tax_rate',st.tax_rate::text,'tax_amount',st.tax_amount::text,'created_by_profile_id',st.created_by_profile_id,'customer_id',st.customer_id,'customers',json_build_object('customer_name',c.customer_name)) row from sales_transactions st join customers c on c.id=st.customer_id where st.id=$1`,
      [sqlHalfCentLine.transaction.id],
    )).rows[0].row;
    const historyItem = (await db.query<{ row: Record<string, unknown> }>(
      `select json_build_object('sales_transaction_id',si.sales_transaction_id,'quantity',si.quantity::text,'selling_price',si.selling_price::text,'discount',si.discount::text,'unit_mode',si.unit_mode,'product_id',si.product_id,'products',json_build_object('name',p.name,'unit_type',p.unit_type,'subunit_type',p.subunit_type)) row from sales_items si join products p on p.id=si.product_id where si.sales_transaction_id=$1`,
      [sqlHalfCentLine.transaction.id],
    )).rows[0].row;
    const historyQuery = (rows: Record<string, unknown>[]) => {
      const query: Record<string, unknown> & { then?: (resolve: (result: unknown) => unknown) => unknown } = {};
      for (const method of ["select", "eq", "in", "gte", "lte", "order"]) {
        query[method] = () => query;
      }
      query.then = (resolve) => Promise.resolve({ data: rows, error: null }).then(resolve);
      return query;
    };
    const historyClient = {
      from: (table: string) => historyQuery(table === "sales_transactions" ? [historyTransaction] : table === "sales_items" ? [historyItem] : []),
    } as unknown as SupabaseClient;
    const history = await buildSalesInvoices(historyClient, { organizationId: org });
    assert.equal(history.ok, true);
    assert.equal(history.docs?.[0]?.lines[0]?.quantity, 0.125, "sales history retains the stored three-decimal quantity");
    assert.equal(history.docs?.[0]?.lines[0]?.quantity_text, "0.125 Unit", "history displays all entered fractional quantity digits");
    assert.equal(history.docs?.[0]?.lines[0]?.line_total, Number(sqlHalfCentLine.transaction.total_amount), "history line calculation matches the PostgreSQL sale result");

    const exportItems = await db.query<{ row: Record<string, unknown> }>(
      `select json_build_object('quantity',si.quantity::text,'unit_mode',si.unit_mode,'products',json_build_object('name',p.name,'unit_type',p.unit_type,'subunit_type',p.subunit_type)) row from sales_items si join products p on p.id=si.product_id where si.sales_transaction_id=$1`,
      [sqlHalfCentLine.transaction.id],
    );
    const itemColumn = salesInvoicesImportConfig.export?.columns.find(column => column.key === "sales_items");
    const exportRow = { sales_items: [exportItems.rows[0].row] };
    assert.equal(itemColumn?.transform?.(exportRow.sales_items, exportRow), "Cash Product 0.125 Unit", "sales invoice export preserves the stored three-decimal quantity and unit");

    const roundingInputs = ["0.0049", "0.005", "0.0149", "0.015", "10.0749", "10.075", "-0.005", "-10.075", "999999999999.99"];
    const sqlRounding = await db.query<{ input: string; rounded: string }>(
      "select value::text input, round(value, 2)::text rounded from unnest($1::numeric[]) as value",
      [roundingInputs],
    );
    for (const row of sqlRounding.rows) {
      assert.equal(roundMoney(Number(row.input)), Number(row.rounded), `JavaScript rounding matches actual PostgreSQL NUMERIC round(${row.input}, 2)`);
    }

    const invalidCalculations: Array<{ input: Record<string, unknown>; check: () => unknown; message: RegExp; id: string }> = [
      { id: "70000000-0000-4000-8000-000000000096", input: base({ lines: [{ product_id: cashProduct, quantity: 0, selling_price: 1, discount: 0, bonus: 0, unit_mode: "main" }] }), check: () => calculateSaleAmounts([{ quantity: 0, sellingPrice: 1 }]), message: /quantity/i },
      { id: "70000000-0000-4000-8000-000000000097", input: base({ lines: [{ product_id: cashProduct, quantity: 1, selling_price: 1.001, discount: 0, bonus: 0, unit_mode: "main" }] }), check: () => calculateSaleAmounts([{ quantity: 1, sellingPrice: 1.001 }]), message: /precision|invalid sale line/i },
      { id: "70000000-0000-4000-8000-000000000098", input: base({ lines: [{ product_id: cashProduct, quantity: 0.001, selling_price: 5, discount: 0.01, bonus: 0, unit_mode: "main" }] }), check: () => calculateSaleAmounts([{ quantity: 0.001, sellingPrice: 5, discount: 0.01 }]), message: /discount/i },
    ];
    for (const invalid of invalidCalculations) {
      assert.throws(invalid.check, invalid.message, "JavaScript rejects an input outside the SQL calculation contract");
      await assert.rejects(create(invalid.id, invalid.input), invalid.message, "the actual PostgreSQL function rejects the same unsupported input");
    }

    const parityCases = [
      { id: "70000000-0000-4000-8000-000000000090", quantity: 0.125, sellingPrice: 80.60, discount: 0.03, invoiceDiscount: 10, invoiceDiscountType: "percent" as const, taxRate: 10, cashReceived: 10 },
      { id: "70000000-0000-4000-8000-000000000091", quantity: 0.1, sellingPrice: 0.50, discount: 0, invoiceDiscount: 0, invoiceDiscountType: "flat" as const, taxRate: 10, cashReceived: 0.06 },
      { id: "70000000-0000-4000-8000-000000000092", quantity: 0.001, sellingPrice: 4.90, discount: 0, invoiceDiscount: 0, invoiceDiscountType: "flat" as const, taxRate: 0, cashReceived: 0 },
      { id: "70000000-0000-4000-8000-000000000093", quantity: 0.001, sellingPrice: 5.00, discount: 0, invoiceDiscount: 0, invoiceDiscountType: "flat" as const, taxRate: 0, cashReceived: 0.01 },
      { id: "70000000-0000-4000-8000-000000000094", quantity: 0.001, sellingPrice: 5.10, discount: 0, invoiceDiscount: 0, invoiceDiscountType: "flat" as const, taxRate: 0, cashReceived: 0.01 },
      { id: "70000000-0000-4000-8000-000000000095", quantity: 0.001, sellingPrice: 15.00, discount: 0.01, invoiceDiscount: 0, invoiceDiscountType: "flat" as const, taxRate: 0, cashReceived: 0.01 },
    ];
    for (const scenario of parityCases) {
      const line = { product_id: cashProduct, quantity: scenario.quantity, selling_price: scenario.sellingPrice, discount: scenario.discount, bonus: 0, unit_mode: "main" };
      const sqlLineAmounts = await db.query<{ line_subtotal: string; line_discount: string; subtotal: string }>(
        "select round($1::numeric * $2::numeric, 2)::text line_subtotal, $3::numeric::text line_discount, round($1::numeric * $2::numeric - $3::numeric, 2)::text subtotal",
        [scenario.quantity, scenario.sellingPrice, scenario.discount],
      );
      const jsAmounts = calculateSaleAmounts([{ quantity: scenario.quantity, sellingPrice: scenario.sellingPrice, discount: scenario.discount }], {
        invoiceDiscount: scenario.invoiceDiscount, invoiceDiscountType: scenario.invoiceDiscountType, taxRate: scenario.taxRate,
      });
      const sqlSale = await create(scenario.id, base({
        cash_received: scenario.cashReceived,
        invoice_discount: scenario.invoiceDiscount,
        invoice_discount_type: scenario.invoiceDiscountType,
        tax_rate: scenario.taxRate,
        lines: [line],
      }));
      const transaction = sqlSale.transaction;
      assert.equal(jsAmounts.lineSubtotal, Number(sqlLineAmounts.rows[0].line_subtotal), "Line amounts match PostgreSQL NUMERIC results");
      assert.equal(jsAmounts.lineDiscount, Number(sqlLineAmounts.rows[0].line_discount), "Line discounts match PostgreSQL NUMERIC results");
      assert.equal(jsAmounts.subtotal, Number(sqlLineAmounts.rows[0].subtotal), "Discounted subtotals match PostgreSQL NUMERIC results");
      assert.equal(jsAmounts.invoiceDiscount, Number(transaction.discount_amount), "Invoice discount matches the atomic SQL result");
      assert.equal(jsAmounts.tax, Number(transaction.tax_amount), "Tax matches the atomic SQL result");
      assert.equal(jsAmounts.total, Number(transaction.total_amount), "Total matches the atomic SQL result");
      const drawer = buildRetailDrawerSummary({ total: jsAmounts.total, received: scenario.cashReceived });
      assert.equal(drawer.received, Number(transaction.cash_received), "Tender cents match the atomic SQL result");
      assert.equal(drawer.expected, Number(transaction.total_amount), "Tender summary uses the SQL sale total");
      assert.equal(drawer.change, Number(transaction.change_due), "Tender change matches the atomic SQL result");
      const receipt = buildAtomicSaleReceipt(sqlSale, {
        scope: `test-org:${scenario.id}`, business: "Test Shop", fallbackDate: "today", fallbackPayment: "cash",
      });
      assert.equal(getReceiptLineRows(receipt)[0]?.amount, Number(sqlLineAmounts.rows[0].subtotal), "Receipt line amount matches PostgreSQL's NUMERIC line expression");
      assert.equal(receipt.total, Number(transaction.total_amount), "Receipt total matches the persisted SQL sale total");
    }

    const fractionalSubunit = await create("70000000-0000-4000-8000-000000000045", base({
      cash_received: 135, invoice_discount: 5, invoice_discount_type: "percent", tax_rate: 10,
      lines: [{ product_id: fractionalProduct, quantity: 0.125, selling_price: 1000, discount: 0.01, bonus: 0.125, unit_mode: "subunit" }],
    }));
    assert.equal(Number(fractionalSubunit.items[0].quantity), 0.125, "Sub-unit sales keep the entered fractional quantity");
    assert.equal(Number(fractionalSubunit.transaction.total_amount), 130.61);
    assert.equal(Number((await db.query<{ quantity_delta: string }>("select quantity_delta from inventory_transactions where reference_id=$1", [fractionalSubunit.transaction.id])).rows[0].quantity_delta), -0.020833);
    assert.equal(Number((await db.query<{ current_stock: string }>("select current_stock from products where id=$1", [fractionalProduct])).rows[0].current_stock), 0.854167, "Sub-unit quantity and bonus convert to main units at six decimal places");

    const lineRound = await create("70000000-0000-4000-8000-000000000046", base({
      cash_received: 0.01,
      lines: [{ product_id: fractionalProduct, quantity: 0.333, selling_price: 0.05, discount: 0.01, bonus: 0, unit_mode: "main" }],
    }));
    assert.equal(Number(lineRound.transaction.total_amount), 0.01, "A fractional line rounds to cents before invoice totals");

    state = await snapshot();
    for (const [key, input] of [
      ["70000000-0000-4000-8000-000000000011", base({ cash_received: 0 })],
      ["70000000-0000-4000-8000-000000000012", base({ cash_received: 9.99 })],
    ] as const) {
      await assert.rejects(create(key, input), /less than the sale total/);
    }
    const exactNoTenderField = await create("70000000-0000-4000-8000-000000000010", base({ cash_received: null }));
    assert.equal(Number(exactNoTenderField.transaction.cash_received), 10, "Advanced cash invoice without a tender field is treated as exact payment");
    state = await snapshot();
    await assert.rejects(create("70000000-0000-4000-8000-000000000013", base({ lines: [{ product_id: limitedProduct, quantity: 0, selling_price: 10 }] })), /Invalid sale line/);
    await assert.rejects(create("70000000-0000-4000-8000-000000000016", base({ lines: [{ product_id: cashProduct, quantity: 0.1251, selling_price: 1000 }] })), /quantity and bonus support three decimals/);
    await assert.rejects(create("70000000-0000-4000-8000-000000000017", base({ lines: [{ product_id: cashProduct, quantity: 1, selling_price: 10.001 }] })), /quantity and bonus support three decimals/);
    await assert.rejects(create("70000000-0000-4000-8000-000000000018", base({ cash_received: 10.001 })), /Invalid cash received/);
    await assert.rejects(create("70000000-0000-4000-8000-000000000014", base({ invoice_discount: 11 })), /Invalid invoice discount/);
    await assert.rejects(create("70000000-0000-4000-8000-000000000015", base({ tax_rate: 1000 })), /Invalid invoice discount or tax rate/);
    assert.deepEqual(await snapshot(), state, "Blank/zero/short cash and invalid sale inputs write nothing");

    const creditInput = base({
      customer_id: creditCustomer, payment_type: "credit", cash_received: 0, tax_rate: 0,
      lines: [{ product_id: product, quantity: 4, selling_price: 10, discount: 0, bonus: 0, unit_mode: "main" }],
    });
    const credit = await create("70000000-0000-4000-8000-000000000020", creditInput);
    assert.equal(credit.transaction.credit_due_date, testDates.due_date, "credit due date is sale date plus the customer's credit days");
    assert.equal(Number(credit.transaction.total_amount), 40);
    await assert.rejects(create("70000000-0000-4000-8000-000000000021", { ...creditInput, lines: [{ ...creditInput.lines[0], quantity: 10 }] }), /credit limit exceeded/);
    await db.query("update customers set allow_over_limit=true where id=$1", [creditCustomer]);
    const creditOverride = await create("70000000-0000-4000-8000-000000000021", { ...creditInput, credit_override_confirmed: true, lines: [{ ...creditInput.lines[0], quantity: 10 }] });
    assert.equal(Number(creditOverride.transaction.total_amount), 100);
    const creditBalance = (await db.query<{ balance: string }>(`select sum(total_amount) - 15 as balance from sales_transactions where customer_id=$1 and payment_type='credit'`, [creditCustomer])).rows[0].balance;
    assert.equal(Number(creditBalance), 145, "Credit balance includes prior invoice net of unallocated payment plus new invoices");
    assert.equal((await db.query("select id from customer_payments where customer_id=$1 and notes like 'Payment received against invoice%'", [creditCustomer])).rows.length, 0, "Credit sale creates no cash payment");

    const overdueInput = base({
      customer_id: overdueCustomer, payment_type: "credit", cash_received: 0,
      lines: [{ product_id: product, quantity: 1, selling_price: 5, discount: 0, bonus: 0, unit_mode: "main" }],
    });
    await assert.rejects(create("70000000-0000-4000-8000-000000000030", overdueInput), /overdue credit invoices/);
    await db.query("update customers set allow_overdue_sales=true where id=$1", [overdueCustomer]);
    await assert.rejects(create("70000000-0000-4000-8000-000000000030", overdueInput), /override confirmation/);
    const overdueOverride = await create("70000000-0000-4000-8000-000000000030", { ...overdueInput, credit_override_confirmed: true });
    assert.equal(overdueOverride.transaction.payment_type, "credit");

    state = await snapshot();
    await db.exec("alter table sales_items add constraint fail_atomic_item check(product_id <> '" + product + "') not valid");
    await assert.rejects(create("70000000-0000-4000-8000-000000000040", base({ lines: [{ product_id: product, quantity: 1, selling_price: 10 }] })), /fail_atomic_item/);
    await db.exec("alter table sales_items drop constraint fail_atomic_item");
    assert.deepEqual(await snapshot(), state, "Late item failure rolls back invoice and trigger stock movement");

    await db.exec("alter table customer_payments add constraint fail_atomic_payment check(amount < 0) not valid");
    await assert.rejects(create("70000000-0000-4000-8000-000000000041", base()), /fail_atomic_payment/);
    await db.exec("alter table customer_payments drop constraint fail_atomic_payment");
    assert.deepEqual(await snapshot(), state, "Payment failure rolls back invoice, items, and stock ledger");

    await db.exec("alter table customer_payment_allocations add constraint fail_atomic_allocation check(amount < 0) not valid");
    await assert.rejects(create("70000000-0000-4000-8000-000000000042", base()), /fail_atomic_allocation/);
    await db.exec("alter table customer_payment_allocations drop constraint fail_atomic_allocation");
    assert.deepEqual(await snapshot(), state, "Allocation failure rolls back payment and all earlier writes");

    await db.exec("alter table audit_logs add constraint fail_atomic_audit check(action <> 'created') not valid");
    await assert.rejects(create("70000000-0000-4000-8000-000000000043", base()), /fail_atomic_audit/);
    await db.exec("alter table audit_logs drop constraint fail_atomic_audit");
    assert.deepEqual(await snapshot(), state, "Audit failure rolls back the entire sale");

    const unknownId = "70000000-0000-4000-8000-000000000050";
    assert.deepEqual(await status(unknownId), { status: "unknown" });
    const committedWithoutResponse = await create(unknownId, base());
    void committedWithoutResponse;
    const afterLostResponseRetry = await create(unknownId, base());
    assert.equal(afterLostResponseRetry.replayed, true, "Retry after a simulated lost response returns the committed result");
    assert.equal((await status(unknownId)).status, "confirmed");

    state = await snapshot();
    const duplicateId = "70000000-0000-4000-8000-000000000051";
    const duplicateResults = await Promise.all([create(duplicateId, base()), create(duplicateId, base())]);
    assert.equal(duplicateResults[0].transaction.id, duplicateResults[1].transaction.id);
    assert.equal((await snapshot()).invoices, state.invoices + 1, "Concurrent identical submissions create one sale");

    const stockInput = base({ cash_received: 20 });
    const stockResults = await Promise.allSettled([
      create("70000000-0000-4000-8000-000000000060", { ...stockInput, lines: [{ product_id: limitedProduct, quantity: 2, selling_price: 10, discount: 0, bonus: 0, unit_mode: "main" }] }),
      create("70000000-0000-4000-8000-000000000061", { ...stockInput, lines: [{ product_id: limitedProduct, quantity: 2, selling_price: 10, discount: 0, bonus: 0, unit_mode: "main" }] }),
    ]);
    assert.equal(stockResults.filter(result => result.status === "fulfilled").length, 1, "Competing sales cannot oversell block-policy stock");
    assert.equal(Number((await db.query<{ current_stock: string }>("select current_stock from products where id=$1", [limitedProduct])).rows[0].current_stock), 1);

    await assert.rejects(create("70000000-0000-4000-8000-000000000070", base(), employee), /Owner sales permission/);
    await assert.rejects(create("70000000-0000-4000-8000-000000000071", base({ customer_id: "30000000-0000-4000-8000-000000000004" })), /Customer is unavailable/);
    await assert.rejects(create("70000000-0000-4000-8000-000000000072", base({ lines: [{ product_id: otherProduct, quantity: 1, selling_price: 10 }] })), /Product is unavailable/);
    const otherOrgSale = await create("70000000-0000-4000-8000-000000000001", base({
      customer_id: "30000000-0000-4000-8000-000000000004",
      lines: [{ product_id: otherProduct, quantity: 1, selling_price: 10 }],
    }), otherOwner);
    assert.equal(otherOrgSale.transaction.invoice_number, "S-100001", "Request identifiers are unique within each organization");

    const recoveryInput = base({
      cash_received: 10,
      lines: [{ product_id: cashProduct, quantity: 1, selling_price: 10, discount: 0, bonus: 0, unit_mode: "main" }],
    }) as AtomicSaleInput;
    await db.query("update products set current_stock=1 where id=$1", [cashProduct]);
    const storage = new Map<string, string>();
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    const installWindow = () => Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value); },
      removeItem: (key: string) => { storage.delete(key); },
    } } });
    let createCalls = 0;
    let statusCalls = 0;
    let recoveryRequestId = "";
    const recoveryClient = {
      rpc: async (name: string, args: Record<string, unknown>) => {
        if (name === "create_sales_invoice_atomic") {
          createCalls += 1;
          recoveryRequestId = String(args.p_request_id);
          assert.equal(args.p_request_id, recoveryRequestId, "The persisted request identifier is preserved on initial submission");
          await create(String(args.p_request_id), args.p_input as Record<string, unknown>);
          throw new Error("simulated lost creation response after database commit");
        }
        statusCalls += 1;
        if (statusCalls === 1) throw new Error("simulated lost immediate status response");
        assert.equal(args.p_request_id, recoveryRequestId, "Recovery checks the original request identifier");
        return { data: await status(String(args.p_request_id)), error: null };
      },
    } as unknown as SupabaseClient;
    try {
      installWindow();
      // Offline-queue contract (2026-11-02): an unconfirmed sale is QUEUED
      // for the caller to show a provisional receipt, not thrown. The safety
      // properties below are unchanged: the attempt survives, and recovery
      // confirms it without another sale RPC.
      const firstAttempt = await createAtomicSale(recoveryClient, `${org}:${owner}`, recoveryInput);
      assert.ok("queued" in firstAttempt, "An unconfirmed sale is queued instead of thrown");
      assert.equal(firstAttempt.attempt.requestId, recoveryRequestId);
      const pendingAfterReload = await readPendingAtomicSale(`${org}:${owner}`);
      assert.equal(pendingAfterReload?.requestId, recoveryRequestId);
      assert.equal(Number((await db.query<{ current_stock: string }>("select current_stock from products where id=$1", [cashProduct])).rows[0].current_stock), 0, "The first request consumed the last stock unit");
      await db.query("update products set is_active=false where id=$1", [cashProduct]);
      await db.query("update customers set is_active=false where id=$1", [cashCustomer]);
      const afterCommit = await db.query<{ invoices: number; items: number; movements: number; stock: string }>(`select
        (select count(*)::int from sales_transactions where request_id=$1) invoices,
        (select count(*)::int from sales_items si join sales_transactions st on st.id=si.sales_transaction_id where st.request_id=$1) items,
        (select count(*)::int from inventory_transactions where reference_id=(select id from sales_transactions where request_id=$1)) movements,
        (select current_stock from products where id=$2) stock`, [recoveryRequestId, cashProduct]);
      const committedInvoice = (await db.query<{ invoice_number: string }>("select invoice_number from sales_transactions where request_id=$1", [recoveryRequestId])).rows[0].invoice_number;
      installWindow(); // New browser context, same durable local storage.
      const recovered = await reconcilePendingAtomicSale(recoveryClient, `${org}:${owner}`);
      assert.ok(recovered.result, "Recovered sale result exists");
      assert.equal(recovered.result.transaction.invoice_number, committedInvoice);
      assert.ok("previousPendingConfirmed" in recovered && recovered.previousPendingConfirmed);
      assert.equal(createCalls, 1, "A confirmed request is recovered without another sale RPC");
      assert.equal(statusCalls, 2, "The initial status response is lost and the reloaded page reconciles it");
      assert.equal(await readPendingAtomicSale(`${org}:${owner}`), null);
      const afterRecovery = await db.query<{ invoices: number; items: number; movements: number; stock: string }>(`select
        (select count(*)::int from sales_transactions where request_id=$1) invoices,
        (select count(*)::int from sales_items si join sales_transactions st on st.id=si.sales_transaction_id where st.request_id=$1) items,
        (select count(*)::int from inventory_transactions where reference_id=(select id from sales_transactions where request_id=$1)) movements,
        (select current_stock from products where id=$2) stock`, [recoveryRequestId, cashProduct]);
      assert.deepEqual(afterRecovery.rows[0], afterCommit.rows[0], "Recovery after product/customer changes adds no invoice, item, movement, or stock change");
    } finally {
      if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
      else Reflect.deleteProperty(globalThis, "window");
    }

    await db.exec("set role authenticated");
    await setActor(employee);
    await assert.rejects(db.query("select public.create_sales_invoice_atomic($1,$2::jsonb)", ["70000000-0000-4000-8000-000000000080", JSON.stringify(base())]), /Owner sales permission/);
    await db.exec("reset role");
    await testWizardSales(db, { ...base(), customer_id: cashCustomer, cash_received: 10,
      lines: [{ product_id: cashProduct, quantity: 1, selling_price: 10, discount: 0, bonus: 0, unit_mode: "main" }] });
    await testAtomicSaleClientRetry();
    await testOfflineApprovalSubmission();
    await testAtomicSaleClientRejectionSurfacesReason();
    await testSyncWaitingPoisonedHead();
    await testOfflineQueueOrder();
    await testOfflineIdenticalFreshSaleQueues();
    await testSaleRequestTimeout();
    console.log("Atomic sales PostgreSQL tests passed: cash/credit, tender/change, stock conversions, discounts/tax, rollback, idempotency, authorization, tenant scope, and stock limits.");
  } finally {
    await db.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
