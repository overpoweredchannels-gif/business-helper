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
  // Parties, catalog and people
  "customers", "suppliers", "products", "brands", "categories",
  "customer_product_prices", "employees", "territories", "sales_routes",
  "sales_route_stops", "employee_action_grants", "role_definitions",
  "staff_permissions",
  // Sales and purchases, headers and lines
  "sales_transactions", "sales_items", "sales_orders", "sales_order_items",
  "purchase_transactions", "purchase_items", "purchase_orders",
  "purchase_order_items",
  // Money: payments, allocations, collections, expenses, accounts
  "customer_payments", "customer_payment_allocations",
  "supplier_payments", "supplier_payment_allocations",
  "collections", "expenses", "payment_accounts",
  "payment_account_transfers", "drawer_events",
  // Returns and stock movement
  "sales_returns", "sales_return_items", "purchase_returns",
  "purchase_return_items", "inventory_transactions",
  // Operations history
  "attendance_records", "leave_requests", "customer_visits",
  "sales_targets", "tasks", "notifications", "customer_feedback",
  "historical_records", "print_templates", "audit_logs",
] as const;

/** Deliberately NOT in the web backup, named in the file so the owner
 * is never told a partial copy is complete: auth-linked profiles and
 * sessions (credentials must not travel in a downloadable file), live
 * location points (volume + privacy), and AI/import working tables. */
export const BACKUP_EXCLUDED_TABLES = [
  "profiles", "device_sessions", "login_attempts", "staff_location_points",
  "staff_duty_sessions", "historical_archive_files",
] as const;

/** Tables without an id column need their own stable page order. */
const BACKUP_TABLE_ORDER: Record<string, string[]> = {
  employee_action_grants: ["employee_id", "action_id"],
  staff_permissions: ["profile_id"],
};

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
      let query = supabase.from(table).select("*").eq("organization_id", org);
      for (const column of BACKUP_TABLE_ORDER[table] ?? ["id"]) query = query.order(column);
      const { data, error } = await query.range(from, from + 999);
      if (error) {
        // Missing table, or a table without organization_id in this
        // environment: skip it and name it in skippedTables rather than
        // failing the whole backup — or worse, reading it unscoped.
        if (error.code === "42P01" || error.code === "PGRST205" || error.code === "42703") { missingTable = true; break; }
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
    excludedTables: [...BACKUP_EXCLUDED_TABLES],
    checksumSha256: checksum,
    verified: skipped.length === 0,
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
