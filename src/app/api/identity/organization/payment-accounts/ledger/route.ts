import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { resolveActor } from "@/lib/identity/api-context";
import { createSupabaseService } from "@/lib/supabase/server";
import { resolveBooksCurrency } from "@/lib/books/currency";
import { refundLedgerPostings } from "@/lib/sales/refund-settlement";

/** Slice 07A — per-account money in/out (owner only, default #5).
 * Balance = opening balance + native in − native out. Customer payments
 * are in (including cash/card sale tenders and approved collections,
 * whose account selection is copied onto that settlement row — counting
 * the sale/collection header too would double count); supplier payments,
 * expenses and paid-at-entry purchases are out (a paid-at-entry purchase
 * has no supplier_payments row, so purchase_transactions is its
 * settlement record); transfers move between
 * accounts (null side = built-in Cash). Voided payments never count.
 * Cash row aggregates NULL-account postings in books currency — this is
 * the cashbook view, no separate page.
 *
 * Audit fix (25 Dec): every source is paged through in full before
 * aggregating — the old 1,000-row cap silently produced a wrong balance
 * once an org passed 1,000 rows in any source. Entries returned are
 * the 50 most recent per account after a global date sort.
 * opening_balance_as_of is the start-of-day balance date: movements
 * dated before it are already inside the opening balance and are not
 * counted again; movements on/after it count. Cash has no opening
 * balance, so all Cash movements count. */

const missing = (e: { code?: string } | null) =>
  e?.code === "42P01" || e?.code === "PGRST205" || e?.code === "42703";

interface Entry { date: string; kind: string; amount: number; direction: "in" | "out" }
interface Summary {
  accountId: string | null; displayName: string; currency: string;
  openingBalance: number; openingBalanceAsOf: string | null;
  totalIn: number; totalOut: number; balance: number;
  entries: Entry[];
}

type Row = Record<string, unknown>;
type PageResult = { data: Row[] | null; error: { code?: string } | null };

/** Read every row of a source, 1,000 at a time, in a stable order. */
async function allRows(
  page: (from: number, to: number) => PromiseLike<PageResult>,
): Promise<PageResult> {
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) return { data: null, error };
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) return { data: rows, error: null };
  }
}

