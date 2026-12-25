import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { resolveActor } from "@/lib/identity/api-context";
import { createSupabaseService } from "@/lib/supabase/server";
import { buildWebBackup, validateWebBackup } from "@/lib/backup/web-backup";

/** Slice 10 — web restore, replace model (Umair, 25 Dec 2026:
 * "Haan, replace wala tareeqa theek ae"). Owner only. The UI first
 * downloads a current auto-backup and the owner confirms that data
 * recorded after the backup date will be lost; this route re-checks
 * that confirmation, validates the file fail-closed (corrupt /
 * cross-tenant rejected, nothing changed), snapshots current state
 * server-side for the audit trail, then replaces the organization's
 * data in ONE database transaction via restore_organization_backup —
 * any failure rolls everything back. */

const MAX_BODY_BYTES = 30 * 1024 * 1024;

async function handlePost(request: NextRequest) {
  const { actor } = await resolveActor(request);
  if (!actor?.organizationId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!actor.isOwner) {
    return NextResponse.json({ error: "Only the owner can restore a backup." }, { status: 403 });
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "That backup file is too large. Nothing was changed." }, { status: 413 });
  }
  let body: { backup?: unknown; confirmReplace?: unknown; confirmExportedAt?: unknown };
  try { body = JSON.parse(text); } catch {
    return NextResponse.json({ error: "That file is not an Aankh web backup. Nothing was changed." }, { status: 400 });
  }
  const validation = validateWebBackup(body.backup, actor.organizationId);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error, code: validation.code }, { status: 400 });
  }
  const { backup, totalRows } = validation;
  if (body.confirmReplace !== true || body.confirmExportedAt !== backup.exportedAt) {
    return NextResponse.json({
      error: "Restore was not confirmed. Nothing was changed.",
      code: "not-confirmed",
      exportedAt: backup.exportedAt,
      totalRows,
    }, { status: 400 });
  }

  const supabase = createSupabaseService();
  // Pre-restore snapshot (the UI already downloaded the auto-backup;
  // this records exactly what was replaced, for audit/recovery).
  const current = await buildWebBackup(supabase, actor.organizationId);
  if ("error" in current) {
    return NextResponse.json({ error: "Could not snapshot current data before restore. Nothing was changed." }, { status: 500 });
  }

  const { data, error } = await supabase.rpc("restore_organization_backup", {
    p_organization_id: actor.organizationId,
    p_actor_profile_id: actor.profileId,
    p_organization: backup.organization,
    p_tables: backup.tables,
  });
  if (error) {
    return NextResponse.json({
      error: "Restore failed and was rolled back. Your current data is unchanged.",
      detail: error.message,
    }, { status: 500 });
  }

  await supabase.from("audit_logs").insert({
    organization_id: actor.organizationId,
    actor_profile_id: actor.profileId,
    action: "web_backup_restored",
    entity_type: "organization",
    entity_id: actor.organizationId,
    entity_label: "Web backup restore (replace)",
    description: `Restored backup exported ${backup.exportedAt}; data recorded after that date was replaced.`,
    new_values: {
      exportedAt: backup.exportedAt,
      checksumSha256: backup.checksumSha256,
      restoredRows: totalRows,
      preRestoreChecksumSha256: current.backup.checksumSha256,
      preRestoreManifest: current.backup.manifest,
    },
  });

  return NextResponse.json({
    ok: true,
    exportedAt: backup.exportedAt,
    restoredRows: totalRows,
    counts: data,
    preRestoreChecksumSha256: current.backup.checksumSha256,
  });
}

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "POST");
}
export function POST(request: NextRequest) {
  return withDesktopCors(request, () => handlePost(request));
}
