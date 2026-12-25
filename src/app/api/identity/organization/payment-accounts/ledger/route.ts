import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { resolveActor } from "@/lib/identity/api-context";
import { createSupabaseService } from "@/lib/supabase/server";
import { resolveBooksCurrency } from "@/lib/books/currency";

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
 * the cashbook view, no separate page. */

const missing = (e: { code?: string } | null) =>
  e?.code === "42P01" || e?.code === "PGRST205" || e?.code === "42703";

interface Entry { date: string; kind: string; amount: number; direction: "in" | "out" }
interface Summary {
  accountId: string | null; displayName: string; currency: string;
  openingBalance: number; totalIn: number; totalOut: number; balance: number;
  entries: Entry[];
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

  const [accountsQ, customerQ, supplierQ, expensesQ, transfersQ, purchasesQ] = await Promise.all([
    supabase.from("payment_accounts")
      .select("id,display_name,currency,opening_balance,opening_balance_as_of")
      .eq("organization_id", org).order("display_order").order("created_at"),
    supabase.from("customer_payments")
      .select("payment_account_id,account_amount,amount,payment_date,voided_at")
      .eq("organization_id", org).is("voided_at", null)
      .order("payment_date", { ascending: false }).limit(1000),
    supabase.from("supplier_payments")
      .select("payment_account_id,account_amount,amount,payment_date,voided_at")
      .eq("organization_id", org).is("voided_at", null)
      .order("payment_date", { ascending: false }).limit(1000),
    supabase.from("expenses")
      .select("payment_account_id,account_amount,amount,expense_date")
      .eq("organization_id", org)
      .order("expense_date", { ascending: false }).limit(1000),
    supabase.from("payment_account_transfers")
      .select("from_account_id,to_account_id,amount,currency,transfer_date")
      .eq("organization_id", org)
      .order("transfer_date", { ascending: false }).limit(1000),
    supabase.from("purchase_transactions")
      .select("payment_account_id,account_amount,total_amount,purchase_date,payment_type,status")
      .eq("organization_id", org)
      .order("purchase_date", { ascending: false }).limit(1000),
  ]);
  // 06E columns may not exist yet (migration pending): the ledger keeps
  // working without purchase postings instead of failing whole, and says
  // so via purchasesSetupNeeded. Any other purchase read error is real.
  const purchasesSetupNeeded = !!purchasesQ.error && missing(purchasesQ.error);
  if (purchasesQ.error && !purchasesSetupNeeded) {
    return NextResponse.json({ error: "Could not load account ledger." }, { status: 500 });
  }
  for (const q of [accountsQ, customerQ, supplierQ, expensesQ, transfersQ]) {
    if (q.error) {
      return missing(q.error)
        ? NextResponse.json({ error: "setupNeeded", setupNeeded: true }, { status: 503 })
        : NextResponse.json({ error: "Could not load account ledger." }, { status: 500 });
    }
  }

  const summaries = new Map<string, Summary>();
  const cash: Summary = {
    accountId: null, displayName: "Cash", currency: books,
    openingBalance: 0, totalIn: 0, totalOut: 0, balance: 0, entries: [],
  };
  summaries.set("cash", cash);
  for (const a of (accountsQ.data ?? []) as Array<Record<string, unknown>>) {
    summaries.set(String(a.id), {
      accountId: String(a.id), displayName: String(a.display_name),
      currency: String(a.currency), openingBalance: Number(a.opening_balance ?? 0),
      totalIn: 0, totalOut: 0, balance: Number(a.opening_balance ?? 0), entries: [],
    });
  }
  const post = (accountId: unknown, native: unknown, booksAmount: unknown,
    date: unknown, kind: string, direction: "in" | "out") => {
    const key = typeof accountId === "string" && accountId ? accountId : "cash";
    const summary = summaries.get(key);
    if (!summary) return;
    const amount = key === "cash" ? Number(booksAmount ?? 0) : Number(native ?? booksAmount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (direction === "in") { summary.totalIn += amount; summary.balance += amount; }
    else { summary.totalOut += amount; summary.balance -= amount; }
    if (summary.entries.length < 50) {
      summary.entries.push({ date: String(date ?? ""), kind, amount, direction });
    }
  };
  for (const r of (customerQ.data ?? []) as Array<Record<string, unknown>>)
    post(r.payment_account_id, r.account_amount, r.amount, r.payment_date, "customer_payment", "in");
  for (const r of (supplierQ.data ?? []) as Array<Record<string, unknown>>)
    post(r.payment_account_id, r.account_amount, r.amount, r.payment_date, "supplier_payment", "out");
  for (const r of (expensesQ.data ?? []) as Array<Record<string, unknown>>)
    post(r.payment_account_id, r.account_amount, r.amount, r.expense_date, "expense", "out");
  if (!purchasesSetupNeeded) {
    for (const r of (purchasesQ.data ?? []) as Array<Record<string, unknown>>) {
      // Paid at entry only: credit purchases are payables, settled later
      // through supplier payments (counted above). Null payment_type is
      // the purchase service's cash default.
      const paymentType = typeof r.payment_type === "string" ? r.payment_type.toLowerCase() : "cash";
      if (paymentType === "credit") continue;
      if (r.status === "cancelled" || r.status === "void") continue;
      post(r.payment_account_id, r.account_amount, r.total_amount, r.purchase_date, "purchase", "out");
    }
  }
  for (const r of (transfersQ.data ?? []) as Array<Record<string, unknown>>) {
    post(r.from_account_id, r.amount, r.amount, r.transfer_date, "transfer_out", "out");
    post(r.to_account_id, r.amount, r.amount, r.transfer_date, "transfer_in", "in");
  }
  for (const s of summaries.values())
    s.entries.sort((a, b) => b.date.localeCompare(a.date));

  return NextResponse.json({ booksCurrency: books, accounts: [...summaries.values()], ...(purchasesSetupNeeded ? { purchasesSetupNeeded: true } : {}) });
}

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET");
}
export function GET(request: NextRequest) {
  return withDesktopCors(request, () => handleGet(request));
}
