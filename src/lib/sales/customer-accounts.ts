import {
  computeCustomerRemainingByTransaction,
  computeGrossReturnedValueBySalesTransaction,
  computeReturnedValueBySalesTransaction,
} from "./returns-offset";
import { isVoidedPayment } from "../payments/voided-payments";
type CustomerRow = {
  id: string;
  customer_name: string;
  is_active?: boolean;
  credit_limit?: number;
  credit_days?: number;
  shop_name?: string | null;
  organization_name?: string | null;
  contact_person?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  city?: string | null;
  area?: string | null;
  address?: string | null;
  customer_type?: string | null;
  credit_policy?: string | null;
  assigned_salesman_id?: string | null;
  assigned_territory_id?: string | null;
};
type TransactionRow = {
  id: string;
  customer_id: string | null;
  invoice_number: string;
  credit_due_date?: string;
  discount_amount?: number;
  tax_amount?: number;
  total_amount?: number | null;
  status?: string | null;
  sale_date?: string | null;
  created_at: string;
  created_by_profile_id?: string | null;
  payment_type?: string | null;
};
type SalesItemRow = {
  sales_transaction_id: string;
  product_id: string;
  quantity: number;
  selling_price: number;
  discount?: number | null;
  created_at: string;
};
type PaymentRow = {
  id: string;
  customer_id: string | null;
  amount: number;
  payment_method?: string;
  reference?: string;
  notes?: string;
  payment_date?: string | null;
  created_at: string;
  voided_at?: string | null;
};
type OrderRow = {
  id: string;
  customer_id: string | null;
  so_number: string;
  status: string;
  order_date?: string | null;
  expected_date?: string | null;
  created_at: string;
  created_by_profile_id?: string | null;
};
type OrderItemRow = { sales_order_id: string; product_id: string };
type ProductRow = { id: string; name: string };
type ProfileRow = {
  id: string;
  display_name?: string | null;
  email?: string | null;
};
type AllocationRow = {
  customer_payment_id?: string | null;
  sales_transaction_id: string;
  amount: number;
};
type SalesReturnRow = {
  return_date?: string | null;
  created_at?: string;
  id: string;
  customer_id: string | null;
  sales_transaction_id: string | null;
  status?: string | null;
  refund_method?: string | null;
  refund_amount?: number | string | null;
  refund_status?: string | null;
};
type SalesReturnItemRow = {
  sales_return_id: string;
  quantity: number;
  unit_price?: number | null;
  discount?: number | null;
};
export type Data = {
  customers: CustomerRow[];
  transactions: TransactionRow[];
  salesItems: SalesItemRow[];
  payments: PaymentRow[];
  allocations: AllocationRow[];
  orders: OrderRow[];
  orderItems: OrderItemRow[];
  products: ProductRow[];
  profiles: ProfileRow[];
  salesReturns: SalesReturnRow[];
  salesReturnItems: SalesReturnItemRow[];
};
export const empty: Data = {
  customers: [],
  transactions: [],
  salesItems: [],
  payments: [],
  allocations: [],
  orders: [],
  orderItems: [],
  products: [],
  profiles: [],
  salesReturns: [],
  salesReturnItems: [],
};
export const num = (value: unknown) =>
  Number.isFinite(Number(value)) ? Number(value) : 0;

export const present = (value?: string | null) =>
  !value?.trim() || /^none$/i.test(value.trim()) ? "—" : value.trim();
