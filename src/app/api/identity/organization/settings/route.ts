import { NextResponse } from "next/server";
import { resolveActor } from "@/lib/identity/api-context";
import { requirePermission } from "@/lib/identity/authorization";
import { OrganizationService } from "@/lib/identity/services/organization-service";

export async function GET(request: Request) {
  const context = await resolveActor(request);
  if (!context.actor?.organizationId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const service = new OrganizationService();
  const organization = await service.getCurrentOrganization(context.actor);

  const org = organization as unknown as Record<string, unknown> | null;
  return NextResponse.json({
    settings: organization?.settings ?? {},
    saleFooterText: typeof org?.invoice_footer_note === "string" ? org.invoice_footer_note : null,
    purchaseFooterText: typeof org?.purchase_footer_note === "string" ? org.purchase_footer_note : null,
  });
}

export async function PATCH(request: Request) {
  const permission = await requirePermission(request, "settings_manage");
  if (!permission.allowed || !permission.actor?.organizationId) {
    return NextResponse.json(
      { error: permission.reason ?? "Forbidden" },
      { status: permission.actor ? 403 : 401 },
    );
  }
  // Slice 02: this writes the whole organizations.settings jsonb, which
  // other server code trusts (e.g. session policy). Owner-only, plain
  // object, bounded size — a granted settings editor must not be able
  // to replace it wholesale.
  if (!permission.actor.isOwner) {
    return NextResponse.json(
      { error: "Only the owner can change business settings." },
      { status: 403 },
    );
  }

  const body = await request.json().catch(() => null);
  const settings =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>).settings ?? body
      : null;
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    return NextResponse.json({ error: "Invalid settings." }, { status: 400 });
  }
  if (JSON.stringify(settings).length > 16384) {
    return NextResponse.json({ error: "Settings too large." }, { status: 400 });
  }
  const service = new OrganizationService();
  const updated = await service.updateSettings(
    permission.actor,
    settings as Record<string, unknown>,
  );

  return NextResponse.json({ organization: updated });
}
