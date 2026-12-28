import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { calendarMonthBounds, readEmployeeCalendar } from "../src/lib/attendance/employee-calendar";
import { employeeDisplayName, employeeDirectoryStatus, maskEmployeeCnic } from "../src/lib/identity/employee-card";
import { formatRecordedDate } from "../src/lib/regional/dates";
import { dutyDayBounds } from "../src/lib/attendance/duty-state";

const source = (path: string) => readFileSync(path, "utf8");

async function main() {
  assert.equal(maskEmployeeCnic("98765-4321098-7"), "•••• 0987");
  assert.equal(maskEmployeeCnic("•••• 0987"), "•••• 0987");
  assert.equal(maskEmployeeCnic("1234"), "••••");
  assert.equal(employeeDisplayName("staff-fixture@example.test", "", "FIXTURE02"), "FIXTURE02");
  assert.equal(employeeDisplayName("  Field employee  ", "FIXTURE02"), "Field employee");
  assert.equal(employeeDirectoryStatus({ status: "inactive", invite_status: "pending", invite_expires_at: "2026-12-24T00:00:00Z" }, Date.parse("2026-12-23T00:00:00Z")), "Pending invite");
  assert.match(formatRecordedDate([null, "2026-12-12T04:00:00Z"], "en-PK"), /12[- ]Dec[- ]2026/);
  assert.deepEqual(dutyDayBounds("2026-12-02", "Asia/Karachi"), { start: "2026-12-01T19:00:00.000Z", end: "2026-12-02T19:00:00.000Z" });
  assert.deepEqual(calendarMonthBounds("2026-12"), { start: "2026-12-01", end: "2027-01-01" });
  assert.equal(calendarMonthBounds("2026-13"), null);

  const leave = [{ start_date: "2026-11-30", end_date: "2026-12-02" }];
  const calls: Array<[string, unknown[]]> = [];
  // The query fixture retains all chained filters before supplying the row set.
  const chainDb = { from(table: string) {
    const data = table === "organizations" ? { working_hours: { timezone: "Asia/Karachi" } } : table === "leave_requests" ? leave : [];
    const result = Promise.resolve({ data, error: null });
    const chain: object = new Proxy({}, { get(_, key) {
      if (key === "then") return result.then.bind(result);
      return (...args: unknown[]) => { calls.push([`${table}.${String(key)}`, args]); return chain; };
    } });
    return chain;
  } } as unknown as SupabaseClient;
  const data = await readEmployeeCalendar(chainDb, "org", "employee", "2026-12");
  assert.deepEqual(data?.leave, leave);
  for (const table of ["attendance_records", "leave_requests"]) {
    assert.ok(calls.some(([method, args]) => method === `${table}.eq` && args.join() === "organization_id,org"));
    assert.ok(calls.some(([method, args]) => method === `${table}.eq` && args.join() === "employee_id,employee"));
  }
  assert.ok(calls.some(([method, args]) => method === "leave_requests.eq" && args.join() === "status,approved"));
  assert.ok(calls.some(([method, args]) => method === "leave_requests.gte" && args.join() === "end_date,2026-12-01"));
  assert.ok(calls.some(([method, args]) => method === "leave_requests.lt" && args.join() === "start_date,2027-01-01"));

  assert.match(source("src/app/api/attendance/route.ts"), /readEmployeeCalendar\(supabase, actor.organizationId, emp.id, month\)/);
  const card = source("src/app/api/identity/employees/[id]/card/route.ts");
  assert.match(card, /readEmployeeCalendar\(db, org, employee.id/);
  assert.match(card, /sale_date,created_at,total_amount/);
  const customers = source("src/app/api/customers/route.ts");
  assert.match(customers, /function runPOST[\s\S]*?requireWizardAction\(request, "customers.create", async \(\) => await requireOwner\(request\)\)/);
  assert.match(customers, /export async function POST[\s\S]*?applyCors\(await runPOST\(request\), corsHeadersFor\(request\)\)/);
  const customer = source("src/app/api/customers/[id]/route.ts");
  assert.equal(customer.match(/await requireOwner\(request\)/g)?.length, 2);
  const workspace = source("src/app/page.tsx");
  assert.match(workspace, /if \(sectionId === "customers"\) return false/);
  assert.match(workspace, /window.location.replace\("\/salesman#customers"\)/);
  assert.match(workspace, /if \(authResolving \|\| authLoading \|\| !currentProfile\?\.role/);
  assert.doesNotMatch(workspace, /window.history.replaceState\(\s*null/);
  console.log("Employees batch 3: directory privacy, identity, readable dates, scoped December calendar, customer write guards, and workspace routing passed.");
}

void main().catch(error => { console.error(error); process.exitCode = 1; });
