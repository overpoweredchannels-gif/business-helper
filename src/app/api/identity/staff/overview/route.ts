import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { resolveActor } from "@/lib/identity/api-context";
import { employeeActionCutoverEnabled, wizardActorAllows, wizardReadScope } from "@/lib/identity/action-cutover";
import { personalSalesCustomerScope } from "@/lib/sales/authorization";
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
  const actor = context.actor;

  try {
    const canViewCustomers = await wizardActorAllows(request, actor, "customers.view", true);
    if (request.nextUrl.searchParams.get("view") === "customers") {
      const scope = canViewCustomers ? await loadSalesmanAssignmentScope({ organizationId: actor.organizationId, profileId: actor.profileId }) : null;
      const customers = (scope?.customers ?? []).map(({ id, customer_name, shop_name }) => ({ id, customer_name, shop_name }));
      return NextResponse.json({ ok: true, customers }, { headers: { "Cache-Control": "private, no-store" } });
    }
    const [salesCustomerScope, routeAccess, territoryAccess, canViewVisits, canCreateDraft] = await Promise.all([
      personalSalesCustomerScope(request, actor),
      wizardReadScope(request, actor, "routes.view_own", "routes.view_all", "own"),
      wizardReadScope(request, actor, "territories.view_own", "territories.view_all", "own"),
      wizardActorAllows(request, actor, "visits.record_own", actor.isOwner || actor.permissions?.includes("field_sales") === true),
      wizardActorAllows(request, actor, "sales.create", false, { customerRange: "assigned" }),
    ]);
    const workspace = await buildSalesmanWorkspace({ organizationId: actor.organizationId, profileId: actor.profileId, salesCustomerScope });
    if (!workspace) {
      return NextResponse.json({ ok: false, error: "No employee profile found for this account." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, workspace: { ...workspace,
      customers: canViewCustomers ? workspace.customers : [], eligibleCustomerIds: canViewCustomers ? workspace.eligibleCustomerIds : [],
      route: routeAccess ? workspace.route : null, stops: routeAccess ? workspace.stops : [],
      routeTerritory: routeAccess && territoryAccess ? workspace.routeTerritory : null,
      territory: territoryAccess ? workspace.territory : null,
      ...(employeeActionCutoverEnabled() ? { canCreateDraft } : { salesAccess: actor.salesAccess }),
      canViewVisits,
    } }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Could not load salesman workspace." },
      { status: 500 },
    );
  }
}
