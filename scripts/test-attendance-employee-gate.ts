import "./validation-environment";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decideEmployeeAccess } from "../src/lib/identity/require-employee";
import { regionalUi } from "../src/lib/regional/ui-messages";
import { messages, type MessageKey } from "../src/lib/regional/messages";
import type { ActorContext } from "../src/lib/identity/types";

// Attendance fix, commit 1 (Claude reply 4, option A, 9 Dec 2026):
// /api/attendance uses requireEmployee instead of field_sales /
// location_view. The employee's own clock-in/out and history are a
// default right (6 Dec 2026), not a capability grant. The decision step
// is exercised through the pure decideEmployeeAccess export (same logic
// requireEmployee runs after the employee lookup), and the route shape is
// asserted from source. The employee lookup itself needs a live Supabase;
// it is covered by the QA smoke test instead.

const src = readFileSync("src/app/api/attendance/route.ts", "utf8");

const baseActor: ActorContext = {
  profileId: "profile-1",
  organizationId: "org-1",
  email: "hamza@example.test",
  role: "salesman",
  isOwner: false,
  isActive: true,
  permissions: [],
};
const ownerActor: ActorContext = {
  ...baseActor,
  role: "owner",
  isOwner: true,
};
const activeRow = { id: "emp-1", status: "active", is_active: true };

