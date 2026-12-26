import { employeeActionCutoverEnabled, requireWizardAction } from "@/lib/identity/action-cutover";
import { isCreateApprovalReceipt, submitEmployeeCreate } from "@/lib/identity/create-approvals";
import { observePermission } from "@/lib/identity/permission-shadow";
import { NextRequest, NextResponse } from "next/server";
import { employeePostingInput } from "@/lib/identity/employee-posting-input";
import { requirePermission } from "@/lib/identity/authorization";
import { PurchaseService } from "@/lib/purchases/services/purchase-service";
import { createSupabaseService } from "@/lib/supabase/server";
import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";
import { conversionPauseRejection } from "@/lib/books/conversion-pause-route";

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

  // Books-currency conversion pause: purchases entered mid-conversion
  // would be denominated in the old currency. The database trigger is
  // the backstop; this check answers a clean 409 first.
  const pauseRejection = await conversionPauseRejection(auth.actor.organizationId);
  if (pauseRejection) {
    return applyCors(
      NextResponse.json(pauseRejection.body, { status: pauseRejection.status }),
      corsHeadersFor(request),
    );
  }

  const body = await request.json().catch(() => ({}));
  const pilot = employeeActionCutoverEnabled() && !auth.actor.isOwner;
  const service = PurchaseService.withSupabase(createSupabaseService());

  try {
    const posting = pilot ? employeePostingInput(body, true) : {};
    const result = pilot
      ? await submitEmployeeCreate(auth.actor, "purchases.create", {
        ...await service.preparePurchase(auth.actor, body), ...posting,
      },
        typeof body.request_key === "string" ? body.request_key : undefined)
      : await service.createPurchase(auth.actor, body);
    return applyCors(NextResponse.json(result, { status: isCreateApprovalReceipt(result) ? 202 : 201 }), corsHeadersFor(request));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal server error";
    const status = (err as { status?: number } | null)?.status === 503 ? 503 : 400;
    return applyCors(NextResponse.json({ error: message }, { status }), corsHeadersFor(request));
  }
}
