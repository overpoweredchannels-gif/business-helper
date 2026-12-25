// Direct payments through the atomic RPC (payment-safety first slice).
//
// The browser never writes the payment tables directly any more: one
// create_payment_atomic call validates, inserts the payment, its
// allocations, the balance change and the audit row in a single
// transaction. The caller owns the attempt key: it is generated once per
// save attempt and retained only while the outcome is uncertain (a
// network failure), so a retry replays instead of duplicating, while a
// genuinely new payment with identical details gets a fresh key.

import type { SupabaseClient } from "@supabase/supabase-js";

export type PaymentKind = "customer" | "supplier";

export interface PaymentAllocationInput {
  invoice_id: string;
  amount: number;
}

export interface PaymentSubmitInput {
  kind: PaymentKind;
  partyId: string;
  amount: number;
  paymentDate: string | null;
  paymentMethod: string;
  notes: string | null;
  allocations: PaymentAllocationInput[];
  /** Optional reference: cheque no., card last 4 digits, or bank ref. */
  reference: string | null;
  /** Slice 06C/06D: account money moved through; null/absent = Cash.
   * accountAmount/accountCurrency/exchangeRate are the actual native
   * movement (dual amounts, never silently converted). */
  paymentAccountId?: string | null;
  accountCurrency?: string | null;
  accountAmount?: string | null;
  exchangeRate?: string | null;
}

export interface PaymentSubmitResult {
  payment_id: string;
  kind: PaymentKind;
  party_id: string;
  amount: number;
  allocated_amount: number;
  unapplied_amount: number;
  replayed: boolean;
}

export interface EditPaymentResult {
  payment_id: string;
  kind: PaymentKind;
  party_id: string;
  amount: number;
  allocated_amount: number;
  unapplied_amount: number;
  replayed: boolean;
}

export interface VoidPaymentResult {
  payment_id: string;
  kind: PaymentKind;
  party_id: string;
  amount: number;
  voided: boolean;
  replayed: boolean;
  restored_balance: number;
  restored_from: string;
}

export interface CorrectBalanceResult {
  party_id: string;
  kind: PaymentKind;
  corrected: boolean;
  replayed: boolean;
  stored_before: number;
  stored_after: number;
  derived: number;
}

export interface ReconcileRow {
  party_id: string;
  party_name: string;
  stored_balance: number;
  derived_balance: number;
  drift: number;
}

export function createPaymentAttemptKey(): string {
  return crypto.randomUUID();
}

// One in-flight submission per attempt key: a second call (double-click,
// double Enter) while a save is pending returns the same promise instead
// of a second RPC call. The entry is cleared once the call settles.
const inFlight = new Map<string, Promise<PaymentSubmitResult>>();

export async function submitPaymentAtomic(
  client: SupabaseClient,
  input: PaymentSubmitInput,
  requestKey: string,
): Promise<PaymentSubmitResult> {
  const existing = inFlight.get(requestKey);
  if (existing) return existing;

  const promise = (async (): Promise<PaymentSubmitResult> => {
    const { data, error } = await client.rpc("create_payment_atomic", {
      p_request_key: requestKey,
      p_kind: input.kind,
      p_party_id: input.partyId,
      p_amount: input.amount,
      p_payment_date: input.paymentDate,
      p_payment_method: input.paymentMethod,
      p_notes: input.notes,
      p_allocations: input.allocations,
      p_reference: input.reference,
      p_payment_account_id: input.paymentAccountId ?? null,
      p_account_currency: input.accountCurrency ?? null,
      p_account_amount: input.accountAmount ?? null,
      p_exchange_rate: input.exchangeRate ?? null,
    });
    if (error) throw new Error(error.message || "Payment could not be saved. Please retry.");
    const result = data as PaymentSubmitResult | null;
    if (!result || typeof result.payment_id !== "string" || result.payment_id === "") {
      throw new Error("Payment could not be saved. Please retry.");
    }
    return result;
  })();

  inFlight.set(requestKey, promise);
  try {
    return await promise;
  } finally {
    if (inFlight.get(requestKey) === promise) inFlight.delete(requestKey);
  }
}

export interface EditPaymentInput {
  kind: PaymentKind;
  paymentId: string;
  partyId: string;
  amount: number;
  paymentDate: string | null;
  paymentMethod: string;
  notes: string | null;
  allocations: PaymentAllocationInput[];
  /** Optional reference: cheque no., card last 4 digits, or bank ref. */
  reference: string | null;
  /** Slice 06C/06D: account money moved through; null/absent = Cash.
   * accountAmount/accountCurrency/exchangeRate are the actual native
   * movement (dual amounts, never silently converted). */
  paymentAccountId?: string | null;
  accountCurrency?: string | null;
  accountAmount?: string | null;
  exchangeRate?: string | null;
}

// One in-flight edit per attempt key, same contract as the payment submit.
const inFlightEdits = new Map<string, Promise<EditPaymentResult>>();

/**
 * Edit one saved payment through the atomic RPC: the payment row, its
 * allocations, the stored outstanding balance(s) and the audit row land
 * in a single transaction, and the payment keeps its id (history shows
 * it as Updated via edited_at). A retry with the same key replays.
 */
