import { observePermission } from "@/lib/identity/permission-shadow";
import { NextRequest, NextResponse } from "next/server";
import { requireOwner } from "@/lib/identity/authorization";
import { employeeActionCutoverEnabled, requireWizardAction } from "@/lib/identity/action-cutover";
import { createSupabaseUserClient } from "@/lib/supabase/server";
import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";
import { getDraftSaleService } from "@/lib/sales/services/draft-sale-service";
import { conversionPauseRejection } from "@/lib/books/conversion-pause-route";

export const runtime = "nodejs";

type DraftContext = { params: Promise<{ id: string }> };

async function getDraftId(context: DraftContext): Promise<string> {
  const params = await context.params;
  return params.id;
}

export async function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "POST");
}

async function runPost(request: NextRequest, context: DraftContext): Promise<NextResponse> {
  // Approvals are owner-only (Employee Settings slice 2, 30 Nov 2026): the
  // supervisor role's built-in draft_approval is not a grant, and whether a
  // granted employee may approve is still an open question for UMAIR — so
  // only the owner approves or rejects here until he answers it.
  const permission = await requireWizardAction(request, "approvals.sales_review", async () => await requireOwner(request));
  observePermission({ route: "/api/sales/drafts/[id]", method: "POST", action: "approvals.sales_review" }, permission);
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const draftId = await getDraftId(context);
  let body: { action?: string; reason?: string; cashReceived?: number };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const { action, reason, cashReceived } = body;
  const service = getDraftSaleService();

  if (action === "approve") {
    // Owner-confirmed cash tender from the Review modal (optional): when
    // present it overrides the staff-entered tender on the draft. The
    // service validates it covers the invoice total.
    if (cashReceived !== undefined && cashReceived !== null && (!Number.isFinite(cashReceived) || cashReceived < 0)) {
      return NextResponse.json({ ok: false, error: "Invalid cash received amount." }, { status: 400 });
    }
    // Books-currency conversion pause: approving mid-conversion would
    // post an old-currency invoice into converting books.
    const pauseRejection = await conversionPauseRejection(permission.actor.organizationId);
    if (pauseRejection) {
      return NextResponse.json(pauseRejection.body, { status: pauseRejection.status });
    }
    {
      const token = (request.headers.get("authorization") ?? "").slice(7).trim();
      const { data, error } = await createSupabaseUserClient(token).rpc("approve_employee_sale_request", {
        p_draft: draftId, p_cash_received: cashReceived ?? null,
      });
      if (error && (employeeActionCutoverEnabled() || error.code !== "PGRST202")) return NextResponse.json({ ok: false, error: error.code?.startsWith("22")
        ? error.message : "Could not approve the employee draft." },
      { status: error.code === "42501" ? 403 : error.code?.startsWith("22") ? 400 : 503 });
      if (data?.transaction) return NextResponse.json({ ok: true, invoice: data.transaction,
        invoiceNumber: data.transaction.invoice_number, replayed: data.replayed });
      if (data != null) return NextResponse.json({ ok: false, error: "Could not confirm draft approval." }, { status: 503 });
    }
    // The cash/card tender is recorded with direct inserts (phase 13/16
    // pattern) — no user client is needed for approval.
    let result: Awaited<ReturnType<typeof service.approveDraft>>;
    try {
      result = await service.approveDraft(permission.actor, draftId, { cashReceived });
    } catch (err) {
      return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Failed to approve the draft" }, { status: 500 });
    }
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
    }
    return NextResponse.json({
      ok: true,
      invoice: result.invoice,
      invoiceNumber: result.invoiceNumber,
      message: `Draft approved → invoice ${result.invoiceNumber}`,
    });
  }

  if (action === "reject") {
    if (!reason || !reason.trim()) {
      return NextResponse.json({ ok: false, error: "Rejection reason is required" }, { status: 400 });
    }
    let result: Awaited<ReturnType<typeof service.rejectDraft>>;
    try {
      result = await service.rejectDraft(permission.actor, draftId, reason);
    } catch (err) {
      return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Failed to reject the draft" }, { status: 500 });
    }
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
    }
    return NextResponse.json({ ok: true, draft: result.draft, message: "Draft rejected" });
  }

  return NextResponse.json({ ok: false, error: "Unknown action. Use 'approve' or 'reject'." }, { status: 400 });
}

export async function POST(request: NextRequest, context: DraftContext) {
  const cors = corsHeadersFor(request);
  try {
    return applyCors(await runPost(request, context), cors);
  } catch (err) {
    return applyCors(
      NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : "Draft review failed" },
        { status: 500 },
      ),
      cors,
    );
  }
}
