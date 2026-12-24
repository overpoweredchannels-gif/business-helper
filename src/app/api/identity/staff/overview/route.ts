import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { resolveActor } from "@/lib/identity/api-context";
import { wizardActorAllows } from "@/lib/identity/action-cutover";
import { buildSalesmanWorkspace, loadSalesmanAssignmentScope } from "@/lib/sales/salesman-workspace-service";

export const runtime = "nodejs";

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET");
}

export function GET(request: NextRequest) {
  return withDesktopCors(request, () => handleGet(request));
}

async function handleGet(request: NextRequest) {
  const context = await resolveActor(request);
  if (!context.actor?.organizationId || !context.actor.profileId) {
    return NextResponse.json({ ok: false, error: context.error ?? "Unauthorized" }, { status: context.status ?? 401 });
  }

  try {
    if (request.nextUrl.searchParams.get("view") === "customers") {
      const scope = await loadSalesmanAssignmentScope({ organizationId: context.actor.organizationId, profileId: context.actor.profileId });
      const customers = (scope?.customers ?? []).map(({ id, customer_name, shop_name }) => ({ id, customer_name, shop_name }));
      return NextResponse.json({ ok: true, customers }, { headers: { "Cache-Control": "private, no-store" } });
    }
    const workspace = await buildSalesmanWorkspace({
      organizationId: context.actor.organizationId,
      profileId: context.actor.profileId,
    });
    if (!workspace) {
      return NextResponse.json({ ok: false, error: "No employee profile found for this account." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, workspace: { ...workspace, salesAccess: context.actor.salesAccess,
      canViewVisits: await wizardActorAllows(request, context.actor, "visits.record_own", context.actor.isOwner || context.actor.permissions?.includes("field_sales") === true),
    } }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Could not load salesman workspace." },
      { status: 500 },
    );
  }
}
