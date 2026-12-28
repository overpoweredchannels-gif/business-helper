import { employeeActionCutoverEnabled, requireWizardAction, wizardReadScope } from "@/lib/identity/action-cutover";
import { isCreateApprovalReceipt, submitEmployeeCreate } from "@/lib/identity/create-approvals";
import { observePermission } from "@/lib/identity/permission-shadow";
import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { requireOwner, requirePermission } from "@/lib/identity/authorization";
import { TerritoryRepository } from "@/lib/identity/repositories/territory-repository";
import { loadSalesmanAssignmentScope } from "@/lib/sales/salesman-workspace-service";

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET, POST");
}

export function GET(request: NextRequest) {
  return withDesktopCors(request, () => handleGet(request));
}

async function handleGet(request: NextRequest) {
  const permission = await requirePermission(request, "location_view");
  observePermission(
    { route: "/api/territories", method: "GET", action: permission.actor?.isOwner ? "territories.view_all" : "territories.view_own" },
    permission,
  );
  if (!permission.actor) {
    return NextResponse.json({ error: permission.reason ?? "Forbidden" }, { status: 403 });
  }
  const range = await wizardReadScope(request, permission.actor, "territories.view_own", "territories.view_all",
    permission.allowed ? permission.actor.isOwner ? "all" : "own" : null);
  if (!range) return NextResponse.json({ error: "Territory viewing access required." }, { status: 403 });

  try {
    const repository = new TerritoryRepository();
    let territories = await repository.findByOrganization(permission.actor.organizationId);
    const canViewTeam = range === "all";
    if (!canViewTeam) {
      const scope = await loadSalesmanAssignmentScope({ organizationId: permission.actor.organizationId, profileId: permission.actor.profileId });
      const territoryId = String(scope?.territory?.id ?? "");
      territories = territoryId ? territories.filter((territory) => String(territory.id) === territoryId) : [];
    }
    return NextResponse.json({ territories });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load territories";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export function POST(request: NextRequest) {
  return withDesktopCors(request, () => handlePost(request));
}

async function handlePost(request: NextRequest) {
  const permission = await requireWizardAction(request, "territories.create", async () => await requireOwner(request));
  observePermission({ route: "/api/territories", method: "POST", action: "territories.create" }, permission);
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const name = (body.name as string) ?? "";
  if (!name.trim()) {
    return NextResponse.json({ error: "Territory name is required." }, { status: 400 });
  }

  try {
    const repository = new TerritoryRepository();
    const input = {
      organization_id: permission.actor.organizationId,
      name: name.trim(),
      description: (body.description as string) ?? null,
      is_active: body.is_active !== false,
      center_lat: typeof body.center_lat === "number" && Number.isFinite(body.center_lat) ? body.center_lat : null,
      center_lng: typeof body.center_lng === "number" && Number.isFinite(body.center_lng) ? body.center_lng : null,
      radius_km: typeof body.radius_km === "number" && Number.isFinite(body.radius_km) ? body.radius_km : null,
    };
    if (employeeActionCutoverEnabled() && !permission.actor.isOwner) {
      const result = await submitEmployeeCreate(permission.actor, "territories.create", input);
      if (isCreateApprovalReceipt(result)) return NextResponse.json(result, { status: 202 });
      return NextResponse.json({ territory: { ...input, id: result.id } });
    }
    const territory = await repository.create(input);
    return NextResponse.json({ territory });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create territory";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
