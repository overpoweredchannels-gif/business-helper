"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, Banknote, CalendarDays, ChevronRight, ClipboardCheck, Clock3, Download, KeyRound, MapPin, Pencil, Radar, Route, Shield, ShoppingBag, UserRoundX, Users } from "lucide-react";
import EmployeeManagement, { EmployeeDetailsForm, type EmployeeCardRecord } from "@/components/fsm/EmployeeManagement";
import LiveTrackingView from "@/components/fsm/LiveTrackingView";
import DraftApprovalsView from "@/components/employees/DraftApprovalsView";
import LeaveApprovalsView from "@/components/employees/LeaveApprovalsView";
import { ResetPasswordCard } from "@/components/employees/EmployeeProfileView";
import { SaveFeedbackToast, type SaveFeedback } from "@/components/settings/SaveFeedbackToast";
import { useRegional } from "@/components/regional/RegionalProvider";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { readApiResponse } from "@/lib/tradeos/safe-json";
import { buildWhatsAppInviteMessage, buildWhatsAppUrl } from "@/lib/identity/staff-invitation";
import { employeeDirectoryStatus, maskEmployeeCnic } from "@/lib/identity/employee-card";
import type { Currency } from "@/lib/regional/settings";
import { CardDialog, CardError, EmployeeAvatar, control, input, primary } from "./CardControls";
import { cardPath, EmployeeAccess, EmployeeActivity, EmployeeArea, EmployeeCalendar, EmployeeCreateApprovals, EmployeeDuty } from "./EmployeeCardViews";

const features = [
  { id: "approvals", label: "Pending approvals", icon: ClipboardCheck },
  { id: "sales", label: "Sales", icon: ShoppingBag },
  { id: "collections", label: "Collections", icon: Banknote },
  { id: "tracking", label: "Live tracking", icon: Radar },
  { id: "attendance", label: "Attendance", icon: CalendarDays },
  { id: "area", label: "Area & routes", icon: Route },
  { id: "customers", label: "Assign customers", icon: Users },
  { id: "access", label: "Access", icon: Shield },
  { id: "duty", label: "Duty hours", icon: Clock3 },
  { id: "details", label: "Edit details", icon: Pencil },
  { id: "password", label: "Reset password", icon: KeyRound },
  { id: "lifecycle", label: "Manage record", icon: UserRoundX },
] as const;
type FeatureId = (typeof features)[number]["id"];
const archiveFeatures = new Set<FeatureId>(["sales", "collections", "attendance", "lifecycle"]);

