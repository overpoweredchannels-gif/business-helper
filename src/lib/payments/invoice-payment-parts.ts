import type { PostingSelection } from "@/features/business-settings/payment-posting";

export type InvoicePaymentPart = {
  amount: string;
  payment_account_id: string | null;
  account_currency: string | null;
  account_amount: string | null;
  exchange_rate: string | null;
  method: string;
  label: string;
};

export function invoicePaymentPart(amount: string, selection: PostingSelection | null, method: string, label: string): InvoicePaymentPart {
  return {
    amount, method, label,
    payment_account_id: selection?.paymentAccountId ?? null,
    account_currency: selection?.accountCurrency ?? null,
    account_amount: selection?.accountAmount ?? null,
    exchange_rate: selection?.exchangeRate ?? null,
  };
}

export function invoicePaymentParts(value: unknown): InvoicePaymentPart[] {
  if (!Array.isArray(value)) return [];
  return value.filter((part): part is InvoicePaymentPart =>
    part != null && typeof part === "object" && typeof part.label === "string" && typeof part.amount === "string");
}

export function invoicePaymentText(value: unknown): string {
  return invoicePaymentParts(value).map(part => `${part.label} ${part.amount}`).join(" · ");
}
