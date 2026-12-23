import { NextRequest, NextResponse } from "next/server";
import { requireEmployee } from "@/lib/identity/require-employee";
import { dutyToday, timezoneFromWorkingHours } from "@/lib/attendance/duty-state";
import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";

export const runtime = "nodejs";

// CORS for the desktop app (commit 2): the desktop renderer enforces CORS,
// so every response — including early 403/409/400s — must carry the loopback
// CORS headers, and preflight must not require auth. Shape matches the leave
// route (commit 6): applyCors(response, corsHeadersFor(request)).
async function withCors(
  request: NextRequest,
  handler: (request: NextRequest) => Promise<NextResponse>,
): Promise<NextResponse> {
  const cors = corsHeadersFor(request);
  try {
    return applyCors(await handler(request), cors);
  } catch (err) {
    return applyCors(
      NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Internal error" }, { status: 500 }),
      cors,
    );
  }
}

export async function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET, POST, OPTIONS");
}

interface DutyRpcRow {
  duty_session_id?: string | null;
  attendance_record_id?: string | null;
  ended_at?: string | null;
}

function rpcRow<T>(data: T[] | T | null): T | null {
  return Array.isArray(data) ? data[0] ?? null : data;
}

async function handleGet(request: NextRequest) {
  const check = await requireEmployee(request, {
    allowOwnerWithoutRecord: true,
    shadow: { route: "/api/attendance", method: "GET", action: "attendance.view_own" },
  });
  if (!check.allowed) {
    return NextResponse.json({ ok: false, error: check.reason }, { status: check.status });
  }
  const { actor, employee: emp, supabase } = check;

  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date") ?? undefined;
  const month = searchParams.get("month");
  const limit = Math.min(Number(searchParams.get("limit") ?? 30), 120);

  // The owner without an employee row still loads the page: no rows of
  // their own, no error (same shape as the leave GET for a missing row).
  // The null check stays on GET — only POST loses its (dead) one.
  if (!emp) {
    return NextResponse.json({ ok: true, records: [] });
  }

  const { data: organization } = await supabase.from("organizations").select("working_hours").eq("id", actor.organizationId).maybeSingle();
  const today = dutyToday(timezoneFromWorkingHours(organization?.working_hours));
  if (month !== null) {
    const selected = month || today.slice(0, 7);
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(selected)) return NextResponse.json({ ok: false, error: "Choose a valid month." }, { status: 400 });
    const [year, mon] = selected.split("-").map(Number);
    const start = `${selected}-01`;
    const end = new Date(Date.UTC(year, mon, 1)).toISOString().slice(0, 10);
    const [attendance, leave] = await Promise.all([
      supabase.from("attendance_records").select("id, date, status, duty_start, duty_end, total_hours, scheduled_start, scheduled_end").eq("organization_id", actor.organizationId).eq("employee_id", emp.id).gte("date", start).lt("date", end).order("date"),
      supabase.from("leave_requests").select("start_date, end_date").eq("organization_id", actor.organizationId).eq("employee_id", emp.id).eq("status", "approved").gte("end_date", start).lt("start_date", end),
    ]);
    if (attendance.error || leave.error) return NextResponse.json({ ok: false, error: "Attendance is unavailable." }, { status: 500 });
    return NextResponse.json({ ok: true, month: selected, today, attendance: attendance.data, leave: leave.data });
  }

  // Explicit whitelist, not a star select: the record's free-text column
  // holds "Duty start lat:…, lng:…" (written by start_employee_duty),
  // and the page only ever reads id/date/status/duty_start/duty_end/
  // total_hours. Returning the full row would hand the coordinates to
  // the caller while no location purge exists (ledger row 98, commit 7).
  let query = supabase
    .from("attendance_records")
    .select("id, date, status, duty_start, duty_end, total_hours")
    .eq("organization_id", actor.organizationId)
    .eq("employee_id", emp.id)
    .order("date", { ascending: false })
    .limit(limit);

  if (date) query = query.eq("date", date);

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  }

  // Additive `today`: the duty-timezone date start_employee_duty stamps
  // on a new record (organizations.working_hours->>'timezone', default
  // Asia/Karachi — tradeos_duty_schedule). The status card counts only
  // today's record as on-duty; without this the client would have to
  // guess the timezone, and an old open row blocked Clock In in the UI
  // (stale-session slice, 11 Dec 2026). A failed org read must not fail
  // the page: fall back to the RPC default timezone.
  return NextResponse.json({ ok: true, records: data ?? [], today });
}

