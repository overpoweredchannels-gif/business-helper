import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { requireOwner } from "@/lib/identity/authorization";
import { employeeAccessPayload, employeePaymentTicks, employeeSectionGrants } from "@/lib/identity/employee-card";
import { createSupabaseService, createSupabaseUserClient } from "@/lib/supabase/server";
import { employeeActionCutoverEnabled } from "@/lib/identity/action-cutover";
import { allPages } from "@/lib/supabase/all-pages";
import { employeeAttendanceColumns, readEmployeeCalendar } from "@/lib/attendance/employee-calendar";
import { dutyToday, timezoneFromWorkingHours } from "@/lib/attendance/duty-state";
import { ownerOverrideRows, parseOwnerOverride } from "@/lib/attendance/owner-override";
import { logAuditEvent } from "@/lib/identity/audit";
import { loadSalesmanAssignmentScope } from "@/lib/sales/salesman-workspace-service";
import { parseEmployeeGrants } from "@/lib/identity/employee-access-grants";

type Context = { params: Promise<{ id: string }> };
const profileColumns = "id, profile_id, full_name, employee_id, designation, status, is_active, invite_status, phone, cnic, email, department, joining_date, duty_hours, assigned_territory_id, assigned_route_id, emergency_contact";
const leaveColumns = "id,start_date,end_date,leave_type,status";
const salesColumns = "id,invoice_number,sale_date,created_at,total_amount,status,customers(customer_name,shop_name)";
const collectionColumns = "id,amount,status,method,created_at,customers(customer_name,shop_name)";
const userDb = (request: Request) => createSupabaseUserClient((request.headers.get("authorization") ?? "").slice(7).trim());

function json(value: object, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

async function ownerCard(request: NextRequest, context: Context) {
  const access = await requireOwner(request);
  if (!access.allowed || !access.actor) return { error: json({ error: "Owner access required." }, 403) };
  const db = createSupabaseService();
  const org = access.actor.organizationId;
  const { id } = await context.params;
  const result = await db.from("employees").select(profileColumns).eq("organization_id", org).eq("id", id).maybeSingle();
  if (result.error) throw result.error;
  if (!result.data) return { error: json({ error: "Employee not found." }, 404) };
  return { db, org, employee: result.data, actor: access.actor };
}

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET, PATCH");
}

