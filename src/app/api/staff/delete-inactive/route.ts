import { NextRequest, NextResponse } from "next/server";
import { requireOwner } from "@/lib/identity/authorization";
import { createSupabaseService } from "@/lib/supabase/server";
import { allPages } from "@/lib/supabase/all-pages";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const permission = await requireOwner(request);
  if (!permission.allowed || !permission.actor?.organizationId) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const orgId = permission.actor.organizationId;

  try {
    const supabase = createSupabaseService();
    // First, get the IDs of inactive profiles
    const { data: inactiveProfiles, error: fetchError } = await supabase
      .from("profiles")
      .select("id")
      .eq("organization_id", orgId)
      .eq("is_active", false);

    if (fetchError) throw fetchError;

    if (!inactiveProfiles || inactiveProfiles.length === 0) {
      return NextResponse.json({ ok: true, deletedCount: 0 });
    }

    const linked = await allPages((from, to) => supabase.from("employees").select("profile_id")
      .eq("organization_id", orgId).not("profile_id", "is", null).order("id").range(from, to));
    if (linked.error) throw linked.error;
    if (!linked.data) throw new Error("Could not verify linked employee profiles");
    const employeeProfiles = new Set(linked.data.map(({ profile_id }) => profile_id));
    const profileIds = inactiveProfiles.map(({ id }) => id).filter((id) => !employeeProfiles.has(id));
    if (!profileIds.length) return NextResponse.json({ ok: true, deletedCount: 0 });

    // Delete staff_permissions for those profiles
    const { error: permError } = await supabase
      .from("staff_permissions")
      .delete()
      .in("profile_id", profileIds);
    if (permError) throw permError;

    // Delete the inactive profiles
    const { error: profileError, count } = await supabase
      .from("profiles")
      .delete({ count: "exact" })
      .eq("organization_id", orgId)
      .eq("is_active", false)
      .in("id", profileIds);
    if (profileError) throw profileError;

    return NextResponse.json({ ok: true, deletedCount: count ?? profileIds.length });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to delete inactive staff";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
