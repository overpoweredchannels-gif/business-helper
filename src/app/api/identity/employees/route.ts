import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";
import { NextRequest, NextResponse } from "next/server";
import { requireOwner, requirePermission } from "@/lib/identity/authorization";
import { EmployeeService } from "@/lib/identity/services/employee-service";
import { maskEmployeeCnic } from "@/lib/identity/employee-card";
import { createSupabaseService } from "@/lib/supabase/server";
import { dutyToday, isScheduledDutyDay, timezoneFromWorkingHours } from "@/lib/attendance/duty-state";

async function runGET(request: NextRequest) {
  const permission = await requirePermission(request, "administration");
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  try {
    const service = new EmployeeService();
    const cards = request.nextUrl.searchParams.has("cards");
    if (cards && !permission.actor.isOwner) return NextResponse.json({ error: "Owner access required." }, { status: 403 });
    const employees = await service.listEmployees(permission.actor, cards && request.nextUrl.searchParams.has("archived"));
    if (!cards) return NextResponse.json({
      employees: permission.actor.isOwner ? employees : employees.map((employee) => ({ ...employee, cnic: null })),
    }, { headers: { "Cache-Control": "no-store" } });

    const orgId = permission.actor.organizationId;
    const db = createSupabaseService();
    const org = await db.from("organizations").select("name, working_hours").eq("id", orgId).single();
    if (org.error) throw org.error;
    const today = dutyToday(timezoneFromWorkingHours(org.data.working_hours));
    const [territories, attendance, sessions, leave] = await Promise.all([
      db.from("territories").select("id, name").eq("organization_id", orgId),
      db.from("attendance_records").select("employee_id, duty_start, duty_end, scheduled_start, scheduled_end, total_hours, status").eq("organization_id", orgId).eq("date", today),
      db.from("staff_duty_sessions").select("profile_id, status, scheduled_end_at, ended_at, ended_reason")
        .eq("organization_id", orgId).or(`status.eq.on_duty,ended_at.gte.${new Date(Date.now() - 36 * 3_600_000).toISOString()}`)
        .order("started_at", { ascending: false }),
      db.from("leave_requests").select("employee_id").eq("organization_id", orgId).eq("status", "approved")
        .lte("start_date", today).gte("end_date", today),
    ]);
    if (territories.error || attendance.error || sessions.error || leave.error) throw new Error("Could not load employee status.");
    return NextResponse.json({ employees: employees.map(({ cnic, ...employee }) => ({ ...employee, cnic: maskEmployeeCnic(cnic) })), organizationName: org.data.name, territories: territories.data, attendance: attendance.data,
      sessions: sessions.data, leaveEmployeeIds: leave.data.map(({ employee_id }) => employee_id), workingToday: isScheduledDutyDay(today, org.data.working_hours) },
      { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load employees";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

async function runPOST(request: NextRequest) {
  const permission = await requireOwner(request);
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const service = new EmployeeService();
  const result = await service.createEmployee(permission.actor, body);

  if (result.error || !result.employee) {
    return NextResponse.json({ error: result.error ?? "Failed to create employee" }, { status: 400 });
  }

  return NextResponse.json({ employee: result.employee });
}

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET, POST");
}

export async function GET(request: NextRequest) {
  const headers = corsHeadersFor(request);
  try {
    return applyCors(await runGET(request), headers);
  } catch (error) {
    console.error("Cloud identity/employees GET failed:", error);
    return applyCors(NextResponse.json({ error: "Unable to complete the request." }, { status: 500 }), headers);
  }
}

export async function POST(request: NextRequest) {
  const headers = corsHeadersFor(request);
  try {
    return applyCors(await runPOST(request), headers);
  } catch (error) {
    console.error("Cloud identity/employees POST failed:", error);
    return applyCors(NextResponse.json({ error: "Unable to complete the request." }, { status: 500 }), headers);
  }
}
