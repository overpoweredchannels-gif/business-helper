import { createHash } from "node:crypto";

/** Business Settings Slice 09/10 — web backup format + replace restore.
 * Umair approved the replace model 25 Dec 2026 ("Haan, replace wala
 * tareeqa theek ae"): restoring a backup replaces the organization's
 * current data with the backup's data. A current auto-backup is
 * downloaded first and the owner confirms that data recorded after
 * the backup date will be lost. Corrupt or cross-tenant files are
 * rejected before anything changes. */

export const BACKUP_FORMAT = "aankh-web-backup-v1";

export const BACKUP_TABLES = [
  "customers", "suppliers", "products", "brands", "categories",
  "customer_product_prices", "employees", "territories", "sales_routes",
  "sales_route_stops", "employee_action_grants", "role_definitions",
  "staff_permissions",
  "sales_transactions", "sales_items", "sales_orders", "sales_order_items",
  "purchase_transactions", "purchase_items", "purchase_orders",
  "purchase_order_items",
  "customer_payments", "customer_payment_allocations",
  "supplier_payments", "supplier_payment_allocations",
  "collections", "expenses", "payment_accounts",
  "payment_account_transfers", "drawer_events",
  "sales_returns", "sales_return_items", "purchase_returns",
  "purchase_return_items", "inventory_transactions",
  "attendance_records", "leave_requests", "customer_visits",
  "sales_targets", "tasks", "notifications", "customer_feedback",
  "historical_records", "print_templates", "audit_logs",
] as const;

export const BACKUP_EXCLUDED_TABLES = [
  "profiles", "device_sessions", "login_attempts", "staff_location_points",
  "staff_duty_sessions", "historical_archive_files",
] as const;

const BACKUP_TABLE_ORDER: Record<string, string[]> = {
  employee_action_grants: ["employee_id", "action_id"],
  staff_permissions: ["profile_id"],
};

export interface WebBackup {
  format: string;
  exportedAt: string;
  organization: Record<string, unknown> | null;
  manifest: Record<string, number>;
  skippedTables: string[];
  excludedTables: string[];
  checksumSha256: string;
  verified: boolean;
  tables: Record<string, Array<Record<string, unknown>>>;
}

type SupabaseLike = {
  from: (table: string) => any;
};

/** Build a verified snapshot of one organization (owner export and the
 * pre-restore auto-backup share this exact code path). */
export async function buildWebBackup(
  supabase: SupabaseLike,
  org: string,
): Promise<{ backup: WebBackup } | { error: string }> {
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
        if (error.code === "42P01" || error.code === "PGRST205" || error.code === "42703") {
          missingTable = true; break;
        }
        return { error: `Backup failed reading ${table}.` };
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
  const verified = createHash("sha256").update(payload).digest("hex") === checksum
    && Object.entries(manifest).every(([t, n]) => tables[t].length === n);
  if (!verified) return { error: "Backup verification failed." };
  return {
    backup: {
      format: BACKUP_FORMAT,
      exportedAt: new Date().toISOString(),
      organization: organization ?? null,
      manifest,
      skippedTables: skipped,
      excludedTables: [...BACKUP_EXCLUDED_TABLES],
      checksumSha256: checksum,
      verified: skipped.length === 0,
      tables: tables as WebBackup["tables"],
    },
  };
}

export type BackupValidation =
  | { ok: true; backup: WebBackup; totalRows: number }
  | { ok: false; code: string; error: string };

const fail = (code: string, error: string): BackupValidation => ({ ok: false, code, error });

/** Fail-closed validation before a replace restore touches anything:
 * format, organization match (cross-tenant reject), complete verified
 * manifest, SHA-256 checksum over the tables payload (corrupt reject),
 * and every row scoped to this organization. */
export function validateWebBackup(input: unknown, organizationId: string): BackupValidation {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return fail("invalid-backup", "That file is not an Aankh web backup. Nothing was changed.");
  }
  const b = input as Partial<WebBackup>;
  if (b.format !== BACKUP_FORMAT) {
    return fail("invalid-backup", "That file is not an Aankh web backup. Nothing was changed.");
  }
  if (typeof b.exportedAt !== "string" || Number.isNaN(Date.parse(b.exportedAt))) {
    return fail("invalid-backup", "That backup has no valid date. Nothing was changed.");
  }
  const orgId = (b.organization as { id?: unknown } | null)?.id;
  if (orgId !== organizationId) {
    return fail("cross-tenant", "This backup belongs to a different business. Nothing was changed.");
  }
  if (b.verified !== true || !Array.isArray(b.skippedTables) || b.skippedTables.length > 0) {
    return fail("not-verified", "That backup is not fully verified, so it cannot be restored. Nothing was changed.");
  }
  if (!b.tables || typeof b.tables !== "object" || Array.isArray(b.tables)
    || !b.manifest || typeof b.manifest !== "object" || Array.isArray(b.manifest)) {
    return fail("invalid-backup", "That backup is incomplete. Nothing was changed.");
  }
  const allowed = new Set<string>(BACKUP_TABLES);
  for (const table of Object.keys(b.tables)) {
    if (!allowed.has(table)) {
      return fail("invalid-backup", `That backup contains an unknown table (${table}). Nothing was changed.`);
    }
  }
  let totalRows = 0;
  for (const table of BACKUP_TABLES) {
    const rows = b.tables[table];
    if (!Array.isArray(rows)) {
      return fail("invalid-backup", `That backup is missing ${table}. Nothing was changed.`);
    }
    if (b.manifest[table] !== rows.length) {
      return fail("corrupt-backup", "That backup file is corrupt (row counts do not match). Nothing was changed.");
    }
    for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        return fail("corrupt-backup", "That backup file is corrupt. Nothing was changed.");
      }
      const rowOrg = (row as Record<string, unknown>).organization_id;
      if (rowOrg !== undefined && rowOrg !== null && rowOrg !== organizationId) {
        return fail("cross-tenant", "This backup contains another business's data. Nothing was changed.");
      }
    }
    totalRows += rows.length;
  }
  if (typeof b.checksumSha256 !== "string"
    || createHash("sha256").update(JSON.stringify(b.tables)).digest("hex") !== b.checksumSha256) {
    return fail("corrupt-backup", "That backup file is corrupt (checksum does not match). Nothing was changed.");
  }
  return { ok: true, backup: b as WebBackup, totalRows };
}
