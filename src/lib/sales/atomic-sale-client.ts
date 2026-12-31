import type { SupabaseClient } from "@supabase/supabase-js";
import { isDesktopApp } from "@/lib/offline/identity-cache";
import {
  QUEUE_CHANGED_EVENT,
  getSaleQueueBackend,
  notifyQueueChanged,
} from "@/lib/offline/local-store";
import { parkSaleAsSyncIssue } from "@/lib/offline/sync-issues";
import { afterSaleConfirmed } from "@/lib/offline/provisional-link";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { dedupeQueueNotices } from "@/lib/sales/queue-notices";
export { dedupeQueueNotices };
import type { InvoicePaymentPart } from "@/lib/payments/invoice-payment-parts";

export { QUEUE_CHANGED_EVENT };

export type AtomicSaleInput = {
  customer_id: string;
  sale_date: string;
  payment_type: "cash" | "card" | "credit";
  invoice_discount: number;
  invoice_discount_type: "flat" | "percent";
  tax_rate: number;
  cash_received: number | null;
  /** Free-text sale note; stored in sales_transactions.notes by the
   * atomic RPC once the Phase A migration has been run. Null/omitted
   * keeps the historical behaviour (notes null). */
  notes?: string | null;
  /** Slice 06E: account a cash/card tender was received into (absent =
   * Cash). The atomic RPC ignores unknown keys (notes precedent); the
   * selection travels with the queued sale and is attached to the
   * confirmed sale + tender payment by attachSalePaymentAccount. */
  payment_account_id?: string | null;
  account_currency?: string | null;
  account_amount?: string | null;
  exchange_rate?: string | null;
  payment_parts?: InvoicePaymentPart[];
  request_split_review?: boolean;
  credit_override_confirmed: boolean;
  lines: Array<{
    product_id: string;
    quantity: number;
    selling_price: number;
    discount: number;
    bonus: number;
    unit_mode: "main" | "subunit";
  }>;
};

export type AtomicSaleResult = {
  transaction: Record<string, unknown>;
  customer_name: string;
  items: Array<Record<string, unknown>>;
  replayed: boolean;
  /** Set when the sale confirmed but its payment account could not be
   * attached (recorded as Cash until fixed). Never blocks the sale. */
  accountWarning?: string;
};

export type PendingSale = {
  requestId: string;
  input: AtomicSaleInput;
  /**
   * Slice S2 (desktop only): the local provisional receipt number
   * (`L-000123`) allocated by the SQLite queue when the sale was saved.
   * Undefined on the web build, where the receipt shows "Pending sync"
   * with no number.
   */
  provisionalNumber?: string;
  /**
   * Slice S4: when the sale was first queued (ISO timestamp, stamped
   * by the SQLite store). The history shows this as the sale time.
   * Undefined for rows written before this field existed (web
   * localStorage rows never carry it).
   */
  createdAt?: string;
};
type SaleApprovalSubmission = { status: "submitted_for_approval"; orderId: string; orderNumber: string };
type SaleStatus = { status: "unknown" | "confirmed" | "access_revoked"; result?: AtomicSaleResult } | SaleApprovalSubmission;
type SaleSubmission = { result: AtomicSaleResult } | { approval: SaleApprovalSubmission };

/** A server rejection is final: the attempt is dropped, never retried. */
class SaleRejectedError extends Error {}

/** Bound on one sale RPC round-trip (2026-11-15). A hung network must
 * never hold the queue mutex — and the Save button's "Saving…" state —
 * indefinitely: on timeout the attempt stays queued and the server-side
 * idempotency key reconciles it on the next drain, so a late
 * confirmation can never double-post. */
export const SALE_REQUEST_TIMEOUT_MS = 8000;

/** Race one sale RPC against the timeout. A rejection still propagates
 * (fast offline failure stays fast); only a promise that never settles
 * resolves as "timeout". */
export async function withSaleRequestTimeout<T>(promise: Promise<T>, timeoutMs: number = SALE_REQUEST_TIMEOUT_MS): Promise<T | "timeout"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Slice S2 — the queue lives behind a backend now (localStorage on web,
 * SQLite on desktop; see `src/lib/offline/local-store.ts`). Queue reads
 * are async because the desktop backend crosses IPC; the queue-notices
 * helpers below stay synchronous localStorage — they are transient UI
 * state, and S3 replaces them with the owner-only Sync issues list.
 */
async function readQueue(scope: string): Promise<PendingSale[]> {
  return getSaleQueueBackend().list(scope);
}

