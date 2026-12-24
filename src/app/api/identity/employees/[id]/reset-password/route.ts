import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";
import { NextRequest, NextResponse } from "next/server";
import { requireOwner } from "@/lib/identity/authorization";
import { logAuditEvent } from "@/lib/identity/audit";
import { createSupabaseService } from "@/lib/supabase/server";
import { validateStaffPassword } from "@/lib/identity/staff-invitation";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

async function runPOST(request: NextRequest, { params }: Context) {
  const permission = await requireOwner(request);
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const { id: employeeId } = await params;
  const body = await request.json().catch(() => null);
  if (body?.employeeId !== undefined && body.employeeId !== employeeId) {
    return NextResponse.json({ ok: false, error: "The employee does not match the selected card." }, { status: 400 });
  }
  const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";
  const passwordError = validateStaffPassword(newPassword);
  if (passwordError) {
    return NextResponse.json({ ok: false, error: passwordError }, { status: 400 });
  }

  const supabase = createSupabaseService();
  const { data: employee, error: readError } = await supabase
    .from("employees")
    .select("id, full_name, profile_id, status, is_active")
    .eq("id", employeeId)
    .eq("organization_id", permission.actor.organizationId)
    .maybeSingle();

  if (readError) throw readError;
  if (!employee) {
    return NextResponse.json({ ok: false, error: "Employee not found in this organization" }, { status: 404 });
  }
  if (!employee.profile_id) {
    return NextResponse.json({ ok: false, error: "This employee has no linked auth account yet" }, { status: 400 });
  }

  // Inactive/archived employees cannot have their password reset (slice 2
  // audit F5) — a reset for a deactivated account would silently revive
  // access the owner already removed.
  if (employee.is_active === false || employee.status !== "active") {
    return NextResponse.json(
      { ok: false, error: "This employee is inactive and their password cannot be reset." },
      { status: 400 },
    );
  }

  const { error } = await supabase.auth.admin.updateUserById(employee.profile_id, { password: newPassword });

  if (error) {
    throw error;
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

export async function POST(request: NextRequest, context: Context) {
  const headers = corsHeadersFor(request);
  try {
    return applyCors(await runPOST(request, context), headers);
  } catch (error) {
    console.error("Cloud identity/employees/[id]/reset-password POST failed:", error);
    return applyCors(NextResponse.json({ error: "Unable to complete the request." }, { status: 500 }), headers);
  }
}
