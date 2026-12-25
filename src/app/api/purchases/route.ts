import { employeeActionCutoverEnabled, requireWizardAction } from "@/lib/identity/action-cutover";
import { isCreateApprovalReceipt, submitEmployeeCreate } from "@/lib/identity/create-approvals";
import { observePermission } from "@/lib/identity/permission-shadow";
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/identity/authorization";
import { PurchaseService } from "@/lib/purchases/services/purchase-service";
import { createSupabaseService } from "@/lib/supabase/server";
import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";

export const runtime = "nodejs";

// Desktop cross-origin preflight (HYBRID Slice 4): the desktop renderer
// calls this CLOUD route on Vercel from a random loopback origin. Same
// loopback-only CORS as provision / staff login — never a wildcard.
// The Bearer is verified by requirePermission -> resolveActor
// (getUser + profile lookup); org/user come from the token, never the body.
export async function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET, POST");
}

export async function GET(request: NextRequest) {
  const auth = await requireWizardAction(request, "purchases.view", async () => await requirePermission(request, "purchases_view"));
  observePermission({ route: "/api/purchases", method: "GET", action: "purchases.view" }, auth);
  if (!auth.allowed || !auth.actor) {
    return applyCors(
      NextResponse.json({ error: auth.reason ?? "Forbidden" }, { status: 403 }),
      corsHeadersFor(request),
    );
  }

  const service = PurchaseService.withSupabase(createSupabaseService());
  const purchases = await service.listPurchases(auth.actor);

  return applyCors(NextResponse.json({ purchases }), corsHeadersFor(request));
}

export async function POST(request: NextRequest) {
  const auth = await requireWizardAction(request, "purchases.create", async () => await requirePermission(request, "purchases_create"));
  observePermission({ route: "/api/purchases", method: "POST", action: "purchases.create" }, auth);
  if (!auth.allowed || !auth.actor) {
    return applyCors(
      NextResponse.json({ error: auth.reason ?? "Forbidden" }, { status: 403 }),
      corsHeadersFor(request),
    );
  }

  const body = await request.json().catch(() => ({}));
  const pilot = employeeActionCutoverEnabled() && !auth.actor.isOwner;
  if (pilot && [body.paymentAccountId, body.accountCurrency, body.accountAmount, body.exchangeRate]
    .some(value => value != null && value !== "")) {
    return applyCors(NextResponse.json({ error: "Account-backed purchases are not available in the employee pilot." }, { status: 409 }), corsHeadersFor(request));
  }
  const service = PurchaseService.withSupabase(createSupabaseService());

  try {
    const result = pilot
      ? await submitEmployeeCreate(auth.actor, "purchases.create", await service.preparePurchase(auth.actor, body),
        typeof body.request_key === "string" ? body.request_key : undefined)
      : await service.createPurchase(auth.actor, body);
    return applyCors(NextResponse.json(result, { status: isCreateApprovalReceipt(result) ? 202 : 201 }), corsHeadersFor(request));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal server error";
    return applyCors(NextResponse.json({ error: message }, { status: 400 }), corsHeadersFor(request));
  }
}
