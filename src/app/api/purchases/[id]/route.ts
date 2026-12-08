import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/identity/authorization";
import { resolveActor } from "@/lib/identity/api-context";
import type { ActorContext } from "@/lib/identity/types";
import { AuditRepository } from "@/lib/audit/audit-repository";
import { createSupabaseService } from "@/lib/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";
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
// ever accepted here. Msg-68 fixes: the client sends the status only —
// expense_reviewed_at is set by the server (now()); unknown body keys
// are rejected with 400; a repeat of the current status returns 200
// with no second audit entry; expenses_added requires a linked expense
// in the same org (expenses.purchase_transaction_id), else 409.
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
export function canUpdateExpenseReview(actor: ActorContext): boolean {
  if (actor.role === "owner" || actor.role === "admin") return true;
  const permissions = actor.permissions ?? [];
  return permissions.includes("expenses_manage") || permissions.includes("purchases_create");
}

function expenseReviewDescription(status: ExpenseReviewStatus, invoiceNumber: string): string {
  if (status === "expenses_added") return `Marked purchase ${invoiceNumber} as expenses added`;
  if (status === "no_additional_expense") return `Marked purchase ${invoiceNumber} as no additional expense`;
  return `Marked purchase ${invoiceNumber} for review later`;
}

/**
 * The only key the client may send on PATCH. expense_reviewed_at is set
 * by the server (now()) — a client-supplied timestamp could be backdated
 * or forged — so it is not an accepted key at all, and any other key
 * (total_amount, supplier_id, ...) fails loudly with 400 instead of
 * being silently ignored.
 */
export type ExpenseReviewPatchValidation =
  | { ok: true; status: ExpenseReviewStatus }
  | { ok: false; status: number; error: string };

export function validateExpenseReviewPatchBody(body: unknown): ExpenseReviewPatchValidation {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, status: 400, error: "Request body must be a JSON object" };
  }
  const record = body as Record<string, unknown>;
  const unknownKeys = Object.keys(record).filter((key) => key !== "expense_review_status");
  if (unknownKeys.length > 0) {
    return { ok: false, status: 400, error: `Unknown field(s): ${unknownKeys.join(", ")}` };
  }
  const status = record.expense_review_status;
  if (typeof status !== "string" || !(EXPENSE_REVIEW_STATUSES as readonly string[]).includes(status)) {
    return {
      ok: false,
      status: 400,
      error: "expense_review_status is required and must be one of: expenses_added, no_additional_expense, review_later",
    };
  }
  return { ok: true, status: status as ExpenseReviewStatus };
}

export interface ExpenseReviewPatchResult {
  status: number;
  payload: Record<string, unknown>;
}

type ExpenseReviewRow = {
  id: string;
  invoice_number?: string | null;
  expense_review_status?: string | null;
  expense_reviewed_at?: string | null;
};

/**
 * Core of PATCH /api/purchases/[id], extracted so the automated test can
 * exercise it against a fake service client. The route handler only
 * resolves the actor and applies CORS around this.
 *
 * Order: validate body → read the row (404 for a wrong id or another
 * org's purchase) → idempotent repeat (200, no update, no audit) →
 * expenses_added link check (409) → update with server-set reviewed_at
 * → one audit entry carrying old status, new status and actor.
 */
