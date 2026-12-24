/** Slice 06B — Payment posting foundation: pure validation shared by
 * API/UI/tests. Selectors land in 06C/06D; this module fixes the contract.
 *
 * Controlled NULL meaning (Codex 06B): paymentAccountId null = Cash /
 * legacy unspecified. payment_method stays a separate concept — an
 * Easypaisa account can be recorded with method 'easypaisa' or 'bank'
 * transfer; the account is where money actually moved.
 * Dual amounts: `amount` is books-currency accounting amount;
 * accountAmount/accountCurrency/exchangeRate are the actual native
 * movement, recorded at that day's rate, never silently converted. */
import { currencies, isCurrency, type Currency } from "@/lib/regional/settings";

export const PAYMENT_POSTING_MONETARY_CLASSIFICATION = {
  "customer_payments.account_amount": "preserve-native",
  "customer_payments.account_currency": "preserve-native",
  "customer_payments.exchange_rate": "preserve-native",
  "supplier_payments.account_amount": "preserve-native",
  "supplier_payments.account_currency": "preserve-native",
  "supplier_payments.exchange_rate": "preserve-native",
  "expenses.account_amount": "preserve-native",
  "expenses.account_currency": "preserve-native",
  "expenses.exchange_rate": "preserve-native",
  "sales_transactions.account_amount": "preserve-native",
  "sales_transactions.account_currency": "preserve-native",
  "sales_transactions.exchange_rate": "preserve-native",
  "purchase_transactions.account_amount": "preserve-native",
  "purchase_transactions.account_currency": "preserve-native",
  "purchase_transactions.exchange_rate": "preserve-native",
  "collections.account_amount": "preserve-native",
  "collections.account_currency": "preserve-native",
  "collections.exchange_rate": "preserve-native",
  "sales_orders.account_amount": "preserve-native",
  "sales_orders.account_currency": "preserve-native",
  "sales_orders.exchange_rate": "preserve-native",
  "payment_account_transfers.amount": "preserve-native",
  "payment_account_transfers.currency": "preserve-native",
  "payment_account_transfers.exchange_rate": "preserve-native",
} as const;

