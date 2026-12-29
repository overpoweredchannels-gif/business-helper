/** Slice 06E — server-side account-selection resolution shared by the
 * sale attach route, purchase create, collections and sale drafts.
 * The browser only picks; the server re-validates that the account
 * belongs to the actor's organization, is enabled/unarchived, and that
 * all amounts must use the current workspace currency and a unit rate.
 * Cash (no account id) resolves to null and writes all-NULL columns. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parsePostingSelection, type PostingSelection } from "./payment-posting";
import { resolveBooksCurrency } from "@/lib/books/currency";

export type SelectionResolution =
  | { selection: PostingSelection | null }
  | { error: string; status: number; setupNeeded?: boolean };

const missingTable = (e: { code?: string } | null) =>
  e?.code === "42P01" || e?.code === "PGRST205" || e?.code === "42703";

/** Pull only the four selection fields out of a request body. Returns
 * null when the caller sent none of them (legacy/Cash behaviour). */
export function extractPostingSelection(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const keys = ["paymentAccountId", "accountCurrency", "accountAmount", "exchangeRate"] as const;
  if (!keys.some((k) => b[k] != null && b[k] !== "")) return null;
  return {
    paymentAccountId: b.paymentAccountId ?? null,
    accountCurrency: b.accountCurrency ?? null,
    accountAmount: b.accountAmount ?? null,
    exchangeRate: b.exchangeRate ?? null,
  };
}

export async function resolvePostingSelection(
  supabase: SupabaseClient,
  organizationId: string,
  raw: Record<string, unknown> | null,
): Promise<SelectionResolution> {
  if (!raw) return { selection: null };
  const id = typeof raw.paymentAccountId === "string" ? raw.paymentAccountId.trim() : "";
  if (!id) {
    // Native fields without an account are a client bug, not Cash.
    const parsed = parsePostingSelection(raw, null, "PKR");
    return "error" in parsed
      ? { error: parsed.error, status: 400 }
      : { selection: null };
  }
  const [{ data: account, error: accountError }, { data: orgRow }] = await Promise.all([
    supabase.from("payment_accounts")
      .select("id,currency,is_enabled,archived_at")
      .eq("id", id)
      .eq("organization_id", organizationId)
      .maybeSingle(),
    supabase.from("organizations")
      .select("books_currency, regional_preferences")
      .eq("id", organizationId)
      .maybeSingle(),
  ]);
  if (accountError) {
    return missingTable(accountError)
      ? { error: "setupNeeded", status: 503, setupNeeded: true }
      : { error: "Could not verify the payment account.", status: 500 };
  }
  if (!orgRow) return { error: "Could not verify the workspace currency.", status: 503 };
  if (!account) return { error: "Payment account not found in this organization.", status: 400 };
  const row = account as { currency: string; is_enabled: boolean; archived_at: string | null };
  if (row.archived_at || !row.is_enabled) {
    return { error: "Payment account is archived or disabled.", status: 400 };
  }
  const books = resolveBooksCurrency(
    (orgRow as { books_currency?: unknown } | null)?.books_currency,
    (orgRow as { regional_preferences?: unknown } | null)?.regional_preferences,
  );
  const parsed = parsePostingSelection(raw, row.currency, books);
  if ("error" in parsed) return { error: parsed.error, status: 400 };
  return { selection: parsed.value.paymentAccountId ? parsed.value : null };
}

/** Column values for a resolved selection (all NULL = Cash). */
export function postingColumns(selection: PostingSelection | null) {
  return {
    payment_account_id: selection?.paymentAccountId ?? null,
    account_currency: selection?.accountCurrency ?? null,
    account_amount: selection?.accountAmount ?? null,
    exchange_rate: selection?.exchangeRate ?? null,
  };
}

/** Copy a selection onto a customer_payments settlement row (sale tender
 * or approved collection). Best-effort by design: the money record is
 * already committed, so callers surface the returned warning instead of
 * failing the sale/approval. Returns null on success. */
export async function attachSelectionToCustomerPayment(
  supabase: SupabaseClient,
  organizationId: string,
  paymentId: string,
  selection: PostingSelection,
): Promise<string | null> {
  const { error } = await supabase.from("customer_payments")
    .update(postingColumns(selection))
    .eq("id", paymentId)
    .eq("organization_id", organizationId);
  return error ? "The account could not be attached to the payment record." : null;
}
