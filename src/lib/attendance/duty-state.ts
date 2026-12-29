// Attendance status-card state (stale-session slice, 11 Dec 2026).
//
// The salesman attendance page used to treat records[0] as "today" with
// no date check, so an employee whose most recent record was an OLD
// open row (duty_start set, duty_end null — e.g. a forgotten clock-out
// months ago) saw "You are on duty" + Clock Out and never a Clock In
// button, even though start_employee_duty would happily start a new
// session (expired sessions auto-close lazily at clock-in, capped at
// the scheduled end — QA-proven 11 Dec 2026).
//
// The card state is therefore derived from TODAY's record only. "Today"
// is the duty-timezone date the RPC stamps on the record:
// tradeos_duty_schedule uses organizations.working_hours->>'timezone',
// defaulting to Asia/Karachi (production_phase8_duty_tracking.sql).
// GET /api/attendance returns that date as an additive `today` field so
// the client never has to guess the timezone.

export interface DutyRecordLike {
  date: string;
  duty_start?: string | null;
  duty_end?: string | null;
  total_hours?: number | null;
}

export type DutyState<T extends DutyRecordLike> =
  | { kind: "not-started" }
  | { kind: "on-duty"; record: T }
  | { kind: "complete"; record: T };

/**
 * Derive the status-card state from the employee's records and today's
 * duty-timezone date (YYYY-MM-DD). Only a record dated today counts:
 * an old open row never blocks Clock In, and an old closed row never
 * reads as "duty complete for today".
 */
export function deriveDutyState<T extends DutyRecordLike>(
  records: readonly T[],
  today: string,
): DutyState<T> {
  const record = records.find((r) => r.date === today);
  if (!record || !record.duty_start) return { kind: "not-started" };
  if (!record.duty_end) return { kind: "on-duty", record };
  return { kind: "complete", record };
}

/**
 * An open row from before today: shown in history as
 * "No clock-out recorded" and never offered a Clock Out button.
 */
export function isStaleOpenRecord(record: DutyRecordLike, today: string): boolean {
  return Boolean(record.duty_start) && !record.duty_end && record.date !== today;
}

/** Mirror of the RPC default: coalesce(nullif(working_hours->>'timezone', ''), 'Asia/Karachi'). */
export function timezoneFromWorkingHours(workingHours: unknown): string {
  if (workingHours && typeof workingHours === "object") {
    const timezone = (workingHours as { timezone?: unknown }).timezone;
    if (typeof timezone === "string" && timezone.trim() !== "") return timezone;
  }
  return "Asia/Karachi";
}

/**
 * Today's date (YYYY-MM-DD) in the given IANA timezone — the same
 * local date tradeos_duty_schedule computes as
 * (p_moment at time zone v_timezone)::date. An unusable timezone name
 * falls back to Asia/Karachi instead of throwing: the RPC would
 * reject such a configuration at clock-in anyway, and the card must
 * still render.
 */
export function dutyToday(timezone: string, now: Date = new Date()): string {
  for (const candidate of [timezone, "Asia/Karachi"]) {
    try {
      // en-CA formats as YYYY-MM-DD.
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: candidate,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(now);
    } catch {
      // Invalid timezone name — try the fallback.
    }
  }
  return now.toISOString().slice(0, 10);
}

export function isScheduledDutyDay(date: string, workingHours: unknown): boolean {
  const days = (workingHours as { working_days?: unknown } | null)?.working_days;
  return !Array.isArray(days) || days.some((day) => Number(day) === new Date(`${date}T00:00:00Z`).getUTCDay());
}

/** Bounds a local calendar day, including days when the UTC offset changes. */
export function dutyDayBounds(date: string, timezone: string): { start: string; end: string } | null {
  const midnight = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date) return null;
  const midnightMinute = midnight.getTime() / 60_000;
  const firstMinuteOf = (day: string, approximate: number) => {
    let lower = approximate - 1440;
    let upper = approximate + 1440;
    while (lower < upper) {
      const middle = Math.floor((lower + upper) / 2);
      if (dutyToday(timezone, new Date(middle * 60_000)) < day) lower = middle + 1;
      else upper = middle;
    }
    return new Date(lower * 60_000).toISOString();
  };
  const nextDay = new Date((midnightMinute + 1440) * 60_000).toISOString().slice(0, 10);
  return { start: firstMinuteOf(date, midnightMinute), end: firstMinuteOf(nextDay, midnightMinute + 1440) };
}

/** True for a real calendar date in YYYY-MM-DD form (rejects 2026-02-30). */
export function isValidDutyDate(date: unknown): date is string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function localDateTimeKey(timezone: string, instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(instant);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

/**
 * UTC instant for a wall-clock date + HH:MM in the duty timezone — the
 * inverse of the (moment at time zone tz) conversion the duty RPC uses.
 * Returns null for an invalid date/time, an unusable timezone, or a local
 * time that does not exist (spring-forward gap). An ambiguous fall-back
 * time resolves to its first occurrence.
 */
export function dutyLocalToUtc(date: string, time: string, timezone: string): string | null {
  if (!isValidDutyDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const target = `${date} ${time}`;
  const approximate = Date.parse(`${date}T${time}:00Z`) / 60_000;
  let lower = approximate - 1440;
  let upper = approximate + 1440;
  try {
    while (lower < upper) {
      const middle = Math.floor((lower + upper) / 2);
      if (localDateTimeKey(timezone, new Date(middle * 60_000)) < target) lower = middle + 1;
      else upper = middle;
    }
    const instant = new Date(lower * 60_000);
    return localDateTimeKey(timezone, instant) === target ? instant.toISOString() : null;
  } catch {
    return null;
  }
}
