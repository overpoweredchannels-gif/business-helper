import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/identity/authorization";
import { resolveActor } from "@/lib/identity/api-context";
import type { ActorContext } from "@/lib/identity/types";
import { AuditRepository } from "@/lib/audit/audit-repository";
import { createSupabaseService } from "@/lib/supabase/server";
import { PurchaseService } from "@/lib/purchases/services/purchase-service";
import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";

export const runtime = "nodejs";

// Desktop cross-origin preflight (G3 Slice A): the desktop renderer
// calls this CLOUD route on Vercel from a random loopback origin. Same
// loopback-only CORS as /api/purchases — never a wildcard.
export async function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET, DELETE, PATCH");
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission(request, "purchases_view");
  if (!auth.allowed || !auth.actor) {
    return NextResponse.json({ error: auth.reason ?? "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const service = new PurchaseService();

  try {
    const result = await service.getPurchase(auth.actor, id);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 404 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission(request, "purchases_create");
  if (!auth.allowed || !auth.actor) {
    return NextResponse.json({ error: auth.reason ?? "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const service = new PurchaseService();

  try {
    await service.deletePurchase(auth.actor, id);
    return NextResponse.json({ success: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

// G3 Slice A — expense-review status flip for one purchase transaction.
// Moves the direct browser-client writes at page.tsx ~4274 (AI expense
// draft), ~6384 (expense form save) and ~6490 (review buttons), plus the
// offline sync-engine drain (expense-sync.ts markPurchaseExpenseReviewed),
// behind a guarded service-role route. Status-only: no money fields are
// ever accepted here.
const EXPENSE_REVIEW_STATUSES = ["expenses_added", "no_additional_expense", "review_later"] as const;
type ExpenseReviewStatus = (typeof EXPENSE_REVIEW_STATUSES)[number];

/**
 * The gate is the union of the three call sites' authorized users
 * (Step 0 classification): the AI-assistant section admits owner/admin
 * only, the expense form admits the can_manage_expenses tick
 * (expenses_manage), and the review buttons admit the
 * can_create_purchases tick (purchases_create). Owner passes outright;
 * the admin role no longer exists as a product role, but the client
 * section gate (isOwnerOrAdmin) still treats it as owner-equivalent,
 * so the route mirrors that rather than under-granting a caller the UI
 * admits. Deliberately NOT the ai_assistant permission: viewer and
 * warehouse_staff hold it but cannot reach any of the three sites.
 * Manager / purchase_officer are admitted by their built-in
 * purchases_create (and expenses_manage for manager) — the same
 * semantics as the purchases_create_allowed DB function the interim
 * gate mirrors.
 */
function canUpdateExpenseReview(actor: ActorContext): boolean {
  if (actor.role === "owner" || actor.role === "admin") return true;
  const permissions = actor.permissions ?? [];
  return permissions.includes("expenses_manage") || permissions.includes("purchases_create");
}

function expenseReviewDescription(status: ExpenseReviewStatus, invoiceNumber: string): string {
  if (status === "expenses_added") return `Marked purchase ${invoiceNumber} as expenses added`;
  if (status === "no_additional_expense") return `Marked purchase ${invoiceNumber} as no additional expense`;
  return `Marked purchase ${invoiceNumber} for review later`;
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { actor, error: actorError, status: actorStatus } = await resolveActor(request);
  if (!actor) {
    return applyCors(
      NextResponse.json(
        { error: actorError ?? "Authentication required" },
        { status: actorStatus ?? 401 },
      ),
      corsHeadersFor(request),
    );
  }
  if (!canUpdateExpenseReview(actor)) {
    return applyCors(
      NextResponse.json(
        { error: "Permission required: expenses_manage or purchases_create" },
        { status: 403 },
      ),
      corsHeadersFor(request),
    );
  }

  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  // Field allowlist: exactly {expense_review_status, expense_reviewed_at}.
  // Any other body field is ignored, never written.
  const updates: { expense_review_status?: ExpenseReviewStatus; expense_reviewed_at?: string | null } = {};
  if (typeof body.expense_review_status === "string") {
    if (!(EXPENSE_REVIEW_STATUSES as readonly string[]).includes(body.expense_review_status)) {
      return applyCors(
        NextResponse.json(
          { error: `Invalid expense_review_status: ${body.expense_review_status}` },
          { status: 400 },
        ),
        corsHeadersFor(request),
      );
    }
    updates.expense_review_status = body.expense_review_status as ExpenseReviewStatus;
  }
  if ("expense_reviewed_at" in body) {
    if (body.expense_reviewed_at !== null && typeof body.expense_reviewed_at !== "string") {
      return applyCors(
        NextResponse.json({ error: "Invalid expense_reviewed_at" }, { status: 400 }),
        corsHeadersFor(request),
      );
    }
    updates.expense_reviewed_at = body.expense_reviewed_at as string | null;
  }
  if (Object.keys(updates).length === 0) {
    return applyCors(
      NextResponse.json({ error: "No updatable fields provided" }, { status: 400 }),
      corsHeadersFor(request),
    );
  }

  const service = createSupabaseService();
  const { data, error } = await service
    .from("purchase_transactions")
    .update(updates)
    .eq("id", id)
    .eq("organization_id", actor.organizationId)
    .select("id, invoice_number, expense_review_status, expense_reviewed_at")
    .maybeSingle();

  if (error) {
    return applyCors(
      NextResponse.json({ error: error.message }, { status: 400 }),
      corsHeadersFor(request),
    );
  }
  if (!data) {
    // Wrong id, or a purchase from another org: answer 404 either way
    // so the route never leaks whether the row exists.
    return applyCors(
      NextResponse.json({ error: "Purchase not found" }, { status: 404 }),
      corsHeadersFor(request),
    );
  }

  // Audit entry (server-side, so a direct caller cannot skip it). The
  // client no longer writes its own audit log for the review buttons —
  // the route is the single writer now. A failed audit insert must not
  // fail the flip itself (the update already committed); it is logged
  // server-side instead, mirroring the client helper's non-fatal audit.
  try {
    const row = data as { invoice_number?: string | null; expense_review_status?: string | null; expense_reviewed_at?: string | null };
    const status = (row.expense_review_status ?? updates.expense_review_status ?? "review_later") as ExpenseReviewStatus;
    await new AuditRepository(service).create({
      organization_id: actor.organizationId,
      actor_profile_id: actor.profileId,
      actor_email: actor.email,
      action: "reviewed",
      entity_type: "purchase_invoice",
      entity_id: id,
      entity_label: row.invoice_number ?? id,
      description: expenseReviewDescription(status, row.invoice_number ?? id),
      old_values: null,
      new_values: {
        expense_review_status: row.expense_review_status ?? null,
        expense_reviewed_at: row.expense_reviewed_at ?? null,
      },
    });
  } catch (auditError) {
    console.error("PATCH /api/purchases/[id] audit log insert error:", auditError);
  }

  return applyCors(
    NextResponse.json({
      success: true,
      id: (data as { id: string }).id,
      expense_review_status: (data as { expense_review_status?: string | null }).expense_review_status ?? null,
      expense_reviewed_at: (data as { expense_reviewed_at?: string | null }).expense_reviewed_at ?? null,
    }),
    corsHeadersFor(request),
  );
}
