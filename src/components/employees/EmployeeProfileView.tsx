"use client";

import { Children, useCallback, useEffect, useState } from "react";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { readJsonBody } from "@/lib/tradeos/safe-json";
import { useRegional } from "@/components/regional/RegionalProvider";
import { formatBooksMoney, formatStockQty, formatDate as formatSharedDate } from "@/lib/tradeos/formatters";
import { Loader2, AlertCircle, ArrowLeft, TrendingUp, Banknote, Calendar, Clock, Users, KeyRound, Route as RouteIcon, Store, Package } from "lucide-react";
import { cn } from "@/lib/utils";

// Employee profile view for the Employee Settings hub in the main app.
// Moved from src/app/manager/team/[id]/page.tsx (slice 1 of the
// Employee Settings consolidation): the ledger is now loaded through
// cloudFetch so it works on the desktop app, and the Targets panel and
// the Feedback stat are gone — targets are removed and feedback is
// collected over WhatsApp only, per UMAIR's 30 Nov 2026 decision.
// Live tracking arrives in a later slice; there is no button for it yet.
interface Employee {
  id: string;
  full_name: string;
  designation?: string;
  employee_id?: string;
  phone?: string;
  status?: string;
  photo_url?: string | null;
  department?: string;
  joining_date?: string;
  assigned_route_id?: string | null;
  assigned_territory_id?: string | null;
}

interface Aggregates {
  sales: { total: number; today: number; thisWeek: number; thisMonth: number; count: number };
  visits: { total: number; completed: number; missed: number; pending: number; today: number };
  collections: { total: number; approved: number; pending: number; amount: number };
  attendance: { days: number; present: number; late: number; absent: number; leave: number; totalHours: number };
  targets: Array<{ id: string; period: string; metric: string; target_value: number; start_date: string; end_date: string }>;
  feedback: { total: number; open: number; resolved: number };
}

interface LedgerData {
  employee: Employee;
  aggregates: Aggregates;
  recent: {
    sales: Array<{ id: string; invoice_number?: string; total_amount: number; created_at: string; sale_date?: string | null; status: string; customers?: { customer_name?: string | null; shop_name?: string | null } | null }>;
    visits: Array<{ id: string; visit_status: string; created_at: string }>;
    collections: Array<{ id: string; amount: number; status: string; created_at: string }>;
    attendance?: Array<{ id: string; date: string; status: string; duty_start: string | null; duty_end: string | null; total_hours: number | null }>;
  };
  assignment: {
    territory: { id?: string; name?: string; description?: string | null } | null;
    route: { id?: string; name?: string; route_frequency?: string | null } | null;
    stops: Array<{ id: string; label?: string | null; customer_id?: string | null }>;
    customers: Array<{ id: string; customer_name: string; shop_name?: string | null; phone?: string | null; area?: string | null; city?: string | null }>;
  };
  analytics: {
    byDate: Array<{ date: string; total: number; count: number }>;
    byProduct: Array<{ product_id: string; name: string; quantity: number; total: number }>;
    byCustomer: Array<{ customer_id: string; name: string; count: number; total: number }>;
  };
}