export async function applyPurchaseExpenseReview(
  service: SupabaseClient,
  actor: ActorContext,
  id: string,
  body: unknown,
): Promise<ExpenseReviewPatchResult> {
  const validated = validateExpenseReviewPatchBody(body);
  if (!validated.ok) {
    return { status: validated.status, payload: { error: validated.error } };
  }
  const requested = validated.status;

  const { data: existing, error: readError } = await service
    .from("purchase_transactions")
    .select("id, invoice_number, expense_review_status, expense_reviewed_at")
    .eq("id", id)
    .eq("organization_id", actor.organizationId)
    .maybeSingle();
  if (readError) {
    return { status: 400, payload: { error: readError.message } };
  }
  if (!existing) {
    // Wrong id, or a purchase from another org: answer 404 either way
    // so the route never leaks whether the row exists.
    return { status: 404, payload: { error: "Purchase not found" } };
  }
  const row = existing as ExpenseReviewRow;
  const oldStatus = row.expense_review_status ?? null;
  const oldReviewedAt = row.expense_reviewed_at ?? null;

  // Idempotent repeat: the row already has the requested status — 200
  // with no update and no second audit entry.
  if (oldStatus === requested) {
    return {
      status: 200,
      payload: {
        success: true,
        id: row.id,
        expense_review_status: oldStatus,
        expense_reviewed_at: oldReviewedAt,
        unchanged: true,
      },
    };
  }

  // expenses_added is the unsafe direction: a purchase marked reviewed
  // with no expense is a false "reviewed". Require at least one expense
  // in the same org linked to this purchase (expenses.purchase_transaction_id).
  // There is no soft-delete on expenses in code or schema — every row
  // counts — and the app has no expense-delete path, so presence is the
  // check. The other two statuses need no check.
  // Point-in-time: this check only proves an expense exists right now.
  // If an expense-delete path is ever added, revisit it — a purchase
  // could otherwise keep expenses_added with no expense behind it.
  if (requested === "expenses_added") {
    const { data: linked, error: linkError } = await service
      .from("expenses")
      .select("id")
      .eq("purchase_transaction_id", id)
      .eq("organization_id", actor.organizationId)
      .limit(1);
    if (linkError) {
      return { status: 400, payload: { error: linkError.message } };
    }
    if (!linked || linked.length === 0) {
      return { status: 409, payload: { error: "No expense is linked to this purchase" } };
    }
  }

  // expense_reviewed_at is set by the SERVER (now()), never from the
  // client. review_later means "not reviewed yet", so it stores null.
  const reviewedAt = requested === "review_later" ? null : new Date().toISOString();
  const { data, error } = await service
    .from("purchase_transactions")
    .update({ expense_review_status: requested, expense_reviewed_at: reviewedAt })
    .eq("id", id)
    .eq("organization_id", actor.organizationId)
    .select("id, invoice_number, expense_review_status, expense_reviewed_at")
    .maybeSingle();
  if (error) {
    return { status: 400, payload: { error: error.message } };
  }
  if (!data) {
    return { status: 404, payload: { error: "Purchase not found" } };
  }
  const updated = data as ExpenseReviewRow;

  // Audit entry (server-side, so a direct caller cannot skip it). The
  // client no longer writes its own audit log for the review buttons —
  // the route is the single writer now. The entry carries old status,
  // new status and actor. A failed audit insert must not fail the flip
  // itself (the update already committed); it is logged server-side.
  try {
    await new AuditRepository(service).create({
      organization_id: actor.organizationId,
      actor_profile_id: actor.profileId,
      actor_email: actor.email,
      action: "reviewed",
      entity_type: "purchase_invoice",
      entity_id: id,
      entity_label: updated.invoice_number ?? id,
      description: expenseReviewDescription(requested, updated.invoice_number ?? id),
      old_values: { expense_review_status: oldStatus, expense_reviewed_at: oldReviewedAt },
      new_values: { expense_review_status: requested, expense_reviewed_at: reviewedAt },
    });
  } catch (auditError) {
    console.error("PATCH /api/purchases/[id] audit log insert error:", auditError);
  }

  return {
    status: 200,
    payload: {
      success: true,
      id: updated.id,
      expense_review_status: updated.expense_review_status ?? null,
      expense_reviewed_at: updated.expense_reviewed_at ?? null,
    },
  };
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
  const body: unknown = await request.json().catch(() => ({}));
  const result = await applyPurchaseExpenseReview(createSupabaseService(), actor, id, body);
  return applyCors(
    NextResponse.json(result.payload, { status: result.status }),
    corsHeadersFor(request),
  );
}
