import { NextRequest, NextResponse } from "next/server";
import { resolveActor } from "@/lib/identity/api-context";
import { createSupabaseService } from "@/lib/supabase/server";
import { hasSalesTool } from "@/lib/sales/access";
import {
  attachSelectionToCustomerPayment,
  extractPostingSelection,
  postingColumns,
  resolvePostingSelection,
} from "@/features/business-settings/posting-server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";

export const runtime = "nodejs";

/** Slice 06E — attach the chosen payment account to a confirmed cash/card
 * sale. The atomic sale RPC ignores unknown input keys (notes precedent),
 * so the selection travels in the sale input/queue and is attached here
 * after confirmation: onto sales_transactions (the choice at entry) and
 * onto the tender customer_payments row the RPC created (the settlement
 * record the per-account ledger counts — attaching to both would double
 * count if the ledger read both, so it reads the settlement row).
 * Idempotent for the same account; a different account already attached
 * is a 409, never a silent move. Failure here never undoes the sale —
 * the client surfaces the warning honestly. */

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "POST");
}

export function POST(request: NextRequest) {
  return withDesktopCors(request, () => handlePost(request));
}

async function handlePost(request: NextRequest) {
  const context = await resolveActor(request);
  if (!context.actor?.organizationId) {
    return NextResponse.json({ ok: false, error: context.error ?? "Unauthorized" }, { status: context.status ?? 401 });
  }
  const actor = context.actor;
  const salesAccess = { ...actor.salesAccess, role: actor.role };
  if (!actor.isOwner && !hasSalesTool(salesAccess, "invoice") && !hasSalesTool(salesAccess, "orders")) {
    return NextResponse.json({ ok: false, error: "Sales invoice or order permission is required." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const transactionId = typeof body?.transactionId === "string" ? body.transactionId : "";
  if (!transactionId) {
    return NextResponse.json({ ok: false, error: "transactionId is required" }, { status: 400 });
  }
  const raw = extractPostingSelection(body);
  if (!raw) {
    return NextResponse.json({ ok: true, attached: false }); // Cash: nothing to attach
  }

  const supabase = createSupabaseService();
  const resolved = await resolvePostingSelection(supabase, actor.organizationId, raw);
  if ("error" in resolved) {
    return NextResponse.json(
      { ok: false, error: resolved.error, ...(resolved.setupNeeded ? { setupNeeded: true } : {}) },
      { status: resolved.status },
    );
  }
  if (!resolved.selection) return NextResponse.json({ ok: true, attached: false });
  const selection = resolved.selection;

  const { data: sale, error: saleError } = await supabase
    .from("sales_transactions")
    .select("id,payment_type,status,total_amount,created_by_profile_id,payment_account_id")
    .eq("id", transactionId)
    .eq("organization_id", actor.organizationId)
    .maybeSingle();
  if (saleError) {
    const missing = saleError.code === "42703" || saleError.code === "PGRST205";
    return NextResponse.json(
      { ok: false, error: missing ? "setupNeeded" : "Could not load the sale.", ...(missing ? { setupNeeded: true } : {}) },
      { status: missing ? 503 : 500 },
    );
  }
  if (!sale) return NextResponse.json({ ok: false, error: "Sale not found." }, { status: 404 });
  const saleRow = sale as {
    payment_type: string | null; status: string | null; total_amount: number | string | null;
    created_by_profile_id: string | null; payment_account_id: string | null;
  };
  if (saleRow.payment_type === "credit") {
    return NextResponse.json({ ok: false, error: "Credit sales have no payment account until payment is received." }, { status: 400 });
  }
  if (saleRow.status === "cancelled" || saleRow.status === "void") {
    return NextResponse.json({ ok: false, error: "This sale is cancelled." }, { status: 409 });
  }
  const canManageAllSales = actor.isOwner
    || actor.permissions?.includes("sales_manage")
    || actor.permissions?.includes("administration");
  if (!canManageAllSales && saleRow.created_by_profile_id !== actor.profileId) {
    return NextResponse.json({ ok: false, error: "You can only attach an account to your own sales." }, { status: 403 });
  }
  if (saleRow.payment_account_id && saleRow.payment_account_id !== selection.paymentAccountId) {
    return NextResponse.json({ ok: false, error: "This sale already has a different payment account." }, { status: 409 });
  }

  if (!saleRow.payment_account_id) {
    const { error: updateError } = await supabase
      .from("sales_transactions")
      .update(postingColumns(selection))
      .eq("id", transactionId)
      .eq("organization_id", actor.organizationId)
      .is("payment_account_id", null);
    if (updateError) {
      const missing = updateError.code === "42703" || updateError.code === "PGRST205";
      return NextResponse.json(
        { ok: false, error: missing ? "setupNeeded" : "Could not attach the account to the sale.", ...(missing ? { setupNeeded: true } : {}) },
        { status: missing ? 503 : 500 },
      );
    }
  }

  // Tender settlement row: the allocation the sale RPC created for a
  // cash/card sale (amount = invoice total, method cash/card).
  let warning: string | null = null;
  const { data: allocations } = await supabase
    .from("customer_payment_allocations")
    .select("customer_payment_id,amount")
    .eq("sales_transaction_id", transactionId)
    .eq("organization_id", actor.organizationId);
  const total = Number(saleRow.total_amount ?? 0);
  const tenderIds = ((allocations ?? []) as Array<{ customer_payment_id: string; amount: number | string }>)
    .filter((a) => Math.abs(Number(a.amount) - total) < 0.005)
    .map((a) => a.customer_payment_id);
  if (tenderIds.length === 0 && total > 0) {
    warning = "Sale saved with the account noted, but its payment record was not found to attach it to.";
  }
  for (const paymentId of tenderIds) {
    const { data: payment } = await supabase
      .from("customer_payments")
      .select("id,payment_method,payment_account_id")
      .eq("id", paymentId)
      .eq("organization_id", actor.organizationId)
      .maybeSingle();
    const paymentRow = payment as { payment_method: string | null; payment_account_id: string | null } | null;
    if (!paymentRow || (paymentRow.payment_method !== "cash" && paymentRow.payment_method !== "card")) continue;
    if (paymentRow.payment_account_id === selection.paymentAccountId) continue;
    if (paymentRow.payment_account_id) {
      warning = "The sale payment already has a different payment account.";
      continue;
    }
    warning = (await attachSelectionToCustomerPayment(supabase, actor.organizationId, paymentId, selection)) ?? warning;
  }

  return NextResponse.json({ ok: true, attached: true, ...(warning ? { warning } : {}) });
}