async function writeQueue(scope: string, queue: PendingSale[]): Promise<PendingSale[]> {
  const stored = await getSaleQueueBackend().replace(scope, queue);
  notifyQueueChanged();
  return stored;
}

async function removeFromQueue(scope: string, requestId: string): Promise<void> {
  await getSaleQueueBackend().remove(scope, requestId);
  notifyQueueChanged();
}

/** The queue for a scope, oldest first. Async since S2 (SQLite over IPC). */
export async function readPendingSalesQueue(scope: string): Promise<PendingSale[]> {
  return readQueue(scope);
}

/** Backwards-compatible head read: the mount restore and the recovery
 * action both operate on the oldest waiting sale. Async since S2. */
export async function readPendingAtomicSale(scope: string): Promise<PendingSale | null> {
  return (await readQueue(scope))[0] ?? null;
}

/** Rejection notices for sales dropped from the queue: the shopkeeper must
 * see them, or a rejected older sale would vanish silently. */
const noticesStorageKey = (scope: string) => `tradeos:queue-notices:v1:${scope}`;
export function readQueueNotices(scope: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(noticesStorageKey(scope)) ?? "[]") as unknown;
    return Array.isArray(parsed)
      ? dedupeQueueNotices(parsed.filter((n): n is string => typeof n === "string"))
      : [];
  } catch {
    return [];
  }
}

export function clearQueueNotices(scope: string) {
  try {
    window.localStorage.removeItem(noticesStorageKey(scope));
  } catch { /* Ignored. */ }
  notifyQueueChanged();
}

function addQueueNotice(scope: string, message: string) {
  try {
    const notices = dedupeQueueNotices([...readQueueNotices(scope), message]).slice(-3);
    window.localStorage.setItem(noticesStorageKey(scope), JSON.stringify(notices));
  } catch { /* Ignored. */ }
}

/** Same basket, same sale: both inputs are built by the same form code in
 * the same key order, so a string comparison is stable here. */
function inputsEqual(a: AtomicSaleInput, b: AtomicSaleInput): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

async function readSaleStatus(supabase: SupabaseClient, requestId: string) {
  try {
    const outcome = await withSaleRequestTimeout(
      supabase.rpc("get_sales_invoice_request_status", { p_request_id: requestId }) as unknown as Promise<{
        data: SaleStatus | null;
        error: { code?: string; message?: string } | null;
      }>,
    );
    if (outcome === "timeout") return { data: null, error: { message: "Request status timed out" } };
    return outcome;
  } catch {
    return { data: null, error: { message: "Request status could not be reached" } };
  }
}

/**
 * Slice 06E — best-effort account attach after a cash/card sale confirms
 * (immediate save, queue drain and recovery all pass through here, so an
 * offline sale keeps its account choice). The sale is already committed:
 * any failure becomes an honest warning on the result, never an error
 * that could invite re-entering the sale.
 */
async function attachSalePaymentAccount(
  supabase: SupabaseClient,
  attempt: PendingSale,
  result: AtomicSaleResult,
): Promise<void> {
  const accountId = attempt.input.payment_account_id;
  const transactionId = result.transaction?.id;
  if (!accountId || transactionId == null || result.transaction.payment_account_id === accountId) return;
  try {
    const response = await cloudFetch("/api/sales/invoices/payment-account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transactionId: String(transactionId),
        paymentAccountId: accountId,
        accountCurrency: attempt.input.account_currency ?? null,
        accountAmount: attempt.input.account_amount ?? null,
        exchangeRate: attempt.input.exchange_rate ?? null,
      }),
    });
    const data = (await response.json().catch(() => ({}))) as { ok?: boolean; warning?: string };
    if (!response.ok || !data.ok) {
      result.accountWarning = "Sale saved, but the payment account could not be attached. It is recorded as Cash until this is fixed.";
    } else if (data.warning) {
      result.accountWarning = data.warning;
    }
  } catch {
    result.accountWarning = "Sale saved, but the payment account could not be attached. It is recorded as Cash until this is fixed.";
  }
}

async function removeAttempt(scope: string, requestId: string) {
  await removeFromQueue(scope, requestId);
}

type SaleRpcError = { code?: string; message?: string };

/** Server errors that may succeed on a later retry with the same
 * idempotency key: serialization/deadlock/lock/statement timeouts and
 * connection-class failures. Everything else the server answers with
 * is a definite refusal — the RPC transaction rolled back, so the
 * sale was NOT recorded and retrying the identical payload can only
 * fail the same way. */
