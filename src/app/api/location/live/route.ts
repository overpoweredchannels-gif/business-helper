import { observePermission } from "@/lib/identity/permission-shadow";
import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { requirePermission } from "@/lib/identity/authorization";
import { wizardReadScope } from "@/lib/identity/action-cutover";
import { createSupabaseService } from "@/lib/supabase/server";
import { deriveTrackingStatus, trackingStatusLabel } from "@/lib/location/tracking-status";

export const runtime = "nodejs";

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET");
}

export function GET(request: NextRequest) {
  return withDesktopCors(request, () => handleGet(request));
}

async function handleGet(request: NextRequest) {
  const permission = await requirePermission(request, "location_view");
  observePermission({ route: "/api/location/live", method: "GET", action: permission.actor?.isOwner ? "tracking.view_team" : "tracking.view_own" }, permission);
  if (!permission.actor) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }
  const range = await wizardReadScope(request, permission.actor, "tracking.view_own", "tracking.view_team",
    permission.allowed ? permission.actor.isOwner ? "all" : "own" : null);
  if (!range) return NextResponse.json({ ok: false, error: "Tracking access required." }, { status: 403 });

  const organizationId = permission.actor.organizationId;
  const supabase = createSupabaseService();
  const { error: cutoffError } = await supabase.rpc("close_expired_duty_sessions", {
    p_now: new Date().toISOString(),
  });
  if (cutoffError) {
    console.warn("Live locations loaded without duty cutoff refresh", cutoffError.code);
  }

  const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const serverNow = Date.now();
  const canViewTeam = range === "all";
  let locationsQuery = supabase
    .from("staff_location_points")
    .select("profile_id, latitude, longitude, accuracy, speed, heading, altitude, captured_at, duty_session_id")
    .eq("organization_id", organizationId)
    .order("captured_at", { ascending: false });
  let employeesQuery = supabase
    .from("employees")
    .select("id, profile_id, full_name, designation, status, is_active")
    .eq("organization_id", organizationId);
  let sessionsQuery = supabase
    .from("staff_duty_sessions")
    .select("profile_id, id, status, scheduled_end_at, device_status, last_error")
    .eq("organization_id", organizationId)
    .eq("status", "on_duty");
  const profileId = canViewTeam ? request.nextUrl.searchParams.get("profile_id") : permission.actor.profileId;
  if (profileId) {
    locationsQuery = locationsQuery.eq("profile_id", profileId).limit(1);
    employeesQuery = employeesQuery.eq("profile_id", profileId);
    sessionsQuery = sessionsQuery.eq("profile_id", profileId);
  } else locationsQuery = locationsQuery.gte("captured_at", cutoff);

  const [
    { data: locations, error: locError },
    { data: employees, error: empError },
    { data: sessions, error: sessionError },
  ] =
    await Promise.all([
      locationsQuery,
      employeesQuery,
      sessionsQuery,
    ]);

  if (locError || empError || sessionError) {
    return NextResponse.json(
      { ok: false, error: locError?.message || empError?.message || sessionError?.message || "Query error" },
      { status: 500 }
    );
  }

  const latestMap = new Map<string, (typeof locations)[number]>();
  for (const loc of locations || []) {
    if (!latestMap.has(loc.profile_id)) {
      latestMap.set(loc.profile_id, loc);
    }
  }

  const sessionMap = new Map((sessions || []).map((s) => [s.profile_id, s]));

  const result = (employees || [])
    .filter((e) => e.is_active !== false && e.status !== "archived")
    .map((e) => {
      const pid = e.profile_id;
      const latest = pid ? latestMap.get(pid) : undefined;
      const session = pid ? sessionMap.get(pid) : undefined;
      const activeSession = session && (!session.scheduled_end_at || Date.parse(session.scheduled_end_at) > serverNow) ? session : undefined;
      const health = deriveTrackingStatus({
        isOnDuty: Boolean(activeSession),
        capturedAt: latest?.captured_at,
        deviceStatus: activeSession?.device_status,
        nowMs: serverNow,
      });
      return {
        profileId: pid ?? e.id,
        employeeName: e.full_name || "Unknown",
        role: e.designation || "",
        latitude: latest?.latitude ?? null,
        longitude: latest?.longitude ?? null,
        accuracy: latest?.accuracy ?? null,
        speed: latest?.speed ?? null,
        heading: latest?.heading ?? null,
        capturedAt: latest?.captured_at ?? null,
        isOnDuty: Boolean(activeSession),
        dutySessionId: activeSession?.id ?? null,
        scheduledEndAt: activeSession?.scheduled_end_at ?? null,
        deviceStatus: activeSession?.device_status ?? null,
        trackingStatus: health.trackingStatus,
        trackingStatusLabel: trackingStatusLabel(health.trackingStatus),
        trackingError: activeSession?.last_error ?? null,
        assignedArea: null,
        lastUpdateAge: health.lastUpdateAge,
        hasLocation: !!latest,
      };
    });

  return NextResponse.json({ ok: true, employees: result, total: result.length });
}
