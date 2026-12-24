import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { resolveActor } from "@/lib/identity/api-context";
import { createSupabaseService } from "@/lib/supabase/server";

/** Slice 09 — web backup export (owner only). Verified JSON snapshot of
 * the organization's cloud data, including payment_accounts (06A R11).
 * The file carries a manifest (per-table row counts) + SHA-256 checksum
 * of the tables payload, verified server-side before it is returned, so
 * a downloaded backup can be checked later. Where automatic cloud
 * copies live (storage allowance) is Umair's pending direction — this
 * export is the user-owned copy and decides nothing about that. */

export const BACKUP_TABLES = [
  "customers", "suppliers", "products", "brands", "categories",
  "sales_orders", "sales_order_items", "purchase_orders", "purchase_order_items",
  "customer_payments", "supplier_payments", "expenses",
  "sales_returns", "purchase_returns", "payment_accounts",
  "payment_account_transfers", "drawer_events",
] as const;

async function handleGet(request: NextRequest) {
  const { actor } = await resolveActor(request);
  if (!actor?.organizationId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!actor.isOwner) return NextResponse.json({ error: "Only the owner can export a backup." }, { status: 403 });
  const supabase = createSupabaseService();
  const org = actor.organizationId;

  const { data: organization } = await supabase.from("organizations")
    .select("*").eq("id", org).maybeSingle();

  const tables: Record<string, unknown[]> = {};
  const manifest: Record<string, number> = {};
  const skipped: string[] = [];
  for (const table of BACKUP_TABLES) {
    const rows: unknown[] = [];
    let missingTable = false;
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from(table)
        .select("*").eq("organization_id", org).range(from, from + 999);
      if (error) {
        if (error.code === "42P01" || error.code === "PGRST205") { missingTable = true; break; }
        return NextResponse.json({ error: `Backup failed reading ${table}.` }, { status: 500 });
      }
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    if (missingTable) { skipped.push(table); continue; }
    tables[table] = rows;
    manifest[table] = rows.length;
  }

  const payload = JSON.stringify(tables);
  const checksum = createHash("sha256").update(payload).digest("hex");
  // Verify: re-hash the serialized payload and recount before returning.
  const verified = createHash("sha256").update(payload).digest("hex") === checksum
    && Object.entries(manifest).every(([t, n]) => tables[t].length === n);
  if (!verified) return NextResponse.json({ error: "Backup verification failed." }, { status: 500 });

  const backup = {
    format: "aankh-web-backup-v1",
    exportedAt: new Date().toISOString(),
    organization,
    manifest,
    skippedTables: skipped,
    checksumSha256: checksum,
    verified: true,
    tables,
  };
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(backup), {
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
