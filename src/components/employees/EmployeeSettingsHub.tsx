"use client";

import { useState } from "react";
import EmployeeManagement from "@/components/fsm/EmployeeManagement";
import EmployeeProfileView from "@/components/employees/EmployeeProfileView";
import { useRegional } from "@/components/regional/RegionalProvider";

// Employee Settings hub — the single home for everything about employees
// in the main app (slice 1 of the Employee Settings consolidation, 30 Nov
// 2026). Tabs: Employees (the existing Team list, with a Profile button per
// employee) / Profile (the employee detail view, moved from /manager/team)
// / Approvals (draft + leave approvals — slice 2) / Collections (employee
// cash collections — slice 3). Approvals and Collections are honest
// placeholders until their slices land; they say so rather than rendering
// an empty list. The standalone /manager section is deprecated, not
// deleted yet — deletion is slice 7.
type HubTab = "employees" | "profile" | "approvals" | "collections";

export default function EmployeeSettingsHub() {
  const { t } = useRegional();
  const [tab, setTab] = useState<HubTab>("employees");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null);

  const openProfile = (employeeId: string) => {
    setSelectedEmployeeId(employeeId);
    setTab("profile");
  };

  const tabs: Array<{ id: HubTab; label: string; disabled?: boolean }> = [
    { id: "employees", label: t('employees.hub.employeesTab') },
    { id: "profile", label: t('employees.hub.profileTab'), disabled: !selectedEmployeeId },
    { id: "approvals", label: t('employees.hub.approvalsTab') },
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
            disabled={tabItem.disabled}
            onClick={() => setTab(tabItem.id)}
            className={
              tab === tabItem.id
                ? "min-h-11 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                : "min-h-11 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            }
          >
            {tabItem.label}
          </button>
        ))}
      </div>

      {tab === "employees" && <EmployeeManagement onViewProfile={openProfile} />}

      {tab === "profile" && selectedEmployeeId && (
        <EmployeeProfileView
          employeeId={selectedEmployeeId}
          onBack={() => setTab("employees")}
        />
      )}

      {tab === "approvals" && (
        <div className="rounded-2xl border border-border bg-card p-6 text-sm text-body">
          {t('employees.hub.approvalsSoon')}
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
