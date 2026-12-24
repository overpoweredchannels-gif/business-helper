import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { resolveActor } from "@/lib/identity/api-context";
import { getDraftSaleService } from "@/lib/sales/services/draft-sale-service";
import { createSupabaseService } from "@/lib/supabase/server";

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

  if (request.nextUrl.searchParams.get("view") === "activity") {
    const { data, error } = await createSupabaseService().from("sales_orders").select("id,status")
      .eq("organization_id", context.actor.organizationId).eq("created_by_profile_id", context.actor.profileId)
      .eq("status", "pending_approval").order("created_at", { ascending: false }).limit(50);
    if (error) return NextResponse.json({ ok: false, error: "Could not load draft activity." }, { status: 500 });
    return NextResponse.json({ ok: true, drafts: data }, { headers: { "Cache-Control": "private, no-store" } });
  }

  const service = getDraftSaleService();
  const result = await service.getMyDrafts(context.actor);

  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  }

  return NextResponse.json({ ok: true, drafts: result.drafts ?? [], total: result.total ?? 0, salesAccess: context.actor.salesAccess });
}
