import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { resolveActor } from "@/lib/identity/api-context";
import { getDraftSaleService } from "@/lib/sales/services/draft-sale-service";
import { createSupabaseService, createSupabaseUserClient } from "@/lib/supabase/server";
import { employeeActionCutoverEnabled, readWizardGrant } from "@/lib/identity/action-cutover";
import { hasSalesTool } from "@/lib/sales/access";

export const runtime = "nodejs";

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET");
}

export function GET(request: NextRequest) {
  return withDesktopCors(request, () => handleGet(request));
}

async function handleGet(request: NextRequest) {
  const context = await resolveActor(request);
  if (!context.actor) {
    return NextResponse.json({ ok: false, error: context.error ?? "Unauthorized" }, { status: context.status ?? 401 });
  }

  const actor = context.actor;
  const cutover = employeeActionCutoverEnabled();
  const canCreate = cutover ? (await readWizardGrant(request, actor, "sales.create", { customerRange: "assigned" })).allowed
    : hasSalesTool(actor.salesAccess ?? {}, "invoice") || hasSalesTool(actor.salesAccess ?? {}, "orders");
  const db = cutover && !actor.isOwner ? createSupabaseUserClient((request.headers.get("authorization") ?? "").slice(7).trim()) : createSupabaseService();
  if (cutover && !actor.isOwner) {
    const { data, error } = await db.rpc("employee_direct_action_cutover", { p_org: actor.organizationId });
    if (error || data !== true) return NextResponse.json({ ok: false, error: "Sale permissions are unavailable." }, { status: 503 });
  }

  if (request.nextUrl.searchParams.get("view") === "activity") {
    const { data, error } = await db.from("sales_orders").select("id,status")
      .eq("organization_id", context.actor.organizationId).eq("created_by_profile_id", context.actor.profileId)
      .eq("status", "pending_approval").order("created_at", { ascending: false }).limit(50);
    if (error) return NextResponse.json({ ok: false, error: "Could not load draft activity." }, { status: 500 });
    return NextResponse.json({ ok: true, drafts: data }, { headers: { "Cache-Control": "private, no-store" } });
  }

  const service = getDraftSaleService();
  const result = await service.getMyDrafts(context.actor, db, cutover);

  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  }

  return NextResponse.json({ ok: true, drafts: result.drafts ?? [], total: result.total ?? 0, canCreate,
    ...(cutover ? {} : { salesAccess: actor.salesAccess }) });
}
