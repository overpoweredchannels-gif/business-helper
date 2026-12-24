import { requireWizardAction, wizardActorAllows } from "@/lib/identity/action-cutover";
import { observePermission } from "@/lib/identity/permission-shadow";
import { NextRequest, NextResponse } from "next/server";
import { requireOwner } from "@/lib/identity/authorization";
import { requireEmployee } from "@/lib/identity/require-employee";
import { createSupabaseService } from "@/lib/supabase/server";
import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";
import { dutyToday, timezoneFromWorkingHours } from "@/lib/attendance/duty-state";

export const runtime = "nodejs";

// CORS for the desktop app (commit 6): the desktop renderer enforces CORS,
// so every response — including early 401/403/500s — must carry the loopback
// CORS headers, and preflight must not require auth. Shape matches the C0
// drafts route: applyCors(response, corsHeadersFor(request)).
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
  return desktopPreflightResponse(request, "GET, POST, PATCH");
}

async function handleGet(request: NextRequest) {
  const check = await requireEmployee(request, {
    allowOwnerWithoutRecord: true,
    shadow: { route: "/api/leave", method: "GET", action: "leave.view_own" },
  });
  if (!check.allowed) {
    return NextResponse.json({ ok: false, error: check.reason }, { status: check.status });
  }
  const { actor, employee: emp, supabase } = check;

  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope") ?? "mine";
  const status = searchParams.get("status") ?? undefined;
  const limit = Math.min(Number(searchParams.get("limit") ?? 50), 200);

  const canSeeAll = scope !== "mine" && await wizardActorAllows(request, actor, "approvals.leave_review", actor.isOwner);

  let query = supabase
    .from("leave_requests")
    .select("*, employee:employees!leave_requests_employee_id_fkey(id, full_name, designation)")
    .eq("organization_id", actor.organizationId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (scope === "mine" || !canSeeAll) {
    if (!emp) return NextResponse.json({ ok: true, requests: [] });
    query = query.eq("employee_id", emp.id);
  } else if (searchParams.get("employee_id")) {
    query = query.eq("employee_id", searchParams.get("employee_id")!);
  }

  if (status) query = query.eq("status", status);

  const { data, error } = await query;
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });

  const { data: organization } = await supabase.from("organizations").select("working_hours").eq("id", actor.organizationId).maybeSingle();
  return NextResponse.json({ ok: true, requests: data ?? [], today: dutyToday(timezoneFromWorkingHours(organization?.working_hours)) });
}

async function handlePost(request: NextRequest) {
  const check = await requireEmployee(request, {
    shadow: { route: "/api/leave", method: "POST", action: "leave.submit" },
  });
  if (!check.allowed) {
    return NextResponse.json({ ok: false, error: check.reason }, { status: check.status });
  }
  const { actor, employee: emp, supabase } = check;

  const body = await request.json().catch(() => ({}));
  const leaveType = (body.leave_type as string) ?? "annual";
  const startDate = (body.start_date as string) ?? "";
  const endDate = (body.end_date as string) ?? startDate;
  const reason = (body.reason as string) ?? null;

  if (!startDate) {
    return NextResponse.json({ ok: false, error: "start_date is required" }, { status: 400 });
  }
  if (new Date(endDate) < new Date(startDate)) {
    return NextResponse.json({ ok: false, error: "end_date cannot be before start_date" }, { status: 400 });
  }

  if (!emp) {
    return NextResponse.json({ ok: false, error: "No employee record linked to this profile" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("leave_requests")
    .insert({
      organization_id: actor.organizationId,
      employee_id: emp.id,
      leave_type: leaveType,
      start_date: startDate,
      end_date: endDate,
      reason,
      status: "pending",
    })
    .select()
    .single();

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });

  return NextResponse.json({ ok: true, request: data });
}

async function handlePatch(request: NextRequest) {
  // Leave approvals are owner-only (Employee Settings slice 2, 30 Nov
  // 2026): the previous owner/admin/supervisor check let any of the three
  // approve, and whether a granted employee may approve is still an open
  // question for UMAIR — so only the owner approves or rejects here until
  // he answers it.
  const permission = await requireWizardAction(request, "approvals.leave_review", async () => await requireOwner(request));
  observePermission({ route: "/api/leave", method: "PATCH", action: "approvals.leave_review" }, permission);
  if (!permission.allowed || !permission.actor || !permission.actor.profileId) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ ok: false, error: "id is required" }, { status: 400 });

  const body = await request.json().catch(() => ({}));
  const status = (body.status as string) ?? "";
  if (status !== "approved" && status !== "rejected") {
    return NextResponse.json({ ok: false, error: "status must be approved or rejected" }, { status: 400 });
  }

  // Service client is created inside a try/catch (slice 2 hardening, the
  // 99b19a3 pattern): when the desktop app runs without a service key the
  // route answers an honest JSON 500 instead of a 0-byte body, so the
  // caller never throws "Unexpected end of JSON input".
  let supabase: ReturnType<typeof createSupabaseService>;
  try {
    supabase = createSupabaseService();
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Supabase is not configured." }, { status: 500 });
  }

  const { data: submittedBy } = await supabase
    .from("employees")
    .select("id")
    .eq("profile_id", permission.actor.profileId)
    .eq("organization_id", permission.actor.organizationId)
    .maybeSingle();

  if (!permission.actor.isOwner && !submittedBy) {
    return NextResponse.json({ ok: false, error: "Employee profile required." }, { status: 403 });
  }
  const query = supabase
    .from("leave_requests")
    .update({
      status,
      reviewed_by: submittedBy?.id ?? null,
      reviewed_at: new Date().toISOString(),
      review_note: (body.review_note as string) ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("organization_id", permission.actor.organizationId);
  if (submittedBy && !permission.actor.isOwner) query.neq("employee_id", submittedBy.id);
  const { data, error } = await query.select("*, employee:employees!leave_requests_employee_id_fkey(id, full_name)")
    .single();

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });

  return NextResponse.json({ ok: true, request: data });
}

export async function GET(request: NextRequest) {
  return withCors(request, handleGet);
}

export async function POST(request: NextRequest) {
  return withCors(request, handlePost);
}

export async function PATCH(request: NextRequest) {
  return withCors(request, handlePatch);
}
