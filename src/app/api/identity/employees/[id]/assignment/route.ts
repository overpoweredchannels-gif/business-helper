import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { requireOwner } from "@/lib/identity/authorization";
import { createSupabaseService } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/identity/audit";

type Context = { params: Promise<{ id: string }> };
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const validId = (id: unknown): id is string => typeof id === "string" && uuid.test(id);

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "PATCH");
}

export function PATCH(request: NextRequest, context: Context) {
  return withDesktopCors(request, async () => {
    const permission = await requireOwner(request);
    if (!permission.allowed || !permission.actor) {
      return NextResponse.json({ error: "Owner access required." }, { status: 403 });
    }
    const { id } = await context.params;
    const body = await request.json().catch(() => null);
    if (!validId(id) || !body || !["route_only", "route_all", "selected"].includes(body.assignment_scope) ||
        (body.territory_id != null && !validId(body.territory_id)) || (body.route_id != null && !validId(body.route_id)) ||
        (body.customer_ids != null && (!Array.isArray(body.customer_ids) || !body.customer_ids.every(validId)))) {
      return NextResponse.json({ error: "Choose a valid employee assignment." }, { status: 400 });
    }
    const org = permission.actor.organizationId;
    const { data, error } = await createSupabaseService().rpc("save_employee_assignment", {
      p_org: org, p_employee: id, p_territory: body.territory_id ?? null, p_route: body.route_id ?? null,
      p_mode: body.assignment_scope, p_customers: [...new Set<string>(body.customer_ids ?? [])],
    });
    if (error?.code === "PGRST202") return NextResponse.json({ error: "Assignment updates require the employee assignment database upgrade." }, { status: 503 });
    if (error?.code === "P0002") return NextResponse.json({ error: "Employee not found." }, { status: 404 });
    if (error?.code === "22023") return NextResponse.json({ error: error.message }, { status: 400 });
    if (error) throw error;
    await logAuditEvent({ organizationId: org, actorProfileId: permission.actor.profileId, action: "employee_assignment_updated",
      entityType: "employee", entityId: id, description: "Updated employee territory, route and customer selection.", success: true });
    return NextResponse.json({ ok: true, ...data });
  });
}
