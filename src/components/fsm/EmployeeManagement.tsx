"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Archive, ArrowUpRight, Plus, Radio } from "lucide-react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { SaveFeedbackToast, type SaveFeedback } from "@/components/settings/SaveFeedbackToast";
import { CardDialog, CardError, EmployeeAvatar, control, input, primary } from "@/components/employees/CardControls";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { dayDutyStatus, employeeDirectoryStatus, maskEmployeeCnic } from "@/lib/identity/employee-card";
import { readApiResponse } from "@/lib/tradeos/safe-json";
import type { Employee } from "@/lib/tradeos/types";

type Attendance = Parameters<typeof dayDutyStatus>[0] & { employee_id: string; status: string };
type Session = { profile_id: string; status: string; scheduled_end_at: string | null; ended_at: string | null; ended_reason: string | null };
type Directory = { employees: Employee[]; territories: { id: string; name: string }[]; attendance: Attendance[]; sessions: Session[]; leaveEmployeeIds: string[]; organizationName?: string; workingToday?: boolean };
export type EmployeeCardRecord = Employee & { territoryName?: string; organizationName?: string };

function dutyBadge(employee: Employee, attendance: Attendance | undefined, session: Session | undefined, onLeave: boolean, workingToday: boolean, now: number) {
  if (employee.status !== "active" || employee.is_active === false) return null;
  if (session?.status === "on_duty") {
    return session.scheduled_end_at && Date.parse(session.scheduled_end_at) <= now
      ? { label: "Duty exceeded · still working", tone: "text-destructive bg-destructive-bg" }
      : { label: "On duty", tone: "text-success bg-success/10" };
  }
  if (onLeave || attendance?.status === "leave") return { label: "On leave", tone: "text-body bg-muted" };
  if (!workingToday && !attendance?.duty_start) return { label: "Day off", tone: "text-body bg-muted" };
  if (!attendance?.duty_start) return { label: "Duty not started", tone: "text-destructive bg-destructive-bg" };
  if (session?.ended_reason === "automatic_cutoff" && session.ended_at === attendance.duty_end) {
    return { label: "Duty auto-stopped", tone: "text-warning-text bg-warning/10" };
  }
  const result = dayDutyStatus(attendance);
  const label = { working: "Still working", complete: "Duty complete", short: "Duty hours short", recorded: "Duty recorded", "not-started": "Duty not started" }[result];
  return { label, tone: result === "short" ? "text-warning-text bg-warning/10" : "text-body bg-muted" };
}