const cents = (value: number) => Math.round(value * 100);
export function accountRows(data: Data) {
  const subtotals = new Map<string, number>();
  for (const item of data.salesItems)
    subtotals.set(
      item.sales_transaction_id,
      (subtotals.get(item.sales_transaction_id) ?? 0) +
        num(item.quantity) * num(item.selling_price) -
        num(item.discount),
    );
  const transactions = data.transactions.map((row) => ({
    ...row,
    total_amount:
      num(row.total_amount) > 0
        ? num(row.total_amount)
        : Math.max(0, (subtotals.get(row.id) ?? 0) - num(row.discount_amount)) +
          num(row.tax_amount),
  }));
  const remaining = computeCustomerRemainingByTransaction({
    transactions: transactions.map((row) => ({
      id: row.id,
      customerId: row.customer_id,
      invoiceTotal: row.total_amount,
      paymentType: row.payment_type,
      status: row.status,
      sortDate: (row.sale_date ?? row.created_at).slice(0, 10),
      createdAt: row.created_at,
    })),
    payments: data.payments.map((row) => ({
      id: row.id,
      customerId: row.customer_id,
      amount: num(row.amount),
    })),
    allocations: data.allocations.map((row) => ({
      salesTransactionId: row.sales_transaction_id,
      customerPaymentId: row.customer_payment_id,
      amount: num(row.amount),
    })),
    returnedValueByTransaction: computeReturnedValueBySalesTransaction(
      data.salesReturns,
      data.salesReturnItems,
    ),
    voidedPaymentIds: new Set(
      data.payments.filter((row) => isVoidedPayment(row)).map((row) => row.id),
    ),
  });
  const grossReturned = computeGrossReturnedValueBySalesTransaction(data.salesReturns, data.salesReturnItems);
  return transactions
    .filter((tx) => remaining[tx.id])
    .map((tx) => {
      const entry = remaining[tx.id];
      // Only credit invoices can be collected by record_payment_atomic.
      const balance = tx.payment_type === "credit" ? cents(entry.remaining) : 0;
      // Display gross returns; entry.returnedAmount is receivable offset.
      const returned = cents(grossReturned[tx.id] ?? entry.returnedAmount);
      const total = cents(tx.total_amount);
      const paid =
        tx.payment_type === "credit"
          ? cents(entry.allocatedAmount)
          : Math.max(0, total - returned);
      return {
        ...tx,
        total_amount: total / 100,
        paid: paid / 100,
        returned: returned / 100,
        adjustment: (total - paid - returned - balance) / 100,
        remaining: balance / 100,
      };
    });
}
export type Invoice = ReturnType<typeof accountRows>[number];
export function totals(rows: Invoice[], today: string) {
  const due = rows.filter((row) => row.remaining > 0);
  const late = due.filter(
    (row) => row.credit_due_date && row.credit_due_date < today,
  );
  const sum = (
    key: "total_amount" | "paid" | "returned" | "adjustment" | "remaining",
    list = rows,
  ) => list.reduce((n, row) => n + cents(row[key]), 0) / 100;
  return {
    rows,
    due,
    total: sum("total_amount"),
    paid: sum("paid"),
    returned: sum("returned"),
    adjustment: sum("adjustment"),
    outstanding: sum("remaining"),
    overdue: sum("remaining", late),
    late: late.length,
  };
}

export function validCollection(value: string, remaining: number) {
  return (
    /^\d+(?:\.\d{1,2})?$/.test(value) &&
    Number(value) > 0 &&
    Number(value) <= remaining
  );
}

// Keep all financial rows. Only the default views exclude archived profiles.
export function customerScope<T extends { id: string; is_active?: boolean | null }>(customers: readonly T[]) {
  const active = customers.filter(c => c.is_active !== false);
  const activeIds = new Set(active.map(c => c.id));
  return { active, activeIds, archivedCount: customers.length - active.length };
}

export function ledgerPayments(data: Data, customerId?: string) {
  const { activeIds } = customerScope(data.customers);
  return data.payments.filter(p => !isVoidedPayment(p) &&
    (customerId ? p.customer_id === customerId : activeIds.has(p.customer_id ?? "")));
}