const TRANSIENT_SALE_ERROR_CODES = new Set([
  "40001", "40P01", "55P03", "57014", "53300",
  "08000", "08003", "08006", "08001", "08004", "57P01", "57P02", "57P03",
  "PGRST000", "PGRST001", "PGRST002",
]);

function isAuthSaleError(error: SaleRpcError | null): boolean {
  if (!error) return false;
  if (error.code === "PGRST301" || error.code === "401") return true;
  return /jwt (expired|invalid)|invalid jwt|refresh token|session.*(expired|missing)|not authenticated/i.test(error.message ?? "");
}

async function submitAtomicSale(
  supabase: SupabaseClient,
  scope: string,
  attempt: PendingSale,
): Promise<SaleSubmission> {
  let data: AtomicSaleResult | SaleApprovalSubmission | null = null;
  let error: SaleRpcError | null = null;
  // True only when the server actually answered with an error object.
  // A thrown error / timeout is ambiguous (the sale may have committed
  // and the response was lost); a PostgREST error response is not —
  // the transaction rolled back. The old code treated both alike
  // unless the status RPC also answered "unknown" with a 5-character
  // code, so one refused sale (or a broken status RPC) sat at the
  // queue head forever as "waiting to sync" and blocked every later
  // sale behind it (Umair 2026-12-29 screenshot: online, 1 sale
  // waiting, nothing recording).
  let serverAnswered = false;
  const callRpc = async () => {
    try {
      const outcome = await withSaleRequestTimeout(
        supabase.rpc(attempt.input.payment_parts ? "create_sales_invoice_with_parts" : "create_sales_invoice_atomic", {
          p_request_id: attempt.requestId,
          p_input: attempt.input,
        }) as unknown as Promise<{ data: AtomicSaleResult | SaleApprovalSubmission | null; error: SaleRpcError | null }>,
      );
      if (outcome === "timeout") {
        return { data: null, error: { message: "Sale request timed out" } as SaleRpcError, answered: false };
      }
      return { data: outcome.data, error: outcome.error, answered: outcome.error != null };
    } catch (caught) {
      return {
        data: null,
        error: { message: caught instanceof Error ? caught.message : "Sale request connection failed" } as SaleRpcError,
        answered: false,
      };
    }
  };
  ({ data, error, answered: serverAnswered } = await callRpc());
  if (serverAnswered && isAuthSaleError(error)) {
    // An expired access token must not park an online sale in the
    // queue: refresh the session once and resubmit the same
    // idempotency key. If the refresh itself fails the sale stays
    // queued with a plain sign-in reason below.
    try {
      const refreshed = await supabase.auth.refreshSession();
      if (!refreshed.error && refreshed.data.session) {
        ({ data, error, answered: serverAnswered } = await callRpc());
      }
    } catch { /* Falls through to the queued sign-in reason. */ }
  }

  if (!error && data && "status" in data && data.status === "submitted_for_approval") {
    await removeAttempt(scope, attempt.requestId);
    return { approval: data };
  }
  if (!error && data && "transaction" in data && data.transaction) {
    await removeAttempt(scope, attempt.requestId);
    // Slice S3: link the provisional number to the confirmed cloud row
    // and resolve the issue when a retried parked sale confirms. Never
    // throws — the sale is confirmed either way.
    await afterSaleConfirmed(supabase, scope, attempt, data);
    await attachSalePaymentAccount(supabase, attempt, data);
    return { result: data };
  }

  const status = await readSaleStatus(supabase, attempt.requestId);
  if (!status.error && status.data?.status === "confirmed" && status.data.result) {
    await removeAttempt(scope, attempt.requestId);
    await afterSaleConfirmed(supabase, scope, attempt, status.data.result);
    await attachSalePaymentAccount(supabase, attempt, status.data.result);
    return { result: status.data.result };
  }
  if (!status.error && status.data?.status === "submitted_for_approval") {
    await removeAttempt(scope, attempt.requestId);
    return { approval: status.data };
  }
  if (!status.error && status.data?.status === "access_revoked") {
    if (!attempt.input.payment_parts) await removeAttempt(scope, attempt.requestId);
    throw new SaleRejectedError(error?.message || "Sale was rejected. Correct the sale details and try again.");
  }
  if (serverAnswered && error && !isAuthSaleError(error) && !TRANSIENT_SALE_ERROR_CODES.has(error.code ?? "")) {
    // The server answered and refused: the sale did not record, and
    // the identical payload will refuse again. Surface the real
    // reason and take it out of the queue head (parked for split
    // payments / desktop, notice on web) so later sales record
    // normally — even when the status RPC itself is failing, which
    // previously hid this refusal behind "waiting to sync" forever.
    if (!attempt.input.payment_parts) await removeAttempt(scope, attempt.requestId);
    // Books-currency conversion pause (database trigger): name the
    // pause plainly instead of surfacing the raw books.* code. The
    // basket stays in the UI, so the cashier retries after the switch.
    if ((error.message ?? "").includes("books.conversionInProgress")) {
      throw new SaleRejectedError(
        "Sales are paused while the business currency is being converted. Please wait a moment and save again.",
      );
    }
    throw new SaleRejectedError(error.message || "Sale was rejected. Correct the sale details and try again.");
  }

  // Ambiguous (timeout / lost response / transient server error /
  // expired session): keep the sale queued under its idempotency key,
  // but name the actual failure instead of a bare generic message.
  const reasons = [
    isAuthSaleError(error)
      ? "Your sign-in session expired. Sign in again and this sale will sync."
      : error?.message,
    status.error?.message ? `Status check: ${status.error.message}` : null,
  ].filter((reason): reason is string => !!reason);
  throw new Error(
    `Sale status could not be confirmed${reasons.length ? ` (${reasons.join("; ")})` : ""}. Your basket and request are saved; retry to reconcile the same sale.`,
  );
}