async function main(): Promise<void> {
  // --- No field_sales / location_view gates remain. ---
  assert.ok(!src.includes("field_sales"), "field_sales gate is gone from /api/attendance");
  assert.ok(!src.includes("location_view"), "location_view gate is gone from /api/attendance");
  assert.ok(!src.includes("requirePermission"), "requirePermission is gone from /api/attendance");

  // --- requireEmployee is used: GET with allowOwnerWithoutRecord, POST without options. ---
  assert.ok(
    /requireEmployee\(request, \{\s*allowOwnerWithoutRecord: true/.test(src),
    "GET uses requireEmployee with allowOwnerWithoutRecord",
  );
  assert.ok(
    /requireEmployee\(request, \{\s*shadow: \{[^}]*action: "attendance.record_own"/.test(src),
    "POST uses requireEmployee with no options",
  );
  assert.ok(
    src.includes('from "@/lib/identity/require-employee"'),
    "route imports requireEmployee",
  );

  // --- The gate failure is returned with its own status and reason text. ---
  assert.ok(
    src.includes("error: check.reason }, { status: check.status }"),
    "not-allowed answers carry the requireEmployee reason and status",
  );

  // --- POST without an active employee row is 403 with the reason text. ---
  // (POST calls requireEmployee with no options, so the owner is blocked
  // the same way as any employee without a row — option A.)
  assert.deepEqual(
    decideEmployeeAccess(ownerActor, null, null),
    { allowed: false, status: 403, reason: "Active employee record required" },
    "POST: owner without an employee row gets 403",
  );
  assert.deepEqual(
    decideEmployeeAccess(baseActor, null, null),
    { allowed: false, status: 403, reason: "Active employee record required" },
    "POST: employee without an employee row gets 403",
  );
  assert.deepEqual(
    decideEmployeeAccess(baseActor, { id: "e", status: "inactive", is_active: true }, null),
    { allowed: false, status: 403, reason: "Active employee record required" },
    "POST: employee with an inactive row gets 403",
  );

  // --- GET for an owner without a row is allowed (employee null). ---
  assert.deepEqual(
    decideEmployeeAccess(ownerActor, null, null, { allowOwnerWithoutRecord: true }),
    { allowed: true, employee: null },
    "GET: owner without an employee row is allowed with employee null",
  );

  // --- An active employee with zero permissions is allowed (no grant needed). ---
  assert.deepEqual(
    decideEmployeeAccess({ ...baseActor, permissions: [] }, activeRow, null),
    { allowed: true, employee: activeRow },
    "active employee with zero permissions is allowed",
  );

  // --- GET keeps its null check, returning an empty list with no error. ---
  assert.ok(
    src.includes('if (!emp) {\n    return NextResponse.json({ ok: true, records: [] });'),
    "GET null check returns an empty list with no error",
  );

  // --- GET scopes the query to the caller's own employee row. ---
  // emp comes from requireEmployee (destructured from the check), so the
  // query can only ever return the caller's own rows now that the
  // location_view gate is gone (Claude reply 5, check 1).
  assert.ok(
    src.includes("const { actor, employee: emp, supabase } = check;"),
    "GET uses the employee from requireEmployee",
  );
  assert.ok(
    src.includes('.eq("employee_id", emp.id)'),
    "GET query filters by the caller's own employee id",
  );

  // --- POST's dead missing-row 400 is gone. ---
  // Slice from handlePost, not the thin POST wrapper at the end of the
  // file: commit 2 restructured the route so the body lives in handlePost
  // (the wrapper is just `return withCors(request, handlePost)`).
  const postSrc = src.slice(src.indexOf("async function handlePost"));
  assert.ok(!postSrc.includes("if (!emp)"), "POST has no missing-row check");
  assert.ok(
    !postSrc.includes("No employee record linked to this profile"),
    "POST has no 'No employee record linked to this profile' 400",
  );

  // --- Nothing is read from the body except action / latitude / longitude. ---
  const bodyProps = [...postSrc.matchAll(/body\.(\w+)/g)].map((m) => m[1]);
  assert.ok(bodyProps.length > 0, "POST reads the body");
  for (const prop of bodyProps) {
    assert.ok(
      ["action", "latitude", "longitude"].includes(prop),
      `POST reads only action/latitude/longitude from the body, not body.${prop}`,
    );
  }

  // --- Commit 3: the Attendance nav item + locale key exist in all 4 locales. ---
  // RegionalUiKey = keyof typeof en, so typecheck already enforces parity
  // across locales; this is the runtime check that the key and its
  // translations are actually there (no test enforced locale parity before).
  assert.equal(regionalUi.en["salesman.nav.attendance"], "Attendance", "EN has salesman.nav.attendance");
  assert.equal(regionalUi.es["salesman.nav.attendance"], "Asistencia", "ES has salesman.nav.attendance");
  assert.equal(regionalUi.it["salesman.nav.attendance"], "Presenze", "IT has salesman.nav.attendance");
  assert.equal(regionalUi.ur["salesman.nav.attendance"], "حاضری", "UR has salesman.nav.attendance");
  const layoutSrc = readFileSync("src/components/salesman/SalesmanLayout.tsx", "utf8");
  assert.ok(
    layoutSrc.includes('{ href: "/salesman/attendance", label: ui(\'salesman.nav.attendance\'), icon: Clock }'),
    "SalesmanLayout has the always-visible Attendance nav item",
  );
  assert.ok(
    layoutSrc.indexOf('"/salesman/leave"') < layoutSrc.indexOf('"/salesman/attendance"'),
    "Attendance nav item sits after the Leave item",
  );

  // --- Commit 4: load error state, load-banner Retry, code-1 hint + retry. ---
  // (Claude reply 6.) messages.ts imports only a type from settings, so
  // importing `messages` here is side-effect free, same as regionalUi.
  const pageSrc = readFileSync("src/app/salesman/attendance/page.tsx", "utf8");

  // The empty-state text renders only when the load succeeded and the list
  // is empty — never on a failed load (the banner explains that instead).
  assert.ok(
    pageSrc.includes("const [loadError, setLoadError] = useState(false)"),
    "page tracks a loadError state",
  );
  assert.ok(
    (pageSrc.match(/setLoadError\(true\)/g) ?? []).length === 2,
    "loadError is set on both load failure paths (not-ok response and catch)",
  );
  assert.ok(
    pageSrc.includes("!loadError && records.length === 0"),
    "empty-state text is gated on !loadError",
  );
  assert.ok(
    pageSrc.includes("onClick={() => load()}"),
    "load banner has a Retry button that re-runs load()",
  );

  // The hint key exists in all 4 locales (MessageKey = keyof typeof en, so
  // typecheck enforces parity; this is the runtime check of the values).
  // getBrowserLocationErrorMessage is NOT localized — it returns hardcoded
  // English strings — so the hint follows the page's own error-string
  // mechanism instead: a DeferredMessage key rendered via renderDeferred.
  assert.equal(
    messages.en["salesman.att.locationBlockedHint"],
    "Location is blocked for this site. Allow location in your browser's site settings (lock icon next to the address) or your device's location settings, then tap Retry.",
    "EN has salesman.att.locationBlockedHint",
  );
  assert.equal(
    messages.es["salesman.att.locationBlockedHint"],
    "La ubicación está bloqueada para este sitio. Permite la ubicación en los ajustes del sitio de tu navegador (icono del candado junto a la dirección) o en los ajustes de ubicación de tu dispositivo, y luego toca Reintentar.",
    "ES has salesman.att.locationBlockedHint",
  );
  assert.equal(
    messages.it["salesman.att.locationBlockedHint"],
    "La posizione è bloccata per questo sito. Consenti la posizione nelle impostazioni del sito del browser (icona del lucchetto accanto all'indirizzo) o nelle impostazioni di posizione del dispositivo, poi tocca Riprova.",
    "IT has salesman.att.locationBlockedHint",
  );
  assert.equal(
    messages.ur["salesman.att.locationBlockedHint"],
    "اس سائٹ کے لیے لوکیشن بلاک ہے۔ اپنے براؤزر کی سائٹ سیٹنگز (ایڈریس کے ساتھ لاک آئیکن) یا اپنے ڈیوائس کی لوکیشن سیٹنگز میں لوکیشن کی اجازت دیں، پھر دوبارہ کوشش کریں۔",
    "UR has salesman.att.locationBlockedHint",
  );
  assert.equal(messages.en["salesman.att.retry"], "Retry", "EN has salesman.att.retry");
  assert.equal(messages.es["salesman.att.retry"], "Reintentar", "ES has salesman.att.retry");
  assert.equal(messages.it["salesman.att.retry"], "Riprova", "IT has salesman.att.retry");
  assert.equal(messages.ur["salesman.att.retry"], "دوبارہ کوشش کریں", "UR has salesman.att.retry");

  // The hint is shown only for location denial (code 1): the catch detects
  // err.code === 1 before the message mapping, setShowLocationHint(true)
  // appears exactly once (in that branch), and the hint JSX is gated on
  // the flag. Codes 2/3 keep their mapped messages with no hint.
  assert.ok(
    pageSrc.indexOf("errCode === 1") < pageSrc.indexOf("getBrowserLocationErrorMessage(err)"),
    "code-1 detection runs before the message mapping in the clock() catch",
  );
  assert.ok(
    (pageSrc.match(/setShowLocationHint\(true\)/g) ?? []).length === 1,
    "the hint flag is set in exactly one place — the code-1 branch",
  );
  assert.ok(
    pageSrc.includes("{showLocationHint && ("),
    "the hint renders only when the code-1 flag is set",
  );
  assert.ok(
    pageSrc.includes('renderDeferred(t, { key: \'salesman.att.locationBlockedHint\' })'),
    "the hint renders the localized key",
  );
  assert.ok(
    pageSrc.includes("const [lastClockAction, setLastClockAction]"),
    "page stores the last clock action for the hint Retry",
  );
  assert.ok(
    pageSrc.includes("clock(lastClockAction)"),
    "hint Retry re-runs the stored clock action",
  );

  // --- Commit 5: the ledger route returns recent.attendance (Claude reply 7, option A). ---
  // Same endpoint it already queries, same window as the aggregates
  // (current calendar month, max 31, no new limit), explicit whitelist.
  const ledgerSrc = readFileSync("src/app/api/identity/employees/[id]/ledger/route.ts", "utf8");

  // recent.attendance is present in the response.
  assert.ok(
    ledgerSrc.includes("attendance: recentAttendance,"),
    "ledger response returns recent.attendance",
  );
  // The mapping is an explicit whitelist: id, date, status, duty_start,
  // duty_end, total_hours ONLY — never a spread row, never select('*').
  assert.ok(
    ledgerSrc.includes(
      "  const recentAttendance = [...attendance]\n" +
      '    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())\n' +
      "    .map((a) => ({\n" +
      "      id: a.id,\n" +
      "      date: a.date,\n" +
      "      status: a.status,\n" +
      "      duty_start: a.duty_start,\n" +
      "      duty_end: a.duty_end,\n" +
      "      total_hours: a.total_hours,\n" +
      "    }));",
    ),
    "recent.attendance is mapped through the six-field whitelist, newest first",
  );
  // No location fields anywhere in the route: staff_duty_sessions.notes
  // holds "Duty start lat:…, lng:…" and attendance_records.notes may
  // hold similar text, so no notes column and no coordinates may pass
  // through this response while no purge exists (ledger row 98).
  // (The route comment is worded to avoid these literals, so a
  // whole-file check is a real tripwire, not a comment match.)
  assert.ok(!ledgerSrc.includes("notes"), "ledger route returns no notes field");
  assert.ok(!ledgerSrc.includes("latitude"), "ledger route returns no latitude");
  assert.ok(!ledgerSrc.includes("longitude"), "ledger route returns no longitude");
  assert.ok(!ledgerSrc.includes("select('*')"), "ledger route never selects '*'");
  assert.ok(
    ledgerSrc.includes('.select("id, status, duty_start, duty_end, total_hours, date")'),
    "attendance query selects the six whitelist fields only",
  );
  // The query window is unchanged: current calendar month, no new limit.
  assert.ok(
    ledgerSrc.includes('.gte("date", monthStartStr)'),
    "attendance query still covers the current calendar month",
  );
  // The aggregates stay byte-identical: the computation block is
  // unchanged, and recentAttendance is built from a copy AFTER the
  // aggregates, so the array they were computed from is untouched.
  assert.ok(
    ledgerSrc.includes(
      "  const attendanceDays = attendance.length;\n" +
      '  const attendancePresent = attendance.filter((a) => a.status === "present").length;\n' +
      '  const attendanceLate = attendance.filter((a) => a.status === "late").length;\n' +
      '  const attendanceAbsent = attendance.filter((a) => a.status === "absent").length;\n' +
      '  const attendanceLeave = attendance.filter((a) => a.status === "leave").length;\n' +
      "  const totalHours = attendance.reduce((sum, a) => sum + Number(a.total_hours ?? 0), 0);",
    ),
    "attendance aggregate computation is unchanged",
  );
  assert.ok(
    ledgerSrc.includes(
      "      attendance: {\n" +
      "        days: attendanceDays,\n" +
      "        present: attendancePresent,\n" +
      "        late: attendanceLate,\n" +
      "        absent: attendanceAbsent,\n" +
      "        leave: attendanceLeave,\n" +
      "        totalHours,\n" +
      "      },",
    ),
    "aggregates.attendance object is unchanged",
  );
  assert.ok(
    ledgerSrc.indexOf("const recentAttendance") > ledgerSrc.indexOf("const totalHours = attendance.reduce"),
    "recent.attendance is built after the aggregates, from a copy",
  );
  // The auth gate stays exactly as it is: owner-controlled visibility
  // is unchanged by the additive field.
  assert.ok(
    ledgerSrc.includes('requirePermission(request, "administration")'),
    "ledger auth gate is unchanged",
  );
  // The other consumer ignores the extra field: manager/team/[id] only
  // reads aggregates.attendance and recent.sales/visits/collections.
  const managerTeamSrc = readFileSync("src/app/manager/team/[id]/page.tsx", "utf8");
  assert.ok(
    !managerTeamSrc.includes("recent.attendance"),
    "manager/team/[id] ignores the additive recent.attendance field",
  );

  // --- Commit 6: the ledger per-record attendance table (Claude reply 7, option A). ---
  const profileSrc = readFileSync("src/components/employees/EmployeeProfileView.tsx", "utf8");

  // LedgerData carries the optional recent.attendance rows (same
  // six-field shape the route returns).
  assert.ok(
    profileSrc.includes(
      "attendance?: Array<{ id: string; date: string; status: string; duty_start: string | null; duty_end: string | null; total_hours: number | null }>",
    ),
    "LedgerData has optional recent.attendance",
  );
  assert.ok(
    profileSrc.includes("const attendanceRows = recent.attendance ?? [];"),
    "table reads recent.attendance with an empty fallback",
  );
  // The table renders duty_start, duty_end and total_hours.
  assert.ok(profileSrc.includes("t('team.attendanceTable')"), "attendance table is rendered");
  assert.ok(profileSrc.includes("row.duty_start"), "table renders duty_start");
  assert.ok(profileSrc.includes("row.duty_end"), "table renders duty_end");
  assert.ok(profileSrc.includes("row.total_hours"), "table renders total_hours");
  // An open session shows "On duty": duty_end null AND a clock-in
  // exists. A row with no clock-in at all (duty_start null, e.g. an
  // absent/leave row) shows "—" instead — the plan's "duty_end null"
  // is the open-session test only when a clock-in happened; flagged
  // for Claude in the diff summary.
  assert.ok(
    profileSrc.includes(
      `row.duty_end ? formatTime(row.duty_end) : row.duty_start ? t('team.attendanceOnDuty') : "—"`,
    ),
    "open session (clocked in, not out) shows On duty; no clock-in shows —",
  );
  // Empty month shows the plain line; the table is labelled with the month.
  assert.ok(profileSrc.includes("attendanceRows.length === 0"), "empty month is detected");
  assert.ok(profileSrc.includes("t('team.attendanceEmpty')"), "empty month shows the plain line");
  assert.ok(
    profileSrc.includes('toLocaleDateString(undefined, { month: "long", year: "numeric" })'),
    "table is labelled with the current month",
  );
  // Header keys exist in all 4 locales (MessageKey = keyof typeof en,
  // so typecheck enforces parity; this is the runtime value check,
  // same style as commit 4).
  const attendanceKeys: Array<[MessageKey, string, string, string, string]> = [
    ["team.attendanceTable", "Attendance", "Asistencia", "Presenze", "حاضری"],
    ["team.attendanceDate", "Date", "Fecha", "Data", "تاریخ"],
    ["team.attendanceIn", "In", "Entrada", "Entrata", "آمد"],
    ["team.attendanceOut", "Out", "Salida", "Uscita", "خروج"],
    ["team.attendanceHours", "Hours", "Horas", "Ore", "گھنٹے"],
    ["team.attendanceOnDuty", "On duty", "De servicio", "In servizio", "ڈیوٹی پر"],
    ["team.attendanceEmpty", "No attendance this month", "Sin asistencia este mes", "Nessuna presenza questo mese", "اس مہینے کوئی حاضری نہیں"],
  ];
  for (const [key, en, es, it, ur] of attendanceKeys) {
    assert.equal(messages.en[key], en, `EN has ${key}`);
    assert.equal(messages.es[key], es, `ES has ${key}`);
    assert.equal(messages.it[key], it, `IT has ${key}`);
    assert.equal(messages.ur[key], ur, `UR has ${key}`);
  }
  // The status badge reuses the salesman page's status vocabulary
  // (salesman.att.status.*), with the same fallback for unknown values.
  assert.ok(
    profileSrc.includes("t('salesman.att.status.present')"),
    "status badge reuses the salesman status labels",
  );
  assert.ok(
    profileSrc.includes('status.replace("_", " ")'),
    "status badge falls back to the raw status text",
  );

  // --- Commit 7: the attendance route whitelists its selects (Claude reply 10, row 98). ---
  // The pre-merge grep found three select("*") calls returning the full
  // row — including the free-text column, which start_employee_duty fills
  // with "Duty start lat:…, lng:…" — to the calling employee. The page
  // only ever reads id/date/status/duty_start/duty_end/total_hours
  // (its AttendanceRecord type), and the POST response is read only for
  // total_hours, so the whitelist is exactly those six fields, the same
  // shape as the ledger's recent.attendance (commit 5). The comment above
  // the GET select is worded to avoid the star-select and free-text
  // literals, so the whole-file checks below are real tripwires, not
  // comment matches.
  assert.ok(!src.includes('.select("*")'), "attendance route never selects '*'");
  assert.ok(!src.includes("notes"), "attendance route returns no notes field");
  const whitelistSelects = src.match(/\.select\("id, date, status, duty_start, duty_end, total_hours"\)/g) ?? [];
  assert.equal(
    whitelistSelects.length,
    3,
    "GET and both POST re-fetches select the six-field whitelist",
  );
  assert.ok(
    src.includes(
      '  let query = supabase\n' +
      '    .from("attendance_records")\n' +
      '    .select("id, date, status, duty_start, duty_end, total_hours")',
    ),
    "GET selects the six-field whitelist",
  );
  // Both POST re-fetches select the same whitelist (one per action).
  const postSrcForSelects = src.slice(src.indexOf("async function handlePost"));
  assert.equal(
    (postSrcForSelects.match(/\.select\("id, date, status, duty_start, duty_end, total_hours"\)/g) ?? []).length,
    2,
    "clock_in and clock_out re-fetches each select the six-field whitelist",
  );
  // The page needs nothing outside the whitelist: its record type is
  // exactly the six fields, and it never reads the free-text column.
  assert.ok(
    pageSrc.includes(
      "interface AttendanceRecord {\n" +
      "  id: string;\n" +
      "  date: string;\n" +
      "  status: string;\n" +
      "  duty_start?: string | null;\n" +
      "  duty_end?: string | null;\n" +
      "  total_hours?: number | null;\n" +
      "}",
    ),
    "page record type is exactly the six whitelist fields",
  );
  assert.ok(!pageSrc.includes("notes"), "attendance page never reads the notes field");

  console.log("PASS: /api/attendance employee gate (commit 1, option A)");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
