/** Slice 02 — Business Settings page saves (profile / business-rules /
 * drawer) behind a narrow server boundary.
 *
 * Before: the client updated `organizations` directly via PostgREST.
 * RLS (organizations_update_owner_admin) was the only boundary, there
 * was no server validation, no stale-tab protection, and an RLS-blocked
 * non-owner update returned zero rows with no error — the UI reported
 * "saved" while writing nothing.
 *
 * Now: owner-only, explicit per-page field allowlist (unknown fields
 * rejected), server-side validation with field errors, and an
 * optimistic-concurrency write: the update only lands while the stored
 * values still equal the `expected` snapshot the form loaded with.
 * A stale tab / second tab gets 409 + the current stored values and
 * nothing is overwritten. Independent pages carry disjoint columns, so
 * saving one page never conflicts with or overwrites another.
 * The organization always comes from the actor — a body-supplied org
 * id is an unexpected field and is rejected. */
import { NextRequest, NextResponse } from "next/server";
import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";
import { AuditRepository } from "@/lib/audit/audit-repository";
import { validateSettingsSave } from "@/features/business-settings/settings-safety";
import { resolveActor } from "@/lib/identity/api-context";
import { createSupabaseService } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function json(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function runPatch(request: Request) {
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
      { ok: false, error: "Only the owner can change business settings." },
      403,
    );
  }

  const body = await request.json().catch(() => null);
  const validated = validateSettingsSave(body);
  if (!validated.ok) {
    return json(
      {
        ok: false,
        error: validated.rejection.error,
        fieldErrors: validated.rejection.fieldErrors,
      },
      400,
    );
  }
  const { page, fields, expected } = validated.save;
  const columns = Object.keys(fields);

  const supabase = createSupabaseService();

  // Conditional write: every allowlisted column must still hold the
  // value the form loaded. PostgREST filters make this a single atomic
  // UPDATE ... WHERE, so two racing saves cannot both land.
  let update = supabase
    .from("organizations")
    .update(fields)
    .eq("id", actor.organizationId);
  for (const column of columns) {
    const value = expected[column];
    update =
      value === null ? update.is(column, null) : update.eq(column, value);
  }
  const { data: updatedRows, error: updateError } = await update.select(
    columns.join(", "),
  );
  if (updateError) {
    console.error("[settings-page] update failed:", updateError);
    return json({ ok: false, error: "Failed to save business settings." }, 500);
  }

  if (!updatedRows || updatedRows.length === 0) {
    // Either the row changed under this form (stale tab) or it is gone.
    const { data: current } = await supabase
      .from("organizations")
      .select(columns.join(", "))
      .eq("id", actor.organizationId)
      .maybeSingle();
    if (!current) {
      return json({ ok: false, error: "Organization not found." }, 404);
    }
    return json(
      {
        ok: false,
        error: "settings.conflict",
        current,
      },
      409,
    );
  }

  const saved = updatedRows[0] as unknown as Record<string, unknown>;

  // Sensitive-settings audit via the existing audit_logs mechanism,
  // written server-side so it cannot be skipped by client state.
  try {
    await new AuditRepository(supabase).create({
      organization_id: actor.organizationId,
      actor_profile_id: actor.profileId,
      actor_email: actor.email,
      action: "updated",
      entity_type: "business_settings",
      entity_id: actor.organizationId,
      entity_label:
        page === "profile" && typeof fields.name === "string"
          ? fields.name
          : null,
      description: `Updated business settings (${page})`,
      old_values: expected,
      new_values: fields,
    });
  } catch (auditError) {
    console.error(
      "Business settings were saved but their audit entry failed",
      auditError,
    );
  }

  // Authoritative persisted values — the client reloads from these.
  return json({ ok: true, page, saved }, 200);
}

// Desktop calls this CLOUD route on the Vercel endpoint (cloudFetch);
// loopback-only CORS, same pattern as /api/fx/rates.
export async function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "PATCH");
}

export async function PATCH(request: NextRequest) {
  return applyCors(await runPatch(request), corsHeadersFor(request));
}