type QueueOutcome = {
  ownResult: { result: AtomicSaleResult; previousPendingConfirmed: boolean } | null;
  ownApproval: SaleApprovalSubmission | null;
  ownQueued: PendingSale | null;
  ownPosition: number;
  /** Slice S3 (desktop only): the own sale was refused and parked in
   * Sync issues instead of being dropped — the caller shows the
   * provisional receipt for it, like a queued sale. */
  parkedOwn: PendingSale | null;
  parkedReason: string | null;
  confirmedCount: number;
  confirmedResults: AtomicSaleResult[];
  rejectedMessages: string[];
  /** Why the drain stopped with sales still queued (ambiguous submit:
   * timeout / lost response / status unreachable). Null when the
   * queue drained or only final rejections remain. The UI shows this
   * reason instead of a bare "waiting to sync" (Umair 2026-12-29). */
  failureReason: string | null;
  remaining: number;
};

/** Serialize every queue operation per scope: a drain and a save must never
 * interleave, or two submissions could reorder or double-post. */
const chains = new Map<string, Promise<unknown>>();
function runSerialized<T>(scope: string, work: () => Promise<T>): Promise<T> {
  const previous = chains.get(scope) ?? Promise.resolve();
  const run = previous.catch(() => {}).then(work);
  chains.set(scope, run);
  return run;
}

