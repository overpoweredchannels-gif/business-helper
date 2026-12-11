import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/identity/authorization";
import { logAuditEvent } from "@/lib/identity/audit";
import { createSupabaseService } from "@/lib/supabase/server";
import { validateStaffPassword } from "@/lib/identity/staff-invitation";

export const runtime = "nodejs";

async function runPOST(request: NextRequest) {
  const permission = await requirePermission(request, "administration");
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const employeeId = (body.employeeId as string) ?? "";
  const newPassword = (body.newPassword as string) ?? "";

  if (!employeeId) {
    return NextResponse.json({ ok: false, error: "employeeId is required" }, { status: 400 });
  }
  const passwordError = validateStaffPassword(newPassword);
  if (passwordError) {
    return NextResponse.json({ ok: false, error: passwordError }, { status: 400 });
  }

  let supabase: ReturnType<typeof createSupabaseService>;
  try {
    supabase = createSupabaseService();
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Failed to connect to the database" }, { status: 500 });
  }

  const { data: employee } = await supabase
    .from("employees")
    .select("id, full_name, profile_id, hidden_email, status, is_active")
    .eq("id", employeeId)
    .eq("organization_id", permission.actor.organizationId)
    .maybeSingle();

  if (!employee) {
    return NextResponse.json({ ok: false, error: "Employee not found in this organization" }, { status: 404 });
  }
  if (!employee.profile_id) {
    return NextResponse.json({ ok: false, error: "This employee has no linked auth account yet" }, { status: 400 });
  }

  // Inactive/archived employees cannot have their password reset (slice 2
  // audit F5) — a reset for a deactivated account would silently revive
  // access the owner already removed.
  if (employee.is_active === false || employee.status === "inactive" || employee.status === "archived") {
    return NextResponse.json(
      { ok: false, error: "This employee is inactive and their password cannot be reset." },
      { status: 400 },
    );
  }

  const { error } = await supabase.auth.admin.updateUserById(employee.profile_id, { password: newPassword });

  if (error) {
    return NextResponse.json({ ok: false, error: `Failed to reset password: ${error.message}` }, { status: 400 });
  }

  // Audit the reset (slice 2 audit F5): password resets previously left no
  // audit trail at all.
  await logAuditEvent({
    organizationId: permission.actor.organizationId,
    actorProfileId: permission.actor.profileId,
    actorEmail: permission.actor.email,
    action: "staff_password_reset",
    entityType: "employee",
    entityId: employee.id,
    description: `Password reset for ${employee.full_name} by ${permission.actor.email ?? "owner"}.`,
  });

  return NextResponse.json({
    ok: true,
    message: "Password reset successfully and saved to the staff account.",
    employeeId: employee.id,
  });
}

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "POST");
}

export async function POST(request: NextRequest) {
  const headers = corsHeadersFor(request);
  try {
    return applyCors(await runPOST(request), headers);
  } catch (error) {
    console.error("Cloud identity/employees/[id]/reset-password POST failed:", error);
    return applyCors(NextResponse.json({ error: "Unable to complete the request." }, { status: 500 }), headers);
  }
}