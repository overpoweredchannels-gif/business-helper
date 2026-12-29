import "./validation-environment";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dutyLocalToUtc, isValidDutyDate } from "../src/lib/attendance/duty-state";
import { ownerOverrideRows, parseOwnerOverride } from "../src/lib/attendance/owner-override";

// Owner attendance override (absent / leave / present time range) and the
// live-tracking movement-date fixes. Pure logic is unit-tested here; the
// route/component wiring is asserted from source.

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// --- dutyLocalToUtc: wall clock in the duty timezone -> UTC instant. ---
assert.equal(dutyLocalToUtc("2026-12-30", "08:00", "Asia/Karachi"), "2026-12-30T03:00:00.000Z");
assert.equal(dutyLocalToUtc("2026-12-30", "16:30", "Asia/Karachi"), "2026-12-30T11:30:00.000Z");
// DST spring-forward gap (America/New_York, 2026-03-08 02:30 does not exist).
assert.equal(dutyLocalToUtc("2026-03-08", "02:30", "America/New_York"), null);
assert.equal(dutyLocalToUtc("2026-02-30", "08:00", "Asia/Karachi"), null, "not a real date");
assert.equal(dutyLocalToUtc("2026-12-30", "24:00", "Asia/Karachi"), null);
assert.equal(dutyLocalToUtc("2026-12-30", "08:00", "Not/AZone"), null);
assert.equal(isValidDutyDate("2026-12-30"), true);
assert.equal(isValidDutyDate("30-12-2026"), false);

// --- parseOwnerOverride. ---
const absent = parseOwnerOverride({ status: "absent", from: "2026-12-28", to: "2026-12-30" });
assert.ok(absent.ok);
assert.deepEqual(absent.plan.dates, ["2026-12-28", "2026-12-29", "2026-12-30"]);

const leave = parseOwnerOverride({ status: "leave", from: "2026-12-30" });
assert.ok(leave.ok);
assert.deepEqual(leave.plan.dates, ["2026-12-30"], "to defaults to from");

const present = parseOwnerOverride({
  status: "present", from: "2026-12-30", startTime: "09:15", endTime: "17:45", note: "  Forgot to clock in  ",
});
assert.ok(present.ok);
assert.equal(present.plan.note, "Forgot to clock in");

for (const bad of [
  { status: "holiday", from: "2026-12-30" },
  { status: "absent", from: "2026-02-30" },
  { status: "absent", from: "2026-12-30", to: "2026-12-29" },
  { status: "absent", from: "2026-12-01", to: "2027-01-15" }, // > 31 days
  { status: "present", from: "2026-12-30" }, // no time range
  { status: "present", from: "2026-12-30", startTime: "16:00", endTime: "08:00" },
  { status: "present", from: "2026-12-30", startTime: "8am", endTime: "16:00" },
  null,
]) {
  assert.equal(parseOwnerOverride(bad).ok, false, JSON.stringify(bad));
}

// --- ownerOverrideRows. ---
const absentRows = ownerOverrideRows(absent.plan, "Asia/Karachi")!;
assert.equal(absentRows.length, 3);
assert.deepEqual(
  absentRows.map((row) => [row.status, row.duty_start, row.duty_end, row.total_hours]),
  [
    ["absent", null, null, 0],
    ["absent", null, null, 0],
    ["absent", null, null, 0],
  ],
  "absent clears recorded duty times",
);
const presentRows = ownerOverrideRows(present.plan, "Asia/Karachi")!;
assert.equal(presentRows[0].duty_start, "2026-12-30T04:15:00.000Z");
assert.equal(presentRows[0].duty_end, "2026-12-30T12:45:00.000Z");
assert.equal(presentRows[0].total_hours, 8.5);
assert.match(presentRows[0].notes, /Owner override: present — Forgot to clock in/);

// --- Wiring: owner-only card route, future + on-duty guards, audit. ---
const card = read("src/app/api/identity/employees/[id]/card/route.ts");
assert.match(card, /attendance-override/);
assert.match(card, /Attendance cannot be set for a future date/);
assert.match(card, /still on duty/);
assert.match(card, /onConflict: "organization_id,employee_id,date"/);
assert.match(card, /employee_attendance_override/);

const calendar = read("src/components/employees/EmployeeCardViews.tsx");
assert.match(calendar, /<AttendanceOverride employeeId=\{id\}/, "override panel on the owner card");
assert.match(calendar, /absent \? "Absent"/, "absent days are labelled");

// --- Live tracking movement date fixes. ---
const history = read("src/app/api/location/history/route.ts");
assert.match(history, /future date/, "future movement date rejected server-side");
const live = read("src/components/fsm/LiveTrackingView.tsx");
assert.match(live, /historyRequest/, "date changes supersede in-flight loads");
assert.doesNotMatch(live, /loadingHistory\.current\.has/, "no dropped date-change request");
assert.doesNotMatch(live, /noHistory/, "stale last-15-minutes copy gone");
assert.match(live, /No location history found for this employee on \$\{historyDate\}/);
const trace = read("src/components/fsm/TraceModal.tsx");
assert.match(trace, /formatDateTime\(p\.captured_at\)/, "point dates use the regional timezone");

console.log("attendance owner override + movement date tests passed");
