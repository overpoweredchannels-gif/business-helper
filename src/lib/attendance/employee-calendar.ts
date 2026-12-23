import type { SupabaseClient } from "@supabase/supabase-js";
import { dutyToday, timezoneFromWorkingHours } from "./duty-state";

export const employeeAttendanceColumns = "id,date,status,duty_start,duty_end,scheduled_start,scheduled_end,total_hours";

export function calendarMonthBounds(month: string) {
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [year, mon] = month.split("-").map(Number);
  return { start: `${month}-01`, end: new Date(Date.UTC(year, mon, 1)).toISOString().slice(0, 10) };
}

export async function readEmployeeCalendar(db: SupabaseClient, organizationId: string, employeeId: string, requestedMonth: string) {
  const { data: organization, error: organizationError } = await db.from("organizations").select("working_hours").eq("id", organizationId).single();
  if (organizationError) throw organizationError;
  const today = dutyToday(timezoneFromWorkingHours(organization.working_hours));
  const month = requestedMonth || today.slice(0, 7);
  const bounds = calendarMonthBounds(month);
  if (!bounds) return null;

  const [attendance, leave] = await Promise.all([
    db.from("attendance_records").select(employeeAttendanceColumns).eq("organization_id", organizationId).eq("employee_id", employeeId).gte("date", bounds.start).lt("date", bounds.end).order("date"),
    db.from("leave_requests").select("start_date,end_date").eq("organization_id", organizationId).eq("employee_id", employeeId).eq("status", "approved").gte("end_date", bounds.start).lt("start_date", bounds.end),
  ]);
  if (attendance.error || leave.error) throw new Error("Attendance is unavailable.");
  return { month, today, attendance: attendance.data ?? [], leave: leave.data ?? [] };
}
