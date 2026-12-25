import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { resolveActor } from "@/lib/identity/api-context";
import { createSupabaseService } from "@/lib/supabase/server";
import { buildWebBackup } from "@/lib/backup/web-backup";

export { BACKUP_TABLES, BACKUP_EXCLUDED_TABLES } from "@/lib/backup/web-backup";

/** Slice 09 — web backup export (owner only). Verified JSON snapshot of
 * the organization's cloud data. Replace restore lives in ./restore. */

async function handleGet(request: NextRequest) {
  const { actor } = await resolveActor(request);
  if (!actor?.organizationId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!actor.isOwner) return NextResponse.json({ error: "Only the owner can export a backup." }, { status: 403 });
  const built = await buildWebBackup(createSupabaseService(), actor.organizationId);
  if ("error" in built) return NextResponse.json({ error: built.error }, { status: 500 });
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(built.backup), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="aankh-backup-${date}.json"`,
    },
  });
}

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET");
}
export function GET(request: NextRequest) {
  return withDesktopCors(request, () => handleGet(request));
}
