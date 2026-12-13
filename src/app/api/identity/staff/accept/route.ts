import { NextRequest, NextResponse } from "next/server";
import { StaffOnboardingService } from "@/lib/identity/services/staff-onboarding-service";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { isInviteOrganizationId } from "@/lib/identity/staff-invitation";

export const runtime = "nodejs";
export const maxDuration = 30;

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "POST");
}

export function POST(request: NextRequest) {
  return withDesktopCors(request, async () => {
    const body = await request.json().catch(() => null);
    if (typeof body?.code !== "string" || typeof body.password !== "string" ||
        (body.organizationId !== undefined && !isInviteOrganizationId(body.organizationId))) {
      return NextResponse.json({ ok: false, error: "Invitation details are invalid." }, { status: 400 });
    }
    const result = await new StaffOnboardingService().acceptInvite(body.code, body.password, body.organizationId);
    return NextResponse.json(result, {
      status: result.ok ? 200 : 400,
      headers: { "Cache-Control": "no-store" },
    });
  });
}