export default function EmployeeProfileView({ employeeId, onBack }: { employeeId: string; onBack: () => void }) {
  const { t } = useRegional();

  const [data, setData] = useState<LedgerData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await cloudFetch(`/api/identity/employees/${employeeId}/ledger`);
      const json = await readJsonBody(res);
      if (json?.ok) {
        setData(json as LedgerData);
      } else {
        setError(json?.error || t('team.loadFailed'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('tracking.networkError'));
    } finally {
      setLoading(false);
    }
  }, [employeeId, t]);

  useEffect(() => {
    load();
  }, [load]);

  // Books amounts, formatted in the org's books currency — never a hardcoded
  // currency, which would mislabel every figure for a non-PKR org.
  const formatCurrency = (n: number) => formatBooksMoney(n);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-3">
        <Loader2 className="size-8 text-primary animate-spin" />
        <p className="text-sm text-body">{t('team.loading')}</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="grid gap-4">
        <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg">
          <ArrowLeft className="size-4" /> Back to Team
        </button>
        <div className="rounded-2xl border border-destructive/30 bg-destructive-bg p-4 text-sm text-destructive">
          <AlertCircle className="size-4 mt-0.5 shrink-0" /> {error ?? t('team.notFound')}
        </div>
      </div>
    );
  }

  const { employee, aggregates, recent, assignment, analytics } = data;
  // Per-record attendance for the current calendar month (commit 6):
  // the ledger route returns these rows under recent.attendance.
  // Optional — an older API response without the field renders the
  // empty-month line instead of breaking.
  const attendanceRows = recent.attendance ?? [];
  const attendanceMonth = new Date().toLocaleDateString(undefined, { month: "long", year: "numeric" });

  return (
    <div className="grid gap-6">
      <div className="flex items-center justify-between">
        <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg">
          <ArrowLeft className="size-4" /> Back
        </button>
      </div>

      <div className="rounded-2xl border border-border bg-card p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="size-16 rounded-xl bg-primary-light flex items-center justify-center font-heading font-bold text-2xl text-primary">
              {employee.full_name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="font-heading font-bold text-2xl text-foreground truncate">{employee.full_name}</div>
              <div className="flex flex-wrap gap-2 mt-1 text-sm text-body">
                <span className="px-2.5 py-0.5 rounded-full bg-primary/10 text-primary font-medium capitalize">
                  {employee.designation ?? "staff"}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-muted text-muted-foreground font-medium capitalize">
                  {employee.status ?? "active"}
                </span>
                {employee.employee_id && <span className="px-2.5 py-0.5 rounded-full bg-muted text-muted-foreground">ID: {employee.employee_id}</span>}
              </div>
              <div className="flex flex-wrap gap-4 mt-2 text-xs text-light-text">
                {employee.phone && <span>📞 {employee.phone}</span>}
                {employee.department && <span>🏢 {employee.department}</span>}
                {employee.joining_date && <span>📅 Since {formatDate(employee.joining_date)}</span>}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={<TrendingUp className="size-5 text-primary" />} label={t('team.totalSales')} value={formatCurrency(aggregates.sales.total)} sublabel={t('team.ordersCount').replace('{count}', String(aggregates.sales.count))} />
        <StatCard icon={<TrendingUp className="size-5 text-warning" />} label={t('team.thisMonth')} value={formatCurrency(aggregates.sales.thisMonth)} />
        <StatCard icon={<Banknote className="size-5 text-success" />} label={t('team.metricCollections')} value={formatCurrency(aggregates.collections.amount)} sublabel={t('team.approvedCount').replace('{count}', String(aggregates.collections.approved))} />
        <StatCard icon={<RouteIcon className="size-5 text-info" />} label={t('team.visits')} value={`${aggregates.visits.completed}/${aggregates.visits.total}`} sublabel={t('team.visitsMissed').replace('{count}', String(aggregates.visits.missed))} />
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <AssignmentSummary icon={<RouteIcon className="size-5 text-primary" />} label={t('team.territoryAssigned')} value={assignment.territory?.name ?? t('team.noTerritory')} detail={assignment.territory?.description ?? t('team.noTerritoryDetail')} />
        <AssignmentSummary icon={<RouteIcon className="size-5 text-primary" />} label={t('team.routeAssigned')} value={assignment.route?.name ?? t('team.noRoute')} detail={assignment.route ? t('team.routeDetail').replace('{stops}', String(assignment.stops.length)).replace('{period}', assignment.route.route_frequency ?? "daily") : t('team.noRouteDetail')} />
        <AssignmentSummary icon={<Users className="size-5 text-primary" />} label={t('team.customersAssigned')} value={t('team.customersCount').replace('{count}', String(assignment.customers.length))} detail={t('team.customersDetail')} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard icon={<Calendar className="size-5 text-primary" />} label={t('team.attendanceDays')} value={aggregates.attendance.days} sublabel={t('team.presentCount').replace('{count}', String(aggregates.attendance.present))} />
        <StatCard icon={<Clock className="size-5 text-warning" />} label={t('team.lateAbsent')} value={t('team.lateAbsentValue').replace('{late}', String(aggregates.attendance.late)).replace('{absent}', String(aggregates.attendance.absent))} sublabel={t('team.leaveCount').replace('{count}', String(aggregates.attendance.leave))} />
        <StatCard icon={<Clock className="size-5 text-info" />} label={t('team.totalHours')} value={t('team.hoursValue').replace('{count}', String(aggregates.attendance.totalHours))} />
      </div>

      <div className="rounded-2xl border border-border bg-card p-5">
        <h3 className="font-semibold text-foreground mb-1 flex items-center gap-2"><Calendar className="size-5 text-primary" /> {t('team.attendanceTable')}</h3>
        <p className="text-xs text-body mb-4">{attendanceMonth}</p>
        {attendanceRows.length === 0 ? (
          <p className="text-sm text-body py-4 text-center">{t('team.attendanceEmpty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-body border-b border-border">
                  <th className="py-2 pr-3 font-medium">{t('team.attendanceDate')}</th>
                  <th className="py-2 pr-3 font-medium">{t('team.status')}</th>
                  <th className="py-2 pr-3 font-medium">{t('team.attendanceIn')}</th>
                  <th className="py-2 pr-3 font-medium">{t('team.attendanceOut')}</th>
                  <th className="py-2 font-medium text-right tabular-nums">{t('team.attendanceHours')}</th>
                </tr>
              </thead>
              <tbody>
                {attendanceRows.map((row) => (
                  <tr key={row.id} className="border-b border-border/40 last:border-0">
                    <td className="py-2 pr-3 text-foreground whitespace-nowrap">{formatDate(row.date)}</td>
                    <td className="py-2 pr-3"><AttendanceStatusBadge status={row.status} /></td>
                    <td className="py-2 pr-3 text-foreground tabular-nums">{row.duty_start ? formatTime(row.duty_start) : "—"}</td>
                    <td className="py-2 pr-3 text-foreground tabular-nums">{row.duty_end ? formatTime(row.duty_end) : row.duty_start ? t('team.attendanceOnDuty') : "—"}</td>
                    <td className="py-2 text-right text-foreground tabular-nums">{row.total_hours != null ? t('team.hoursValue').replace('{count}', formatStockQty(row.total_hours)) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-5">
          <h3 className="font-semibold text-foreground mb-4 flex items-center gap-2"><Users className="size-5 text-primary" /> {t('team.profile')}</h3>
          <dl className="grid gap-2 text-sm">
            <div className="flex justify-between"><dt className="text-body">{t('team.employeeId')}</dt><dd className="text-foreground font-medium">{employee.employee_id ?? "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-body">{t('team.designation')}</dt><dd className="text-foreground font-medium capitalize">{employee.designation ?? "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-body">{t('team.department')}</dt><dd className="text-foreground font-medium">{employee.department ?? "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-body">{t('team.status')}</dt><dd className="text-foreground font-medium capitalize">{employee.status ?? "active"}</dd></div>
            <div className="flex justify-between"><dt className="text-body">{t('team.joined')}</dt><dd className="text-foreground font-medium">{employee.joining_date ? formatDate(employee.joining_date) : "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-body">{t('team.phone')}</dt><dd className="text-foreground font-medium">{employee.phone ?? "—"}</dd></div>
          </dl>
        </div>

        <ResetPasswordCard employeeId={employeeId} employeeName={employee.full_name} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <RecentPanel title={t('team.recentSales')} icon={<TrendingUp className="size-4 text-primary" />} empty={t('team.noSalesYet')}>
          {recent.sales.map((s) => (
            <div key={s.id} className="flex justify-between py-2 border-b border-border/40 last:border-0">
              <span className="text-sm text-foreground"><span className="block font-medium">{s.invoice_number ?? formatCurrency(s.total_amount)}</span><span className="text-xs text-body">{s.customers?.shop_name ?? s.customers?.customer_name ?? t('pos.customer')}</span></span>
              <span className="text-xs text-body text-right"><span className="block font-medium text-foreground">{formatCurrency(s.total_amount)}</span>{formatDate(s.sale_date ?? s.created_at)}</span>
            </div>
          ))}
        </RecentPanel>
        <RecentPanel title={t('team.recentVisits')} icon={<RouteIcon className="size-4 text-warning" />} empty={t('team.noVisitsYet')}>
          {recent.visits.map((v) => (
            <div key={v.id} className="flex justify-between py-2 border-b border-border/40 last:border-0">
              <span className="text-sm text-foreground capitalize">{v.visit_status.replaceAll("_", " ")}</span>
              <span className="text-xs text-body">{formatDate(v.created_at)}</span>
            </div>
          ))}
        </RecentPanel>
        <RecentPanel title={t('team.recentCollections')} icon={<Banknote className="size-4 text-success" />} empty={t('team.noCollectionsYet')}>
          {recent.collections.map((c) => (
            <div key={c.id} className="flex justify-between py-2 border-b border-border/40 last:border-0">
              <span className="text-sm text-foreground">{formatCurrency(c.amount)}</span>
              <span className="text-xs text-body">{formatDate(c.created_at)}</span>
            </div>
          ))}
        </RecentPanel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <AnalyticsPanel title={t('team.salesRanking')} icon={<Package className="size-4 text-primary" />} rows={analytics.byProduct.slice(0, 10).map((row) => ({ id: row.product_id, name: row.name, detail: t('team.unitsDetail').replace('{count}', formatStockQty(row.quantity)), value: formatCurrency(row.total) }))} />
        <AnalyticsPanel title={t('team.salesByCustomer')} icon={<Store className="size-4 text-primary" />} rows={analytics.byCustomer.slice(0, 10).map((row) => ({ id: row.customer_id, name: row.name, detail: t('team.invoicesDetail').replace('{count}', String(row.count)), value: formatCurrency(row.total) }))} />
      </div>

      <div className="rounded-2xl border border-border bg-card p-5">
        <h3 className="font-semibold text-foreground mb-1 flex items-center gap-2"><Users className="size-5 text-primary" /> {t('team.assignedCustomers')}</h3>
        <p className="text-xs text-body mb-4">{t('team.availableNote')}</p>
        {assignment.customers.length === 0 ? <p className="text-sm text-body py-4 text-center">{t('team.noCustomersAssigned')}</p> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{assignment.customers.map((customer) => <div key={customer.id} className="rounded-xl border border-border p-4"><div className="text-sm font-medium text-foreground">{customer.shop_name ?? customer.customer_name}</div>{customer.shop_name && <div className="text-xs text-body">{customer.customer_name}</div>}<div className="text-xs text-light-text mt-2">{[customer.area, customer.city].filter(Boolean).join(", ") || t('team.noArea')}</div>{customer.phone && <div className="text-xs text-light-text mt-1">{customer.phone}</div>}</div>)}</div>}
      </div>
    </div>
  );
}

function AssignmentSummary({ icon, label, value, detail }: { icon: React.ReactNode; label: string; value: string; detail: string }) {
  return <div className="rounded-2xl border border-border bg-card p-5"><div className="flex items-center gap-2 text-xs text-body">{icon}{label}</div><div className="font-semibold text-foreground mt-3">{value}</div><div className="text-xs text-light-text mt-1">{detail}</div></div>;
}

function AnalyticsPanel({ title, icon, rows }: { title: string; icon: React.ReactNode; rows: Array<{ id: string; name: string; detail: string; value: string }> }) {
  const { t } = useRegional();
  return <div className="rounded-2xl border border-border bg-card p-5"><h3 className="font-semibold text-foreground mb-3 flex items-center gap-2">{icon}{title}</h3>{rows.length === 0 ? <p className="text-sm text-body py-4 text-center">{t('team.analyticsEmpty')}</p> : <div className="divide-y divide-border">{rows.map((row, index) => <div key={row.id} className="flex items-center gap-3 py-3"><div className="size-7 rounded-full bg-primary/10 text-primary text-xs font-bold flex items-center justify-center">{index + 1}</div><div className="min-w-0 flex-1"><div className="text-sm font-medium text-foreground truncate">{row.name}</div><div className="text-xs text-body">{row.detail}</div></div><div className="text-sm font-semibold text-foreground">{row.value}</div></div>)}</div>}</div>;
}

function StatCard({ icon, label, value, sublabel }: { icon: React.ReactNode; label: string; value: string | number; sublabel?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between">
        <div className="p-2 rounded-lg bg-primary/10">{icon}</div>
      </div>
      <div className="mt-3">
        <div className="font-heading font-bold text-xl text-foreground tabular-nums">{value}</div>
        <div className="text-xs text-body mt-0.5">{label}</div>
        {sublabel && <div className="text-xs text-light-text mt-0.5">{sublabel}</div>}
      </div>
    </div>
  );
}

function AttendanceStatusBadge({ status }: { status: string }) {
  // Same pattern as the salesman attendance page's StatusBadge: the
  // shared salesman.att.status.* vocabulary, with the raw status text
  // as the fallback for any value the map doesn't know.
  const { t } = useRegional();
  const colors: Record<string, string> = {
    present: "bg-success/10 text-success",
    absent: "bg-destructive/10 text-destructive",
    late: "bg-warning/10 text-warning-text",
    half_day: "bg-warning/10 text-warning-text",
    leave: "bg-muted text-muted-foreground",
    holiday: "bg-muted text-muted-foreground",
  };
  const labels: Record<string, string> = {
    present: t('salesman.att.status.present'),
    absent: t('salesman.att.status.absent'),
    late: t('salesman.att.status.late'),
    half_day: t('salesman.att.status.half_day'),
    leave: t('salesman.att.status.leave'),
    holiday: t('salesman.att.status.holiday'),
  };
  return (
    <span className={cn("px-2 py-0.5 rounded-full text-[11px] font-medium capitalize", colors[status] ?? "bg-muted text-muted-foreground")}>
      {labels[status] ?? status.replace("_", " ")}
    </span>
  );
}

function RecentPanel({ title, icon, empty, children }: { title: string; icon: React.ReactNode; empty: string; children: React.ReactNode }) {
  const hasContent = Children.count(children) > 0;
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <h4 className="font-semibold text-foreground mb-3 flex items-center gap-2">{icon} {title}</h4>
      {hasContent ? children : <p className="text-sm text-body">{empty}</p>}
    </div>
  );
}

function formatTime(d: string) {
  // Timestamps keep this page's locale/timezone rendering (same as
  // formatDate's timestamp branch): the browser default locale and
  // the local timezone.
  return new Date(d).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function formatDate(d: string) {
  // Date-only values (joining_date, target ranges, sale_date) are stored
  // calendar dates: the shared formatter renders the exact day in every
  // timezone. Timestamps keep this page's weekday rendering.
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return formatSharedDate(d);
  return new Date(d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

export function ResetPasswordCard({ employeeId, employeeName }: { employeeId: string; employeeName: string }) {
  const { t } = useRegional();
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const submit = async () => {
    if (!password) {
      setMessage({ type: "error", text: t('team.enterPassword') });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const res = await cloudFetch(`/api/identity/employees/${employeeId}/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword: password }),
      });
      const data = await readJsonBody(res);
      if (!data?.ok) throw new Error(data?.error || t('team.resetFailed'));
      setMessage({ type: "ok", text: t('team.resetSuccess').replace('{name}', employeeName) });
      setPassword("");
    } catch {
      setMessage({ type: "error", text: t('team.resetFailed') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold text-foreground mb-4 flex items-center gap-2"><KeyRound className="size-5 text-warning" /> {t('team.resetPassword')}</h3>
      <p className="text-sm text-body mb-3">{t('team.resetIntro').replace('{name}', employeeName)}</p>
      <input
        type="password"
        aria-label={t('team.resetPlaceholder')}
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder={t('team.resetPlaceholder')}
        className="w-full min-h-11 rounded-lg border border-input bg-card px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <button
        type="button"
        onClick={submit}
        disabled={saving}
        className="mt-3 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {saving ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
        {saving ? t('team.resetting') : t('team.resetPassword')}
      </button>
      {message && (
        <div className={cn("mt-3 text-sm", message.type === "ok" ? "text-success" : "text-destructive")}>
          {message.text}
        </div>
      )}
    </div>
  );
}
