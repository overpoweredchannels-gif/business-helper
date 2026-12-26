/**
 * POST /api/maps/resolve-pin { url } -> { ok, pin: {latitude, longitude} | null }
 *
 * Business Profile Maps pin auto-extract: a full Google Maps link
 * carries its pin in the URL (extracted locally, no network), but a
 * short share link (maps.app.goo.gl / goo.gl) carries nothing — the
 * coordinates only appear in the redirect target, which the browser
 * cannot read cross-origin. This route follows the redirect chain
 * server-side and extracts the pin from the final URL.
 *
 * SSRF guard: https only, and every hop — the submitted URL and each
 * redirect target — must be a Google Maps host (the same allowlist
 * the profile validation uses). Bodies are never read; only Location
 * headers are followed, at most 5 hops, with a hard timeout.
 */
import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { requireOrganization } from "@/lib/identity/authorization";
import { extractMapsPin, isGoogleMapsUrl } from "@/lib/maps/maps-pin";

export const runtime = "nodejs";

const MAX_HOPS = 5;
const TIMEOUT_MS = 5_000;

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "POST");
}

export function POST(request: NextRequest) {
  return withDesktopCors(request, () => handlePost(request));
}

async function handlePost(request: NextRequest) {
  const permission = await requireOrganization(request);
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json(
      { ok: false, error: permission.reason ?? "Forbidden" },
      { status: 403 },
    );
  }

  const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  if (!url || url.length > 1000 || !isGoogleMapsUrl(url)) {
    return NextResponse.json(
      { ok: false, error: "Paste a Google Maps link." },
      { status: 400 },
    );
  }

  // Full link: the pin is already in the URL — no network needed.
  const direct = extractMapsPin(url);
  if (direct) {
    return NextResponse.json({ ok: true, pin: direct, source: "link" });
  }

  // Short link: follow redirects on the Google-host allowlist only.
  let current = url;
  for (let hop = 0; hop < MAX_HOPS; hop += 1) {
    let response: Response;
    try {
      response = await fetch(current, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "User-Agent": "Aankh/1.0 (maps pin resolve)" },
      });
    } catch {
      return NextResponse.json({ ok: true, pin: null, source: "unresolved" });
    }
    // Never consume the body — headers carry everything needed.
    await response.body?.cancel().catch(() => undefined);

    const location = response.headers.get("location");
    if (!location || response.status < 300 || response.status >= 400) {
      // Final page reached without a pin in its URL (name-only place).
      const pin = extractMapsPin(current);
      return NextResponse.json({ ok: true, pin, source: pin ? "redirect" : "unresolved" });
    }
    let next: string;
    try {
      next = new URL(location, current).toString();
    } catch {
      return NextResponse.json({ ok: true, pin: null, source: "unresolved" });
    }
    if (!isGoogleMapsUrl(next)) {
      // Redirect left the Google Maps allowlist — stop, never follow.
      return NextResponse.json({ ok: true, pin: null, source: "unresolved" });
    }
    const pin = extractMapsPin(next);
    if (pin) {
      return NextResponse.json({ ok: true, pin, source: "redirect" });
    }
    current = next;
  }

  return NextResponse.json({ ok: true, pin: null, source: "unresolved" });
}
