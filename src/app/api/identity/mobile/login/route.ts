import { NextRequest, NextResponse } from "next/server";
import { StaffOnboardingService } from "@/lib/identity/services/staff-onboarding-service";
import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";

export const runtime = "nodejs";

// Desktop cross-origin preflight: same loopback-only CORS as the staff
// Profile-ID login — the desktop renderer calls this CLOUD route on
// Vercel from a random loopback origin, never a wildcard.
export async function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "POST");
}

export async function POST(request: NextRequest) {
  return applyCors(await runLogin(request), corsHeadersFor(request));
}

async function runLogin(request: NextRequest) {
  let body: { phone?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  // Mobile + password, no OTP: the service resolves the profile by its
  // registered number and runs the same server-side password check and
  // brute-force lockout as Profile-ID sign-in.
  const service = new StaffOnboardingService();
  const result = await service.mobileLogin(body.phone ?? "", body.password ?? "");
  if (!result.ok) {
    if (result.locked) {
      return NextResponse.json(
        {
          ok: false,
          error: result.error ?? "Sign in failed.",
          locked: true,
          retryAfterSeconds: result.retryAfterSeconds ?? 0,
        },
        { status: 429 },
      );
    }
    return NextResponse.json({ ok: false, error: result.error ?? "Sign in failed." }, { status: 401 });
  }

  return NextResponse.json({
    ok: true,
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
  });
}
