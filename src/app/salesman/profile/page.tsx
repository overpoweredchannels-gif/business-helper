"use client";

import { MySalesPerformance } from "@/components/salesman/MySalesPerformance";
import { useCallback, useEffect, useState } from "react";
import { fetchStaffMe } from "@/lib/desktop/cloud-endpoint";
import { formatDate } from "@/lib/tradeos/formatters";
import { EmployeeLiveTracking } from "@/components/dashboard";
import { User, Briefcase, Phone, Calendar, Hash, Building2, Loader2, AlertCircle } from "lucide-react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { renderDeferred, type DeferredMessage } from "@/lib/regional/deferred";
import { EmployeeAnchor } from "@/components/salesman/EmployeeAnchor";
import { readApiResponse } from "@/lib/tradeos/safe-json";
import { timezoneFromWorkingHours } from "@/lib/attendance/duty-state";

export default function ProfilePage() {
  const { t } = useRegional();
  const [me, setMe] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | DeferredMessage | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const data = await readApiResponse(await fetchStaffMe(), t('salesman.profile.loadError'));
      if (!data.me) throw new Error();
      setMe(data.me);
    } catch {
      setError({ key: 'salesman.profile.loadError' });
    } finally {
      setLoading(false);
    }
  }, [t]);
  useEffect(() => { void load(); }, [load]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3">
        <Loader2 className="size-8 text-primary animate-spin" />
        <p className="text-sm text-body">{t('salesman.profile.loading')}</p>
      </div>
    );
  }

  if (error) {
    return <div role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl border border-destructive/30 bg-destructive-bg p-4 text-sm text-destructive"><AlertCircle className="size-4 shrink-0" /> {typeof error === "string" ? error : renderDeferred(t, error)}<button type="button" className="min-h-11 px-2 underline focus-visible:ring-2 focus-visible:ring-ring" onClick={load}>{t('dashboard.retry')}</button></div>;
  }

  const profile = me?.profile ?? {};
  const employee = me?.employee ?? {};
  const workingHours = me?.organization?.working_hours;
  const dutyStart = employee.duty_hours?.duty_start || workingHours?.duty_start || "08:00";
  const dutyEnd = employee.duty_hours?.duty_end || workingHours?.duty_end || "16:00";

  const row = (label: string, value: string | undefined | null, Icon: React.ComponentType<{ className?: string }>) => (
    <div className="flex items-center justify-between py-3 border-b border-border last:border-0">
      <div className="flex items-center gap-2 text-sm text-body">
        <Icon className="size-4 text-primary" /> {label}
      </div>
      <div className="text-sm font-medium text-foreground text-end"><bdi>{value || "—"}</bdi></div>
    </div>
  );

  return (
    <div className="grid gap-6 max-w-2xl">
      <div>
        <h1 className="font-heading font-bold text-2xl text-foreground">{t('salesman.profile.title')}</h1>
        <p className="text-sm text-body mt-1">{t('salesman.profile.subtitle')}</p>
      </div>

      <div className="rounded-2xl border border-border bg-card p-6 flex items-center gap-4">
        <div className="size-16 rounded-2xl bg-primary flex items-center justify-center font-heading font-bold text-2xl text-primary-foreground">
          {(employee.full_name || profile.display_name || "S").slice(0, 1).toUpperCase()}
        </div>
        <div>
          <div className="font-heading font-bold text-xl text-foreground"><bdi>{employee.full_name || profile.display_name}</bdi></div>
          <div className="text-sm text-body capitalize">{(employee.designation ?? profile.role ?? "staff").replace(/_/g, " ")}</div>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card px-6 py-2">
        {row(t('salesman.profile.fullName'), employee.full_name || profile.full_name, User)}
        {row(t('salesman.profile.profileId'), profile.login_id, Hash)}
        {row(t('salesman.profile.designation'), employee.designation, Briefcase)}
        {row(t('salesman.profile.mobile'), employee.phone || profile.phone, Phone)}
        {row(t('salesman.profile.organization'), me?.organization?.name, Building2)}
        {row(t('salesman.profile.joiningDate'), employee.joining_date ? formatDate(employee.joining_date) : null, Calendar)}
        {row(t('salesman.profile.employeeCode'), employee.employee_id, Hash)}
      </div>

      <div className="rounded-2xl border border-border bg-card p-6">
        <h2 className="font-semibold text-foreground mb-3">{t('salesman.profile.dutyHours')}</h2>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg bg-muted/30 p-3">
              <div className="text-xs text-light-text">{t('salesman.profile.dutyStart')}</div>
              <div className="font-medium text-foreground"><bdi>{dutyStart}</bdi></div>
            </div>
            <div className="rounded-lg bg-muted/30 p-3">
              <div className="text-xs text-light-text">{t('salesman.profile.dutyEnd')}</div>
              <div className="font-medium text-foreground"><bdi>{dutyEnd}</bdi></div>
            </div>
          </div>
        <p className="mt-2 text-xs text-body"><bdi>{timezoneFromWorkingHours(workingHours)}</bdi></p>
      </div>

      <div id="my-sales" tabIndex={-1} className="scroll-mt-20 focus-visible:outline-ring"><EmployeeAnchor /><MySalesPerformance /></div>
      <EmployeeLiveTracking />
    </div>
  );
}