// Only show the credit portion of a receipt. Checkout tenders can also
// have payment rows, and a later collection can settle several invoices.
export function creditCollections(data: Data, rows: Invoice[], id?: string) {
  const invoices = new Map(rows.filter(r => r.payment_type === "credit").map(r => [r.id, r]));
  const payments = new Map(ledgerPayments(data, id).map(p => [p.id, p]));
  const groups = new Map<string, { amount: number; numbers: string[] }>();
  for (const a of data.allocations) {
    const tx = invoices.get(a.sales_transaction_id);
    const p = payments.get(a.customer_payment_id ?? "");
    if (!tx || !p || !tx.customer_id || tx.customer_id !== p.customer_id ||
        Date.parse(p.created_at) <= Date.parse(tx.created_at) || !(num(a.amount) > 0)) continue;
    const group = groups.get(p.id) ?? { amount: 0, numbers: [] };
    group.amount += cents(num(a.amount));
    group.numbers.push(tx.invoice_number);
    groups.set(p.id, group);
  }
  return [...payments.values()].flatMap(p => {
    const group = groups.get(p.id);
    return group ? [{ ...p, amount: group.amount / 100, invoices: group.numbers.join(", ") }] : [];
  });
}

export function creditStatement(data: Data, rows: Invoice[], id: string) {
  const credit = rows.filter(r => r.customer_id === id && r.payment_type === "credit");
  const summary = totals(credit, "");
  const invoices = new Map(credit.map(r => [r.id, r]));
  const events = credit.map(r => ({
    date: (r.sale_date || r.created_at).slice(0, 10), time: r.created_at,
    label: r.invoice_number, charge: cents(r.total_amount), paid: 0, offset: 0,
  }));
  for (const p of creditCollections(data, credit, id)) {
    events.push({ date: (p.payment_date || p.created_at).slice(0, 10), time: p.created_at,
      label: "Payment · " + p.invoices, charge: 0, paid: cents(p.amount), offset: 0 });
  }
  for (const r of data.salesReturns) {
    const tx = invoices.get(r.sales_transaction_id ?? "");
    if (!tx) continue;
    const amount = computeReturnedValueBySalesTransaction([r], data.salesReturnItems)[tx.id];
    if (amount) events.push({ date: (r.return_date || r.created_at || "—").slice(0, 10),
      time: r.created_at || "", label: "Return · " + tx.invoice_number,
      charge: 0, paid: 0, offset: cents(amount) });
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || Date.parse(a.time) - Date.parse(b.time));
  // Preserve the existing FIFO engine's applied totals without inventing
  // receipt dates for legacy balances or mislabelling them as collections.
  const unlinked = cents(summary.paid) - events.reduce((n, e) => n + e.paid, 0);
  const offset = cents(summary.total) - cents(summary.paid) - cents(summary.outstanding)
    - events.reduce((n, e) => n + e.offset, 0);
  if (unlinked || offset) events.push({ date: "—", time: "", label: "Other applied payments / adjustments",
    charge: 0, paid: unlinked, offset });
  let balance = 0;
  const entries = events.map(e => {
    const before = balance;
    balance += e.charge - e.paid - e.offset;
    return { ...e, before, remaining: balance };
  });
  return { summary, entries };
}

export function collectionMethod(data: Data, id: string, preferred?: string | null) {
  const valid = (m?: string | null) => m === "cash" || m === "bank" || m === "card" || m === "other" ? m : null;
  const stored = valid(preferred);
  if (stored) return stored;
  // "credit" is a sale term, not a collection method.
  const day = (p: PaymentRow) => (p.payment_date || p.created_at).slice(0, 10);
  const last = ledgerPayments(data, id).sort((a, b) =>
    day(b).localeCompare(day(a)) || b.created_at.localeCompare(a.created_at)
  )[0];
  return valid(last?.payment_method) ?? "cash";
}

export function customerAlert(balance: ReturnType<typeof totals>, policy?: string | null) {
  if (balance.outstanding && (!policy || policy === "cash_only"))
    return balance.overdue ? "Cash Only · Overdue" : "Cash Only · Balance due";
  if (balance.overdue) return "Overdue";
  return balance.due.length ? balance.due.length + " unpaid" : "No alerts";
}
