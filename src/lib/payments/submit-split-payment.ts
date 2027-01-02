import type { SupabaseClient } from "@supabase/supabase-js";
import { distributeSplitAllocations, parsePostingSelection, toMinorUnits, validateSplitLines, type PostingSelection } from "@/features/business-settings/payment-posting";
import type { Currency } from "@/lib/regional/settings";
import type { PaymentKind, PaymentSubmitInput } from "./submit-payment";

export function prepareSplitPayment(
  total: string,
  rows: Array<{ amount: string; accountId?: string; selection: PostingSelection | null; error: string | null }>,
  allocations: PaymentSubmitInput["allocations"],
  currency: Currency,
) {
  if (rows.length < 2 || rows.length > 50) throw new Error("Add between two and fifty split payment lines.");
  const amounts = rows.map(row => row.amount.trim());
  const checked = validateSplitLines(total.trim(), amounts.map(booksAmount => ({ booksAmount })), currency);
  if ("error" in checked) throw new Error(checked.error);
  const supportedAmount = (amount: string) => /^\d{1,12}(\.\d{1,2})?$/.test(amount);
  if (!supportedAmount(total.trim()) || amounts.some(amount => !supportedAmount(amount))) {
    throw new Error("Split payments support at most two decimal places. Enter the exact amount on each line.");
  }
  let allocated = BigInt(0);
  for (const allocation of allocations) {
    const exact = toMinorUnits(String(allocation.amount), currency);
    if (exact === null || exact <= BigInt(0)) throw new Error("Enter an exact amount for every invoice allocation.");
    allocated += exact;
  }
  if (allocated > (toMinorUnits(total.trim(), currency) ?? BigInt(0))) {
    throw new Error("Invoice allocations exceed the split payment total.");
  }
  const distributed = distributeSplitAllocations(amounts, allocations, currency);
  return rows.map((row, index) => {
    if (row.accountId === "unselected") {
      throw new Error(`Choose an account for split line ${index + 1}.`);
    }
    if (row.error) throw new Error(`Split line ${index + 1}: ${row.error}`);
    if (row.accountId !== undefined && (row.selection?.paymentAccountId ?? "") !== row.accountId) {
      throw new Error(`The selected account on split line ${index + 1} has not been validated.`);
    }
    const parsed = parsePostingSelection(row.selection ?? {}, null, currency);
    if ("error" in parsed) throw new Error(`Split line ${index + 1}: ${parsed.error}`);
    return {
      amount: amounts[index],
      payment_account_id: parsed.value.paymentAccountId,
      account_currency: parsed.value.accountCurrency,
      account_amount: parsed.value.accountAmount,
      exchange_rate: parsed.value.exchangeRate,
      allocations: distributed[index],
    };
  });
}

/** Save the exact historical account fields instead of defaulting edit to Cash. */
export function savedPaymentSelection(row: {
  payment_account_id?: string | null;
  account_currency?: string | null;
  account_amount?: string | number | null;
  exchange_rate?: string | number | null;
}) {
  return row.payment_account_id ? {
    id: row.payment_account_id,
    currency: row.account_currency ?? "",
    nativeAmount: row.account_amount == null ? "" : String(row.account_amount),
    rate: row.exchange_rate == null ? "" : String(row.exchange_rate),
  } : undefined;
}

const splitStorageKey = (scope: string, kind: PaymentKind) => `aankh:pending-payment-split:${scope}:${kind}`;
function readPendingSplit(storageKey: string) {
  const stored = localStorage.getItem(storageKey);
  if (!stored) return null;
  try {
    const value = JSON.parse(stored) as { key?: string; fingerprint?: string };
    if (typeof value.key === "string" && typeof value.fingerprint === "string") {
      return { key: value.key, fingerprint: value.fingerprint };
    }
  } catch { /* Leave the uncertain request record in place. */ }
  throw new Error("Payment recovery data could not be read. Reconcile the last split in payment history before entering another payment.");
}

async function checkDifferentPayment(client: SupabaseClient, storageKey: string, key: string) {
  const { data, error } = await client.rpc("get_payment_split_status", { p_key: key });
  if (!error && data === true) {
    localStorage.removeItem(storageKey);
    throw new Error("The previous split was saved. Check payment history before submitting these changes.");
  }
  throw new Error("The previous split has an unconfirmed outcome. Retry with the original lines or reconcile it before saving a different payment.");
}

export async function checkPendingSplitBeforeSinglePayment(client: SupabaseClient, scope: string, kind: PaymentKind) {
  const storageKey = splitStorageKey(scope, kind);
  const pending = readPendingSplit(storageKey);
  if (pending) await checkDifferentPayment(client, storageKey, pending.key);
}

export async function submitSplitPayment(
  client: SupabaseClient,
  scope: string,
  input: PaymentSubmitInput,
  parts: ReturnType<typeof prepareSplitPayment>,
) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("Connect to the internet to save all split payment lines together.");
  }
  const storageKey = splitStorageKey(scope, input.kind);
  const args = {
    p_kind: input.kind, p_party: input.partyId, p_amount: input.amount, p_date: input.paymentDate,
    p_method: input.paymentMethod, p_notes: input.notes, p_reference: input.reference, p_parts: parts,
  };
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(args)));
  const fingerprint = Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, "0")).join("");
  const previous = readPendingSplit(storageKey);
  if (previous && previous.fingerprint !== fingerprint) {
    await checkDifferentPayment(client, storageKey, previous.key);
  }
  const key = previous?.key ?? crypto.randomUUID();
  localStorage.setItem(storageKey, JSON.stringify({ key, fingerprint }));
  const { data, error } = await Promise.resolve(client.rpc("create_payment_split_atomic", { p_key: key, ...args })).catch(
    () => { throw new Error("Split payment status is unconfirmed. Retry with the same lines to check or finish the save."); },
  );
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") {
      localStorage.removeItem(storageKey);
      throw new Error("Split payments are unavailable on this server. No split lines were saved.");
    }
    // PostgreSQL rejected the entire transaction. Keep the key for any
    // transport, timeout or proxy response with an uncertain outcome.
    if (/^(22|23|42501)/.test(error.code ?? "")) {
      localStorage.removeItem(storageKey);
      throw new Error(error.message);
    }
    throw new Error("Split payment status is unconfirmed. Retry with the same lines to check or finish the save.");
  }
  if (data?.parts?.length !== parts.length) {
    throw new Error("The server did not confirm every split line. Retry with the same lines.");
  }
  localStorage.removeItem(storageKey);
}