async function handleGet(request: NextRequest) {
  const { actor } = await resolveActor(request);
  if (!actor?.organizationId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!actor.isOwner) return NextResponse.json({ error: "Only the owner can view account balances." }, { status: 403 });
  const supabase = createSupabaseService();
  const org = actor.organizationId;

  const { data: orgRow } = await supabase.from("organizations")
    .select("books_currency, regional_preferences").eq("id", org).maybeSingle();
  const books = resolveBooksCurrency(
    (orgRow as { books_currency?: unknown } | null)?.books_currency,
    (orgRow as { regional_preferences?: unknown } | null)?.regional_preferences,
  );

  const [accountsQ, customerQ, supplierQ, expensesQ, transfersQ, purchasesQ, refundsQ] = await Promise.all([
    supabase.from("payment_accounts")
      .select("id,display_name,currency,opening_balance,opening_balance_as_of")
      .eq("organization_id", org).order("display_order").order("created_at"),
    allRows((from, to) => supabase.from("customer_payments")
      .select("id,payment_account_id,account_amount,amount,payment_date,voided_at")
      .eq("organization_id", org).is("voided_at", null)
      .order("payment_date", { ascending: false }).order("id", { ascending: false })
      .range(from, to) as PromiseLike<PageResult>),
    allRows((from, to) => supabase.from("supplier_payments")
      .select("id,payment_account_id,account_amount,amount,payment_date,voided_at,notes")
      .eq("organization_id", org).is("voided_at", null)
      .order("payment_date", { ascending: false }).order("id", { ascending: false })
      .range(from, to) as PromiseLike<PageResult>),
    allRows((from, to) => supabase.from("expenses")
      .select("id,payment_account_id,account_amount,amount,expense_date,payee_type,voided_at")
      .eq("organization_id", org)
      .order("expense_date", { ascending: false }).order("id", { ascending: false })
      .range(from, to) as PromiseLike<PageResult>),
    allRows((from, to) => supabase.from("payment_account_transfers")
      .select("id,from_account_id,to_account_id,amount,currency,transfer_date")
      .eq("organization_id", org)
      .order("transfer_date", { ascending: false }).order("id", { ascending: false })
      .range(from, to) as PromiseLike<PageResult>),
    allRows((from, to) => supabase.from("purchase_transactions")
      .select("id,payment_account_id,account_amount,total_amount,purchase_date,payment_type,status")
      .eq("organization_id", org)
      .order("purchase_date", { ascending: false }).order("id", { ascending: false })
      .range(from, to) as PromiseLike<PageResult>),
    allRows((from, to) => supabase.from("refund_settlements")
      .select("id,payment_account_id,account_amount,amount,method,status,recovery_status,refund_date,reversed_at")
      .eq("organization_id", org)
      .order("refund_date", { ascending: false }).order("id", { ascending: false })
      .range(from, to) as PromiseLike<PageResult>),
  ]);
  // Only split-tender supplier payments REPLACE the purchase header
  // (split_purchase_tender writes them and clears the header account).
  // A normal/partial/voided supplier-payment allocation does not: the
  // paid-at-entry header is still a real outflow and the supplier
  // payment is counted separately above. PR #49 skipped the header for
  // ANY allocation, which made Dec 23-25 Cash money-out entries vanish
  // (EUR 1,367.33 in OP TRADERS). Voided split rows are already
  // excluded from supplierQ, so their share falls back to the header.
  const splitPaymentIds = (supplierQ.data ?? [])
    .filter((r) => r.notes === "Split purchase tender")
    .map((r) => String(r.id));
  const splitAllocated = new Map<string, number>();
  if (splitPaymentIds.length > 0) {
    const allocQ = await allRows((from, to) => supabase.from("supplier_payment_allocations")
      .select("purchase_transaction_id,amount")
      .eq("organization_id", org)
      .in("supplier_payment_id", splitPaymentIds)
      .order("purchase_transaction_id").range(from, to) as PromiseLike<PageResult>);
    if (allocQ.error && !missing(allocQ.error)) {
      return NextResponse.json({ error: "Could not load account ledger." }, { status: 500 });
    }
    for (const r of allocQ.data ?? []) {
      const key = String(r.purchase_transaction_id);
      splitAllocated.set(key, (splitAllocated.get(key) ?? 0) + Number(r.amount ?? 0));
    }
  }
  // 06E columns may not exist yet (migration pending): the ledger keeps
  // working without purchase postings instead of failing whole, and says
  // so via purchasesSetupNeeded. Any other purchase read error is real.
  // payee_type column may not exist yet (migration pending): retry
  // expenses without it; legacy rows all post as paid, as before.
  let expensesRows = expensesQ;
  if (expensesQ.error && missing(expensesQ.error)) {
    expensesRows = await allRows((from, to) => supabase.from("expenses")
      .select("id,payment_account_id,account_amount,amount,expense_date")
      .eq("organization_id", org)
      .order("expense_date", { ascending: false }).order("id", { ascending: false })
      .range(from, to) as PromiseLike<PageResult>);
  }
  const purchasesSetupNeeded = !!purchasesQ.error && missing(purchasesQ.error);
  if (purchasesQ.error && !purchasesSetupNeeded) {
    return NextResponse.json({ error: "Could not load account ledger." }, { status: 500 });
  }
  for (const q of [accountsQ, customerQ, supplierQ, expensesRows, transfersQ]) {
    if (q.error) {
      return missing(q.error)
        ? NextResponse.json({ error: "setupNeeded", setupNeeded: true }, { status: 503 })
        : NextResponse.json({ error: "Could not load account ledger." }, { status: 500 });
    }
  }

  const summaries = new Map<string, Summary>();
  const cash: Summary = {
    accountId: null, displayName: "Cash", currency: books,
    openingBalance: 0, openingBalanceAsOf: null,
    totalIn: 0, totalOut: 0, balance: 0, entries: [],
  };
  summaries.set("cash", cash);
  for (const a of (accountsQ.data ?? []) as Array<Record<string, unknown>>) {
    summaries.set(String(a.id), {
      accountId: String(a.id), displayName: String(a.display_name),
      currency: String(a.currency), openingBalance: Number(a.opening_balance ?? 0),
      openingBalanceAsOf: typeof a.opening_balance_as_of === "string" ? a.opening_balance_as_of.slice(0, 10) : null,
      totalIn: 0, totalOut: 0, balance: Number(a.opening_balance ?? 0), entries: [],
    });
  }
  const post = (accountId: unknown, native: unknown, booksAmount: unknown,
    date: unknown, kind: string, direction: "in" | "out") => {
    const key = typeof accountId === "string" && accountId ? accountId : "cash";
    const summary = summaries.get(key);
    if (!summary) return;
    const day = typeof date === "string" ? date.slice(0, 10) : "";
    // Opening balance already contains everything before its date.
    if (summary.openingBalanceAsOf && day && day < summary.openingBalanceAsOf) return;
    const amount = key === "cash" ? Number(booksAmount ?? 0) : Number(native ?? booksAmount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (direction === "in") { summary.totalIn += amount; summary.balance += amount; }
    else { summary.totalOut += amount; summary.balance -= amount; }
    summary.entries.push({ date: String(date ?? ""), kind, amount, direction });
  };
  for (const r of customerQ.data ?? [])
    post(r.payment_account_id, r.account_amount, r.amount, r.payment_date, "customer_payment", "in");
  for (const r of supplierQ.data ?? [])
    post(r.payment_account_id, r.account_amount, r.amount, r.payment_date, "supplier_payment", "out");
  for (const r of expensesRows.data ?? []) {
    if ((r as any).voided_at) continue;
    // Unpaid landed payees (supplier-billed / employee reimbursement /
    // transporter invoiced) are payables, not cash out — posting them
    // would drain Cash that never left. Legacy null = paid as before.
    if (["supplier_billed", "employee_paid", "transporter_invoiced"].includes(String(r.payee_type ?? ""))) continue;
    post(r.payment_account_id, r.account_amount, r.amount, r.expense_date, "expense", "out");
  }
  // Sales Refund outflows (excess only; credit_adjust never posts).
  // Missing table = refund migration pending: ledger keeps working.
  if (!refundsQ.error) {
    for (const r of refundsQ.data ?? []) {
      for (const posting of refundLedgerPostings({
        method: typeof r.method === "string" ? r.method : null,
        amount: Number(r.amount ?? 0), status: String(r.status ?? "recorded"),
        recoveryStatus: typeof r.recovery_status === "string" ? r.recovery_status : null,
        paymentAccountId: typeof r.payment_account_id === "string" ? r.payment_account_id : null,
        accountAmount: r.account_amount != null ? Number(r.account_amount) : null,
        refundDate: typeof r.refund_date === "string" ? r.refund_date : null,
        reversedAt: typeof r.reversed_at === "string" ? r.reversed_at : null,
      })) {
        post(posting.accountId, posting.amount, posting.amount, posting.date, posting.kind, posting.direction);
      }
    }
  }
  if (!purchasesSetupNeeded) {
    for (const r of purchasesQ.data ?? []) {
      // Paid at entry only: credit purchases are payables, settled later
      // through supplier payments (counted above). Null payment_type is
      // the purchase service's cash default.
      const paymentType = typeof r.payment_type === "string" ? r.payment_type.toLowerCase() : "cash";
      if (paymentType === "credit") continue;
      if (r.status === "cancelled" || r.status === "void") continue;
      // Split purchase: the split supplier-payment rows are already
      // counted, so only the header share they do not cover posts here
      // (full split = nothing; a voided split row = its share returns).
      const total = Number(r.total_amount ?? 0);
      const covered = splitAllocated.get(String(r.id)) ?? 0;
      const residual = total - covered;
      if (covered > 0 && residual <= 0.005) continue;
      const native = covered > 0 && total > 0 && r.account_amount != null
        ? Number(r.account_amount) * (residual / total)
        : r.account_amount;
      post(r.payment_account_id, native, covered > 0 ? residual : r.total_amount, r.purchase_date, "purchase", "out");
    }
  }
  for (const r of transfersQ.data ?? []) {
    post(r.from_account_id, r.amount, r.amount, r.transfer_date, "transfer_out", "out");
    post(r.to_account_id, r.amount, r.amount, r.transfer_date, "transfer_in", "in");
  }
  for (const s of summaries.values()) {
    s.entries.sort((a, b) => b.date.localeCompare(a.date));
    s.entries = s.entries.slice(0, 50);
  }

  return NextResponse.json({ booksCurrency: books, accounts: [...summaries.values()], ...(purchasesSetupNeeded ? { purchasesSetupNeeded: true } : {}) });
}

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET");
}
export function GET(request: NextRequest) {
  return withDesktopCors(request, () => handleGet(request));
}
