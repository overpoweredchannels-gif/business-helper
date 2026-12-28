import { requireWizardAction, wizardReadScope } from "@/lib/identity/action-cutover";
import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { requireOwner, requirePermission } from "@/lib/identity/authorization";
import { createSupabaseService } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/identity/audit";
import { loadSalesmanAssignmentScope } from "@/lib/sales/salesman-workspace-service";

export const runtime = "nodejs";

async function getTerritory(id: string, organizationId: string) {
  const supabase = createSupabaseService();
  const { data, error } = await supabase
    .from("territories")
    .select("id, name")
    .eq("id", id)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET, PATCH");
}

export function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withDesktopCors(request, () => handleGet(request, context));
}

async function handleGet(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permission = await requirePermission(request, "location_view");
  if (!permission.actor) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }
  const { id } = await params;
  const range = await wizardReadScope(request, permission.actor, "territories.view_own", "territories.view_all",
    permission.allowed ? permission.actor.isOwner ? "all" : "own" : null);
  if (!range) return NextResponse.json({ ok: false, error: "Territory viewing access required." }, { status: 403 });
  const canViewTeam = range === "all";
  const scope = canViewTeam ? null : await loadSalesmanAssignmentScope({ organizationId: permission.actor.organizationId, profileId: permission.actor.profileId });
  if (!canViewTeam && String(scope?.territory?.id ?? "") !== id) {
    return NextResponse.json({ ok: false, error: "This territory is not assigned to you." }, { status: 403 });
  }
  const territory = await getTerritory(id, permission.actor.organizationId);
  if (!territory) return NextResponse.json({ ok: false, error: "Territory not found." }, { status: 404 });

  const supabase = createSupabaseService();
  let customerQuery = supabase
    .from("customers")
    .select("id, customer_name, shop_name, city, area, phone, assigned_territory_id, assigned_salesman_id, is_active")
    .eq("organization_id", permission.actor.organizationId)
    .eq("assigned_territory_id", id);
  if (!canViewTeam) {
    if (!scope?.eligibleCustomerIds.length) return NextResponse.json({ ok: true, territory, customers: [] });
    customerQuery = customerQuery.in("id", scope.eligibleCustomerIds);
  }
  const { data, error } = await customerQuery.order("customer_name", { ascending: true });
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, territory, customers: data ?? [] });
}

export function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withDesktopCors(request, () => handlePatch(request, context));
}

async function handlePatch(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permission = await requireWizardAction(request, "territories.assign_customers", async () => await requireOwner(request));
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }
  const { id } = await params;
  const territory = await getTerritory(id, permission.actor.organizationId);
  if (!territory) return NextResponse.json({ ok: false, error: "Territory not found." }, { status: 404 });

  const body = await request.json().catch(() => null);
  if (!body || (typeof body.add_customer_id !== "string" && !Array.isArray(body.customer_ids))) {
    return NextResponse.json({ ok: false, error: "Choose customers for this territory." }, { status: 400 });
  }
  if (typeof body.add_customer_id === "string") {
    const supabase = createSupabaseService();
    const { data, error } = await supabase.from("customers")
      .update({ assigned_territory_id: id, updated_at: new Date().toISOString() })
      .eq("organization_id", permission.actor.organizationId)
      .eq("id", body.add_customer_id)
      .or(`assigned_territory_id.is.null,assigned_territory_id.eq.${id}`)
      .select("id").maybeSingle();
    if (error) return NextResponse.json({ ok: false, error: "Could not add the customer." }, { status: 500 });
    if (!data) return NextResponse.json({ ok: false, error: "The customer is unavailable or belongs to another territory." }, { status: 409 });
    await logAuditEvent({
      organizationId: permission.actor.organizationId, actorProfileId: permission.actor.profileId,
      action: "territory_customer_added", entityType: "territory", entityId: id, success: true,
    });
    return NextResponse.json({ ok: true, customer_id: data.id });
  }
  const requestedIds: string[] = Array.isArray(body.customer_ids)
    ? [...new Set<string>(body.customer_ids.filter((value: unknown): value is string => typeof value === "string" && value.length > 0))]
    : [];
  const supabase = createSupabaseService();
  const organizationId = permission.actor.organizationId;
  const { data: currentMembers, error: currentMembersError } = await supabase
    .from("customers")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("assigned_territory_id", id);
  if (currentMembersError) return NextResponse.json({ ok: false, error: currentMembersError.message }, { status: 500 });
  const requestedSet = new Set(requestedIds);
  const removedIds = (currentMembers ?? []).map((customer) => String(customer.id)).filter((customerId) => !requestedSet.has(customerId));

  if (requestedIds.length) {
    const { data: validCustomers, error: validationError } = await supabase
      .from("customers")
      .select("id, assigned_territory_id")
      .eq("organization_id", organizationId)
      .in("id", requestedIds);
    if (validationError) return NextResponse.json({ ok: false, error: validationError.message }, { status: 500 });
    if ((validCustomers ?? []).length !== requestedIds.length) {
      return NextResponse.json({ ok: false, error: "One or more customers do not belong to this organization." }, { status: 400 });
    }
    if ((validCustomers ?? []).some((customer) => customer.assigned_territory_id && customer.assigned_territory_id !== id)) {
      return NextResponse.json({ ok: false, error: "A selected customer already belongs to another territory. Remove that assignment first." }, { status: 409 });
    }
  }

  let clearQuery = supabase
    .from("customers")
    .update({ assigned_territory_id: null, updated_at: new Date().toISOString() })
    .eq("organization_id", organizationId)
    .eq("assigned_territory_id", id);
  if (requestedIds.length) clearQuery = clearQuery.not("id", "in", `(${requestedIds.join(",")})`);
  const { error: clearError } = await clearQuery;
  if (clearError) return NextResponse.json({ ok: false, error: clearError.message }, { status: 500 });

  if (requestedIds.length) {
    const { error: assignError } = await supabase
      .from("customers")
      .update({ assigned_territory_id: id, updated_at: new Date().toISOString() })
      .eq("organization_id", organizationId)
      .in("id", requestedIds);
    if (assignError) return NextResponse.json({ ok: false, error: assignError.message }, { status: 500 });
  }

  const { data: routes, error: routesError } = await supabase
    .from("sales_routes")
    .select("id, territory_id")
    .eq("organization_id", organizationId);
  if (routesError) return NextResponse.json({ ok: false, error: routesError.message }, { status: 500 });
  const currentRouteIds = (routes ?? []).filter((route) => String(route.territory_id) === id).map((route) => String(route.id));
  const otherRouteIds = (routes ?? []).filter((route) => route.territory_id && String(route.territory_id) !== id).map((route) => String(route.id));
  if (removedIds.length && currentRouteIds.length) {
    const { error } = await supabase.from("sales_route_stops").delete().eq("organization_id", organizationId).in("route_id", currentRouteIds).in("customer_id", removedIds);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  if (requestedIds.length && otherRouteIds.length) {
    const { error } = await supabase.from("sales_route_stops").delete().eq("organization_id", organizationId).in("route_id", otherRouteIds).in("customer_id", requestedIds);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  await logAuditEvent({
    organizationId,
    actorProfileId: permission.actor.profileId,
    actorEmail: permission.actor.email,
    action: "territory_customers_synced",
    entityType: "territory",
    entityId: id,
    description: `Assigned ${requestedIds.length} customer(s) to territory ${territory.name}.`,
    success: true,
  });
  return NextResponse.json({ ok: true, customer_ids: requestedIds });
}
