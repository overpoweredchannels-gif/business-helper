import assert from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  BACKUP_TABLES, BACKUP_FORMAT, validateWebBackup,
} from "../src/lib/backup/web-backup";

const ORG = "b5e7dee9-7f71-4838-b741-7479ce3e0c43";
const OTHER = "b9d74d5a-7272-4afd-9d5b-3343e7dfb982";

function makeBackup(org = ORG) {
  const tables: Record<string, unknown[]> = {};
  const manifest: Record<string, number> = {};
  for (const t of BACKUP_TABLES) { tables[t] = []; manifest[t] = 0; }
  tables.customers = [{ id: "c1", organization_id: org, customer_name: "ZZ-TEST" }];
  manifest.customers = 1;
  tables.payment_accounts = [{ id: "a1", organization_id: org, name: "ZZ-TEST Bank" }];
  manifest.payment_accounts = 1;
  return {
    format: BACKUP_FORMAT,
    exportedAt: "2026-12-24T10:00:00.000Z",
    organization: { id: org, name: "OP TRADERS" },
    manifest,
    skippedTables: [] as string[],
    excludedTables: ["profiles"],
    checksumSha256: createHash("sha256").update(JSON.stringify(tables)).digest("hex"),
    verified: true,
    tables,
  };
}

// Representative valid backup passes and counts rows.
const good = validateWebBackup(makeBackup(), ORG);
assert.ok(good.ok && good.totalRows === 2);

// Cross-tenant organization rejected.
const cross = validateWebBackup(makeBackup(OTHER), ORG);
assert.ok(!cross.ok && cross.code === "cross-tenant");

// Cross-tenant row inside own-org backup rejected.
const rowCross = makeBackup();
(rowCross.tables.customers[0] as any).organization_id = OTHER;
rowCross.checksumSha256 = createHash("sha256").update(JSON.stringify(rowCross.tables)).digest("hex");
const rc = validateWebBackup(rowCross, ORG);
assert.ok(!rc.ok && rc.code === "cross-tenant");

// Corrupt payload (checksum mismatch) rejected.
const corrupt = makeBackup();
(corrupt.tables.customers[0] as any).customer_name = "tampered";
const co = validateWebBackup(corrupt, ORG);
assert.ok(!co.ok && co.code === "corrupt-backup");

// Manifest count mismatch rejected.
const badCount = makeBackup();
badCount.manifest.customers = 99;
assert.ok(!validateWebBackup(badCount, ORG).ok);

// Not fully verified / skipped tables cannot restore.
const unverified = makeBackup();
unverified.verified = false;
assert.ok(!validateWebBackup(unverified, ORG).ok);
const skipped = makeBackup();
skipped.skippedTables = ["expenses"];
assert.ok(!validateWebBackup(skipped, ORG).ok);

// Unknown table / missing table / wrong format rejected.
const unknown = makeBackup() as any;
unknown.tables.evil = [];
assert.ok(!validateWebBackup(unknown, ORG).ok);
const missing = makeBackup() as any;
delete missing.tables.expenses;
assert.ok(!validateWebBackup(missing, ORG).ok);
assert.ok(!validateWebBackup({ format: "nope" }, ORG).ok);
assert.ok(!validateWebBackup(null, ORG).ok);

// Migration contract: transactional replace, owner check, service-role only.
const sql = readFileSync("src/lib/migrations/20261225_web_backup_restore.sql", "utf8");
for (const needle of [
  "restore_organization_backup", "restore.forbidden", "restore.crossTenant",
  "pg_advisory_xact_lock", "disable trigger user", "enable trigger user",
  "lock table", "jsonb_populate_recordset", "restore.countMismatch",
  "revoke all on function public.restore_organization_backup(uuid, uuid, jsonb, jsonb)",
  "to service_role",
]) assert.ok(sql.includes(needle), `migration missing ${needle}`);
assert.ok(!/grant execute[^;]*to (anon|authenticated)/.test(sql), "restore must not be client-callable");

// Route contract: owner-only, explicit confirm, pre-restore snapshot.
const route = readFileSync("src/app/api/identity/organization/backup/restore/route.ts", "utf8");
for (const needle of ["actor.isOwner", "confirmReplace", "confirmExportedAt",
  "buildWebBackup", "validateWebBackup", "web_backup_restored"]) {
  assert.ok(route.includes(needle), `route missing ${needle}`);
}

// UI contract: auto-backup download before restore POST, confirm checkbox.
const page = readFileSync("src/components/settings/BusinessSettingsView.tsx", "utf8");
const autoIdx = page.indexOf("aankh-before-restore-");
const postIdx = page.indexOf("/api/identity/organization/backup/restore");
assert.ok(autoIdx > 0 && postIdx > autoIdx, "auto-backup must download before restore");
assert.ok(page.includes("backup.restoreWarning"), "owner warning with date/rows");

console.log("web-backup-restore: all assertions passed");
