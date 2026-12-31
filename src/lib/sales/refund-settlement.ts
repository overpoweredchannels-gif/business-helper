// Refund settlement (Codex discussion, Umair direction, 31 Dec 2026):
// a return first clears the original invoice outstanding; only the
// excess becomes cash/card/bank refund or customer credit. Never
// negative outstanding, never refund more than was paid.
export interface RefundSettlement {
  outstandingBefore: number;
  appliedToOutstanding: number;
  excess: number;
  refundPayable: number; // cash/card/bank excess, or customer-credit excess
}
const r3 = (n: number) => Math.round(n * 1000) / 1000;
export function computeRefundSettlement(input: {
  invoiceTotal: number; paidAllocated: number; priorReturnOffset: number;
  returnValue: number; method: string;
}): RefundSettlement {
  const outstandingBefore = Math.max(0, r3(input.invoiceTotal - input.paidAllocated - input.priorReturnOffset));
  const returnValue = Math.max(0, r3(input.returnValue));
  const appliedToOutstanding = Math.min(returnValue, outstandingBefore);
  const excess = r3(returnValue - appliedToOutstanding);
  return { outstandingBefore, appliedToOutstanding, excess, refundPayable: excess };
}

// Ledger posting decision for a refund settlement (pure, tested):
// cash/card/bank excess is a Sales Refund outflow from the selected
// account (null account = built-in Cash); credit_adjust never moves
// cash. A cancelled return keeps the outflow visible as
// recovery-pending until money is actually recovered, then a
// reversing inflow nets it to zero. Never double-posts: the
// settlement row is unique per return/request_key.
export interface RefundLedgerPosting {
  direction: "in" | "out"; kind: string; amount: number;
  accountId: string | null; date: string | null;
}
export function refundLedgerPostings(s: {
  method: string | null; amount: number; status: string;
  recoveryStatus?: string | null; paymentAccountId?: string | null;
  accountAmount?: number | null; refundDate?: string | null;
  reversedAt?: string | null;
}): RefundLedgerPosting[] {
  const amount = Math.max(0, Number(s.amount) || 0);
  if (amount <= 0 || !["cash", "card", "bank"].includes(s.method ?? "")) return [];
  const native = s.paymentAccountId && Number(s.accountAmount) > 0
    ? Number(s.accountAmount) : amount;
  const out: RefundLedgerPosting = {
    direction: "out", kind: "sales_refund", amount: native,
    accountId: s.paymentAccountId ?? null, date: s.refundDate ?? null,
  };
  if (s.status !== "reversed") return [out];
  if (s.recoveryStatus === "recovered") {
    return [out, { ...out, direction: "in", kind: "sales_refund_reversal",
      date: s.reversedAt ?? s.refundDate ?? null }];
  }
  return [{ ...out, kind: "sales_refund_recovery_pending" }];
}

/** Paid amount for refund settlement: cash/card/bank sales are paid in
 * full by construction, even when the allocation rows have not been
 * refetched yet (preview showed refund 0 on a fully-paid invoice).
 * Credit invoices use their explicit allocations only. */
export function paidAllocatedForRefund(input: {
  paymentType?: string | null; invoiceTotal: number; allocated: number;
}): number {
  const allocated = Math.max(0, r3(input.allocated));
  if (input.paymentType && input.paymentType !== "credit") {
    return Math.max(allocated, Math.max(0, r3(input.invoiceTotal)));
  }
  return allocated;
}
