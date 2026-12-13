import { NextRequest, NextResponse } from "next/server";
import { StaffOnboardingService } from "@/lib/identity/services/staff-onboarding-service";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { isInviteOrganizationId } from "@/lib/identity/staff-invitation";

export const runtime = "nodejs";

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET");
}

export function GET(request: NextRequest) {
  return withDesktopCors(request, async () => {
    const code = request.nextUrl.searchParams.get("code");
    const org = request.nextUrl.searchParams.get("org");
    if (!code || (org !== null && !isInviteOrganizationId(org))) {
      return NextResponse.json({ ok: false, error: "Invitation details are invalid." }, { status: 400 });
    }
    const info = await new StaffOnboardingService().getInviteInfo(code, org ?? undefined);
    return NextResponse.json(info.ok ? { ok: true, info } : info, {
      status: info.ok ? 200 : 404,
      headers: { "Cache-Control": "no-store" },
    });
  });
}