async function handlePost(request: NextRequest) {
  const check = await requireEmployee(request, {
    shadow: { route: "/api/attendance", method: "POST", action: "attendance.record_own" },
  });
  if (!check.allowed) {
    return NextResponse.json({ ok: false, error: check.reason }, { status: check.status });
  }
  const { actor, supabase } = check;

  let body: { action?: string; latitude?: number; longitude?: number };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  if (body.action !== "clock_in" && body.action !== "clock_out") {
    return NextResponse.json({ ok: false, error: "action must be clock_in or clock_out" }, { status: 400 });
  }
  const hasLatitude = body.latitude != null;
  const hasLongitude = body.longitude != null;
  if (hasLatitude !== hasLongitude || (hasLatitude && (!Number.isFinite(body.latitude) || !Number.isFinite(body.longitude) || body.latitude! < -90 || body.latitude! > 90 || body.longitude! < -180 || body.longitude! > 180))) {
    return NextResponse.json({ ok: false, error: "Valid latitude and longitude must be provided together" }, { status: 400 });
  }

  // requireEmployee without options only allows when the row exists and is
  // active, so the employee is guaranteed here — the old missing-row 400
  // was dead code and is removed (Claude reply 4, option A). The leave
  // route's equivalent dead check is left alone: leave routes are out
  // of scope. (Ledger row 100.)
  if (body.action === "clock_in") {
    const startedAt = new Date().toISOString();
    const { data, error } = await supabase.rpc("start_employee_duty", {
      p_organization_id: actor.organizationId,
      p_profile_id: actor.profileId,
      p_started_at: startedAt,
      p_start_latitude: body.latitude ?? null,
      p_start_longitude: body.longitude ?? null,
      p_start_accuracy: null,
      p_device_name: "Aankh web attendance",
    });
    if (error) {
      const status = /already ended|after today|non-working day/i.test(error.message) ? 409 : 400;
      return NextResponse.json({ ok: false, error: `Failed to clock in: ${error.message}` }, { status });
    }

    const duty = rpcRow<DutyRpcRow>(data);
    if (!duty?.attendance_record_id) {
      return NextResponse.json({ ok: false, error: "Duty start did not create attendance." }, { status: 500 });
    }

    const { data: record, error: recordError } = await supabase
      .from("attendance_records")
      .select("id, date, status, duty_start, duty_end, total_hours")
      .eq("id", duty.attendance_record_id)
      .single();
    if (recordError) {
      return NextResponse.json({ ok: false, error: `Attendance lookup failed: ${recordError.message}` }, { status: 500 });
    }
    return NextResponse.json({ ok: true, record, action: "clock_in", dutySessionId: duty.duty_session_id });
  }

  const endedAt = new Date().toISOString();
  const { data, error } = await supabase.rpc("stop_employee_duty", {
    p_organization_id: actor.organizationId,
    p_profile_id: actor.profileId,
    p_ended_at: endedAt,
    p_reason: "manual_clock_out",
  });
  if (error) {
    return NextResponse.json({ ok: false, error: `Failed to clock out: ${error.message}` }, { status: 500 });
  }

  const duty = rpcRow<DutyRpcRow>(data);
  if (!duty?.attendance_record_id) {
    return NextResponse.json({ ok: false, error: "You are not currently on duty." }, { status: 409 });
  }

  const { data: record, error: recordError } = await supabase
    .from("attendance_records")
    .select("id, date, status, duty_start, duty_end, total_hours")
    .eq("id", duty.attendance_record_id)
    .single();
  if (recordError) {
    return NextResponse.json({ ok: false, error: `Attendance lookup failed: ${recordError.message}` }, { status: 500 });
  }

  return NextResponse.json({ ok: true, record, action: "clock_out", dutySessionId: duty.duty_session_id });
}

export async function GET(request: NextRequest) {
  return withCors(request, handleGet);
}

export async function POST(request: NextRequest) {
  return withCors(request, handlePost);
}
