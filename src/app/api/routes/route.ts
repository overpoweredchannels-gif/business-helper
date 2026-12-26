import { employeeActionCutoverEnabled, requireWizardAction, wizardReadScope, wizardActorAllows } from "@/lib/identity/action-cutover";
import { isCreateApprovalReceipt, submitEmployeeCreate } from "@/lib/identity/create-approvals";
import { observePermission } from "@/lib/identity/permission-shadow";
import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { requireOwner } from "@/lib/identity/authorization";
import { resolveActor } from "@/lib/identity/api-context";
import { SalesRouteRepository } from "@/lib/identity/repositories/sales-route-repository";
import { SalesRoute } from "@/lib/tradeos/types";
import { loadSalesmanAssignmentScope } from "@/lib/sales/salesman-workspace-service";

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET, POST");
}

export function GET(request: NextRequest) {
  return withDesktopCors(request, () => handleGet(request));
}

async function handleGet(request: NextRequest) {
  const context = await resolveActor(request);
  if (!context.actor) {
    return NextResponse.json({ error: context.error ?? "Unauthorized" }, { status: context.status ?? 401 });
  }

  const legacyTeam = context.actor.isOwner
    || context.actor.permissions?.includes("sales_manage")
    || context.actor.permissions?.includes("administration");
  const range = await wizardReadScope(request, context.actor, "routes.view_own", "routes.view_all", legacyTeam ? "all" : "own");
  if (!range) return NextResponse.json({ error: "Route viewing access required." }, { status: 403 });
  const canViewAllRoutes = range === "all";
  observePermission(
    { route: "/api/routes", method: "GET", action: canViewAllRoutes ? "routes.view_all" : "routes.view_own" },
    { actor: context.actor, allowed: true },
  );
  try {
    if (request.nextUrl.searchParams.get("scope") === "mine") {
      const scope = await loadSalesmanAssignmentScope({ organizationId: context.actor.organizationId, profileId: context.actor.profileId });
      return NextResponse.json({ routes: scope?.route ? [scope.route] : [], territory: scope?.territory ?? null, routeTerritory: scope?.routeTerritory ?? null }, { headers: { "Cache-Control": "private, no-store" } });
    }
    const repository = new SalesRouteRepository();
    let routes = await repository.findByOrganization(context.actor.organizationId);
    if (!canViewAllRoutes) {
      const scope = await loadSalesmanAssignmentScope({
        organizationId: context.actor.organizationId,
        profileId: context.actor.profileId,
      });
      const assignedRouteId = scope?.route?.id ? String(scope.route.id) : null;
      routes = assignedRouteId ? routes.filter((route) => String(route.id) === assignedRouteId) : [];
    }
    return NextResponse.json({ routes });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load routes";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export function POST(request: NextRequest) {
  return withDesktopCors(request, () => handlePost(request));
}

async function handlePost(request: NextRequest) {
  const permission = await requireWizardAction(request, "routes.create", async () => await requireOwner(request));
  observePermission({ route: "/api/routes", method: "POST", action: "routes.create" }, permission);
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  if (body.assigned_salesman_id && !await wizardActorAllows(request, permission.actor, "customers.assign", permission.actor.isOwner)) {
    return NextResponse.json({ error: "Assignment access required." }, { status: 403 });
  }
  const name = (body.name as string) ?? "";
  if (!name.trim()) {
    return NextResponse.json({ error: "Route name is required." }, { status: 400 });
  }

  try {
    const repository = new SalesRouteRepository();
    const input = {
      organization_id: permission.actor.organizationId,
      name: name.trim(),
      territory_id: (body.territory_id as string) ?? null,
      description: (body.description as string) ?? null,
      route_frequency: (body.route_frequency as SalesRoute["route_frequency"]) ?? "daily",
      is_active: body.is_active !== false,
      assigned_salesman_id: (body.assigned_salesman_id as string) ?? null,
    };
    if (employeeActionCutoverEnabled() && !permission.actor.isOwner) {
      const result = await submitEmployeeCreate(permission.actor, "routes.create", input);
      if (isCreateApprovalReceipt(result)) return NextResponse.json(result, { status: 202 });
      return NextResponse.json({ route: { ...input, id: result.id } });
    }
    const route = await repository.create(input);
    return NextResponse.json({ route });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create route";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
