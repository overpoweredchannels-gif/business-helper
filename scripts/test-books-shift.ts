import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validShift, shiftRevision } from "../src/lib/books/shift";
import { convertAmount, parseConversionRate } from "../src/lib/books/currency";

// Executable inventory of books amounts. Quantities, percentage discounts,
// native account evidence, legacy FX documents and imports are not books.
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
  customer_payments: "account_amount numeric default 20",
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
  assert.notEqual(revision, await shiftRevision(db, "org", request));
  // PostgreSQL numeric rounds ties away from zero at two decimals.
  assert.equal(
    convertAmount("1.25", parseConversionRate("0.004").micro),
    "0.01",
  );
  const pg = new PGlite();
  const org = "'00000000-0000-0000-0000-000000000001'";
  const other = "'00000000-0000-0000-0000-000000000002'";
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
update sales_order_items set sales_order_id=id;
update purchase_order_items set purchase_order_id=id;
-- Stand-in for the installation's control totals function.
create function books_conversion_control_totals(uuid,boolean) returns jsonb language sql as $$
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
    const shift = (target: string, rate: string, actor = org) =>
      pg.query(
        `select convert_organization_books_currency(${org},${actor},'${target}',${rate})`,
      );
    await assert.rejects(shift("PKR", "250", other), /books.forbidden/);
    for (const [target, rate, expected] of [
      ["PKR", "250", "2562.50"],
      ["EUR", "0.004", "10.25"],
    ]) {
      await shift(target, rate);
      await assert.rejects(shift(target, rate), /books.sameCurrency/);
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
    assert.equal(
      (
        await pg.query(
          "select * from customer_payments where account_amount=20",
        )
      ).rows.length,
      2,
    );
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
      "PASS EUR ×250 → PKR ×0.004 → EUR, 21 tables, tenant isolation, duplicate and audit checks",
    );
  } finally {
    await pg.close();
  }
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