async function processQueueLocked(
  supabase: SupabaseClient,
  scope: string,
  newInput: AtomicSaleInput | null,
  isRecovery: boolean,
  // True ONLY when the caller re-saves a basket restored from the queue
  // (mount restore). A fresh entry is always a new sale, even when it is
  // identical to the waiting head — content equality alone cannot tell a
  // retry from a second identical sale (2026-11-02 production report: two
  // identical offline sales queued as one, the second silently lost).
  isRetry = false,
): Promise<QueueOutcome> {
  let queue = await readQueue(scope);
  const preExistingIds = new Set(queue.map(item => item.requestId));
  let own: PendingSale | null = null;
  let ownPreExisting = false;
  if (newInput) {
    if (isRetry && queue.length > 0 && inputsEqual(queue[0].input, newInput)) {
      // The restored basket is being re-saved: this is the head's retry,
      // never a second sale.
      own = queue[0];
      ownPreExisting = true;
    } else {
      own = { requestId: crypto.randomUUID(), input: newInput };
      queue = [...queue, own];
      // Slice S2: the stored queue comes back with the provisional
      // number allocated (desktop SQLite); the receipt shows it.
      queue = await writeQueue(scope, queue);
      own = queue.find(item => item.requestId === own!.requestId) ?? own;
    }
  }

  const rejectedMessages: string[] = [];
  const confirmedResults: AtomicSaleResult[] = [];
  let confirmedCount = 0;
  let ownResult: QueueOutcome["ownResult"] = null;
  let ownApproval: SaleApprovalSubmission | null = null;
  let parkedOwn: PendingSale | null = null;
  let parkedReason: string | null = null;
  let failureReason: string | null = null;
  // Walk from the head; an ambiguous head stops the drain and keeps the
  // rest queued, in order. A rejected head is final and skipped.
  while (queue.length > 0) {
    const head = queue[0];
    if (preExistingIds.has(head.requestId)) {
      // Status-first for a head that survived an earlier call: it may
      // already be confirmed server-side, and re-posting before checking
      // would waste a sale RPC (and break the recovery test's no-repost
      // invariant). Only an unknown status falls through to a submit.
      const status = await readSaleStatus(supabase, head.requestId);
      if (!status.error && status.data?.status === "confirmed" && status.data.result) {
        await removeAttempt(scope, head.requestId);
        await attachSalePaymentAccount(supabase, head, status.data.result);
        confirmedCount += 1;
        confirmedResults.push(status.data.result);
        queue = await readQueue(scope);
        if (own && head.requestId === own.requestId) {
          ownResult = { result: status.data.result, previousPendingConfirmed: isRecovery || ownPreExisting };
          break;
        }
        continue;
      }
      if (!status.error && status.data?.status === "submitted_for_approval") {
        await removeAttempt(scope, head.requestId);
        queue = await readQueue(scope);
        if (head.requestId === own?.requestId) { ownApproval = status.data; break; }
        addQueueNotice(scope, `${status.data.orderNumber} was submitted for approval.`);
        continue;
      }
      // A failed status check must not stop the drain (Umair
      // 2026-12-29: online sales sat "waiting to sync" forever when
      // only the status RPC failed). Fall through to the submit: it
      // carries the same idempotency request_id, so an already
      // committed sale replays instead of double-posting, and the
      // submit's own status check reports the real failure reason.
    }
    try {
      const submission = await submitAtomicSale(supabase, scope, head);
      if ("approval" in submission) {
        queue = await readQueue(scope);
        if (head.requestId === own?.requestId) { ownApproval = submission.approval; break; }
        addQueueNotice(scope, `${submission.approval.orderNumber} was submitted for approval.`);
        continue;
      }
      const { result } = submission;
      confirmedCount += 1;
      confirmedResults.push(result);
      queue = await readQueue(scope);
      if (own && head.requestId === own.requestId) {
        ownResult = { result, previousPendingConfirmed: isRecovery || ownPreExisting };
        break;
      }
    } catch (caught) {
      queue = await readQueue(scope);
      if (caught instanceof SaleRejectedError) {
        // Slice S3 (desktop only): a refused sale is PARKED in Sync
        // issues with its full payload — never dropped, never lost —
        // and the drain continues to the next sale (a parked head must
        // not block the queue behind it). The web build keeps its
        // existing behaviour: drop + queue notice.
        if (isDesktopApp() || head.input.payment_parts) {
          const parked = await parkSaleAsSyncIssue(supabase, scope, head, caught.message);
          if (parked) {
            // A parked split sale is still in the queue (submit kept
            // it there for parking): take it out now, or the drain
            // loop re-submits the same head forever.
            await removeAttempt(scope, head.requestId);
            queue = await readQueue(scope);
            if (own && head.requestId === own.requestId) {
              parkedOwn = head;
              parkedReason = caught.message;
            }
            continue;
          }
          if (head.input.payment_parts) {
            rejectedMessages.push(caught.message);
            break;
          }
          // The park itself failed: fall through to the notice path so
          // the refusal still surfaces instead of vanishing.
        }
        rejectedMessages.push(caught.message);
        addQueueNotice(scope, caught.message);
        continue;
      }
      failureReason = caught instanceof Error ? caught.message : "Sale status could not be confirmed.";
      break;
    }
  }

  const ownPosition = own ? queue.findIndex(item => item.requestId === own!.requestId) + 1 : 0;
  return {
    ownResult,
    ownApproval,
    ownQueued: own && ownPosition > 0 ? own : null,
    ownPosition,
    parkedOwn,
    parkedReason,
    confirmedCount,
    confirmedResults,
    rejectedMessages,
    failureReason,
    remaining: queue.length,
  };
}

export type CreateAtomicSaleResult =
  | { result: AtomicSaleResult; previousPendingConfirmed: boolean }
  | { approval: SaleApprovalSubmission; confirmedCount: number }
  | { queued: true; attempt: PendingSale; position: number; confirmedCount: number; rejectedMessages: string[]; failureReason: string | null }
  /** Slice S3 (desktop only): the server refused the sale and it was
   * parked in Sync issues. The sale is safe on this device with its
   * provisional number — the caller shows the provisional receipt for
   * it, like a queued sale, and never invites a retype. */
  | { parked: true; attempt: PendingSale; reason: string; confirmedCount: number; rejectedMessages: string[] };