export default function EmployeeManagement({ onOpen, onSaved, visible }: {
  onOpen: (employee: EmployeeCardRecord) => void;
  onSaved: () => void;
  visible: boolean;
}) {
  const { t } = useRegional();
  const [data, setData] = useState<Directory | null>(null);
  const [error, setError] = useState(false);
  const [archived, setArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All statuses");
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<Employee | null>(null);
  const openRequest = useRef(false);
  const [now, setNow] = useState(() => Date.now());
  const version = useRef(0);
  const load = useCallback(async () => {
    const request = ++version.current;
    try {
      const url = archived ? "/api/identity/employees?cards=1&archived=1" : "/api/identity/employees?cards=1";
      const result = await readApiResponse(await cloudFetch(url), "Could not load employees.");
      if (request !== version.current) return;
      if (!Array.isArray(result.employees)) throw new Error("Employee list is missing.");
      setData({ ...result, employees: result.employees, territories: result.territories ?? [], attendance: result.attendance ?? [], sessions: result.sessions ?? [], leaveEmployeeIds: result.leaveEmployeeIds ?? [] } as Directory);
      setNow(Date.now());
      setError(false);
    } catch {
      if (request === version.current) setError(true);
    }
  }, [archived]);
  useEffect(() => {
    if (!visible) return;
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 30_000);
    return () => { ++version.current; window.clearInterval(timer); };
  }, [load, visible]);

  const employees = data?.employees ?? [];
  const pending = employees.filter((employee) => employeeDirectoryStatus(employee, now) === "Pending invite").length;
  const territoryById = new Map(data?.territories.map(({ id, name }) => [id, name]));
  const query = search.trim().toLocaleLowerCase();
  const matches = employees.filter((employee) =>
    (filter === "All statuses" || employeeDirectoryStatus(employee, now) === filter) &&
    [employee.full_name, employee.designation?.replaceAll("_", " "), employee.login_id, employee.employee_id,
      employee.phone, territoryById.get(employee.assigned_territory_id ?? "")]
      .some((value) => value?.toLocaleLowerCase().includes(query)));
  async function openEmployee(employee: Employee) {
    if (openRequest.current) return;
    openRequest.current = true;
    setOpening(employee.id);
    setOpenError(null);
    try {
      const result = await readApiResponse(await cloudFetch(`/api/identity/employees/${encodeURIComponent(employee.id)}`), "Could not open the employee profile.");
      if (result.employee?.id !== employee.id) throw new Error();
      onOpen({ ...result.employee, territoryName: result.territoryName ?? territoryById.get(result.employee.assigned_territory_id ?? ""), organizationName: data?.organizationName });
    } catch {
      setOpenError(employee);
    } finally {
      openRequest.current = false;
      setOpening(null);
    }
  }
  const attendanceByEmployee = new Map(data?.attendance.map((record) => [record.employee_id, record]));
  const onLeave = new Set(data?.leaveEmployeeIds);
  const sessionByProfile = new Map<string, Session>();
  for (const session of data?.sessions ?? []) if (!sessionByProfile.has(session.profile_id)) sessionByProfile.set(session.profile_id, session);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 tabIndex={-1} className="font-heading text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">{archived ? "Archived employees" : t('sections.employees')}</h1>
          {data && <p className="mt-1 text-sm text-body">{matches.length === employees.length ? employees.length : `${matches.length} of ${employees.length}`} {employees.length === 1 ? "profile" : "profiles"}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={control} disabled={Boolean(opening)} onClick={() => { ++version.current; setData(null); setError(false); setOpenError(null); setSearch(""); setFilter("All statuses"); setArchived(!archived); }}>
            <Archive aria-hidden className="size-4" /> {archived ? "Employees" : "Archive"}
          </button>
          {!archived && (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={primary} onClick={() => setAdding(true)}>
                <Plus aria-hidden className="size-4" /> {t('fsm.employees.addNewEmployee')}
              </button>
              {(pending > 0 || filter === "Pending invite") && <button type="button" className={control} aria-controls="employee-directory-results" aria-pressed={filter === "Pending invite"}
                onClick={() => { setSearch(""); setFilter(filter === "Pending invite" ? "All statuses" : "Pending invite"); }}>
                {pending} {pending === 1 ? "invite awaiting acceptance" : "invites awaiting acceptance"}
              </button>}
            </div>
          )}
        </div>
      </header>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid min-w-44 flex-1 gap-1 text-sm font-medium">Search employees
          <input type="search" className={input} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, profile ID, phone or territory" />
        </label>
        {!archived && <label className="grid min-w-40 gap-1 text-sm font-medium">Status
          <select className={input} value={filter} onChange={(event) => setFilter(event.target.value)}>
            {["All statuses", "Active", "Pending invite", "Invite expired", "Not invited", "Inactive"].map((status) => <option key={status}>{status}</option>)}
          </select>
        </label>}
      </div>
      {error && <CardError text={t('fsm.employees.loadEmployeesFailed')} onRetry={load} />}
      {openError && <CardError text="Could not open the employee profile." onRetry={() => void openEmployee(openError)} />}
      {!data && !error && <div role="status" className="space-y-3">
        <p className="text-sm text-body">{t('fsm.employees.loadingEmployees')}</p>
        <div aria-hidden className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((slot) => <div key={slot} className="h-36 rounded-2xl border border-border bg-muted motion-safe:animate-pulse" />)}
        </div>
      </div>}
      {data && !employees.length && <p className="rounded-2xl border border-dashed border-border p-6 text-sm text-body">{archived ? "No archived employees." : t('fsm.employees.noProfilesFound')}</p>}
      {!!employees.length && !matches.length && <p role="status" className="rounded-2xl border border-dashed border-border p-6 text-sm text-body">No employees match this search and status.</p>}
      <ul id="employee-directory-results" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {matches.map((employee) => {
          const area = territoryById.get(employee.assigned_territory_id ?? "");
          const duty = dutyBadge(employee, attendanceByEmployee.get(employee.id), sessionByProfile.get(employee.profile_id ?? ""), onLeave.has(employee.id), data?.workingToday !== false, now);
          const status = employeeDirectoryStatus(employee, now);
          return (
            <li key={employee.id}>
              <button type="button" data-employee-id={employee.id} disabled={Boolean(opening)} aria-busy={opening === employee.id} onClick={() => void openEmployee(employee)}
                className="group flex h-full min-h-11 w-full flex-col gap-4 rounded-2xl border border-border bg-card p-4 text-start text-foreground shadow-workspace-card transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-workspace-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transform-none sm:p-5">
                <div className="flex w-full items-start gap-3">
                  <EmployeeAvatar name={employee.full_name} image={employee.photo_url} />
                  <div className="min-w-0 flex-1">
                    <h2 className="break-words text-base font-semibold tracking-tight sm:text-lg"><bdi>{employee.full_name}</bdi></h2>
                    <p className="text-sm capitalize text-body">{employee.designation?.replaceAll("_", " ")}</p>
                    <span className="mt-1 inline-block rounded-full bg-muted px-2 py-0.5 text-xs font-medium capitalize">{status}</span>
                  </div>
                  <ArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
                </div>
                <dl className="grid w-full grid-cols-2 gap-x-2 gap-y-2 border-t border-border pt-3 text-sm">
                  {[
                    ["Territory", area], ["Joined", employee.joining_date],
                    ["CNIC", maskEmployeeCnic(employee.cnic)], ["Phone", employee.phone], ["Profile ID", employee.login_id],
                  ].map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs text-body">{label}</dt><dd className="break-words font-medium tabular-nums"><bdi>{value || "—"}</bdi></dd></div>)}
                </dl>
                {duty && <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${duty.tone}`}><Radio aria-hidden className="size-3.5" />{duty.label}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {adding && (
        <CardDialog title={t('fsm.employees.addNewEmployee')} onClose={() => setAdding(false)}>
          <p className="mb-4 text-sm text-body">The employee becomes active after they accept their invitation. The invitation includes their Profile ID.</p>
          <EmployeeDetailsForm onCancel={() => setAdding(false)} onSaved={() => {
            setAdding(false);
            onSaved();
            void load();
          }} />
        </CardDialog>
      )}
    </div>
  );
}

const editableFields = {
  full_name: "Full name", phone: "Phone", cnic: "CNIC", email: "Email",
  department: "Department", joining_date: "Joining date", employee_id: "Employee ID", photo_url: "Photo URL",
};

export function EmployeeDetailsForm({ employee, onCancel, onSaved }: {
  employee?: Employee; onCancel?: () => void; onSaved: (employee: Employee) => void;
}) {
  const { t } = useRegional();
  const [fields, setFields] = useState(() => Object.fromEntries(Object.keys(editableFields).map((key) => [key, employee?.[key as keyof typeof editableFields] ?? ""])));
  const [designation, setDesignation] = useState<Employee["designation"]>(employee?.designation ?? "salesman");
  const [saving, setSaving] = useState(false);
  const [errorFeedback, setErrorFeedback] = useState<SaveFeedback | null>(null);
  const operation = useRef<string | null>(null);
  const busy = useRef(false);
  const hasChanges = !employee || designation !== employee.designation || Object.entries(fields).some(([key, value]) => value !== (employee[key as keyof typeof editableFields] ?? ""));
  async function save() {
    if (busy.current || !hasChanges || !fields.full_name.trim()) return;
    busy.current = true;
    setSaving(true);
    setErrorFeedback(null);
    let savedEmployee: Employee;
    try {
      if (!employee) operation.current ??= crypto.randomUUID();
      const response = await cloudFetch(employee ? `/api/identity/employees/${employee.id}` : "/api/identity/employees", {
        method: employee ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, designation, ...(!employee ? { save_id: operation.current } : {}) }),
      });
      const result = await readApiResponse(response, t('fsm.employees.saveFailed'));
      if (!result.employee) throw new Error();
      savedEmployee = result.employee;
    } catch {
      setErrorFeedback({ id: Date.now(), kind: "error", message: t('fsm.employees.saveFailed') });
      return;
    } finally {
      busy.current = false;
      setSaving(false);
    }
    onSaved(savedEmployee);
  }
  return (
    <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2">
        {Object.entries(editableFields).map(([key, label]) => (
          <label key={key} className={`grid gap-1 text-sm font-medium ${key === "full_name" ? "sm:col-span-2" : ""}`}>
            {label}
            <input className={input} required={key === "full_name"} type={key === "joining_date" ? "date" : key === "email" ? "email" : key === "phone" ? "tel" : "text"}
              value={fields[key]} onChange={(event) => setFields({ ...fields, [key]: event.target.value })} />
          </label>
        ))}
        <label className="grid gap-1 text-sm font-medium">
          {t('fsm.employees.designation')}
          <select className={input} value={designation} onChange={(event) => setDesignation(event.target.value as Employee["designation"])}>
            {["salesman", "delivery_rider", "field_officer", "collection_officer", "supervisor", "manager", "owner"].map((value) => (
              <option key={value} value={value}>{value.replaceAll("_", " ")}</option>
            ))}
          </select>
        </label>
        <div className="mt-2 flex flex-wrap justify-end gap-2 sm:col-span-2">
          {onCancel && <button className={control} type="button" onClick={onCancel}>{t('common.cancel')}</button>}
          <button className={primary} type="submit" disabled={!hasChanges || !fields.full_name.trim()}>{t(saving ? 'common.saving' : 'common.save')}</button>
        </div>
      </fieldset>
      <SaveFeedbackToast
        feedback={errorFeedback}
        onDismiss={() => setErrorFeedback(null)}
        onRetry={save}
        retryLabel={t('dashboard.retry')}
        placement={onCancel ? "inline" : "viewport"}
      />
    </form>
  );
}
