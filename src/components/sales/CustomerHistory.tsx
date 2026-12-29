"use client";
import type { Customer } from "@/lib/tradeos/types";

import React, { useEffect, useMemo, useState } from "react";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { readJsonBody } from "@/lib/tradeos/safe-json";
import { authorizedFetch } from "@/lib/tradeos/authorized-fetch";
import HistoricalRecords from "@/components/import-export/HistoricalRecords";
import { formatBooksMoney } from "@/lib/tradeos/formatters";
import { useRegional } from "@/components/regional/RegionalProvider";

import { WALK_IN_CUSTOMER_NAME } from "@/lib/offline/walk-in-customer";
type AssignmentOptions = {
  employees: Array<{ id: string; full_name: string; designation: string }>;
  territories: Array<{ id: string; name: string }>;
  routes: Array<{
    id: string;
    name: string;
    territory_id: string | null;
    assigned_salesman_id?: string | null;
  }>;
  routeStops: Array<{ route_id: string; customer_id: string }>;
};
import {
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
    const statuses = new Map(customers.map(c => [c.id, c.is_active !== false]));
    return { ...raw, customers: raw.customers.map(c =>
      ({ ...c, is_active: statuses.get(c.id) ?? c.is_active })) };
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
    .filter(p => !method || method === p.payment_method)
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
          <span key="policy" className={flag ? "font-semibold text-warning" : ""}>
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
  customerId,
  initialId,
  pay,
  restore,
  pending,
  actions,
  overview,
  recordPayment,
}: {
  book: Book;
  organizationId: string | null;
  customerId?: string;
  initialId?: string;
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
  const [archived, archive] = useState(false);
  const options = useMemo(
    () => data.customers.filter((c) => (c.is_active === false) === archived),
    [data, archived],
  );
  const [requestedId, select] = useState(customerId ?? initialId ?? "");
  const selectedId = customerId ?? (options.some(c => c.id === requestedId) ? requestedId : "");
  function setSelectedId(id: string) {
    setAssignmentTerritoryId(undefined);
    setAssignmentRouteId(undefined);
    setAssignmentEmployeeId(undefined);
    setAssignmentMessage(null);
    select(id);
    tab("Overview");
  }
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [assignmentOptions, setAssignmentOptions] =
    useState<AssignmentOptions | null>(null);
  const [draftTerritory, setAssignmentTerritoryId] = useState<string>();
  const [draftRoute, setAssignmentRouteId] = useState<string>();
  const [draftEmployee, setAssignmentEmployeeId] = useState<string>();
  const [assignmentMessage, setAssignmentMessage] = useState<string | null>(
    null,
  );
  const [assignmentSaving, setAssignmentSaving] = useState(false);

  useEffect(() => {
    if (!organizationId) return;
    cloudFetch("/api/customers/assignment-options")
      .then(async (response) => {
        const result = await readJsonBody(response);
        if (response.ok && result?.ok) {
          const { employees, territories, routes, routeStops } = result;
          if (
            Array.isArray(employees) &&
            Array.isArray(territories) &&
            Array.isArray(routes) &&
            Array.isArray(routeStops)
          ) {
            setAssignmentOptions({
              employees,
              territories,
              routes,
              routeStops,
            });
          }
        }
      })
      .catch(() => undefined);
  }, [organizationId]);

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
  const matchingCustomers = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return options;
    const ids = new Set<string>();
    for (const row of options) {
      if (
        [
          row.customer_name,
          row.shop_name,
          row.organization_name,
          row.contact_person,
          row.phone,
          row.whatsapp,
          row.city,
          row.area,
        ].some((value) =>
          String(value ?? "")
            .toLowerCase()
            .includes(term),
        )
      )
        ids.add(String(row.id));
    }
    for (const row of [...data.transactions, ...data.orders]) {
      const profile = profiles.get(String(row.created_by_profile_id));
      const documentNumber =
        "invoice_number" in row ? row.invoice_number : row.so_number;
      if (
        [documentNumber, profile?.display_name, profile?.email].some((value) =>
          String(value ?? "")
            .toLowerCase()
            .includes(term),
        )
      )
        ids.add(String(row.customer_id));
    }
    return options.filter((row) => ids.has(String(row.id)));
  }, [options, data.orders, data.transactions, profiles, search]);
  const customer = data.customers.find(
    (row) => String(row.id) === String(selectedId),
  );

  const assignmentTerritoryId = draftTerritory ?? customer?.assigned_territory_id ?? "";
  const assignmentEmployeeId = draftEmployee ?? customer?.assigned_salesman_id ?? "";
  const assignmentRouteId = draftRoute ?? assignmentOptions?.routeStops.find(
    stop => stop.customer_id === selectedId,
  )?.route_id ?? "";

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

  const customerOverview = matchingCustomers.map((row) => {
    const b = book.accounts.get(row.id)!;
    return {
      row,
      invoiceCount: b.rows.length,
      totalSales: b.total,
      outstanding: b.outstanding,
      unpaid: b.due.length,
    };
  });
  const saveIndividualAssignment = async () => {
    if (!customer || customer.customer_name === WALK_IN_CUSTOMER_NAME) return;
    setAssignmentSaving(true);
    setAssignmentMessage(null);
    try {
      const response = await authorizedFetch(
        `/api/customers/${customer.id}/assignment`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            territory_id: assignmentTerritoryId || null,
            route_id: assignmentRouteId || null,
            salesman_id: assignmentEmployeeId || null,
          }),
        },
      );
      const result = await response.json();
      if (!response.ok || !result.ok)
        throw new Error(result.error ?? t("history.assignmentSaveError"));
      book.reload();
      setAssignmentMessage(t("history.assignmentSaved"));
    } catch (reason) {
      setAssignmentMessage(
        reason instanceof Error
          ? reason.message
          : t("history.assignmentSaveError"),
      );
    } finally {
      setAssignmentSaving(false);
    }
  };

  const assignCompleteRoute = async () => {
    if (!assignmentEmployeeId || !assignmentRouteId) {
      setAssignmentMessage(t("history.selectEmployeeRouteFirst"));
      return;
    }
    setAssignmentSaving(true);
    setAssignmentMessage(null);
    try {
      const response = await cloudFetch(`/api/identity/employees/${assignmentEmployeeId}/assignment`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            territory_id: assignmentTerritoryId || null,
            route_id: assignmentRouteId,
            assignment_scope: "route_all",
            customer_ids: [],
          }),
        },
      );
      const result = await readJsonBody(response);
      if (!response.ok || !result?.ok)
        throw new Error(result?.error ?? t("history.routeAssignError"));
      setAssignmentMessage(
        t("history.routeAssigned").replace(
          "{count}",
          String(result.customer_ids?.length ?? 0),
        ),
      );
    } catch (reason) {
      setAssignmentMessage(
        reason instanceof Error
          ? reason.message
          : t("history.routeAssignError"),
      );
    } finally {
      setAssignmentSaving(false);
    }
  };

  return (
    <div className="sales-customer-history min-w-0 space-y-5 [overflow-wrap:anywhere] [&_select]:max-w-full [&_select]:min-w-0 [&_button]:min-h-11">
      {!customerId && (
        <button
          className={button}
          aria-pressed={archived}
          onClick={() => {
            archive(!archived);
            setSelectedId("");
            setSearch("");
          }}
        >
          {archived ? "Show active customers" : "Show archived customers"}
        </button>
      )}
      {!customerId && (
        <div className="grid gap-4 md:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1 text-sm">
            <span>{t("history.searchLabel")}</span>
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSelectedId("");
              }}
              placeholder={t("history.searchPlaceholder")}
              className="min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-sm">
            <span>{t("sell.customer")}</span>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">{t("history.selectCustomer")}</option>
              {options.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.customer_name}
                  {present(row.shop_name) !== "—" ? ` — ${row.shop_name}` : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {loading && (
        <p className="text-sm text-muted-foreground">{t("history.loading")}</p>
      )}
      {error && (
        <p className="rounded border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {!customerId && !selectedId && !loading && !error && (
        <Table
          headers={[
            "Customer",
            "Area",
            "Invoices",
            "Total",
            "Outstanding",
            "Unpaid",
            "Profile",
          ]}
          rows={customerOverview.map(
            ({ row, invoiceCount, totalSales, outstanding, unpaid }) => [
              row.customer_name + (archived ? " · Archived" : ""),
              present(row.area || row.city),
              invoiceCount,
              money(totalSales),
              money(outstanding),
              unpaid,
              <button key="open" className={button} onClick={() => setSelectedId(row.id)}>
                Open
              </button>,
            ],
          )}
        />
      )}
      {customer && account && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {!customerId && (
              <h3 className="mr-auto text-xl font-semibold">
                {customer.customer_name}
              </h3>
            )}
            {actions}
            {customer.is_active === false && restore && (
              <button disabled={pending} className={button} onClick={() => restore(customer.id)}>
                Archived · Restore
              </button>
            )}
          </div>
          <nav
            aria-label="Customer detail sections"
            className="flex flex-wrap gap-2"
          >
            {[
              "Overview",
              "History",
              "Purchases",
              "Payments",
              "Credit",
              ...(pay && recordPayment && customer.is_active !== false ? ["Record payment"] : []),
              ...(customer.customer_name === WALK_IN_CUSTOMER_NAME
                ? []
                : ["Assignment"]),
            ].map((name) => (
              <button
                key={name}
                aria-pressed={section === name}
                className={
                  section === name
                    ? "min-h-11 rounded bg-primary px-3 text-primary-foreground"
                    : button
                }
                onClick={() => {
                  if (section === name) return;
                  if (name === "Record payment") pay?.(customer.id);
                  setDateFrom("");
                  setDateTo("");
                  tab(name);
                }}
              >
                {name}
              </button>
            ))}
          </nav>
          {section === "Record payment" && customer.is_active !== false && recordPayment}
          {["History", "Purchases", "Payments"].includes(section) && (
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
          {section === "Assignment" &&
            (assignmentOptions ? (
              <div>
                <section className="rounded border border-border bg-card p-5">
                  <h4 className="mb-1 font-medium">
                    {t("history.assignmentTitle")}
                  </h4>
                  <p className="mb-3 text-xs text-muted-foreground">
                    {t("history.assignmentHint")}
                  </p>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <label className="flex min-w-0 flex-col gap-1 text-sm">
                      <span>{t("history.territory")}</span>
                      <select
                        value={assignmentTerritoryId}
                        onChange={(event) => {
                          setAssignmentTerritoryId(event.target.value);
                          setAssignmentRouteId("");
                        }}
                        className="min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="">{t("history.noTerritory")}</option>
                        {assignmentOptions.territories.map((territory) => (
                          <option key={territory.id} value={territory.id}>
                            {territory.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex min-w-0 flex-col gap-1 text-sm">
                      <span>{t("history.route")}</span>
                      <select
                        value={assignmentRouteId}
                        disabled={!assignmentTerritoryId}
                        onChange={(event) =>
                          setAssignmentRouteId(event.target.value)
                        }
                        className="min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="">{t("history.noRoute")}</option>
                        {assignmentOptions.routes
                          .filter(
                            (route) =>
                              route.territory_id === assignmentTerritoryId,
                          )
                          .map((route) => (
                            <option key={route.id} value={route.id}>
                              {route.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label className="flex min-w-0 flex-col gap-1 text-sm">
                      <span>{t("history.employee")}</span>
                      <select
                        value={assignmentEmployeeId}
                        onChange={(event) =>
                          setAssignmentEmployeeId(event.target.value)
                        }
                        className="min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="">{t("history.unassigned")}</option>
                        {assignmentOptions.employees.map((employee) => (
                          <option key={employee.id} value={employee.id}>
                            {employee.full_name} ·{" "}
                            {employee.designation.replaceAll("_", " ")}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={assignmentSaving}
                      onClick={saveIndividualAssignment}
                      className="min-h-11 rounded bg-primary px-3 py-2 text-sm text-white disabled:opacity-50"
                    >
                      {t("history.assignCustomer")}
                    </button>
                    <button
                      type="button"
                      disabled={
                        assignmentSaving ||
                        !assignmentRouteId ||
                        !assignmentEmployeeId
                      }
                      onClick={assignCompleteRoute}
                      className="min-h-11 rounded border border-primary px-3 py-2 text-sm text-primary disabled:opacity-50"
                    >
                      {t("history.assignRoute")}
                    </button>
                  </div>
                  {assignmentMessage && (
                    <p className="mt-2 text-sm text-foreground/80">
                      {assignmentMessage}
                    </p>
                  )}
                </section>
              </div>
            ) : (
              <p>Assignment options unavailable.</p>
            ))}
          {section === "Payments" && (
            <PaymentLedger
              book={book}
              id={selectedId}
              from={dateFrom}
              to={dateTo}
            />
          )}
          {section === "Credit" && <CreditList book={book} id={selectedId} />}
          {(section === "Purchases" || section === "Credit") && (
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
                    (tx) => section === "Purchases" || tx.payment_type === "credit",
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
                  {balance.rows.length} {balance.rows.length === 1 ? "invoice" : "invoices"} · {balance.due.length} unpaid ·{" "}
                  {money(balance.overdue)} overdue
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
              <section className="rounded border border-border bg-card p-5">

                <p className="text-sm text-muted-foreground">
                  {present(customer.shop_name || customer.organization_name)}
                </p>
                <div className="mt-3 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    {t("history.contactPrefix")}{" "}
                    {present(customer.contact_person)}
                  </div>
                  <div>
                    {t("customers.phonePrefix")} {present(customer.phone)}
                  </div>
                  <div>
                    {t("history.whatsappPrefix")} {present(customer.whatsapp)}
                  </div>
                  <div>
                    {t("history.areaPrefix")}{" "}
                    {[customer.area, customer.city]
                      .map(present)
                      .filter((v) => v !== "—")
                      .join(", ") || "—"}
                  </div>
                  <div>
                    {t("customers.typePrefix")}{" "}
                    {present(customer.customer_type)}
                  </div>
                  <div className="capitalize">
                    {t("history.creditPrefix")}{" "}
                    {String(customer.credit_policy ?? "cash_only").replaceAll(
                      "_",
                      " ",
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    {t("history.addressPrefix")} {present(customer.address)}
                  </div>
                </div>
              </section>
              {overview}
            </>
          )}
          {section === "History" && (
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
