"use client";

import { useState } from "react";
import EmployeeManagement from "@/components/fsm/EmployeeManagement";
import EmployeeProfileView from "@/components/employees/EmployeeProfileView";
import DraftApprovalsView from "@/components/employees/DraftApprovalsView";
import LeaveApprovalsView from "@/components/employees/LeaveApprovalsView";
import CollectionsOverview from "@/components/employees/CollectionsOverview";
import { useRegional } from "@/components/regional/RegionalProvider";

// Employee Settings hub — the single home for everything about employees
// in the main app (Employee Settings consolidation, 30 Nov 2026). Tabs:
// Employees (the existing Team list, with a Profile button per employee) /
// Profile (the employee detail view, moved from /manager/team) / Approvals
// (draft + leave approvals, moved from /manager/drafts + /manager/leaves in
// slice 2 — owner-only, enforced server-side with requireOwner) /
// Collections (employee cash collections, slice 3 — pending collections
// across the org, grouped by employee; collecting itself happens in the
// employee profile). The standalone /manager section is deprecated,
// not deleted yet — deletion is slice 7.
type HubTab = "employees" | "profile" | "approvals" | "collections";

export default function EmployeeSettingsHub({ isOwner = false, onCollectionsChanged }: { isOwner?: boolean; onCollectionsChanged?: () => void }) {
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
          onCollectionsChanged={onCollectionsChanged}
        />
      )}

      {tab === "approvals" && isOwner && (
        <div className="grid gap-8">
          <DraftApprovalsView />
          <LeaveApprovalsView />
        </div>
      )}

      {tab === "collections" && <CollectionsOverview onOpenProfile={openProfile} />}
    </div>
  );
}
