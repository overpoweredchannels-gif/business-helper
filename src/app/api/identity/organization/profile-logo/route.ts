/** Slice 03 — Business Profile logo upload.
 *
 * Owner-only multipart upload into the public-read `business-logos`
 * bucket (migration 20261213_business_profile_fields). The route only
 * stores the file and returns its public URL; the URL is persisted on
 * organizations.logo_url through the allowlisted settings-page profile
 * save, so Discard/stale-tab/audit semantics stay in one place and an
 * abandoned upload never changes the saved profile. No authenticated
 * storage policy exists — this service-role route is the only writer,
 * and the object path is always derived from the actor's organization,
 * never from the request body. */
import { NextRequest, NextResponse } from "next/server";
import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";
import { resolveActor } from "@/lib/identity/api-context";
import { createSupabaseService } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const LOGO_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

function json(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function runPost(request: Request) {
  const context = await resolveActor(request);
  const actor = context.actor;
  if (!actor?.organizationId) {
    return json(
      { ok: false, error: context.error ?? "Unauthorized" },
      context.status ?? 401,
    );
  }
  if (!actor.isOwner) {
    return json(
      { ok: false, error: "Only the owner can change the business logo." },
      403,
    );
  }

  const formData = await request.formData().catch(() => null);
  const file = formData?.get("logo");
  if (!file || !(file instanceof File)) {
    return json({ ok: false, error: "Choose a logo image first." }, 400);
  }
  const ext = LOGO_TYPES[file.type];
  if (!ext) {
    return json(
      { ok: false, error: "Logo must be a PNG, JPG or WebP image." },
      400,
    );
  }
  if (file.size === 0 || file.size > MAX_LOGO_BYTES) {
    return json({ ok: false, error: "Logo must be under 2 MB." }, 400);
  }

  const supabase = createSupabaseService();
  const path = `${actor.organizationId}/logo-${Date.now()}.${ext}`;
  const { error: uploadError } = await supabase.storage
    .from("business-logos")
    .upload(path, Buffer.from(await file.arrayBuffer()), {
      contentType: file.type,
      upsert: false,
    });
  if (uploadError) {
    console.error("[profile-logo] upload failed:", uploadError);
    return json(
      {
        ok: false,
        error:
          "Logo upload is not available yet. The profile can still be saved without a logo.",
      },
      503,
    );
  }

  const { data } = supabase.storage.from("business-logos").getPublicUrl(path);
  return json({ ok: true, logoUrl: data.publicUrl }, 200);
}

// Desktop calls this CLOUD route on the Vercel endpoint (cloudFetch),
// same pattern as settings-page.
export async function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "POST");
}

export async function POST(request: NextRequest) {
  return applyCors(await runPost(request), corsHeadersFor(request));
}
