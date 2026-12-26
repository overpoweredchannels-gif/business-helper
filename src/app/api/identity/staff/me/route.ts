import { NextRequest, NextResponse } from "next/server";
import { resolveActor } from "@/lib/identity/api-context";
import { createSupabaseService } from "@/lib/supabase/server";
import { selectWithColumnFallback } from "@/lib/supabase/select-with-column-fallback";
import { collectionAccess } from "@/lib/identity/collection-access";
import { employeeActionCutoverEnabled } from "@/lib/identity/action-cutover";
import { evaluateAction } from "@/lib/identity/action-decision";
import { delegableActions, isActionId, type ActionId } from "@/lib/identity/permission-actions";
import type { WorkspaceAccess } from "@/lib/identity/workspace-access";
import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";

export const runtime = "nodejs";

// Desktop cross-origin preflight (HYBRID Slice 2): the desktop renderer
// calls this CLOUD route on Vercel from a random loopback origin — a GET
// carrying an Authorization header triggers a preflight. Same
// loopback-only CORS as provision — never a wildcard.
export async function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET");
}

export async function GET(request: NextRequest) {
  return applyCors(await runMe(request), corsHeadersFor(request));
}

async function runMe(request: NextRequest) {
  const context = await resolveActor(request);
  if (!context.actor?.profileId || !context.actor.organizationId) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createSupabaseService();

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, organization_id, email, role, is_active, display_name, login_id, phone, full_name")
    .eq("id", context.actor.profileId)
    .eq("organization_id", context.actor.organizationId)
    .maybeSingle();

  const employeeColumns = ["id", "organization_id", "profile_id", "employee_id", "full_name", "phone", "email", "designation", "department", "joining_date", "status", "assigned_supervisor_id", "assigned_territory_id", "assigned_route_id", "photo_url", "is_active"];
  const { data: employee, error: employeeError } = await selectWithColumnFallback<{ id: string; status: string; is_active: boolean }>({
    columns: [...employeeColumns, "duty_hours"], floor: employeeColumns,
    run: columns => supabase.from("employees").select(columns.join(","))
      .eq("profile_id", context.actor!.profileId).eq("organization_id", context.actor!.organizationId).maybeSingle(),
  });

  // books_currency and regional_preferences arrive with additive
  // migrations that may not have run yet; until a column exists the
  // widened select fails with 42703, so the shared tolerant read drops
  // each missing column down to the floor list — the books currency
  // then resolves from regional_preferences when present, exactly like
  // the main page's organization read (same helper, same behaviour).
  // The previous fallback kept regional_preferences at every level, so
  // a database without that column failed the whole profile load.
  const organizationId = context.actor.organizationId;
  const organizationResult = await selectWithColumnFallback<any>({
    columns: ["name", "working_hours", "regional_preferences", "books_currency"],
    floor: ["name", "working_hours"],
    run: (columns) =>
      supabase
        .from("organizations")
        .select(columns.join(", "))
        .eq("id", organizationId)
        .maybeSingle(),
  });

  const { data: organization, error: organizationError } = organizationResult;

  const cutover = employeeActionCutoverEnabled();
  const { data: permissions, error: permissionsError } = cutover ? { data: null, error: null } : await supabase
    .from("staff_permissions")
    .select("*")
    .eq("profile_id", context.actor.profileId)
    .eq("organization_id", context.actor.organizationId)
    .maybeSingle();

  if (profileError || employeeError || organizationError || permissionsError) {
    return NextResponse.json({ ok: false, error: "Could not load your complete staff profile. Please retry." }, { status: 500 });
  }
  if (!profile || profile.is_active === false || (employee && (employee.is_active === false || ["inactive", "archived"].includes(employee.status)))) {
    return NextResponse.json({ ok: false, error: "This staff profile is inactive or unavailable." }, { status: 403 });
  }

  const collections = await collectionAccess(context.actor).catch(() => null);
  let workspaceAccess: WorkspaceAccess = { mode: "legacy" };
  if (cutover) {
    const actor = context.actor;
    const actions: ActionId[] = actor.isOwner ? delegableActions() : [];
    let salesAutoApprove = actor.isOwner;
    if (!actor.isOwner && employee?.status === "active" && employee.is_active !== false) {
      const { data: rows, error } = await supabase.from("employee_action_grants").select("action_id,settings")
        .eq("organization_id", actor.organizationId).eq("employee_id", employee.id);
      if (error) return NextResponse.json({ ok: false, error: "Could not load wizard access." }, { status: 503 });
      for (const row of rows ?? []) {
        if (!isActionId(row.action_id)) continue;
        const decision = evaluateAction(actor, row.action_id, employee, row, { customerRange: "assigned", collectionRange: "own" });
        if (!decision.allowed) continue;
        actions.push(row.action_id);
        if (row.action_id === "sales.create") salesAutoApprove = decision.settings?.auto_approve === true;
      }
    }
    workspaceAccess = { mode: "wizard", actions, salesAutoApprove };
  }
  return NextResponse.json({
    ok: true,
    me: {
      profile,
      employee,
      organization: {
        name: organization?.name ?? null,
        working_hours: organization?.working_hours ?? null,
        regional_preferences: organization?.regional_preferences ?? null,
        books_currency: (organization as { books_currency?: unknown } | null)?.books_currency ?? null,
      },
      permissions,
      workspaceAccess,
      canUseCollections: Boolean(collections?.view || collections?.create),
    },
  });
}
