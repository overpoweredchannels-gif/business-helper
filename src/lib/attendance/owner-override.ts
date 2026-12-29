// Owner attendance override: the owner corrects one employee's attendance
// for a date (or a short date range) from the employee card — mark absent,
// mark leave, or mark present with an explicit duty time range. Pure
// parsing/planning only; the card route owns auth, the future/active-duty
// guards and the upsert into attendance_records (existing columns only,
// unique on organization_id + employee_id + date).

import { dutyLocalToUtc, isValidDutyDate } from "./duty-state";

export const OWNER_OVERRIDE_STATUSES = ["present", "absent", "leave"] as const;
export type OwnerOverrideStatus = (typeof OWNER_OVERRIDE_STATUSES)[number];

/** One override may span at most a month, so a typo cannot rewrite a year. */
export const OWNER_OVERRIDE_MAX_DAYS = 31;

export interface OwnerOverridePlan {
  status: OwnerOverrideStatus;
  dates: string[];
  startTime: string | null;
  endTime: string | null;
  note: string | null;
}

export type OwnerOverrideParse =
  | { ok: true; plan: OwnerOverridePlan }
  | { ok: false; error: string };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function parseOwnerOverride(body: unknown): OwnerOverrideParse {
  if (!body || typeof body !== "object") return { ok: false, error: "Choose an attendance override." };
  const input = body as Record<string, unknown>;
  const status = input.status;
  if (typeof status !== "string" || !(OWNER_OVERRIDE_STATUSES as readonly string[]).includes(status)) {
    return { ok: false, error: "Choose present, absent or leave." };
  }
  const from = input.from;
  const to = input.to ?? from;
  if (!isValidDutyDate(from) || !isValidDutyDate(to)) {
    return { ok: false, error: "Choose a valid date." };
  }
  if (to < from) return { ok: false, error: "The end date must be on or after the start date." };
  const dates: string[] = [];
  for (
    let cursor = Date.parse(`${from}T00:00:00Z`);
    cursor <= Date.parse(`${to}T00:00:00Z`);
    cursor += 86_400_000
  ) {
    dates.push(new Date(cursor).toISOString().slice(0, 10));
    if (dates.length > OWNER_OVERRIDE_MAX_DAYS) {
      return { ok: false, error: `An override can cover at most ${OWNER_OVERRIDE_MAX_DAYS} days.` };
    }
  }

  let startTime: string | null = null;
  let endTime: string | null = null;
  if (status === "present") {
    if (typeof input.startTime !== "string" || typeof input.endTime !== "string" ||
        !TIME.test(input.startTime) || !TIME.test(input.endTime)) {
      return { ok: false, error: "Choose the duty start and end times." };
    }
    if (input.endTime <= input.startTime) {
      return { ok: false, error: "The duty end time must be after the start time." };
    }
    startTime = input.startTime;
    endTime = input.endTime;
  }

  const note = typeof input.note === "string" && input.note.trim() ? input.note.trim().slice(0, 300) : null;
  return { ok: true, plan: { status: status as OwnerOverrideStatus, dates, startTime, endTime, note } };
}

export interface OwnerOverrideRow {
  date: string;
  status: OwnerOverrideStatus;
  duty_start: string | null;
  duty_end: string | null;
  total_hours: number;
  late_minutes: number;
  early_exit_minutes: number;
  notes: string;
}

/**
 * Attendance rows for the plan in the duty timezone. Absent/leave clear any
 * recorded duty times; present stamps the owner's time range. Scheduled
 * start/end are deliberately left untouched by the upsert so an existing
 * schedule (and complete/short derivation) survives the correction.
 * Returns null when a present time does not exist in the timezone.
 */
export function ownerOverrideRows(plan: OwnerOverridePlan, timezone: string): OwnerOverrideRow[] | null {
  const notes = `Owner override: ${plan.status}${plan.note ? ` — ${plan.note}` : ""}`;
  const rows: OwnerOverrideRow[] = [];
  for (const date of plan.dates) {
    if (plan.status !== "present") {
      rows.push({
        date, status: plan.status, duty_start: null, duty_end: null,
        total_hours: 0, late_minutes: 0, early_exit_minutes: 0, notes,
      });
      continue;
    }
    const dutyStart = dutyLocalToUtc(date, plan.startTime!, timezone);
    const dutyEnd = dutyLocalToUtc(date, plan.endTime!, timezone);
    if (!dutyStart || !dutyEnd) return null;
    const totalHours = Math.round(((Date.parse(dutyEnd) - Date.parse(dutyStart)) / 3_600_000) * 100) / 100;
    rows.push({
      date, status: plan.status, duty_start: dutyStart, duty_end: dutyEnd,
      total_hours: totalHours, late_minutes: 0, early_exit_minutes: 0, notes,
    });
  }
  return rows;
}
