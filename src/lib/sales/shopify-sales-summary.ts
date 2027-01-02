// Shopify-style sales helpers (issue #128).
export interface SalesPaymentLike {
  payment_method?: string | null;
  payment_account_id?: string | null;
  amount?: number | string | null;
  status?: string | null;
}
export interface PaymentMethodOption { value: string; label: string }
const METHOD_LABELS: Record<string, string> = {
  cash: "Cash", card: "Card", bank_transfer: "Bank transfer",
  bank: "Bank transfer", cheque: "Cheque", check: "Cheque",
  online: "Online", wallet: "Wallet",
};
export function paymentMethodValue(payment: SalesPaymentLike): string {
  if (payment.payment_account_id) return `account:${payment.payment_account_id}`;
  const method = (payment.payment_method ?? "").trim().toLowerCase();
  return method ? `method:${method}` : "method:cash";
}
export function paymentMethodLabel(payment: SalesPaymentLike, accountNames: Record<string, string>): string {
  if (payment.payment_account_id) return accountNames[payment.payment_account_id] ?? "Bank account";
  const method = (payment.payment_method ?? "cash").trim().toLowerCase();
  return METHOD_LABELS[method] ?? (method ? method.replace(/_/g, " ") : "Cash");
}
/** Cash first, then dynamic bank account names, then other methods. */
export function paymentMethodOptions(payments: SalesPaymentLike[], accountNames: Record<string, string>): PaymentMethodOption[] {
  const byValue = new Map<string, string>();
  for (const payment of payments) {
    const value = paymentMethodValue(payment);
    if (!byValue.has(value)) byValue.set(value, paymentMethodLabel(payment, accountNames));
  }
  if (!byValue.has("method:cash")) byValue.set("method:cash", "Cash");
  const rank = (value: string) => value === "method:cash" ? 0 : value.startsWith("account:") ? 1 : 2;
  return [...byValue.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => rank(a.value) - rank(b.value) || a.label.localeCompare(b.label));
}
/** Split payments match any method; "none" means no payment yet. */
export function matchesPaymentMethod(payments: SalesPaymentLike[], filter: string): boolean {
  if (!filter || filter === "all") return true;
  if (filter === "none") return payments.length === 0;
  return payments.some((payment) => paymentMethodValue(payment) === filter);
}
export interface SalesInvoiceLike {
  total_amount?: number | string | null;
  subtotal?: number | string | null;
  discount_amount?: number | string | null;
  tax_amount?: number | string | null;
  status?: string | null;
}
export interface SalesReturnLike { total_amount?: number | string | null; status?: string | null }
export interface ShopifySalesSummary {
  grossSales: number; discounts: number; returns: number; netSales: number;
  taxes: number; totalSales: number; orders: number; averageOrderValue: number;
}
const num = (value: number | string | null | undefined) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
/** Shopify Total sales breakdown: Net = Gross - Discounts - Returns;
 * Total = Net + Taxes. Only confirmed returns count. */
export function shopifySalesSummary(invoices: SalesInvoiceLike[], returns: SalesReturnLike[]): ShopifySalesSummary {
  const active = invoices.filter((invoice) => invoice.status !== "cancelled");
  let grossSales = 0; let discounts = 0; let taxes = 0;
  for (const invoice of active) {
    const discount = num(invoice.discount_amount);
    const tax = num(invoice.tax_amount);
    discounts += discount; taxes += tax;
    grossSales += invoice.subtotal != null ? num(invoice.subtotal) : num(invoice.total_amount) + discount - tax;
  }
  const confirmedReturns = returns.filter((entry) => entry.status === "confirmed")
    .reduce((sum, entry) => sum + num(entry.total_amount), 0);
  const netSales = grossSales - discounts - confirmedReturns;
  const totalSales = netSales + taxes;
  const orders = active.length;
  return { grossSales, discounts, returns: confirmedReturns, netSales, taxes, totalSales, orders,
    averageOrderValue: orders > 0 ? totalSales / orders : 0 };
}