export function GET(request: NextRequest, context: Context) {
  return withDesktopCors(request, async () => {
    const card = await ownerCard(request, context);
    if (card.error) return card.error;
    const { db, org, employee } = card;
    const view = request.nextUrl.searchParams.get("view");
    if (view === "create-approvals") {
      if (!employeeActionCutoverEnabled()) return json({ available: false, requests: [] });
      const { data, error } = await userDb(request).rpc("list_employee_create_requests", { p_employee: employee.id });
      if (error) return json({ error: "Could not load create requests." }, 503);
      return json({ available: true, requests: data });
    }
    if (view === "assignment") {
      const [territories, routes, routeStops, customers, assignment] = await Promise.all([
        allPages((from, to) => db.from("territories").select("id,name,is_active").eq("organization_id", org).order("name").order("id").range(from, to)),
        allPages((from, to) => db.from("sales_routes").select("id,name,territory_id,assigned_salesman_id,is_active").eq("organization_id", org).order("name").order("id").range(from, to)),
        allPages((from, to) => db.from("sales_route_stops").select("route_id,customer_id").eq("organization_id", org).not("customer_id", "is", null).order("id").range(from, to)),
        allPages((from, to) => db.from("customers").select("id,customer_name,shop_name,assigned_territory_id,assigned_salesman_id,is_active,address,area,city,phone,latitude,longitude").eq("organization_id", org).order("customer_name").order("id").range(from, to)),
        loadSalesmanAssignmentScope({ organizationId: org, employeeId: employee.id }),
      ]);
      if (territories.error || routes.error || routeStops.error || customers.error) throw new Error("Assignment options are unavailable.");
      return json({ territories: territories.data, routes: routes.data, routeStops: routeStops.data, customers: customers.data,
        assignment: { territoryId: assignment?.territory?.id ?? null, routeId: assignment?.route?.id ?? null, customerIds: assignment?.eligibleCustomerIds ?? [] },
      });
    }
    if (view === "access") {
      if (!employee.profile_id) return json({ sections: [] });
      const result = await db.from("staff_permissions").select("*").eq("organization_id", org).eq("profile_id", employee.profile_id).maybeSingle();
      if (result.error) throw result.error;
      return json({ sections: employeeSectionGrants(result.data ?? {}), paymentTicks: employeePaymentTicks(result.data ?? {}) });
    }
    if (view === "action-access") {
      const result = await db.rpc("read_employee_action_access", { p_org: org, p_employee: employee.id });
      if (result.error?.code === "PGRST202") return json({ available: false });
      if (result.error) throw result.error;
      return json({ available: true, ...result.data });
    }
    if (view === "duty") {
      const result = await db.from("organizations").select("working_hours").eq("id", org).single();
      if (result.error) throw result.error;
      return json({ override: employee.duty_hours, defaults: result.data.working_hours });
    }
    if (view === "attendance") {
      const calendar = await readEmployeeCalendar(db, org, employee.id, request.nextUrl.searchParams.get("month") ?? "");
      return calendar ? json(calendar) : json({ error: "Choose a valid month." }, 400);
    }

    const sales = () => employee.profile_id
      ? allPages((from, to) => db.from("sales_transactions").select(salesColumns).eq("organization_id", org)
        .eq("created_by_profile_id", employee.profile_id).order("sale_date", { ascending: false }).order("id").range(from, to))
      : Promise.resolve({ data: [], error: null });
    const collections = () => allPages((from, to) => db.from("collections").select(collectionColumns).eq("organization_id", org)
      .eq("employee_id", employee.id).order("created_at", { ascending: false }).order("id").range(from, to));
    if (view === "sales" || view === "collections") {
      const result = await (view === "sales" ? sales() : collections());
      if (result.error) throw result.error;
      return json({ rows: result.data });
    }
    if (view === "record") {
      const [salesRows, collectionRows, attendance, leave, visits, actions, duty, territory, route] = await Promise.all([
        sales(), collections(),
        allPages((from, to) => db.from("attendance_records").select(employeeAttendanceColumns).eq("organization_id", org).eq("employee_id", employee.id).order("date").order("id").range(from, to)),
        allPages((from, to) => db.from("leave_requests").select(leaveColumns).eq("organization_id", org).eq("employee_id", employee.id).order("start_date").order("id").range(from, to)),
        allPages((from, to) => db.from("customer_visits").select("id,created_at,visit_status,customers(customer_name)").eq("organization_id", org).eq("employee_id", employee.id).order("created_at").order("id").range(from, to)),
        employee.profile_id ? allPages((from, to) => db.from("audit_logs").select("id,created_at,action,entity_type,entity_label").eq("organization_id", org).eq("actor_profile_id", employee.profile_id).order("created_at").order("id").range(from, to)) : { data: [], error: null },
        employee.profile_id ? allPages((from, to) => db.from("staff_duty_sessions").select("id,started_at,ended_at,scheduled_end_at,ended_reason,status").eq("organization_id", org).eq("profile_id", employee.profile_id).order("started_at").order("id").range(from, to)) : { data: [], error: null },
        employee.assigned_territory_id ? db.from("territories").select("name").eq("organization_id", org).eq("id", employee.assigned_territory_id).maybeSingle() : { data: null, error: null },
        employee.assigned_route_id ? db.from("sales_routes").select("name").eq("organization_id", org).eq("id", employee.assigned_route_id).maybeSingle() : { data: null, error: null },
      ]);
      if ([salesRows, collectionRows, attendance, leave, visits, actions, duty, territory, route].some((result) => result.error)) {
        throw new Error("The complete employee record could not be loaded.");
      }
      return json({ employee: {
        ...employee, assigned_territory: territory.data?.name ?? null, assigned_route: route.data?.name ?? null,
      }, sections: {
        Sales: salesRows.data, Collections: collectionRows.data, Attendance: attendance.data,
        Leave: leave.data, Visits: visits.data, Actions: actions.data, "Duty sessions": duty.data,
      } });
    }
    return json({ error: "Choose an employee view." }, 400);
  });
}

