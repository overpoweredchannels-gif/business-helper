"use client";
import type { Customer } from "@/lib/tradeos/types";

import React, { useEffect, useMemo, useState } from "react";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import HistoricalRecords from "@/components/import-export/HistoricalRecords";
import { formatBooksMoney } from "@/lib/tradeos/formatters";
import { useRegional } from "@/components/regional/RegionalProvider";

import {
  collectionMethod,
  customerAlert,
  ledgerPayments,
  accountRows,
  totals,
  empty,
  num,
  present,
  type Data,
  type Invoice,
} from "@/lib/sales/customer-accounts";
const money = formatBooksMoney;
const showDate = (value?: string | null) => value?.slice(0, 10) || "—";
export function useAccounts(
  organizationId: string | null,
  customers: Customer[],
  today: string,
  currency: string,
) {
  const [version, reload] = React.useReducer((n) => n + 1, 0);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    data: Data;
    error?: string;
  }>();
  const key = organizationId + ":" + currency + ":" + version;
  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    cloudFetch("/api/customers/history")
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.ok)
          throw Error(result.error || "Cannot load balances");
        if (active) setSnapshot({ key, data: result });
      })
      .catch((reason) => {
        if (active) setSnapshot({ key, data: empty, error: String(reason) });
      });
    return () => {
      active = false;
    };
  }, [key, organizationId, customers]);
  const raw = snapshot?.key === key ? snapshot.data : empty;
  // An account refresh can finish after an archive. The catalog owns active status.
  const data = useMemo(() => {
    const statuses = new Map(
      customers.map((c) => [c.id, c.is_active !== false]),
    );
    return {
      ...raw,
      customers: raw.customers.map((c) => ({
        ...c,
        is_active: statuses.get(c.id) ?? c.is_active,
      })),
    };
  }, [raw, customers]);
  const rows = useMemo(() => accountRows(data), [data]);
  const accounts = useMemo(() => {
    const grouped = new Map<string, Invoice[]>();
    for (const row of rows)
      if (row.customer_id) {
        const list = grouped.get(row.customer_id) ?? [];
        list.push(row);
        grouped.set(row.customer_id, list);
      }
    return new Map(
      data.customers.map((c) => [c.id, totals(grouped.get(c.id) ?? [], today)]),
    );
  }, [data, rows, today]);
  return {
    data,
    accounts,
    rows,
    today,
    reload,
    loading: snapshot?.key !== key,
    error: snapshot?.key === key ? snapshot.error : null,
  };
}
export type Book = ReturnType<typeof useAccounts>;
type Pay = (id: string) => void;
const button =
  "min-h-11 rounded border border-primary px-3 py-2 text-sm text-primary";
const input =
  "min-h-11 min-w-0 max-w-full rounded border border-input bg-card px-3 py-2";
