import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validShift, shiftRevision } from "../src/lib/books/shift";
import { convertAmount, parseConversionRate } from "../src/lib/books/currency";

// Executable inventory of books amounts. Quantities, percentage discounts,
// identifiers and audit event snapshots are unchanged.
const fields: Record<string, string> = {
  products: "default_selling_price default_purchase_price last_purchase_price",
  customer_product_prices: "last_selling_price",
  customers: "credit_limit outstanding_balance",
  suppliers: "credit_limit outstanding_balance",
  sales_transactions:
    "total_amount discount_amount tax_amount cash_received change_due credit_limit_snapshot",
  sales_items: "selling_price purchase_price_snapshot discount",
  sales_order_items: "unit_price discount",
  sales_return_items: "unit_price discount",
  purchase_transactions: "total_amount discount_amount tax_amount",
  purchase_items: "purchase_price selling_price",
  purchase_order_items: "unit_price",
  purchase_return_items: "unit_price",
  customer_payments: "amount",
  customer_payment_allocations: "amount",
  supplier_payments: "amount",
  supplier_payment_allocations: "amount",
  expenses: "amount",
  collections: "amount",
  sales_targets: "target_value",
  sales_orders: "invoice_discount cash_received",
  drawer_events: "amount",
};
const extras: Record<string, string> = {
  products: "current_stock integer default 12",

  sales_order_items: "sales_order_id uuid",
  purchase_order_items: "purchase_order_id uuid",
  sales_orders: "invoice_discount_type text default 'flat'",
  sales_targets: "metric text default 'revenue'",
};
async function run() {
  const now = new Date("2026-12-29T12:00Z");
  const request = {
    fromCurrency: "EUR",
    toCurrency: "PKR",
    effectiveDate: "2026-12-29",
    rate: "250",
  };
  assert.ok(validShift(request, now));
  for (const change of [
    { effectiveDate: "2026-12-28" },
    { toCurrency: "EUR" },
    { rate: "0" },
    { rate: "0.0000001" },
    { rate: "1000000" },
  ])
    assert.ok(!validShift({ ...request, ...change }, now));
  let count = 0;
  const db = {
    from: () => ({ select: () => ({ eq: () => ({ count, error: null }) }) }),
  } as unknown as Parameters<typeof shiftRevision>[0];
  const revision = await shiftRevision(db, "org", request);
  count = 2;
  assert.notEqual(
    revision?.token,
    (await shiftRevision(db, "org", request))?.token,
  );
  // PostgreSQL numeric rounds ties away from zero at two decimals.
  assert.equal(
    convertAmount("1.25", parseConversionRate("0.004").micro),
    "0.01",
  );
  assert.equal(
    convertAmount("1.234", parseConversionRate("250").micro),
    "308.50",
  );
  const pg = new PGlite();
  const org = "'00000000-0000-0000-0000-000000000001'";
  const other = "'00000000-0000-0000-0000-000000000002'";
  const postings = [
    "customer_payments",
    "supplier_payments",
    "expenses",
    "sales_transactions",
    "purchase_transactions",
    "collections",
    "sales_orders",
  ];
  try {
    await pg.exec(`
create table organizations(id uuid, books_currency text);
insert into organizations values (${org},'EUR'),(${other},'EUR');
create table profiles(id uuid, organization_id uuid, role text, is_active boolean);
insert into profiles values (${org},${org},'owner',true);
create table currency_conversion_events(id uuid default gen_random_uuid(), created_at timestamptz default now(), organization_id uuid,actor_profile_id uuid,from_currency text,to_currency text,rate numeric,control_totals_before jsonb,control_totals_after jsonb);
create table audit_logs(organization_id uuid,actor_profile_id uuid,action text,entity_type text,entity_id uuid,entity_label text,description text,new_values jsonb);
create table purchase_orders(id uuid,organization_id uuid);
insert into purchase_orders values (${org},${org});
${Object.entries(fields)
  .map(
    ([table, list]) => `
create table ${table}(id uuid,organization_id uuid,${list
      .split(" ")
      .map((c) => c + " numeric default 10.25")
      .join(",")}${extras[table] ? "," + extras[table] : ""});
insert into ${table}(id,organization_id) values (${org},${org}),(${other},${other});
`,
  )
  .join("")}
create role anon;
create role authenticated;
create role service_role;
create table payment_accounts (id uuid,organization_id uuid, account_type text,display_name text, currency text,opening_balance numeric);
insert into payment_accounts select gen_random_uuid(),${org},kind,'Foreign '||kind,'USD',10.25
  from unnest(array['bank','cash','jazzcash','easypaisa','other']) kind;
insert into payment_accounts values (${other},${other},'bank','Other','EUR',10.25);
create table payment_account_transfers(organization_id uuid, amount numeric,currency text,exchange_rate numeric);
insert into payment_account_transfers values (${org},10.25,'USD',3);
create table historical_records(organization_id uuid,total_amount numeric,payload jsonb);
insert into historical_records values (${org},10.25,'{"currency":"EUR","total_amount":10.25,"lines":[{"unit_price":10.25,"quantity":1}]}');
${postings
  .map(
    (
      table,
    ) => `alter table ${table} add payment_account_id uuid,add account_amount numeric,add account_currency text,add exchange_rate numeric;
update ${table} set payment_account_id=(select id from payment_accounts where organization_id=${org} and account_type='bank'),account_amount=10.25,account_currency='USD',exchange_rate=2 where organization_id=${org};`,
  )
  .join("")}
alter table sales_transactions add currency text default 'EUR',add base_total numeric default 10.25;
update sales_order_items set sales_order_id=id;
update purchase_order_items set purchase_order_id=id;
-- Stand-in for the installation's control totals function.
create function books_conversion_control_totals(uuid,boolean) returns jsonb language sql set search_path=public as $$
select jsonb_build_object(${Object.entries(fields)
      .map(
        ([table, list]) =>
          `'${table}',(select jsonb_build_object('units',count(*),'total',sum(${list.split(" ")[0]})) from ${table} where organization_id=$1)`,
      )
      .join(",")});
$$;
`);
    await pg.exec(
      readFileSync(
        "src/lib/migrations/20261224_currency_foundation.sql",
        "utf8",
      ),
    );
    await pg.exec(
      readFileSync("src/lib/migrations/20270102_books_accounts.sql", "utf8"),
    );
    const shift = (target: string, rate: string, actor = org) =>
      pg.query(
        `select shift_workspace_books(${org},${actor},'${target}',${rate},'${target === "PKR" ? "EUR" : "PKR"}',${target === "PKR" ? 0 : 1})`,
      );
    // Force a late failure while the event is being written. Every table
    // including the workspace denomination must roll back together.
    await pg.exec(
      "alter table currency_conversion_events add constraint forced_rollback check(rate < 250)",
    );
    await assert.rejects(shift("PKR", "250"), /forced_rollback/);
    await pg.exec(
      "alter table currency_conversion_events drop constraint forced_rollback",
    );
    await assert.rejects(shift("PKR", "250", other), /books.forbidden/);
    for (const [target, rate, expected] of [
      ["PKR", "250", "2562.50"],
      ["EUR", "0.004", "10.25"],
    ]) {
      await shift(target, rate);
      await assert.rejects(shift(target, rate), /books.sameCurrency/);
      const checkCount = async (sql: string, n: number) =>
        assert.equal((await pg.query(sql)).rows.length, n, sql);
      await checkCount(
        `select * from payment_accounts where organization_id=${org} and currency='${target}' and opening_balance=${expected}`,
        5,
      );
      await checkCount(
        `select * from payment_accounts where organization_id=${other} and currency='EUR' and opening_balance=10.25`,
        1,
      );
      await checkCount(
        `select * from payment_account_transfers where currency='${target}' and amount=${expected} and exchange_rate=1`,
        1,
      );
      await checkCount(
        `select * from historical_records where total_amount=${expected} and (payload#>>'{lines,0,unit_price}')::numeric=${expected} and payload->>'currency'='${target}'`,
        1,
      );
      await checkCount(
        `select * from sales_transactions where organization_id=${org} and currency='${target}' and base_total=${expected}`,
        1,
      );
      for (const table of postings)
        await checkCount(
          `select * from ${table} where organization_id=${org} and account_currency='${target}' and account_amount=${expected} and exchange_rate=1`,
          1,
        );
      // Named bank = opening + customer receipt - expense - supplier settlement
      // - cash purchase. The mirrored sale and collection are not extra receipts.
      await checkCount(
        `select a.id from payment_accounts a where a.organization_id=${org} and account_type='bank'
        and opening_balance + (select sum(account_amount) from customer_payments where payment_account_id=a.id)
          - (select sum(account_amount) from expenses where payment_account_id=a.id)
          - (select sum(account_amount) from supplier_payments where payment_account_id=a.id)
          - (select sum(account_amount) from purchase_transactions where payment_account_id=a.id)
          = -${expected}`,
        1,
      );
      await assert.rejects(
        pg.query(
          `insert into payment_account_transfers values (${org},1,'USD',1)`,
        ),
        /current workspace currency/,
      );
      await assert.rejects(
        pg.query(
          `update expenses set account_currency='USD' where organization_id=${org}`,
        ),
        /current workspace currency/,
      );
      await pg.exec(`begin; insert into payment_account_transfers values (${org},1,'${target}',1);
        insert into expenses(organization_id,payment_account_id,account_currency,account_amount,exchange_rate,amount)
        select organization_id,id,'${target}',1,1,1 from payment_accounts where organization_id=${org};`);
      await checkCount(
        `select * from expenses where organization_id=${org} and account_currency='${target}' and amount=1`,
        5,
      );
      await pg.exec("rollback");
      for (const [table, list] of Object.entries(fields)) {
        const rows = (
          await pg.query<Record<string, string>>(
            `select * from ${table} order by id`,
          )
        ).rows;
        for (const key of list.split(" ")) {
          assert.equal(rows[0][key], expected, table + "." + key);
          assert.equal(rows[1][key], "10.25");
        }
      }
      assert.equal(
        (
          await pg.query<{ books_currency: string }>(
            `select books_currency from organizations where id=${org}`,
          )
        ).rows[0].books_currency,
        target,
      );
    }
    assert.equal(
      (await pg.query("select * from products where current_stock=12")).rows
        .length,
      2,
    );
    await assert.rejects(shift("PKR", "250"), /books.stalePreview/);
    assert.equal((await pg.query("select * from audit_logs")).rows.length, 2);
    assert.equal(
      (
        await pg.query(
          `select * from currency_conversion_events where actor_profile_id=${org} and created_at is not null and (control_totals_before->'products'->>'units')::int=1 and (control_totals_before->'customers'->>'total')::numeric*rate=(control_totals_after->'customers'->>'total')::numeric`,
        )
      ).rows.length,
      2,
    );
    console.log(
      "PASS EUR ×250 → PKR ×0.004 → EUR, 24 tables including accounts, transfers, imported history, tenant isolation, duplicate and audit checks",
    );
  } finally {
    await pg.close();
  }
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
