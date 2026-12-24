import { requireWizardAction } from "@/lib/identity/action-cutover";
import { observePermission } from "@/lib/identity/permission-shadow";
import { NextRequest, NextResponse } from "next/server";
import { requireOwner } from "@/lib/identity/authorization";
import { createSupabaseService } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/identity/audit";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { resolveBooksCurrency } from "@/lib/books/currency";
import { formatBooksMoney } from "@/lib/tradeos/formatters";
import { selectWithColumnFallback } from "@/lib/supabase/select-with-column-fallback";
import { attachSelectionToCustomerPayment } from "@/features/business-settings/posting-server";
import type { PostingSelection } from "@/features/business-settings/payment-posting";

export const runtime = "nodejs";

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "PATCH");
}

export function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withDesktopCors(request, () => handlePatch(request, context));
}

async function handlePatch(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permission = await requireWizardAction(request, "approvals.collections_review", async () => await requireOwner(request));
  observePermission({ route: "/api/collections/[id]", method: "PATCH", action: "approvals.collections_review" }, permission);
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  let body: { action?: string; notes?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  if (body.action !== "approve" && body.action !== "reject") {
    return NextResponse.json({ ok: false, error: "action must be approve or reject" }, { status: 400 });
  }

  const supabase = createSupabaseService();
  if (!permission.actor.isOwner) {
    const own = await supabase.from("collections").select("id")
      .eq("organization_id", permission.actor.organizationId).eq("id", id).eq("employee_id", permission.employeeId).maybeSingle();
    if (own.error) throw own.error;
    if (own.data) return NextResponse.json({ ok: false, error: "You cannot review your own collection." }, { status: 403 });
  }
  const now = new Date().toISOString();
  const { data, error } = await supabase.rpc("process_collection_decision", {
    p_organization_id: permission.actor.organizationId,
    p_collection_id: id,
    p_actor_profile_id: permission.actor.profileId,
    p_action: body.action,
    p_notes: body.notes ?? null,
    p_processed_at: now,
  });

  if (error) {
    const message = error.message || "Collection decision failed";
    const status =
      error.code === "P0002" && /collection not found/i.test(message)
        ? 404
        : error.code === "P0001" && /already/i.test(message)
          ? 409
          : error.code === "22023" || error.code === "42501"
            ? 400
            : 500;
    if (status === 500) {
      console.error("Atomic collection decision failed", {
        collectionId: id,
        organizationId: permission.actor.organizationId,
        code: error.code,
        message,
      });
    }
    return NextResponse.json(
      { ok: false, error: status === 500 ? "Failed to process collection." : message.replace(/^process_collection_decision:\s*/i, "") },
      { status }
    );
  }

  const result = (Array.isArray(data) ? data[0] : data) as {
    collection?: Record<string, unknown>;
    employee_profile_id?: string | null;
    payment_id?: string | null;
  } | null;
  const updated = result?.collection;
  if (!updated) {
    return NextResponse.json({ ok: false, error: "Collection decision returned no result." }, { status: 500 });
  }

  // Slice 06E: copy the collection's account selection onto the
  // customer_payments settlement row approval created, so the
  // per-account ledger counts it once, in the right account.
  // Best-effort with an honest warning — approval already committed.
  let accountWarning: string | null = null;
  if (body.action === "approve" && result?.payment_id && updated.payment_account_id) {
    const selection: PostingSelection = {
      paymentAccountId: String(updated.payment_account_id),
      accountCurrency: (updated.account_currency as PostingSelection["accountCurrency"]) ?? null,
      accountAmount: updated.account_amount != null ? String(updated.account_amount) : null,
      exchangeRate: updated.exchange_rate != null ? String(updated.exchange_rate) : null,
    };
    accountWarning = await attachSelectionToCustomerPayment(
      supabase, permission.actor.organizationId, result.payment_id, selection);
  }

  // Notifications and audit logs are follow-up records; the financial state is
  // already committed atomically and must never be compensated in application code.
  if (result?.employee_profile_id) {
    const { data: organization } = await selectWithColumnFallback<{ books_currency?: unknown; regional_preferences?: unknown }>({
      columns: ["id", "books_currency", "regional_preferences"], floor: ["id"],
      run: columns => supabase.from("organizations").select(columns.join(",")).eq("id", permission.actor!.organizationId).maybeSingle(),
    });
    const currency = resolveBooksCurrency(organization?.books_currency, organization?.regional_preferences);
    const decision = body.action === "approve" ? "approved" : "rejected";
    const amount = organization && updated.amount != null ? formatBooksMoney(updated.amount, currency) : null;
    await supabase.from("notifications").insert({
      organization_id: permission.actor.organizationId,
      recipient_profile_id: result.employee_profile_id,
      category: "collection",
      title: body.action === "approve" ? "Collection approved" : "Collection rejected",
      body: amount ? `Your collection of ${amount} was ${decision}.` : `Your collection was ${decision}.`,
      entity_type: "collection",
      entity_id: id,
      channel: "in_app",
      is_read: false,
    });
  }

  await logAuditEvent({
    organizationId: permission.actor.organizationId,
    actorProfileId: permission.actor.profileId,
    actorEmail: permission.actor.email,
    action: body.action === "approve" ? "collection_approved" : "collection_rejected",
    entityType: "collection",
    entityId: id,
    description: `Collection ${String(updated.amount ?? "")} ${body.action}`,
    success: true,
  });

  return NextResponse.json({ ok: true, collection: updated, ...(accountWarning ? { accountWarning } : {}) });
}