export async function editPaymentAtomic(
  client: SupabaseClient,
  input: EditPaymentInput,
  requestKey: string,
): Promise<EditPaymentResult> {
  const existing = inFlightEdits.get(requestKey);
  if (existing) return existing;

  const promise = (async (): Promise<EditPaymentResult> => {
    const { data, error } = await client.rpc("edit_payment_atomic", {
      p_request_key: requestKey,
      p_kind: input.kind,
      p_payment_id: input.paymentId,
      p_party_id: input.partyId,
      p_amount: input.amount,
      p_payment_date: input.paymentDate,
      p_payment_method: input.paymentMethod,
      p_notes: input.notes,
      p_allocations: input.allocations,
      p_reference: input.reference,
      p_payment_account_id: input.paymentAccountId ?? null,
      p_account_currency: input.accountCurrency ?? null,
      p_account_amount: input.accountAmount ?? null,
      p_exchange_rate: input.exchangeRate ?? null,
    });
    if (error) throw new Error(error.message || "Payment could not be edited. Please retry.");
    const result = data as EditPaymentResult | null;
    if (!result || typeof result.payment_id !== "string" || result.payment_id === "") {
      throw new Error("Payment could not be edited. Please retry.");
    }
    return result;
  })();

  inFlightEdits.set(requestKey, promise);
  try {
    return await promise;
  } finally {
    if (inFlightEdits.get(requestKey) === promise) inFlightEdits.delete(requestKey);
  }
}

/** Confirm a request key after a lost response, without re-posting. */
export async function getPaymentRequestStatus(
  client: SupabaseClient,
  requestKey: string,
  kind: PaymentKind,
): Promise<{ status: string; result?: PaymentSubmitResult }> {
  const { data, error } = await client.rpc("get_payment_request_status", {
    p_request_key: requestKey,
    p_kind: kind,
  });
  if (error) throw new Error(error.message || "Payment status could not be checked. Please retry.");
  return (data ?? { status: "unknown" }) as { status: string; result?: PaymentSubmitResult };
}

// One in-flight void per attempt key, same contract as the payment submit:
// a second call while a void is pending returns the same promise.
const inFlightVoids = new Map<string, Promise<VoidPaymentResult>>();

/**
 * Void one saved payment through the atomic RPC: the payment is marked
 * voided, its allocations stop covering anything, the stored outstanding
 * balance is restored, and an audit row is written — one transaction.
 * The voided row stays in history; nothing is hard-deleted.
 */
export async function voidPaymentAtomic(
  client: SupabaseClient,
  input: { kind: PaymentKind; paymentId: string; reason: string | null },
  requestKey: string,
): Promise<VoidPaymentResult> {
  const existing = inFlightVoids.get(requestKey);
  if (existing) return existing;

  const promise = (async (): Promise<VoidPaymentResult> => {
    const { data, error } = await client.rpc("void_payment_atomic", {
      p_request_key: requestKey,
      p_kind: input.kind,
      p_payment_id: input.paymentId,
      p_reason: input.reason,
    });
    if (error) throw new Error(error.message || "Payment could not be voided. Please retry.");
    const result = data as VoidPaymentResult | null;
    if (!result || typeof result.payment_id !== "string" || result.payment_id === "") {
      throw new Error("Payment could not be voided. Please retry.");
    }
    return result;
  })();

  inFlightVoids.set(requestKey, promise);
  try {
    return await promise;
  } finally {
    if (inFlightVoids.get(requestKey) === promise) inFlightVoids.delete(requestKey);
  }
}

/** List every party whose stored balance differs from the derived balance. */
export async function reconcileOutstandingBalances(
  client: SupabaseClient,
  kind: PaymentKind,
): Promise<ReconcileRow[]> {
  const { data, error } = await client.rpc("reconcile_outstanding_balances", {
    p_kind: kind,
  });
  if (error) throw new Error(error.message || "Balances could not be checked. Please retry.");
  return (data ?? []) as ReconcileRow[];
}

const inFlightCorrections = new Map<string, Promise<CorrectBalanceResult>>();

/**
 * Set one party's stored outstanding balance to the derived balance, after
 * the owner's explicit approval from the reconciliation report. Audit-logged
 * and idempotent per request key; a retry replays the correction.
 */
export async function correctOutstandingBalance(
  client: SupabaseClient,
  input: { kind: PaymentKind; partyId: string; reason: string | null },
  requestKey: string,
): Promise<CorrectBalanceResult> {
  const existing = inFlightCorrections.get(requestKey);
  if (existing) return existing;

  const promise = (async (): Promise<CorrectBalanceResult> => {
    const { data, error } = await client.rpc("correct_outstanding_balance_atomic", {
      p_request_key: requestKey,
      p_kind: input.kind,
      p_party_id: input.partyId,
      p_reason: input.reason,
    });
    if (error) throw new Error(error.message || "Balance could not be corrected. Please retry.");
    const result = data as CorrectBalanceResult | null;
    if (!result || typeof result.party_id !== "string" || result.party_id === "") {
      throw new Error("Balance could not be corrected. Please retry.");
    }
    return result;
  })();

  inFlightCorrections.set(requestKey, promise);
  try {
    return await promise;
  } finally {
    if (inFlightCorrections.get(requestKey) === promise) inFlightCorrections.delete(requestKey);
  }
}

/**
 * A thrown error means the outcome is unknown (the request may have
 * committed before the response was lost): the caller must KEEP the
 * attempt key so the next save replays instead of duplicating. A
 * PostgreSQL rejection from the RPC is definitive — nothing was written
 * — so the caller clears the key and the next save is a fresh attempt.
 */
export function isUncertainPaymentError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /failed to fetch|networkerror|network request failed|load failed|timeout|abort/i.test(message);
}
