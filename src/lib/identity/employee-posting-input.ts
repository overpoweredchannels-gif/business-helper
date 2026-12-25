const paymentFields = {
  paymentAccountId: "payment_account_id",
  accountCurrency: "account_currency",
  accountAmount: "account_amount",
  exchangeRate: "exchange_rate",
} as const;

const singleTenderFields = new Set([
  ...Object.keys(paymentFields), ...Object.values(paymentFields),
  "paymentType", "payment_type", "cashReceived", "cash_received",
]);
const paymentField = /^(payment|split|tender|account|exchangerate|settlement|allocation|cashreceived)/;
const normalize = (key: string) => key.toLowerCase().replace(/[-_]/g, "");

function hasOtherTender(value: unknown, allowSingle: boolean) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.entries(value).some(([key, input]) => {
    const name = normalize(key);
    return paymentField.test(name) && (!allowSingle || !singleTenderFields.has(key) ||
      (input !== null && typeof input === "object"));
  });
}

/** Preserve the submitted selection in the request fingerprint. Database
 * validation stays inside the transaction and runs after a replay lookup. */
export function employeePostingInput(body: unknown, allowParts = false) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  const { payment_parts, ...fields } = body as Record<string, unknown>;
  const input = allowParts ? fields : body as Record<string, unknown>;
  if (hasOtherTender(input, true) || [input.lines, input.items].some(lines =>
    Array.isArray(lines) && lines.some(line => hasOtherTender(line, false)))) {
    throw new Error("Employee payments support one account only. Split or multiple payments are not supported.");
  }
  const selection: Record<string, unknown> = {};
  for (const [wire, column] of Object.entries(paymentFields)) {
    if (Object.hasOwn(input, wire) && Object.hasOwn(input, column) && input[wire] !== input[column]) {
      throw new Error("Conflicting payment account fields.");
    }
    const value = input[wire] ?? input[column];
    if (value != null && value !== "") selection[column] = value;
  }
  if (allowParts && Object.hasOwn(body, "payment_parts")) {
    if (!Array.isArray(payment_parts) || Object.keys(selection).length) {
      throw new Error("Multiple payments cannot be combined with a single payment account.");
    }
    selection.payment_parts = payment_parts;
  }
  return selection;
}