export async function createAtomicSale(
  supabase: SupabaseClient,
  scope: string,
  input: AtomicSaleInput,
  opts?: { isRetry?: boolean },
): Promise<CreateAtomicSaleResult> {
  const outcome = await runSerialized(scope, () => processQueueLocked(supabase, scope, input, false, opts?.isRetry ?? false));
  if (outcome.ownResult) return outcome.ownResult;
  if (outcome.ownApproval) return { approval: outcome.ownApproval, confirmedCount: outcome.confirmedCount };
  if (outcome.parkedOwn) {
    return {
      parked: true,
      attempt: outcome.parkedOwn,
      reason: outcome.parkedReason ?? "Sale was rejected.",
      confirmedCount: outcome.confirmedCount,
      rejectedMessages: outcome.rejectedMessages,
    };
  }
  if (outcome.ownQueued) {
    return {
      queued: true,
      attempt: outcome.ownQueued,
      position: outcome.ownPosition,
      confirmedCount: outcome.confirmedCount,
      rejectedMessages: outcome.rejectedMessages,
      failureReason: outcome.failureReason,
    };
  }
  if (outcome.rejectedMessages.length > 0) {
    // A final server rejection: the sale was dropped from the queue, so
    // there is nothing to reconcile — surface the real reason (e.g. a
    // validation failure) instead of the ambiguous "could not be
    // confirmed" message, which misleads the cashier into retrying a
    // sale that will fail the same way.
    throw new Error(outcome.rejectedMessages.join(" "));
  }
  throw new Error("Sale status could not be confirmed. Your basket and request are saved; retry to reconcile the same sale.");
}

export async function reconcilePendingAtomicSale(
  supabase: SupabaseClient,
  scope: string,
): Promise<
  | { result: AtomicSaleResult; previousPendingConfirmed: true }
  | { result: null; failureReason: string | null; rejectedMessages: string[]; remaining: number }
> {
  const outcome = await runSerialized(scope, () => processQueueLocked(supabase, scope, null, true));
  if (outcome.confirmedResults.length === 0) {
    return { result: null, failureReason: outcome.failureReason, rejectedMessages: outcome.rejectedMessages, remaining: outcome.remaining };
  }
  // The recovery UI shows one receipt: the most recent confirmed sale.
  // (Every confirmed sale is visible in the sales history after refetch.)
  return {
    result: outcome.confirmedResults[outcome.confirmedResults.length - 1],
    previousPendingConfirmed: true,
  };
}

export type DrainResult = { confirmedCount: number; rejectedMessages: string[]; failureReason: string | null; remaining: number };

export async function drainPendingSalesQueue(
  supabase: SupabaseClient,
  scope: string,
): Promise<DrainResult> {
  const outcome = await runSerialized(scope, () => processQueueLocked(supabase, scope, null, true));
  return {
    confirmedCount: outcome.confirmedCount,
    rejectedMessages: outcome.rejectedMessages,
    failureReason: outcome.failureReason,
    remaining: outcome.remaining,
  };
}

/**
 * Slice S3 — re-submit a parked sale with its ORIGINAL idempotency key
 * (owner Retry from Sync issues). The attempt goes back at the FRONT of
 * the queue — it is older than anything queued after it — and the drain
 * status-checks it first: if the server already holds it, the original
 * invoice replays; only an unknown status re-posts. A sale that still
 * fails is parked again (upsert — never a duplicate issue) and the
 * drain continues. Already inside the per-scope chain: this calls
 * `processQueueLocked` directly, never `drainPendingSalesQueue` (a
 * nested `runSerialized` would deadlock on its own chain).
 */
export async function requeueParkedSale(
  supabase: SupabaseClient,
  scope: string,
  attempt: PendingSale,
): Promise<DrainResult> {
  return runSerialized(scope, async () => {
    const queue = await readQueue(scope);
    if (!queue.some((item) => item.requestId === attempt.requestId)) {
      await writeQueue(scope, [attempt, ...queue]);
    }
    const outcome = await processQueueLocked(supabase, scope, null, true);
    return {
      confirmedCount: outcome.confirmedCount,
      rejectedMessages: outcome.rejectedMessages,
      failureReason: outcome.failureReason,
      remaining: outcome.remaining,
    };
  });
}
