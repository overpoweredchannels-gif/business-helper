"use client";

import { useEffect, useState } from "react";
import EmployeeManagement from "@/components/fsm/EmployeeManagement";
import EmployeeProfileView from "@/components/employees/EmployeeProfileView";
import DraftApprovalsView from "@/components/employees/DraftApprovalsView";
import LeaveApprovalsView from "@/components/employees/LeaveApprovalsView";
import { useRegional } from "@/components/regional/RegionalProvider";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import type { Employee } from "@/lib/tradeos/types";
import { readApiResponse } from "@/lib/tradeos/safe-json";

// Employee Settings hub — the single home for everything about employees
// in the main app (Employee Settings consolidation, 30 Nov 2026). Tabs:
// Employees (the existing Team list, with a Profile button per employee) /
// Profile (the employee detail view, moved from /manager/team) / Approvals
// (draft + leave approvals, moved from /manager/drafts + /manager/leaves in
// slice 2 — owner-only, enforced server-side with requireOwner) /
// Collections (employee cash collections — slice 3). Collections is an
// honest placeholder until its slice lands; it says so rather than
// rendering an empty list. The standalone /manager section is deprecated,
// not deleted yet — deletion is slice 7.
type HubTab = "employees" | "profile" | "approvals" | "collections";

export default function EmployeeSettingsHub({ isOwner = false }: { isOwner?: boolean }) {
  const { t } = useRegional();
  const [tab, setTab] = useState<HubTab>("employees");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null);

  const openProfile = (employeeId: string) => {
    setSelectedEmployeeId(employeeId);
    setTab("profile");
  };

  const tabs: Array<{ id: HubTab; label: string }> = [
    { id: "employees", label: t('employees.hub.employeesTab') },
    { id: "profile", label: t('employees.hub.profileTab') },
    ...(isOwner ? [{ id: "approvals" as HubTab, label: t('employees.hub.approvalsTab') }] : []),
    { id: "collections", label: t('employees.hub.collectionsTab') },
  ];

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('sections.employeeSettings')}>
        {tabs.map((tabItem) => (
          <button
            key={tabItem.id}
            type="button"
            role="tab"
            aria-selected={tab === tabItem.id}
            onClick={() => setTab(tabItem.id)}
            className={
              tab === tabItem.id
                ? "min-h-11 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                : "min-h-11 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            }
          >
            {tabItem.label}
          </button>
        ))}
      </div>

      {tab === "employees" && <EmployeeManagement onViewProfile={openProfile} isOwner={isOwner} />}

      {tab === "profile" && (selectedEmployeeId ? (
        <EmployeeProfileView
          employeeId={selectedEmployeeId}
          onBack={() => {
            setSelectedEmployeeId(null);
            setTab("employees");
          }}
        />
      ) : <EmployeeProfilePicker onSelect={openProfile} />)}

      {tab === "approvals" && isOwner && (
        <div className="grid gap-8">
          <DraftApprovalsView />
          <LeaveApprovalsView />
        </div>
      )}

      {tab === "collections" && (
        <div className="rounded-2xl border border-border bg-card p-6 text-sm text-body">
          {t('employees.hub.collectionsSoon')}
        </div>
      )}
    </div>
  );
}

function EmployeeProfilePicker({ onSelect }: { onSelect: (employeeId: string) => void }) {
  const { t } = useRegional();
  const [employees, setEmployees] = useState<Pick<Employee, "id" | "full_name">[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const fallback = t('fsm.employees.loadEmployeesFailed');
      try {
        const response = await cloudFetch("/api/identity/employees");
        const data = await readApiResponse(response, fallback);
        if (!Array.isArray(data.employees)) throw new Error(fallback);
        if (!cancelled) setEmployees(data.employees);
      } catch (error) {
        if (!cancelled) setError(error instanceof Error ? error.message : fallback);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [t]);

  return (
    <div className="grid max-w-sm gap-2 rounded-2xl border border-border bg-card p-4">
      <label htmlFor="employee-profile-picker" className="text-sm font-medium text-foreground">
        {t('fsm.employees.colEmployee')}
      </label>
      <select
        id="employee-profile-picker"
        value=""
        disabled={!employees?.length}
        onChange={(event) => { if (event.target.value) onSelect(event.target.value); }}
        className="min-h-11 rounded-lg border border-input bg-background px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
      >
        <option value="">{t('employees.hub.selectEmployee')}</option>
        {employees?.map((employee) => <option key={employee.id} value={employee.id}>{employee.full_name}</option>)}
      </select>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!error && !employees && <p role="status" className="text-sm text-body">{t('fsm.employees.loadingEmployees')}</p>}
      {employees?.length === 0 && <p role="status" className="text-sm text-body">{t('fsm.employees.noProfilesFound')}</p>}
    </div>
  );
}