export interface PostingSelection {
  /** null = built-in Cash. */
  paymentAccountId: string | null;
  accountCurrency: Currency | null;
  /** Exact decimal string at the account currency's precision. */
  accountAmount: string | null;
  /** Books units per 1 native unit, exact decimal string; "1" when same. */
  exchangeRate: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Exact decimal -> integer minor units (BigInt, no float money math). */
export function toMinorUnits(text: string, currency: Currency): bigint | null {
  if (!/^\d{1,13}(\.\d+)?$/.test(text)) return null;
  const digits = currencies[currency].digits;
  const [whole, fraction = ""] = text.split(".");
  if (fraction.length > digits) return null;
  return BigInt(whole) * BigInt(10) ** BigInt(digits) + BigInt(fraction.padEnd(digits, "0") || "0");
}

export function fromMinorUnits(minor: bigint, currency: Currency): string {
  const digits = currencies[currency].digits;
  if (digits === 0) return minor.toString();
  const scale = BigInt(10) ** BigInt(digits);
  return `${minor / scale}.${(minor % scale).toString().padStart(digits, "0")}`;
}

function validRate(text: string): boolean {
  return /^\d{1,10}(\.\d{1,8})?$/.test(text) && Number(text) > 0;
}

/** Validate one account selection against the account's native currency
 * and the books currency. Cash (null id) needs no native fields. */
export function parsePostingSelection(
  body: unknown,
  accountCurrency: string | null,
  booksCurrency: string,
): { value: PostingSelection } | { error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Invalid payment account selection." };
  const b = body as Record<string, unknown>;
  const allowed = new Set(["paymentAccountId", "accountCurrency", "accountAmount", "exchangeRate"]);
  for (const key of Object.keys(b)) {
    if (!allowed.has(key)) return { error: `Unexpected field: ${key}` };
  }
  const id = typeof b.paymentAccountId === "string" ? b.paymentAccountId.trim() : "";
  if (!id) {
    if (b.accountCurrency != null || b.accountAmount != null || b.exchangeRate != null) {
      return { error: "Cash payments do not carry account amount fields." };
    }
    return { value: { paymentAccountId: null, accountCurrency: null, accountAmount: null, exchangeRate: null } };
  }
  if (!UUID.test(id)) return { error: "Choose a valid payment account." };
  const currencyRaw = typeof b.accountCurrency === "string" ? b.accountCurrency.trim().toUpperCase() : "";
  if (!isCurrency(currencyRaw)) return { error: "Choose the account currency." };
  if (accountCurrency && currencyRaw !== accountCurrency.toUpperCase()) {
    return { error: "Account currency must match the payment account." };
  }
  const amountText = typeof b.accountAmount === "number" ? String(b.accountAmount)
    : typeof b.accountAmount === "string" ? b.accountAmount.trim() : "";
  const minor = toMinorUnits(amountText, currencyRaw);
  if (minor === null || minor <= BigInt(0)) return { error: `Enter the exact ${currencyRaw} amount that moved.` };
  const rateText = typeof b.exchangeRate === "number" ? String(b.exchangeRate)
    : typeof b.exchangeRate === "string" ? b.exchangeRate.trim() : "";
  if (currencyRaw === booksCurrency.toUpperCase()) {
    if (rateText && rateText !== "1") return { error: "Same-currency payments use exchange rate 1." };
    return { value: { paymentAccountId: id, accountCurrency: currencyRaw, accountAmount: fromMinorUnits(minor, currencyRaw), exchangeRate: "1" } };
  }
  if (!validRate(rateText)) return { error: "Enter that day's exchange rate — foreign currency is never converted silently." };
  return { value: { paymentAccountId: id, accountCurrency: currencyRaw, accountAmount: fromMinorUnits(minor, currencyRaw), exchangeRate: rateText } };
}

/** Split payments (approved default #1): lines in books currency must
 * sum exactly to the total — minor-unit arithmetic, no float drift. */
export function validateSplitLines(
  totalBooksAmount: string,
  lines: Array<{ booksAmount: string }>,
  booksCurrency: Currency,
): { ok: true } | { error: string } {
  if (lines.length === 0) return { error: "Add at least one payment line." };
  const total = toMinorUnits(totalBooksAmount, booksCurrency);
  if (total === null || total <= BigInt(0)) return { error: "Enter a valid total amount." };
  let sum = BigInt(0);
  for (const line of lines) {
    const minor = toMinorUnits(line.booksAmount, booksCurrency);
    if (minor === null || minor <= BigInt(0)) return { error: "Each split line must be a positive exact amount." };
    sum += minor;
  }
  if (sum !== total) {
    return { error: `Split lines total ${fromMinorUnits(sum, booksCurrency)} ${booksCurrency}, not ${fromMinorUnits(total, booksCurrency)} ${booksCurrency}.` };
  }
  return { ok: true };
}

/** Internal transfer (default #3): NULL side = Cash, never both NULL,
 * never same account both sides. */
export function parseTransferInput(body: unknown): {
  value: { fromAccountId: string | null; toAccountId: string | null; amount: string; currency: Currency; exchangeRate: string; transferDate: string; notes: string | null };
} | { error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Invalid transfer." };
  const b = body as Record<string, unknown>;
  const allowed = new Set(["fromAccountId", "toAccountId", "amount", "currency", "exchangeRate", "transferDate", "notes", "requestKey"]);
  for (const key of Object.keys(b)) {
    if (!allowed.has(key)) return { error: `Unexpected field: ${key}` };
  }
  const side = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const fromAccountId = side(b.fromAccountId);
  const toAccountId = side(b.toAccountId);
  if (!fromAccountId && !toAccountId) return { error: "Choose where the money moves from or to — both sides cannot be Cash." };
  if (fromAccountId && toAccountId && fromAccountId === toAccountId) return { error: "Transfer sides must be different accounts." };
  for (const id of [fromAccountId, toAccountId]) {
    if (id && !UUID.test(id)) return { error: "Choose a valid payment account." };
  }
  const currencyRaw = typeof b.currency === "string" ? b.currency.trim().toUpperCase() : "";
  if (!isCurrency(currencyRaw)) return { error: "Choose the transfer currency." };
  const amountText = typeof b.amount === "number" ? String(b.amount) : typeof b.amount === "string" ? b.amount.trim() : "";
  const minor = toMinorUnits(amountText, currencyRaw);
  if (minor === null || minor <= BigInt(0)) return { error: `Enter the exact ${currencyRaw} transfer amount.` };
  const rateText = typeof b.exchangeRate === "number" ? String(b.exchangeRate)
    : typeof b.exchangeRate === "string" && b.exchangeRate.trim() ? b.exchangeRate.trim() : "1";
  if (!validRate(rateText)) return { error: "Enter a valid exchange rate." };
  const transferDate = typeof b.transferDate === "string" ? b.transferDate.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(transferDate)) return { error: "Enter the transfer date." };
  return {
    value: {
      fromAccountId, toAccountId,
      amount: fromMinorUnits(minor, currencyRaw),
      currency: currencyRaw, exchangeRate: rateText, transferDate,
      notes: typeof b.notes === "string" && b.notes.trim() ? b.notes.trim().slice(0, 500) : null,
    },
  };
}

/** Split tender (06E): distribute invoice allocations across split rows
 * greedily in row order, splitting one allocation across rows when a row
 * fills. Minor-unit arithmetic; each row's allocations never exceed the
 * row amount when total allocations <= total payment (validated by the
 * caller). Returns one allocation list per row. */
export function distributeSplitAllocations(
  rowBooksAmounts: string[],
  allocations: Array<{ invoice_id: string; amount: number }>,
  booksCurrency: Currency,
): Array<Array<{ invoice_id: string; amount: number }>> {
  const digits = currencies[booksCurrency].digits;
  const scale = 10 ** digits;
  const remaining = rowBooksAmounts.map((a) => toMinorUnits(a, booksCurrency) ?? BigInt(0));
  const result: Array<Array<{ invoice_id: string; amount: number }>> = rowBooksAmounts.map(() => []);
  for (const allocation of allocations) {
    let left = BigInt(Math.round(allocation.amount * scale));
    for (let i = 0; i < remaining.length && left > BigInt(0); i++) {
      if (remaining[i] <= BigInt(0)) continue;
      const take = left < remaining[i] ? left : remaining[i];
      remaining[i] -= take;
      left -= take;
      result[i].push({ invoice_id: allocation.invoice_id, amount: Number(take) / scale });
    }
  }
  return result;
}
