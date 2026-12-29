import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { dayDutyStatus, employeeAccessPayload, employeeDirectoryStatus, employeeSalesTotals, employeeSectionGrants, localCalendarDay, maskEmployeeCnic, monthAfter } from "../src/lib/identity/employee-card";
import { isScheduledDutyDay } from "../src/lib/attendance/duty-state";

const org = "00000000-0000-4000-8000-000000000001";
const otherOrg = "00000000-0000-4000-8000-000000000002";
const profile = "00000000-0000-4000-8000-000000000003";
const employee = "00000000-0000-4000-8000-000000000004";

async function checkMigration() {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create table organizations (id uuid primary key, working_hours jsonb);
      create table profiles (id uuid primary key, organization_id uuid, role text, is_active boolean);
      create table employees (
        id uuid primary key, organization_id uuid not null, profile_id uuid references profiles on delete set null,
        full_name text, cnic text, hidden_email text, invite_code text,
        invite_status text not null default 'none', invite_expires_at timestamptz,
        invite_claim_id uuid, invite_claimed_at timestamptz,
        is_active boolean not null, status text not null, updated_at timestamptz
      );
      create table attendance_records (
        id uuid primary key default gen_random_uuid(), organization_id uuid, employee_id uuid references employees on delete cascade,
        date date, status text, duty_start timestamptz, duty_end timestamptz, scheduled_start timestamptz,
        scheduled_end timestamptz, late_minutes int, early_exit_minutes int, total_hours numeric,
        notes text, updated_at timestamptz, unique(organization_id, employee_id, date)
      );
      create table staff_duty_sessions (
        id uuid primary key default gen_random_uuid(), organization_id uuid, profile_id uuid references profiles on delete cascade,
        status text, started_at timestamptz, ended_at timestamptz, ended_reason text,
        start_latitude double precision, start_longitude double precision, start_accuracy double precision,
        attendance_record_id uuid, scheduled_end_at timestamptz, timezone_snapshot text,
        device_name text, device_status text, last_error text, notes text, updated_at timestamptz
      );
      create table attributed_activity (employee_id uuid references employees on delete cascade, profile_id uuid references profiles on delete cascade);
      grant all on all tables in schema public to authenticated, service_role;
      insert into organizations values ('${org}', '{"timezone":"UTC","duty_start":"08:00","duty_end":"17:00"}');
      insert into profiles values ('${profile}','${org}','staff',true);
      insert into employees (id,organization_id,profile_id,full_name,cnic,is_active,status,invite_status)
        values ('${employee}','${org}','${profile}','Employee','private',true,'active','accepted');
      insert into attributed_activity values ('${employee}','${profile}');
    `);
    // Reuse the exact installed duty functions without provisioning pg_cron in PGlite.
    const base = readFileSync("src/lib/migrations/production_phase8_duty_tracking.sql", "utf8");
    await db.exec(base.slice(base.indexOf("create or replace function public.tradeos_duty_schedule"), base.indexOf("-- Backfill the cutoff")));
    await db.exec(readFileSync("src/lib/migrations/20261213_employee_cards.sql", "utf8"));

    await db.exec("set role authenticated");
    assert.deepEqual((await db.query("select full_name from employees")).rows, [{ full_name: "Employee" }]);
    await assert.rejects(db.query("select cnic from employees"), { code: "42501" });
    await assert.rejects(db.query("delete from employees"), { code: "42501" });
    await assert.rejects(db.query("update employees set duty_hours = '{\"duty_start\":\"09:00\",\"duty_end\":\"13:00\"}'"), { code: "42501" });
    await assert.rejects(db.query("select set_employee_card_status($1,$2,'archived')", [org, employee]), { code: "42501" });
    await db.exec("set role service_role");
    await assert.rejects(db.query("update employees set duty_hours = '{\"duty_start\":\"17:00\",\"duty_end\":\"08:00\"}'"), { code: "23514" });
    await db.query("update employees set duty_hours = '{\"duty_start\":\"09:00\",\"duty_end\":\"13:00\"}'");
    const clockIn = (when: string) => db.query<{ cutoff: Date; created: boolean }>(
      "select scheduled_end_at as cutoff, created from start_employee_duty($1,$2,$3)", [org, profile, when],
    );
    assert.deepEqual((await clockIn("2026-12-14T09:00:00Z")).rows, [{ cutoff: new Date("2026-12-14T13:00:00Z"), created: true }]);
    await db.query("update employees set duty_hours = '{\"duty_start\":\"09:00\",\"duty_end\":\"12:00\"}'");
    assert.deepEqual((await clockIn("2026-12-14T12:15:00Z")).rows, [{ cutoff: new Date("2026-12-14T13:00:00Z"), created: false }]);
    await db.exec("reset role");
    await db.query("select close_expired_duty_sessions('2026-12-14T13:02:00Z')");
    assert.deepEqual((await db.query("select status, ended_reason, ended_at from staff_duty_sessions")).rows,
      [{ status: "off_duty", ended_reason: "automatic_cutoff", ended_at: new Date("2026-12-14T13:00:00Z") }]);
    assert.deepEqual((await db.query("select total_hours::text from attendance_records")).rows, [{ total_hours: "4.00" }]);
    await db.exec("set role service_role");
    const change = async (orgId: string, value: string) => (await db.query<{ changed: boolean }>(
      "select set_employee_card_status($1,$2,$3) changed", [orgId, employee, value],
    )).rows[0].changed;
    assert.equal(await change(otherOrg, "archived"), false);
    assert.equal(await change(org, "inactive"), true);
    await assert.rejects(clockIn("2026-12-15T09:00:00Z"), /No active employee/);
    assert.equal(await change(org, "active"), true);
    assert.equal(await change(org, "archived"), true);
    assert.equal(await change(org, "active"), false);
    assert.deepEqual((await db.query("select status, is_active, profile_id from employees")).rows,
      [{ status: "archived", is_active: false, profile_id: profile }]);
    await assert.rejects(db.query("update profiles set is_active = true"), { code: "42501" });
    await assert.rejects(db.query("delete from profiles"), { code: "42501" });
    assert.equal((await db.query("select * from attributed_activity")).rows.length, 1);
  } finally {
    await db.close();
  }
}

async function main() {
  assert.equal(maskEmployeeCnic("12345-1234567-1"), "•••• 5671");
  assert.equal(maskEmployeeCnic(null), null);
  assert.equal(maskEmployeeCnic("1234"), "••••");
  const expiry = "2026-12-24T12:00:00Z";
  const invited = { status: "inactive", invite_status: "pending", invite_expires_at: expiry };
  assert.equal(employeeDirectoryStatus(invited, Date.parse(expiry) - 1), "Pending invite");
  assert.equal(employeeDirectoryStatus(invited, Date.parse(expiry)), "Invite expired");
  assert.equal(employeeDirectoryStatus({ ...invited, status: "active" }, Date.parse(expiry)), "Active");
  assert.equal(monthAfter("2026-12"), "2027-01-01");
  assert.equal(localCalendarDay(new Date(2026, 11, 30, 23, 59)), "2026-12-30");
  // Sales totals: today / this month / last 3 calendar months / all time.
  // Draft, pending-approval, cancelled and void sales never count; a
  // future-dated or dateless sale counts toward all time only.
  assert.deepEqual(employeeSalesTotals([
    { sale_date: "2026-12-30", total_amount: 100, status: "paid" },
    { sale_date: "2026-12-01", total_amount: 200, status: "confirmed" },
    { sale_date: "2026-10-01", total_amount: 400, status: "partially_paid" },
    { sale_date: "2026-09-30", total_amount: 800, status: "paid" },
    { sale_date: "2027-01-05", total_amount: 1600, status: "confirmed" },
    { sale_date: null, created_at: null, total_amount: 3200, status: "paid" },
    { sale_date: "2026-12-30", total_amount: 9999, status: "void" },
    { sale_date: "2026-12-30", total_amount: 9999, status: "cancelled" },
    { sale_date: "2026-12-30", total_amount: 9999, status: "pending_approval" },
    { sale_date: "2026-12-30", total_amount: 9999, status: "draft" },
  ], "2026-12-30"), { today: 100, month: 300, lastThreeMonths: 700, allTime: 6300, invoices: 6 });
  // January: the 3-month window reaches back into the previous year.
  assert.deepEqual(employeeSalesTotals([
    { sale_date: "2026-11-01", total_amount: 50, status: "paid" },
    { sale_date: "2026-10-31", total_amount: 70, status: "paid" },
  ], "2027-01-15"), { today: 0, month: 0, lastThreeMonths: 50, allTime: 120, invoices: 2 });
  const workday = { duty_start: "2026-12-14T09:00:00Z", duty_end: "2026-12-14T13:00:00Z",
    scheduled_start: "2026-12-14T09:00:00Z", scheduled_end: "2026-12-14T13:00:00Z" };
  assert.equal(dayDutyStatus({ ...workday, total_hours: 4 }), "complete");
  assert.equal(dayDutyStatus({ ...workday, total_hours: 3.5 }), "short");
  assert.equal(isScheduledDutyDay("2026-12-20", { working_days: [1, 2, 3, 4, 5] }), false);
  assert.equal(isScheduledDutyDay("2026-12-21", { working_days: [1, 2, 3, 4, 5] }), true);
  assert.equal(isScheduledDutyDay("2026-12-20", null), true);
  assert.deepEqual(employeeSectionGrants({ can_create_sales: true, can_manage_customers: true }), ["customers", "sales", "customer-credit"]);
  assert.deepEqual(employeeSectionGrants({ granted_sections: ["inventory"], can_create_sales: true }), ["inventory"]);
  assert.equal(employeeAccessPayload(["inventory"], {}, { can_manage_inventory: true }).can_manage_inventory, true);
  assert.equal(employeeAccessPayload([], {}, { can_manage_inventory: true }).can_manage_inventory, false);
  const grants = employeeAccessPayload(["employees", "sales", "customer-payments"], { can_create_customer_payments: true });
  assert.ok(grants.granted_sections.includes("sales"));
  assert.ok(!grants.granted_sections.includes("employees"));
  assert.equal(grants.can_create_customer_payments, true);
  await checkMigration();
  console.log("Employee card migration passed: private CNIC, scoped lifecycle, preserved attribution, saved cutoff and attendance history.");
}

void main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
