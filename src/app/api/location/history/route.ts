import { observePermission } from "@/lib/identity/permission-shadow";
import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { requirePermission } from "@/lib/identity/authorization";
import { wizardReadScope } from "@/lib/identity/action-cutover";
import { createSupabaseService } from "@/lib/supabase/server";
import { dutyDayBounds, dutyToday, timezoneFromWorkingHours } from "@/lib/attendance/duty-state";

export const runtime = "nodejs";

/**
 * GET /api/location/history?profile_id=...&minutes=60 or &date=YYYY-MM-DD
 *
 * Returns the location history (movement trail) for one employee within the
 * last `minutes` (default 60, max 24h) or on a day in the duty schedule's
 * timezone. Points are ordered oldest first for the map polyline.
 *
 * Response: { ok, points: [{ latitude, longitude, speed, heading, captured_at }] }
 */
export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET");
}

export function GET(request: NextRequest) {
  return withDesktopCors(request, () => handleGet(request));
}

async function handleGet(request: NextRequest) {
  const permission = await requirePermission(request, "location_view");
  const profileId = request.nextUrl.searchParams.get("profile_id");
  if (profileId) {
    const own = profileId === permission.actor?.profileId;
    observePermission(
      { route: "/api/location/history", method: "GET", action: own ? "tracking.view_own" : "tracking.view_team" },
      { actor: permission.actor, allowed: permission.allowed && (own || permission.actor?.isOwner === true) },
    );
  }
  if (!permission.actor) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  if (!profileId) {
    return NextResponse.json({ ok: false, error: "profile_id is required" }, { status: 400 });
  }
  const range = await wizardReadScope(request, permission.actor, "tracking.view_own", "tracking.view_team",
    permission.allowed ? permission.actor.isOwner ? "all" : "own" : null);
  if (!range) return NextResponse.json({ ok: false, error: "Tracking access required." }, { status: 403 });
  const canViewTeam = range === "all";
  if (!canViewTeam && profileId !== permission.actor.profileId) {
    return NextResponse.json({ ok: false, error: "You can only view your own location history" }, { status: 403 });
  }

  const minutes = Math.min(Math.max(Number(searchParams.get("minutes")) || 1440, 5), 24 * 60);
  const since = new Date(Date.now() - minutes * 60 * 1000).toISOString();

  const supabase = createSupabaseService();
  const day = searchParams.get("date");
  let bounds: ReturnType<typeof dutyDayBounds> = null;
  let timezone: string | null = null;
  let today: string | null = null;
  if (day) {
    const organization = await supabase.from("organizations").select("working_hours").eq("id", permission.actor.organizationId).single();
    if (organization.error) return NextResponse.json({ ok: false, error: "Could not load the history timezone." }, { status: 500 });
    timezone = timezoneFromWorkingHours(organization.data?.working_hours);
    bounds = dutyDayBounds(day, timezone);
    if (!bounds) return NextResponse.json({ ok: false, error: "Choose a valid date." }, { status: 400 });
    // A future duty date can only ever be empty; say so instead of showing
    // a blank trail that reads as "the employee never moved".
    today = dutyToday(timezone);
    if (day > today) return NextResponse.json({ ok: false, error: "Movement history cannot be viewed for a future date." }, { status: 400 });
  }
  let query = supabase
    .from("staff_location_points")
    .select("latitude, longitude, speed, heading, captured_at")
    .eq("organization_id", permission.actor.organizationId)
    .eq("profile_id", profileId)
    .gte("captured_at", bounds?.start ?? since)
    .order("captured_at", { ascending: true }).order("id");
  if (bounds) query = query.lt("captured_at", bounds.end);
  const points = [];
  const limit = 5000;
  for (let offset = 0; offset < limit + 1; offset += 500) {
    const { data, error } = await query.range(offset, Math.min(offset + 499, limit));
    if (error) return NextResponse.json({ ok: false, error: "Could not load movement history." }, { status: 500 });
    points.push(...(data ?? []));
    if (!data || data.length < 500) break;
  }
  return NextResponse.json({
    ok: true,
    profile_id: profileId,
    date: day ?? null,
    timezone,
    today,
    minutes,
    points: points.slice(0, limit),
    truncated: points.length > limit,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