export function PATCH(request: NextRequest, context: Context) {
  return withDesktopCors(request, async () => {
    const card = await ownerCard(request, context);
    if (card.error) return card.error;
    const { db, org, employee, actor } = card;
    if (employee.status === "archived") return json({ error: "Employee is archived." }, 409);
    const body = await request.json().catch(() => null);
    if (body?.view === "create-approvals") {
      if (!employeeActionCutoverEnabled()) return json({ error: "Create request review is unavailable." }, 404);
      if (typeof body.requestId !== "string" || typeof body.approve !== "boolean") return json({ error: "Choose a request and decision." }, 400);
      const { data, error } = await userDb(request).rpc("review_employee_create_request", {
        p_employee: employee.id, p_request: body.requestId, p_approve: body.approve,
      });
      if (error) return json({ error: "Could not review this request. Reload and try again." }, error.code === "42501" ? 403 : 409);
      return json({ review: data });
    }
    if (body?.view === "attendance-override") {
      const parsed = parseOwnerOverride(body);
      if (!parsed.ok) return json({ error: parsed.error }, 400);
      const organization = await db.from("organizations").select("working_hours").eq("id", org).single();
      if (organization.error) throw organization.error;
      const timezone = timezoneFromWorkingHours(organization.data?.working_hours);
      const today = dutyToday(timezone);
      if (parsed.plan.dates.some((date) => date > today)) {
        return json({ error: "Attendance cannot be set for a future date." }, 400);
      }
      // Never rewrite today while the employee is still on duty: clock-out
      // would overwrite the correction and live tracking keys off the open
      // record. A stale open row from an earlier day is exactly what this
      // override exists to fix, so only today is guarded.
      const open = parsed.plan.dates.includes(today)
        ? await db.from("attendance_records").select("date")
          .eq("organization_id", org).eq("employee_id", employee.id)
          .eq("date", today).not("duty_start", "is", null).is("duty_end", null)
        : { data: [], error: null };
      if (open.error) throw open.error;
      if (open.data?.length) {
        return json({ error: `This employee is still on duty on ${open.data[0].date}. Clock them out before correcting that day.` }, 409);
      }
      const rows = ownerOverrideRows(parsed.plan, timezone);
      if (!rows) return json({ error: "Those duty times do not exist in the business timezone." }, 400);
      const result = await db.from("attendance_records").upsert(
        rows.map((row) => ({ organization_id: org, employee_id: employee.id, ...row, updated_at: new Date().toISOString() })),
        { onConflict: "organization_id,employee_id,date" },
      ).select("date,status,duty_start,duty_end,total_hours");
      if (result.error) throw result.error;
      await logAuditEvent({
        organizationId: org, actorProfileId: actor.profileId, action: "employee_attendance_override",
        entityType: "employee", entityId: employee.id,
        description: `Marked ${parsed.plan.status} for ${parsed.plan.dates[0]}${parsed.plan.dates.length > 1 ? ` to ${parsed.plan.dates[parsed.plan.dates.length - 1]}` : ""}${parsed.plan.startTime ? ` (${parsed.plan.startTime}-${parsed.plan.endTime})` : ""}.`,
      });
      return json({ ok: true, records: result.data ?? [] });
    }
    if (body?.view === "duty") {
      const hours = body.hours;
      const time = /^([01]\d|2[0-3]):[0-5]\d$/;
      if (hours !== null && (!hours || typeof hours.duty_start !== "string" || typeof hours.duty_end !== "string" ||
          !time.test(hours.duty_start) || !time.test(hours.duty_end) || hours.duty_start >= hours.duty_end)) {
        return json({ error: "Choose an end time after the start time." }, 400);
      }
      const values = hours === null ? null : { duty_start: hours.duty_start, duty_end: hours.duty_end };
      const result = await db.from("employees").update({ duty_hours: values, updated_at: new Date().toISOString() })
        .eq("organization_id", org).eq("id", employee.id).neq("status", "archived").select("id").single();
      if (result.error) throw result.error;
    } else if (body?.view === "action-access") {
      const grants = parseEmployeeGrants(body.grants);
      if (!grants || !Number.isSafeInteger(body.revision) || body.revision < 0) return json({ error: "Choose valid actions and settings." }, 400);
      const result = await db.rpc("save_employee_action_access", {
        p_org: org, p_employee: employee.id, p_revision: body.revision, p_grants: grants,
      });
      if (result.error?.code === "PGRST202") return json({ error: "Action access requires the employee access database upgrade." }, 503);
      if (result.error) throw result.error;
      if (result.data == null) return json({ error: "Employee access changed. Reload before editing." }, 409);
      await logAuditEvent({ organizationId: org, actorProfileId: actor.profileId, action: "employee_action_access_updated",
        entityType: "employee", entityId: employee.id, description: "Saved individual employee actions." });
      return json({ ok: true, revision: result.data });
    } else if (body?.view === "access" && employee.profile_id && Array.isArray(body.sections)) {
      const [profile, previous] = await Promise.all([
        db.from("profiles").select("role, is_active").eq("organization_id", org).eq("id", employee.profile_id).maybeSingle(),
        db.from("staff_permissions").select("*").eq("organization_id", org).eq("profile_id", employee.profile_id).maybeSingle(),
      ]);
      if (profile.error || previous.error) throw new Error("Employee access is unavailable.");
      if (!profile.data || profile.data.role === "owner" || profile.data.is_active === false) {
        return json({ error: "Access can be set for an active employee profile." }, 409);
      }
      const result = await db.from("staff_permissions").upsert({
        organization_id: org, profile_id: employee.profile_id,
        ...employeeAccessPayload(body.sections, { ...employeePaymentTicks(previous.data ?? {}), ...body.paymentTicks }, previous.data ?? {}),
      }, { onConflict: "organization_id,profile_id" });
      if (result.error) throw result.error;
    } else if (body?.view === "status" && ["active", "inactive"].includes(body.status)) {
      const result = await db.rpc("set_employee_card_status", { p_org: org, p_employee: employee.id, p_status: body.status });
      if (result.error) throw result.error;
      if (!result.data) return json({ error: "This employee cannot change status." }, 409);
    } else {
      return json({ error: "Choose a valid employee update." }, 400);
    }
    await logAuditEvent({
      organizationId: org, actorProfileId: actor.profileId, action: `employee_${body.view}_updated`,
      entityType: "employee", entityId: employee.id, description: "Updated from the employee card.",
    });
    return json({ ok: true });
  });
}
