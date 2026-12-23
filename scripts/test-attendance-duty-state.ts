import "./validation-environment";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  deriveDutyState,
  dutyDayBounds,
  dutyToday,
  isStaleOpenRecord,
  timezoneFromWorkingHours,
  type DutyRecordLike,
} from "../src/lib/attendance/duty-state";
import { messages } from "../src/lib/regional/messages";

// Attendance status-card today-only fix (stale-session slice, 11 Dec
// 2026, Claude revised plan). The page treated records[0] as "today"
// with no date check, so an old open row (forgotten clock-out) hid the
// Clock In button indefinitely. The stale case cannot be reproduced in
// QA on demand, so the derivation is a pure function unit-tested here;
// the route/page wiring is asserted from source, live behaviour by QA.

const TODAY = "2026-12-11";
const rec = (over: Partial<DutyRecordLike>): DutyRecordLike => ({
  date: TODAY,
  duty_start: null,
  duty_end: null,
  total_hours: null,
  ...over,
});
const openToday = rec({ duty_start: "2026-12-11T03:00:00.000Z" });
const closedToday = rec({
  duty_start: "2026-12-11T03:00:00.000Z",
  duty_end: "2026-12-11T11:00:00.000Z",
  total_hours: 8,
});
// The production case: CH1711's 7 Aug open row.
const staleOpen = rec({ date: "2026-08-07", duty_start: "2026-08-06T22:01:54.000Z" });
const staleClosed = rec({
  date: "2026-12-10",
  duty_start: "2026-12-10T03:00:00.000Z",
  duty_end: "2026-12-10T11:00:00.000Z",
  total_hours: 8,
});

async function main(): Promise<void> {
  // --- deriveDutyState: the five card states. ---
  assert.equal(deriveDutyState([], TODAY).kind, "not-started", "fresh employee: Clock In");
  assert.equal(
    deriveDutyState([openToday], TODAY).kind,
    "on-duty",
    "today open: on duty, Clock Out",
  );
  assert.equal(
    deriveDutyState([closedToday], TODAY).kind,
    "complete",
    "today closed: duty complete",
  );
  assert.equal(
    deriveDutyState([staleOpen], TODAY).kind,
    "not-started",
    "stale open only: Clock In (the bug)",
  );
  assert.equal(
    deriveDutyState([staleClosed], TODAY).kind,
    "not-started",
    "stale closed, no today row: Clock In",
  );
  // Stale open UNDER a today row: today still wins, both ways.
  assert.equal(deriveDutyState([openToday, staleOpen], TODAY).kind, "on-duty");
  assert.equal(deriveDutyState([closedToday, staleOpen], TODAY).kind, "complete");
  // Order must not matter (no records[0] assumption).
  assert.equal(deriveDutyState([staleOpen, openToday], TODAY).kind, "on-duty");
  // A today row with no clock-in (absent marker) is not-started.
  assert.equal(deriveDutyState([rec({})], TODAY).kind, "not-started");
  // The returned record is today's, never the stale one.
  const onDuty = deriveDutyState([staleOpen, openToday], TODAY);
  assert.ok(onDuty.kind === "on-duty" && onDuty.record === openToday);

  // --- isStaleOpenRecord: history label, never a Clock Out offer. ---
  assert.equal(isStaleOpenRecord(staleOpen, TODAY), true);
  assert.equal(isStaleOpenRecord(openToday, TODAY), false, "today open is not stale");
  assert.equal(isStaleOpenRecord(staleClosed, TODAY), false, "closed is not stale-open");
  assert.equal(isStaleOpenRecord(rec({ date: "2026-08-07" }), TODAY), false, "no start, not stale-open");

  // --- dutyToday: same local date the RPC stamps. ---
  // 20:30Z is 01:30 next day in Karachi (UTC+5), still same day in UTC.
  const moment = new Date("2026-12-11T20:30:00.000Z");
  assert.equal(dutyToday("Asia/Karachi", moment), "2026-12-12");
  assert.equal(dutyToday("UTC", moment), "2026-12-11");
  assert.equal(dutyToday("Not/AZone", moment), "2026-12-12", "invalid tz falls back, never throws");
  assert.deepEqual(dutyDayBounds("2026-03-08", "America/New_York"), {
    start: "2026-03-08T05:00:00.000Z", end: "2026-03-09T04:00:00.000Z",
  });
  assert.deepEqual(dutyDayBounds("2026-11-01", "America/New_York"), {
    start: "2026-11-01T04:00:00.000Z", end: "2026-11-02T05:00:00.000Z",
  });
  assert.equal(dutyDayBounds("2026-02-30", "Asia/Karachi"), null);

  // --- timezoneFromWorkingHours mirrors the SQL coalesce. ---
  assert.equal(timezoneFromWorkingHours({ timezone: "Europe/Rome" }), "Europe/Rome");
  assert.equal(timezoneFromWorkingHours({ timezone: "" }), "Asia/Karachi");
  assert.equal(timezoneFromWorkingHours({}), "Asia/Karachi");
  assert.equal(timezoneFromWorkingHours(null), "Asia/Karachi");
  assert.equal(timezoneFromWorkingHours("Asia/Karachi"), "Asia/Karachi", "non-object ignored");

  // --- i18n: the history label exists in every locale. ---
  for (const lang of ["en", "es", "it", "ur"] as const) {
    assert.ok(
      messages[lang]["salesman.att.noClockOutRecorded"],
      `salesman.att.noClockOutRecorded present in ${lang}`,
    );
  }

  // --- Wiring: page derives from today, route returns additive today. ---
  const pageSrc = readFileSync("src/app/salesman/attendance/page.tsx", "utf8");
  assert.ok(!pageSrc.includes("const today = records[0]"), "page no longer treats records[0] as today");
  assert.ok(pageSrc.includes("deriveDutyState(records, todayDate"), "page derives card state from today");
  assert.ok(pageSrc.includes("isStaleOpenRecord(r, todayDate)"), "history labels stale open rows");
  const routeSrc = readFileSync("src/app/api/attendance/route.ts", "utf8");
  assert.ok(
    routeSrc.includes("records: data ?? [], today"),
    "GET returns the additive today field",
  );
  assert.ok(
    routeSrc.includes("timezoneFromWorkingHours(organization?.working_hours)"),
    "today comes from the org duty timezone, not a hardcoded zone",
  );

  console.log("attendance duty state: all checks passed");
}

main();