export const policies: Record<string, string> = {
  cash_only: "Cash Only",
  limit_only: "Limit",
  days_only: "Days",
  limit_and_days: "Limit + Days",
  unrestricted: "Unrestricted",
};
function Table({
  headers,
  rows,
}: {
  headers: string[];
  rows: React.ReactNode[][];
}) {
  return (
    <div className="overflow-x-auto rounded border border-border">
      <table className="w-full whitespace-nowrap text-left text-sm tabular-nums">
        <thead className="bg-muted">
          <tr>
            {headers.map((h) => (
              <th className="p-3" key={h}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t border-border">
              {row.map((v, j) => (
                <td key={j} className="p-3">
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="p-4">No matching entries</p>}
    </div>
  );
}
export function PaymentLedger({
  book,
  id,
  from = "",
  to = "",
}: {
  book: Book;
  id?: string;
  from?: string;
  to?: string;
}) {
  const [query, search] = useState("");
  const [method, filter] = useState("");
  const names = new Map(
    book.data.customers.map((c) => [c.id, c.customer_name]),
  );
  const invoices = new Map(
    book.data.transactions.map((tx) => [tx.id, tx.invoice_number]),
  );
  const links = new Map<string, string[]>();
  for (const a of book.data.allocations)
    if (a.customer_payment_id) {
      const list = links.get(a.customer_payment_id) ?? [];
      list.push(invoices.get(a.sales_transaction_id) ?? "—");
      links.set(a.customer_payment_id, list);
    }
  const payments = ledgerPayments(book.data, id);
  const rows = payments
    .filter((p) => !method || method === p.payment_method)
    .map((p) => [
      (p.payment_date || p.created_at).slice(0, 10),
      names.get(p.customer_id ?? "") ?? "—",
      links.get(p.id)?.join(", ") || "Unallocated",
      money(p.amount),
      present(p.payment_method),
      present(p.reference),
      present(p.notes),
    ])
    .filter(
      (row) =>
        (!from || row[0] >= from) &&
        (!to || row[0] <= to) &&
        row.join(" ").toLowerCase().includes(query.trim().toLowerCase()),
    );
  return (
    <section className="space-y-3">
      <h3 className="font-semibold">Payment ledger</h3>
      <div className="flex flex-wrap gap-2">
        <input
          className={input}
          aria-label="Search payments"
          placeholder="Customer, invoice or reference"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select
          className={input}
          aria-label="Payment method filter"
          value={method}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">All methods</option>
          {Array.from(new Set(payments.map((p) => p.payment_method)))
            .filter(Boolean)
            .map((m) => (
              <option key={m}>{m}</option>
            ))}
        </select>
      </div>
      <Table
        headers={[
          "Date",
          "Customer",
          "Invoice",
          "Amount",
          "Method",
          "Reference",
          "Note",
        ]}
        rows={rows}
      />
    </section>
  );
}
export function CreditList({
  book,
  id,
  pay,
  open,
}: {
  book: Book;
  id?: string;
  pay?: Pay;
  open?: Pay;
}) {
  const [term, search] = useState("");
  const [filter, setFilter] = useState("");
  const rows = book.data.customers
    .filter((c) =>
      id
        ? c.id === id
        : c.is_active !== false &&
          c.customer_name.toLowerCase().includes(term.trim().toLowerCase()),
    )
    .flatMap((c) => {
      const b = book.accounts.get(c.id)!;
      const policy = c.credit_policy || "cash_only";
      const limit = policy.startsWith("limit");
      const flag = policy === "cash_only" && b.outstanding > 0;
      if (
        filter &&
        !(filter === "late"
          ? b.late
          : filter === "due"
            ? b.outstanding
            : filter === "flag"
              ? flag
              : policy === filter)
      )
        return [];
      return [
        [
          open ? (
            <button className={button} onClick={() => open(c.id)}>
              {c.customer_name}
            </button>
          ) : (
            c.customer_name
          ),
          <span
            key="policy"
            className={flag ? "font-semibold text-warning" : ""}
          >
            {policies[policy]}
            {flag ? " · Balance due" : ""}
          </span>,
          limit ? money(num(c.credit_limit)) : "—",
          policy.includes("days") ? num(c.credit_days) : "—",
          money(b.outstanding),
          limit
            ? money(Math.max(0, num(c.credit_limit) - b.outstanding))
            : policy === "cash_only"
              ? money(0)
              : "No limit",
          b.due.length,
          b.late,
          money(b.overdue),
          pay && b.due.length > 0 ? (
            <button className={button} onClick={() => pay(c.id)}>
              Record payment
            </button>
          ) : null,
        ],
      ];
    });
  return (
    <section className="space-y-3">
      {!id && (
        <div className="flex flex-wrap gap-2">
          <input
            className={input}
            aria-label="Search credit customers"
            placeholder="Customer name"
            value={term}
            onChange={(e) => search(e.target.value)}
          />
          <select
            className={input}
            aria-label="Credit filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">All active customers</option>
            {Object.entries({
              ...policies,
              due: "Outstanding",
              late: "Overdue",
              flag: "Cash Only with balance",
            }).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
      )}
      <Table
        headers={[
          "Customer",
          "Policy",
          "Limit",
          "Days",
          "Outstanding",
          "Available",
          "Unpaid",
          "Overdue count",
          "Overdue",
          "Action",
        ]}
        rows={rows}
      />
    </section>
  );
}

export default function CustomerHistory({
  book,
  organizationId,
  customer,
  pay,
  restore,
  pending,
  actions,
  overview,
  recordPayment,
  onBack,
}: {
  book: Book;
  organizationId: string | null;
  customer: Customer;
  onBack: () => void;
  pay?: Pay;
  restore?: Pay;
  pending: boolean;
  actions?: React.ReactNode;
  overview?: React.ReactNode;
  recordPayment?: React.ReactNode;
}) {
  const { t } = useRegional();
  const { data, loading, error } = book;
  const [section, tab] = useState("Overview");
  const selectedId = customer.id;
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const profiles = useMemo(
    () => new Map(data.profiles.map((row) => [String(row.id), row])),
    [data.profiles],
  );
  const products = useMemo(
    () => new Map(data.products.map((row) => [String(row.id), row])),
    [data.products],
  );
  const transactionsById = useMemo(
    () => new Map(data.transactions.map((row) => [String(row.id), row])),
    [data.transactions],
  );
  const history = useMemo(() => {
    const within = (value: string) => {
      const day = value.slice(0, 10);
      return (!dateFrom || day >= dateFrom) && (!dateTo || day <= dateTo);
    };
    const transactions = book.rows.filter(
      (row) =>
        String(row.customer_id) === String(selectedId) &&
        !["cancelled", "void"].includes(String(row.status)) &&
        within(row.sale_date ?? row.created_at),
    );
    const txIds = new Set(transactions.map((row) => String(row.id)));
    const salesItems = data.salesItems.filter((row) =>
      txIds.has(String(row.sales_transaction_id)),
    );
    const payments = data.payments.filter(
      (row) =>
        String(row.customer_id) === String(selectedId) &&
        within(row.payment_date ?? row.created_at),
    );
    const orders = data.orders.filter(
      (row) =>
        String(row.customer_id) === String(selectedId) &&
        within(row.order_date ?? row.created_at),
    );
    const orderIds = new Set(orders.map((row) => String(row.id)));
    const orderItems = data.orderItems.filter((row) =>
      orderIds.has(String(row.sales_order_id)),
    );
    return { transactions, salesItems, payments, orders, orderItems };
  }, [book.rows, data, dateFrom, dateTo, selectedId]);

  const balance = totals(history.transactions, book.today);
  const account = book.accounts.get(selectedId);
  const summary = useMemo(() => {
    const pendingOrders = history.orders.filter((row) =>
      ["draft", "pending_approval", "confirmed"].includes(String(row.status)),
    );
    const productStats = new Map<
      string,
      { qty: number; revenue: number; price: number; date: string }
    >();
    const sortedItems = [...history.salesItems].sort((a, b) =>
      String(
        transactionsById.get(String(b.sales_transaction_id))?.sale_date ??
          b.created_at,
      ).localeCompare(
        String(
          transactionsById.get(String(a.sales_transaction_id))?.sale_date ??
            a.created_at,
        ),
      ),
    );
    for (const item of sortedItems) {
      const id = String(item.product_id);
      const current = productStats.get(id) ?? {
        qty: 0,
        revenue: 0,
        price: num(item.selling_price),
        date: "",
      };
      current.qty += num(item.quantity);
      current.revenue +=
        num(item.quantity) * num(item.selling_price) - num(item.discount);
      if (!current.date) {
        const tx = transactionsById.get(String(item.sales_transaction_id));
        current.date = tx?.sale_date ?? tx?.created_at ?? item.created_at;
        current.price = num(item.selling_price);
      }
      productStats.set(id, current);
    }
    const monthly = new Map<string, number>();
    for (const tx of history.transactions) {
      const month = String(tx.sale_date ?? tx.created_at).slice(0, 7);
      monthly.set(month, (monthly.get(month) ?? 0) + num(tx.total_amount));
    }
    return {
      pendingOrders,
      topProducts: [...productStats.entries()].sort(
        (a, b) => b[1].revenue - a[1].revenue,
      ),
      monthly: [...monthly.entries()].sort((a, b) => b[0].localeCompare(a[0])),
    };
  }, [history, transactionsById]);

  function navigate(next: string) {
    if (pending) return;
    if (next === "Payments" && recordPayment) pay?.(selectedId);
    setDateFrom("");
    setDateTo("");
    tab(next);
    window.scrollTo(0, 0);
  }
  const home = section === "Overview";
  const name = customer.customer_name;
  const methods: Record<string, string> = {
    cash: "Cash",
    bank: "Bank",
    card: "Card",
    other: "Cheque",
    credit: "Credit (sales)",
  };
  const preferred = customer.preferred_payment_method;
  const method = collectionMethod(data, selectedId, preferred);
  return (
    <div className="sales-customer-history min-w-0 space-y-5 [overflow-wrap:anywhere] [&_select]:max-w-full [&_select]:min-w-0 [&_button]:min-h-11">
      <button
        type="button"
        className={button}
        disabled={pending}
        onClick={home ? onBack : () => navigate("Overview")}
      >
        ← Back to{" "}
        {home
          ? customer.is_active === false
            ? "Archived customers"
            : "Customers"
          : name}
      </button>
      <h1 className="font-heading text-3xl font-semibold">
        {home ? name : section + " · " + name}
      </h1>
      {loading && <p role="status">{t("history.loading")}</p>}
      {error && (
        <p role="alert">
          {error} <button onClick={book.reload}>Retry</button>
        </p>
      )}
      {account && (
        <>
          {home && (
            <>
              <nav
                aria-label="Customer detail sections"
                className="grid gap-3 sm:grid-cols-3"
              >
                {["Purchases & history", "Payments", "Credit"].map((next) => (
                  <button
                    key={next}
                    type="button"
                    disabled={pending}
                    className={button}
                    onClick={() => navigate(next)}
                  >
                    {next} <span aria-hidden>→</span>
                  </button>
                ))}
              </nav>
              <div className="flex flex-wrap items-center gap-2">
                {actions}
                {customer.is_active === false && restore && (
                  <button
                    disabled={pending}
                    className={button}
                    onClick={() => restore(customer.id)}
                  >
                    Archived · Restore
                  </button>
                )}
              </div>
            </>
          )}
          {section === "Payments" &&
            customer.is_active !== false &&
            recordPayment}
          {["Purchases & history", "Payments"].includes(section) && (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex min-w-0 flex-col gap-1 text-sm">
                <span>{t("records.from")}</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-sm">
                <span>{t("records.to")}</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
            </div>
          )}
          {section === "Payments" && (
            <PaymentLedger
              book={book}
              id={selectedId}
              from={dateFrom}
              to={dateTo}
            />
          )}
          {section === "Credit" && <CreditList book={book} id={selectedId} />}
          {(section === "Purchases & history" || section === "Credit") && (
            <>
              <h4 className="font-semibold">
                {section === "Credit"
                  ? "Credit invoice ledger"
                  : "Sales invoices"}
              </h4>
              <Table
                headers={[
                  "Invoice",
                  "Date",
                  "Total",
                  "Paid",
                  "Returns",
                  "Remaining",
                  "Status",
                  "Due",
                  "Method",
                  "Salesman",
                ]}
                rows={history.transactions
                  .filter(
                    (tx) =>
                      section === "Purchases & history" ||
                      tx.payment_type === "credit",
                  )
                  .map((tx) => [
                    tx.invoice_number,
                    showDate(tx.sale_date ?? tx.created_at),
                    money(tx.total_amount),
                    money(tx.paid),
                    money(tx.returned),
                    money(tx.remaining),
                    !tx.remaining
                      ? "Paid"
                      : tx.credit_due_date && tx.credit_due_date < book.today
                        ? "Overdue"
                        : tx.paid
                          ? "Partial"
                          : "Unpaid",
                    showDate(tx.credit_due_date),
                    tx.payment_type,
                    profiles.get(String(tx.created_by_profile_id))
                      ?.display_name ?? "—",
                  ])}
              />
            </>
          )}
          {section === "Overview" && (
            <>
              <section className="space-y-3 rounded border border-border bg-card p-4 tabular-nums">
                <h4 className="font-semibold">
                  {dateFrom || dateTo ? "Selected invoices" : "All invoices"} ·{" "}
                  {balance.rows.length}{" "}
                  {balance.rows.length === 1 ? "invoice" : "invoices"} ·{" "}
                  {balance.due.length} unpaid · {money(balance.overdue)} overdue
                </h4>
                <p>
                  Total {money(balance.total)} − Paid {money(balance.paid)} −
                  Returns {money(balance.returned)} − Adjustments (
                  {money(balance.adjustment)}) ={" "}
                  <strong>Outstanding {money(balance.outstanding)}</strong>
                </p>
                <p className="text-sm text-muted-foreground">
                  Totals include discounts. Paid includes net cash and card
                  sales at checkout and payments applied to credit invoices.
                  Adjustments offset excess payments or returns and rounding.
                  Outstanding is the remaining collectible credit, including
                  overdue invoices.
                </p>
              </section>

              <h2 className="font-semibold">Overview</h2>
              <dl className="grid gap-4 rounded border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  [
                    "Status",
                    customer.is_active === false ? "Archived" : "Active",
                  ],
                  ["Customer type", present(customer.customer_type)],
                  ["Alerts", customerAlert(balance, customer.credit_policy)],
                  ["Shop", present(customer.shop_name)],
                  ["Organization", present(customer.organization_name)],
                  ["Contact", present(customer.contact_person)],
                  ["Phone", present(customer.phone)],
                  ["WhatsApp", present(customer.whatsapp)],
                  ["Address", present(customer.address)],
                  ["Area", present(customer.area)],
                  ["City", present(customer.city)],
                  ["Shipping address", present(customer.shipping_address)],
                  [
                    "Default payment method",
                    methods[method] +
                      (preferred === method ? "" : " (automatic)"),
                  ],
                  [
                    "Sales preference",
                    preferred ? (methods[preferred] ?? preferred) : "—",
                  ],
                  [
                    "Credit policy",
                    policies[customer.credit_policy || "cash_only"],
                  ],
                  [
                    "Credit limit",
                    customer.credit_limit == null
                      ? "—"
                      : money(num(customer.credit_limit)),
                  ],
                  ["Credit days", customer.credit_days ?? "—"],
                  [
                    "Available credit",
                    customer.credit_policy?.startsWith("limit")
                      ? money(
                          Math.max(
                            0,
                            num(customer.credit_limit) - balance.outstanding,
                          ),
                        )
                      : "—",
                  ],
                  [
                    "Allow over limit",
                    customer.allow_over_limit ? "Yes" : "No",
                  ],
                  [
                    "Allow overdue sales",
                    customer.allow_overdue_sales ? "Yes" : "No",
                  ],
                  ["Notes", present(customer.notes)],
                ].map(([key, value]) => (
                  <div key={key}>
                    <dt className="text-sm text-body">{key}</dt>
                    <dd className="font-medium">{value}</dd>
                  </div>
                ))}
              </dl>
              {overview}
            </>
          )}
          {section === "Purchases & history" && (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <section className="rounded border border-border bg-card p-5">
                  <h4 className="mb-3 font-medium">
                    {t("history.topProductsTitle")}
                  </h4>
                  {summary.topProducts.length ? (
                    <div className="space-y-2 text-sm">
                      {summary.topProducts.slice(0, 10).map(([id, item]) => (
                        <div
                          key={id}
                          className="flex justify-between gap-3 border-b border-border/60 pb-2"
                        >
                          <div>
                            <div className="font-medium">
                              {products.get(id)?.name ??
                                t("customers.productFallback").replace(
                                  "{id}",
                                  id,
                                )}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {t("history.qtyLast")
                                .replace("{qty}", String(item.qty))
                                .replace("{date}", showDate(item.date))}
                            </div>
                          </div>
                          <div className="text-right">
                            {formatBooksMoney(item.revenue)}
                            <div className="text-xs text-muted-foreground">
                              {t("history.lastPrice").replace(
                                "{price}",
                                formatBooksMoney(item.price),
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {t("history.noProductHistory")}
                    </p>
                  )}
                </section>
                <section className="rounded border border-border bg-card p-5">
                  <h4 className="mb-3 font-medium">
                    {t("history.monthlySales")}
                  </h4>
                  {summary.monthly.length ? (
                    summary.monthly.slice(0, 12).map(([month, amount]) => (
                      <div
                        key={month}
                        className="flex justify-between border-b border-border/60 py-2 text-sm"
                      >
                        <span>{month}</span>
                        <strong>{formatBooksMoney(amount)}</strong>
                      </div>
                    ))
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {t("history.noMonthlySales")}
                    </p>
                  )}
                </section>
              </div>
              <HistoricalRecords
                key={selectedId}
                organizationId={organizationId}
                partyId={selectedId}
                partyType="customer"
              />
              <div className="space-y-3 lg:hidden">
                {history.orders.map((order) => (
                  <article
                    key={order.id}
                    className="rounded border border-border bg-card p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-medium text-foreground">
                        {order.so_number}
                      </p>
                      <p className="text-sm tabular-nums text-foreground">
                        {
                          history.orderItems.filter(
                            (item) =>
                              String(item.sales_order_id) === String(order.id),
                          ).length
                        }{" "}
                        {t("history.colItems")}
                      </p>
                    </div>
                    <dl className="mt-2 space-y-1 text-sm text-muted-foreground">
                      <div className="flex justify-between gap-3">
                        <dt>{t("money.date")}</dt>
                        <dd className="text-foreground/80">
                          {showDate(order.order_date ?? order.created_at)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt>{t("history.colExpected")}</dt>
                        <dd className="text-foreground/80">
                          {showDate(order.expected_date)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt>{t("sell.statusLabel")}</dt>
                        <dd className="capitalize text-foreground/80">
                          {String(order.status).replaceAll("_", " ")}
                        </dd>
                      </div>
                    </dl>
                  </article>
                ))}
              </div>
              <section className="hidden lg:block overflow-x-auto rounded border border-border bg-card p-5">
                <h4 className="mb-3 font-medium">{t("history.ordersTitle")}</h4>
                <table className="w-full min-w-[620px] text-sm tabular-nums">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2 pr-3">{t("sell.orderLabel")}</th>
                      <th>{t("money.date")}</th>
                      <th>{t("history.colExpected")}</th>
                      <th>{t("sell.statusLabel")}</th>
                      <th>{t("history.colItems")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.orders.map((order) => (
                      <tr key={order.id} className="border-b border-border/60">
                        <td className="py-2 pr-3 font-medium">
                          {order.so_number}
                        </td>
                        <td>
                          {showDate(order.order_date ?? order.created_at)}
                        </td>
                        <td>{showDate(order.expected_date)}</td>
                        <td className="capitalize">
                          {String(order.status).replaceAll("_", " ")}
                        </td>
                        <td>
                          {
                            history.orderItems.filter(
                              (item) =>
                                String(item.sales_order_id) ===
                                String(order.id),
                            ).length
                          }
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!history.orders.length && (
                  <p className="py-3 text-sm text-muted-foreground">
                    {t("history.noOrdersInPeriod")}
                  </p>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
