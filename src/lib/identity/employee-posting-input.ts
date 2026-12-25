import { extractPostingSelection } from "@/features/business-settings/posting-server";

/** Preserve the submitted selection in the request fingerprint. Database
 * validation stays inside the transaction and runs after a replay lookup. */
export function employeePostingInput(body: unknown) {
  const selection = extractPostingSelection(body);
  if (!selection) return {};
  return {
    payment_account_id: selection.paymentAccountId,
    account_currency: selection.accountCurrency,
    account_amount: selection.accountAmount,
    exchange_rate: selection.exchangeRate,
  };
}