export default function EmployeeSettingsHub({ isOwner = false, currency, directoryActions }: {
  isOwner?: boolean; currency?: Currency;
  /** Employee import/export belongs on the directory list only, never inside a profile. */
  directoryActions?: React.ReactNode;
}) {
  const { t } = useRegional();
  const [employee, setEmployee] = useState<EmployeeCardRecord | null>(null);
  const [view, setView] = useState<FeatureId | null>(null);
  const [notice, setNotice] = useState<SaveFeedback | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const workspace = useId();
  const opened = useRef(new Map<string, EmployeeCardRecord>());
  const directory = useRef<HTMLDivElement>(null);
  const returnTo = useRef<string | null>(null);
  useEffect(() => {
    if (employee) opened.current.set(employee.id, employee);
  }, [employee]);
  useEffect(() => {
    const restore = () => {
      const entry = window.history.state?.employeeWorkspace;
      const record = entry?.workspace === workspace ? opened.current.get(entry.id) : undefined;
      setEmployee(record ?? null);
      setView(record ? entry.view : null);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [workspace]);
  const employeeId = employee?.id;
  useEffect(() => {
    if (!employeeId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Backspace" || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      window.history.back();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [employeeId]);
  useEffect(() => {
    if (employeeId) heading.current?.focus();
    else if (returnTo.current) {
      const target = directory.current?.querySelector<HTMLButtonElement>(`[data-employee-id="${CSS.escape(returnTo.current)}"]`)
        ?? directory.current?.querySelector<HTMLElement>("h1");
      target?.focus();
    }
  }, [employeeId, view]);
  if (!isOwner) return null;
  const showSaved = () => setNotice({ id: Date.now(), kind: "success", message: t('fsm.employees.savedSuccessfully') });
  const saveNotice = <SaveFeedbackToast feedback={notice} onDismiss={() => setNotice(null)} />;
  const navigate = (item: EmployeeCardRecord, nextView: FeatureId | null) => {
    opened.current.set(item.id, item);
    returnTo.current = item.id;
    window.history.pushState({ ...window.history.state, employeeWorkspace: { workspace, id: item.id, view: nextView } }, "");
    setEmployee(item);
    setView(nextView);
  };
  const directoryView = <div ref={directory} hidden={Boolean(employee)}>
    {directoryActions && <div className="mb-4 flex flex-wrap items-center gap-2">{directoryActions}</div>}
    <EmployeeManagement onOpen={(item) => navigate(item, null)} onSaved={showSaved} visible={!employee}
      onRefresh={(item) => setEmployee((current) => current?.id === item.id
        ? { ...item, territoryName: item.territoryName ?? current.territoryName, organizationName: item.organizationName ?? current.organizationName }
        : current)} />
  </div>;
  if (!employee) return <>{directoryView}{null}{saveNotice}</>;

  const archived = employee.status === "archived";
  const feature = features.find(({ id }) => id === view);
  const updateAssignment = (territory: { id: string; name: string } | undefined, routeId: string | null) => {
    setEmployee((current) => current && ({ ...current, territoryName: territory?.name, assigned_territory_id: territory?.id ?? null, assigned_route_id: routeId }));
  };
  return <>
    {directoryView}
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={control} aria-keyshortcuts="Backspace" title="Back (Backspace)" onClick={() => window.history.back()}>
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" /> Back
        </button>
      </div>
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-workspace-card sm:p-6">
        <div className="flex min-w-0 items-center gap-3">
          <EmployeeAvatar name={employee.full_name} image={employee.photo_url} />
          <div className="min-w-0">
            <h1 ref={view ? undefined : heading} tabIndex={-1} className="break-words font-heading text-xl font-semibold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-3xl"><bdi>{employee.full_name}</bdi></h1>
            <p className="flex flex-wrap items-center gap-1.5 text-sm capitalize text-body">
              {employee.designation.replaceAll("_", " ")}
              {employee.territoryName && <><MapPin className="size-3.5" aria-hidden /><bdi>{employee.territoryName}</bdi></>}
            </p>
          </div>
        </div>
        <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold">{employeeDirectoryStatus(employee, Date.now())}</span>
      </header>

      {!feature ? (
        <>
          <dl className="grid grid-cols-2 gap-3 rounded-2xl border border-border bg-card p-4 text-sm sm:grid-cols-4 sm:p-5">
            {[
              ["Joining date", employee.joining_date], ["CNIC", maskEmployeeCnic(employee.cnic)], ["Phone", maskEmployeeCnic(employee.phone)], ["Profile ID", employee.login_id ?? "Assigned when invited"],
            ].filter(([, value]) => value && value !== "—").map(([label, value]) => <div className="min-w-0" key={label}><dt className="text-xs text-body">{label}</dt><dd className="break-words font-medium tabular-nums"><bdi>{value || "—"}</bdi></dd></div>)}
          </dl>
          {!archived && employee.invite_status !== "accepted" &&
            (!employee.profile_id || employee.invite_status === "pending" || employee.invite_status === "expired") &&
            <EmployeeInvite employee={employee} onIssued={(loginId, expiresAt) => setEmployee((current) => current && ({ ...current, login_id: loginId, invite_expires_at: expiresAt, invite_status: "pending" }))} />}
          <ul className="grid gap-2 sm:grid-cols-2">
            {features.filter(({ id }) => archived ? archiveFeatures.has(id) : id !== "password" || (
              employee.profile_id && employee.is_active && employee.status === "active"
            )).map(({ id, label, icon: Icon }) => (
              <li key={id}>
                <button type="button" onClick={() => navigate(employee, id)} className="group flex min-h-14 w-full items-center gap-3 rounded-2xl border border-border bg-card px-3 py-2 text-start text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-4">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-primary"><Icon aria-hidden className="size-4" /></span>
                  <span className="flex-1">{label}</span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <section key={feature.id} className="space-y-4 rounded-2xl border border-border bg-card p-4 shadow-workspace-card sm:p-6">
          <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{feature.label}</h2>
          {view === "approvals" && <EmployeeApprovals employee={employee} currency={currency} />}
          {view === "sales" && <EmployeeActivity id={employee.id} kind="sales" currency={currency} />}
          {view === "collections" && <EmployeeActivity id={employee.id} kind="collections" currency={currency} />}
          {view === "tracking" && (employee.profile_id && employee.status === "active" && employee.is_active !== false
            ? <LiveTrackingView compact profileId={employee.profile_id} />
            : <p className="text-sm text-body">Live tracking is available after the employee joins and starts duty. A deactivated employee must be reactivated first.</p>)}
          {view === "attendance" && <EmployeeCalendar id={employee.id} />}
          {view === "area" && <EmployeeArea employee={employee} onAssigned={updateAssignment} />}
          {view === "customers" && <EmployeeArea employee={employee} customersOnly onAssigned={updateAssignment} onOpenArea={() => {
            window.history.replaceState({ ...window.history.state, employeeWorkspace: { workspace, id: employee.id, view: "area" } }, "");
            setView("area");
          }} />}
          {view === "access" && <EmployeeAccess employee={employee} />}
          {view === "duty" && <EmployeeDuty id={employee.id} />}
          {view === "details" && <EmployeeDetailsForm employee={employee} onSaved={(updated) => {
            setEmployee({ ...updated, territoryName: employee.territoryName, organizationName: employee.organizationName });
            showSaved();
          }} />}
          {view === "password" && <ResetPasswordCard employeeId={employee.id} employeeName={employee.full_name} />}
          {view === "lifecycle" && <EmployeeLifecycle employee={employee} onStatus={(status) => setEmployee({ ...employee, status, is_active: status === "active" })}
            onArchived={() => {
              opened.current.delete(employee.id);
              window.history.go(-2);
              setNotice({ id: Date.now(), kind: "success", message: "Employee moved to the archive" });
            }} />}
        </section>
      )}
    </div>
    {saveNotice}
  </>;
}

function EmployeeApprovals({ employee, currency }: { employee: EmployeeCardRecord; currency?: Currency }) {
  const [kind, setKind] = useState<"Sales" | "Leave">("Sales");
  return (
    <div className="space-y-4">
      <p className="text-sm text-body">Approvals for <bdi className="font-semibold text-foreground">{employee.full_name}</bdi></p>
      <div className="flex flex-wrap gap-2" aria-label="Approval type">
        {(["Sales", "Leave"] as const).map((item) => (
          <button key={item} type="button" aria-pressed={kind === item} onClick={() => setKind(item)} className={kind === item ? primary : control}>{item}</button>
        ))}
      </div>
      {kind === "Sales" && (employee.profile_id ? <DraftApprovalsView profileId={employee.profile_id} currency={currency} /> : <p className="text-sm text-body">No sales approvals for this employee.</p>)}
      {kind === "Leave" && <LeaveApprovalsView employeeId={employee.id} />}
      {/* Pending collections are always shown in approvals, never hidden
          behind a tab the owner has to remember to open. */}
      <section aria-label="Pending collections" className="space-y-3">
        <h3 className="font-semibold text-foreground">Pending collections</h3>
        <EmployeeActivity id={employee.id} kind="collections" pendingOnly currency={currency} />
      </section>
      <EmployeeCreateApprovals id={employee.id} currency={currency} />
    </div>
  );
}

function EmployeeInvite({ employee, onIssued }: { employee: EmployeeCardRecord; onIssued: (loginId: string, expiresAt: string | null) => void }) {
  const { language, t } = useRegional();
  const [confirm, setConfirm] = useState(false);
  const [share, setShare] = useState<{ inviteLink: string; loginId: string } | null>(null);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const replace = employee.invite_status === "pending" || employee.invite_status === "expired";
  async function issue() {
    if (lock.current) return;
    lock.current = true;
    setConfirm(false);
    setBusy(true);
    setError(false);
    setCopied(false);
    setCopyError(false);
    try {
      const response = await cloudFetch("/api/identity/staff/invite", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ employeeId: employee.id }),
      });
      const result = await readApiResponse(response, "Could not create an invite.");
      if (!result.inviteLink || !result.loginId) throw new Error();
      setShare({ inviteLink: result.inviteLink, loginId: result.loginId });
      onIssued(result.loginId, result.expiresAt ?? null);
    } catch {
      setError(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const whatsApp = share && buildWhatsAppUrl(employee.phone ?? "", buildWhatsAppInviteMessage({
    organizationName: employee.organizationName || "your organization",
    employeeName: employee.full_name, designationLabel: employee.designation, loginId: share.loginId,
    inviteLink: share.inviteLink, language,
  }));
  return (
    <div className="space-y-2">
      <button type="button" className={primary} disabled={busy} onClick={() => replace ? setConfirm(true) : void issue()}>
        {t(replace ? 'fsm.employees.replaceInvite' : 'fsm.employees.createInvite')}
      </button>
      {error && <CardError text={t('fsm.employees.inviteGenFailed')} onRetry={issue} />}
      {confirm && <CardDialog title={t('fsm.employees.replaceInvite')} onClose={() => setConfirm(false)}>
        <p className="mb-4 text-sm text-body">{t('fsm.employees.replaceInviteWarning')}</p>
        <div className="flex flex-wrap justify-end gap-2"><button type="button" className={control} onClick={() => setConfirm(false)}>Cancel</button><button type="button" className={primary} onClick={issue}>Resend</button></div>
      </CardDialog>}
      {share && <CardDialog title={t('fsm.employees.shareInvite')} onClose={() => setShare(null)}>
        <p className="mb-3 text-sm text-body">{t('fsm.employees.inviteLinkExpiry')}</p>
        <p className="mb-3 text-sm font-medium">{t('auth.profileId')} <bdi>{share.loginId}</bdi></p>
        <input className={input} aria-label="Invitation link" value={share.inviteLink} readOnly onFocus={(event) => event.target.select()} />
        {copyError && <div className="mt-2"><CardError text={t('fsm.employees.inviteCopyFailed')} /></div>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={control} onClick={async () => {
            try {
              await navigator.clipboard.writeText(share.inviteLink);
              setCopied(true);
              setCopyError(false);
            } catch {
              setCopyError(true);
            }
          }}>{t(copied ? 'fsm.employees.inviteCopied' : 'fsm.employees.copyLink')}</button>
          {whatsApp && <a className={primary} href={whatsApp} target="_blank" rel="noreferrer">{t('fsm.employees.whatsappInvite')}</a>}
          <button type="button" className={control} onClick={() => setShare(null)}>Close</button>
        </div>
      </CardDialog>}
    </div>
  );
}

function EmployeeLifecycle({ employee, onStatus, onArchived }: {
  employee: EmployeeCardRecord; onStatus: (status: EmployeeCardRecord["status"]) => void; onArchived: () => void;
}) {
  const [confirm, setConfirm] = useState<"archive" | "inactive" | null>(null);
  const [feedback, setFeedback] = useState<(SaveFeedback & { retry?: () => void }) | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const active = employee.status === "active" && employee.is_active !== false;
  const run = async (action: "archive" | "active" | "inactive" | "pdf") => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setConfirm(null);
    setFeedback(null);
    try {
      if (action === "pdf") {
        const [response, pdf] = await Promise.all([
          cloudFetch(`${cardPath(employee.id)}?view=record`),
          import("@/lib/identity/employee-record-pdf"),
        ]);
        const record = await readApiResponse(response, "Could not download the employee record.");
        await pdf.downloadEmployeeRecord({ employee: record.employee, sections: record.sections });
      } else if (action === "archive") {
        await readApiResponse(await cloudFetch(`/api/identity/employees/${employee.id}`, { method: "DELETE" }), "Could not archive the employee.");
        onArchived();
      } else {
        await readApiResponse(await cloudFetch(cardPath(employee.id), {
          method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ view: "status", status: action }),
        }), "Could not update employee status.");
        onStatus(action);
        setFeedback({ id: Date.now(), kind: "success", message: action === "active" ? "Employee reactivated" : "Employee deactivated" });
      }
    } catch {
      setFeedback({ id: Date.now(), kind: "error", message: action === "pdf" ? "Could not download the employee record." : "Could not update the employee record.", retry: () => void run(action) });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <SaveFeedbackToast feedback={feedback} onDismiss={() => setFeedback(null)} onRetry={feedback?.retry} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={control} disabled={busy} onClick={() => void run("pdf")}><Download aria-hidden className="size-4" />Download record PDF</button>
        {employee.status !== "archived" && <>
          {active && <button type="button" className={control} disabled={busy} onClick={() => setConfirm("inactive")}>Deactivate</button>}
          {!active && employee.profile_id && ["accepted", "none"].includes(employee.invite_status ?? "") &&
            <button type="button" className={control} disabled={busy} onClick={() => void run("active")}>Reactivate</button>}
          <button type="button" className={`${control} text-destructive`} disabled={busy} onClick={() => setConfirm("archive")}>Delete employee</button>
        </>}
      </div>
      <p className="text-sm text-body">Archived records remain available for download. Sales, collections, and actions keep the employee’s name.</p>
      {confirm && <CardDialog title={confirm === "archive" ? "Delete employee?" : "Deactivate employee?"} onClose={() => setConfirm(null)}>
        <p className="mb-4 text-sm text-body">{confirm === "archive"
          ? "This removes the employee from the active list and disables sign-in. The archive keeps their profile and business history. This action is final."
          : "This disables sign-in and stops any active duty session. You can reactivate the employee later."}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={control} onClick={() => setConfirm(null)}>Cancel</button>
          <button type="button" className={`${control} border-destructive/40 text-destructive`} onClick={() => void run(confirm)}>{confirm === "archive" ? "Delete employee" : "Deactivate"}</button>
        </div>
      </CardDialog>}
    </div>
  );
}
