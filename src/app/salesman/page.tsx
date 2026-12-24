"use client";
import { hasSalesTool, type SalesAccess } from "@/lib/sales/access";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { authorizedFetch } from "@/lib/tradeos/authorized-fetch";
import { readApiResponse } from "@/lib/tradeos/safe-json";
import { formatBooksMoney } from "@/lib/tradeos/formatters";
import { EmployeeLiveTracking } from "@/components/dashboard";
import { useRegional } from "@/components/regional/RegionalProvider";
import { localeFor, type RegionalLocale } from "@/lib/regional/settings";
import { formatCalendarDate, formatRecordedDate } from "@/lib/regional/dates";
import { EmployeeAnchor } from "@/components/salesman/EmployeeAnchor";
import { useEmployeeBooksCurrency } from "@/components/salesman/EmployeeBooksCurrency";
import { employeeDisplayName } from "@/lib/identity/employee-card";
import { renderDeferred, type DeferredMessage } from "@/lib/regional/deferred";
import {
  AlertCircle, ArrowUpRight, BarChart3, Bell, Briefcase, CalendarDays, ChevronRight,
  CircleDollarSign, ClipboardList, Hash, Loader2, MapPin, Package, Plus,
  Route as RouteIcon, ShoppingBag, Store, User, Users,
} from "lucide-react";

type Workspace = {
  salesAccess?: SalesAccess;
  canCreateDraft?: boolean;
  canViewVisits?: boolean;
  employee: {
    id: string; employee_id?: string | null; login_id?: string | null; full_name: string; phone?: string | null;
    designation?: string | null; department?: string | null; joining_date?: string | null;
  };
  territory: { id?: string; name?: string; description?: string | null } | null;
  route: { id?: string; name?: string; description?: string | null; route_frequency?: string | null } | null;
  customers: Array<{
    id: string; customer_name: string; shop_name?: string | null; contact_person?: string | null;
    phone?: string | null; area?: string | null; city?: string | null; address?: string | null;
  }>;
  stops: Array<{ id: string; customer_id?: string | null; label?: string | null; stop_order?: number; address?: string | null }>;
  sales: {
    total: number; today: number; thisWeek: number; thisMonth: number; count: number;
    byDate: Array<{ date: string; total: number; count: number }>;
    byProduct: Array<{ product_id: string; name: string; quantity: number; total: number }>;
    byCustomer: Array<{ customer_id: string; name: string; total: number; count: number }>;
    recent: Array<{
      id: string; invoice_number: string; total_amount: number; status?: string | null;
      sale_date?: string | null; created_at: string;
      customers?: { customer_name?: string | null; shop_name?: string | null } | null;
    }>;
  };
};

type Visit = { id: string; visit_status: string };
type Draft = { id: string; status: string };
type NotificationItem = { id: string; title: string; body: string };

export default function SalesmanDashboard() {
  const { t, language } = useRegional();
  const locale = localeFor(language);
  const currency = useEmployeeBooksCurrency();
  const money = (value: number) => formatBooksMoney(Number(value || 0), currency);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [dateRange, setDateRange] = useState<7 | 30>(7);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | DeferredMessage | null>(null);
  const [activityUnavailable, setActivityUnavailable] = useState<string[]>([]);
  const [customerSearch, setCustomerSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const overview = await readApiResponse(await cloudFetch("/api/identity/staff/overview"), t('salesman.dash.loadError'));
      const nextWorkspace = overview.workspace as Workspace;
      setWorkspace(nextWorkspace);

      const [visitData, draftData, notificationData] = await Promise.allSettled([
        nextWorkspace.canViewVisits ? cloudFetch(`/api/visits/today?employeeId=${nextWorkspace.employee.id}&view=activity`).then((response) => readApiResponse(response, "Visits are unavailable.")) : { visits: [] },
        cloudFetch("/api/sales/drafts/mine?view=activity").then((response) => readApiResponse(response, "Drafts are unavailable.")),
        authorizedFetch("/api/notifications?unread_only=true&limit=5&view=activity").then((response) => readApiResponse(response, "Notifications are unavailable.")),
      ]);
      if (visitData.status === "fulfilled") setVisits(visitData.value.visits ?? []);
      if (draftData.status === "fulfilled") setDrafts(draftData.value.drafts ?? []);
      if (notificationData.status === "fulfilled") setNotifications(notificationData.value.notifications ?? []);
      setActivityUnavailable(["Visits", "Draft sales", "Notifications"].filter((_, index) =>
        [visitData, draftData, notificationData][index].status === "rejected"));
    } catch {
      setError({ key: 'salesman.dash.loadError' });
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  const visibleDates = useMemo(
    () => [...(workspace?.sales.byDate ?? [])].slice(0, dateRange).reverse(),
    [workspace?.sales.byDate, dateRange],
  );
  const maxDay = Math.max(1, ...visibleDates.map((row) => row.total));

  if (loading) {
    return <div role="status" className="grid gap-4"><p className="inline-flex items-center gap-2 text-sm text-body"><Loader2 className="size-4 text-primary motion-safe:animate-spin" />{t('salesman.dash.loading')}</p><div aria-hidden="true" className="grid gap-4 sm:grid-cols-3">{[1, 2, 3].map(item => <div key={item} className="h-28 rounded-2xl border border-border bg-muted motion-safe:animate-pulse" />)}</div></div>;
  }
  if (error || !workspace) {
    const errorText = error
      ? (typeof error === "string" ? error : renderDeferred(t, error))
      : t('salesman.dash.unavailable');
    return <div role="alert" className="rounded-2xl border border-destructive/30 bg-destructive-bg p-5 text-sm text-destructive flex flex-wrap items-center gap-2"><AlertCircle className="size-4" />{errorText}<button className="min-h-11 px-3 underline focus-visible:ring-2 focus-visible:ring-ring" onClick={load}>{t('dashboard.retry')}</button></div>;
  }

  const employee = workspace.employee;
  const employeeName = employeeDisplayName(employee.full_name, employee.login_id, employee.employee_id) ?? "Employee";
  const sales = workspace.sales;
  const query = customerSearch.trim().toLocaleLowerCase();
  const visibleCustomers = workspace.customers.filter(customer => [customer.customer_name, customer.shop_name, customer.area, customer.city, customer.phone].some(value => value?.toLocaleLowerCase().includes(query)));
  const completedVisits = visits.filter((visit) => visit.visit_status === "completed").length;
  const pendingDrafts = drafts.filter((draft) => draft.status === "pending_approval").length;
  const legacyInvoice = hasSalesTool(workspace.salesAccess ?? {}, "invoice");
  const canCreateInvoice = workspace.canCreateDraft ?? legacyInvoice;
  const canCreateDraft = workspace.canCreateDraft ?? (legacyInvoice || hasSalesTool(workspace.salesAccess ?? {}, "orders"));

  return (
    <div className="grid gap-6">
      <EmployeeAnchor />
      {activityUnavailable.length > 0 && <p role="status" className="rounded-xl border border-border bg-card px-4 text-sm text-body">
        Could not refresh {activityUnavailable.join(", ")}.
        <button className="min-h-11 px-3 underline focus-visible:ring-2 focus-visible:ring-ring" onClick={load}>{t('dashboard.retry')}</button>
      </p>}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div><p className="text-sm text-body">{t('salesman.dash.welcome')}</p><h1 className="font-heading font-bold text-2xl text-foreground"><bdi>{employeeName}</bdi></h1><p className="text-xs text-light-text mt-1">{t('salesman.dash.subtitle')}</p></div>
        {canCreateInvoice && <Link href="/#sales" className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90"><Plus className="size-5" /> {t('salesman.dash.newInvoice')}</Link>}
      </header>

      <section className="rounded-2xl border border-border bg-card p-5 flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="size-14 rounded-2xl bg-primary flex items-center justify-center font-heading font-bold text-xl text-primary-foreground">{employeeName.slice(0, 1).toUpperCase()}</div>
        <div className="flex-1 min-w-0">
          <div className="font-heading font-bold text-lg text-foreground">{t('salesman.dash.completeProfile')}</div>
          <div className="text-sm text-body capitalize">{String(employee.designation ?? "staff").replace(/_/g, " ")}</div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-light-text">
            {(employee.login_id || employee.employee_id) && <span className="inline-flex items-center gap-1"><Hash className="size-3" />{t('salesman.profile.profileId')} <bdi>{employee.login_id || employee.employee_id}</bdi></span>}
            {employee.department && <span className="inline-flex items-center gap-1"><Briefcase className="size-3" /><bdi>{employee.department}</bdi></span>}
            {employee.phone && <span className="inline-flex items-center gap-1"><User className="size-3" /><bdi>{employee.phone}</bdi></span>}
            {employee.joining_date && <span className="inline-flex items-center gap-1"><CalendarDays className="size-3" />{t('salesman.dash.joined').replace('{date}', formatDate(employee.joining_date, locale))}</span>}
          </div>
        </div>
        <Link href="/salesman/profile" className="text-sm text-primary hover:underline">{t('salesman.dash.viewProfile')}</Link>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t('salesman.dash.totalSales')} value={money(sales.total)} detail={t('salesman.dash.confirmedInvoices').replace('{count}', String(sales.count))} icon={CircleDollarSign} />
        <Stat label={t('salesman.dash.today')} value={money(sales.today)} detail={t('salesman.dash.salesToday')} icon={ShoppingBag} />
        <Stat label={t('salesman.dash.thisWeek')} value={money(sales.thisWeek)} detail={t('salesman.dash.currentWeek')} icon={BarChart3} />
        <Stat label={t('salesman.dash.thisMonth')} value={money(sales.thisMonth)} detail={t('salesman.dash.currentMonth')} icon={CalendarDays} />
      </section>

      <section id="assignments" className="grid gap-4 md:grid-cols-3 scroll-mt-20">
        <AssignmentCard icon={MapPin} title={t('salesman.dash.territory')} value={workspace.territory?.name ?? t('salesman.dash.noTerritory')} detail={workspace.territory?.description ?? t('salesman.dash.askTerritory')} />
        <AssignmentCard icon={RouteIcon} title={t('salesman.dash.route')} value={workspace.route?.name ?? t('salesman.dash.noRoute')} detail={workspace.route ? t('salesman.dash.routeStops').replace('{count}', String(workspace.stops.length)).replace('{frequency}', workspace.route.route_frequency ?? "daily") : t('salesman.dash.askRoute')} href={workspace.route?.id ? `/salesman/routes/${workspace.route.id}` : undefined} />
        <AssignmentCard icon={Users} title={t('salesman.dash.customers')} value={t('salesman.dash.customerCount').replace('{count}', String(workspace.customers.length))} detail={t('salesman.dash.customersHint')} href="#customers" />
      </section>

      <section id="sales" className="grid gap-6 lg:grid-cols-2 scroll-mt-20">
        <Panel title={t('salesman.dash.salesByDate')} icon={CalendarDays} action={<div className="flex rounded-lg border border-border p-0.5">{([7, 30] as const).map((range) => <button key={range} onClick={() => setDateRange(range)} className={`rounded-md px-2.5 py-1 text-xs ${dateRange === range ? "bg-primary text-primary-foreground" : "text-body"}`}>{t('salesman.dash.days').replace('{count}', String(range))}</button>)}</div>}>
          {visibleDates.length === 0 ? <Empty text={t('salesman.dash.noSales')} /> : <div className="grid gap-3">{visibleDates.map((row) => <div key={row.date} className="grid grid-cols-[74px_1fr_auto] items-center gap-3 text-xs"><span className="text-body">{shortDate(row.date, locale)}</span><div className="h-2 rounded-full bg-muted overflow-hidden"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(3, row.total / maxDay * 100)}%` }} /></div><span className="font-medium text-foreground"><bdi>{money(row.total)}</bdi></span></div>)}</div>}
        </Panel>
        <Panel title={t('salesman.dash.byProducts')} icon={Package}><Ranking rows={sales.byProduct.slice(0, 6).map((row) => ({ id: row.product_id, name: row.name, value: money(row.total), detail: t('salesman.dash.units').replace('{count}', String(row.quantity)) }))} empty={t('salesman.dash.noProductSales')} /></Panel>
        <Panel title={t('salesman.dash.byCustomer')} icon={Store}><Ranking rows={sales.byCustomer.slice(0, 6).map((row) => ({ id: row.customer_id, name: row.name, value: money(row.total), detail: t('salesman.dash.invoices').replace('{count}', String(row.count)) }))} empty={t('salesman.dash.noCustomerSales')} /></Panel>
        <Panel title={t('salesman.dash.recentSales')} icon={ShoppingBag} action={<Link href="/salesman/drafts" className="text-xs text-primary hover:underline">{t('salesman.dash.myDrafts')}</Link>}>
          {sales.recent.length === 0 ? <Empty text={t('salesman.dash.noSales')} /> : <div className="divide-y divide-border">{sales.recent.slice(0, 8).map((sale) => <div key={sale.id} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><div className="text-sm font-medium text-foreground truncate"><bdi>{sale.invoice_number}</bdi></div><div className="text-xs text-body truncate"><bdi>{sale.customers?.shop_name || sale.customers?.customer_name || t('salesman.dash.customerFallback')}</bdi> · {formatRecordedDate([sale.sale_date, sale.created_at], locale)}</div></div><span className="text-sm font-semibold text-foreground"><bdi>{money(sale.total_amount)}</bdi></span></div>)}</div>}
        </Panel>
      </section>

      <section id="customers" tabIndex={-1} className="rounded-2xl border border-border bg-card p-5 scroll-mt-20 focus-visible:outline-ring">
        <div className="flex items-center justify-between mb-4"><div><h2 className="font-semibold text-foreground">{t('salesman.dash.myCustomers')}</h2><p className="text-xs text-body mt-0.5">{t('salesman.dash.customersSub')}</p></div>{canCreateDraft && <Link href="/salesman/drafts?new=1" className="inline-flex items-center gap-1 text-xs font-medium text-primary">{t('salesman.dash.newSale')} <ArrowUpRight className="size-3 rtl:rotate-180" /></Link>}</div>
        {!!workspace.customers.length && <label className="mb-3 grid gap-1 text-sm">Search assigned customers<input type="search" value={customerSearch} placeholder={t('customers.searchPlaceholder')} onChange={event => setCustomerSearch(event.target.value)} className="min-h-11 rounded-lg border border-input bg-card px-3 focus-visible:ring-2 focus-visible:ring-ring" /><span role="status" className="text-xs text-muted-foreground">{visibleCustomers.length} of {workspace.customers.length} assigned customers</span></label>}
        {visibleCustomers.length === 0 ? <Empty text={workspace.customers.length ? "No assigned customers match your search." : t('salesman.dash.noCustomers')} /> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{visibleCustomers.map((customer) => <div key={customer.id} className="rounded-xl border border-border p-4"><div className="font-medium text-sm text-foreground"><bdi>{customer.shop_name ?? customer.customer_name}</bdi></div>{customer.shop_name && <div className="text-xs text-body"><bdi>{customer.customer_name}</bdi></div>}<div className="text-xs text-light-text mt-2"><bdi>{[customer.area, customer.city].filter(Boolean).join(", ") || customer.address || t('salesman.dash.noAddress')}</bdi></div>{customer.phone && <div className="text-xs text-light-text mt-1"><bdi>{customer.phone}</bdi></div>}{canCreateDraft && <Link href={`/salesman/drafts?new=1&customer=${customer.id}`} className="mt-3 inline-flex items-center gap-1 text-xs text-primary">{t('salesman.dash.createSale')} <ChevronRight className="size-3 rtl:rotate-180" /></Link>}</div>)}</div>}
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {workspace.canViewVisits && <MiniAction href="/salesman/visits" icon={MapPin} title={t('salesman.dash.todaysVisits')} detail={t('salesman.dash.visitsDone').replace('{done}', String(completedVisits)).replace('{total}', String(visits.length))} />}
        <MiniAction href="/salesman/drafts" icon={ClipboardList} title={t('salesman.dash.draftSales')} detail={t('salesman.dash.pendingApproval').replace('{count}', String(pendingDrafts))} />
        <MiniAction href="/salesman/notifications" icon={Bell} title={t('salesman.dash.recentAlerts')} detail={t('salesman.dash.unread').replace('{count}', String(notifications.length))} />
      </section>

      <section id="tracking" tabIndex={-1} className="scroll-mt-20 focus-visible:outline-ring"><div className="mb-3"><h2 className="font-heading font-bold text-lg text-foreground">{t('salesman.dash.liveTracking')}</h2><p className="text-xs text-body">{t('salesman.dash.trackingHint')}</p></div><EmployeeLiveTracking /></section>
    </div>
  );
}

function Stat({ label, value, detail, icon: Icon }: { label: string; value: string; detail: string; icon: React.ComponentType<{ className?: string }> }) {
  return <div className="rounded-2xl border border-border bg-card p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-wide text-light-text">{label}</span><Icon className="size-4 text-primary" /></div><div className="mt-3 font-heading font-bold text-xl text-foreground">{value}</div><div className="text-xs text-body mt-1">{detail}</div></div>;
}
function AssignmentCard({ icon: Icon, title, value, detail, href }: { icon: React.ComponentType<{ className?: string }>; title: string; value: string; detail: string; href?: string }) {
  const content = <><div className="flex items-center gap-2 text-xs text-light-text"><Icon className="size-4 text-primary" />{title}</div><div className="mt-3 font-semibold text-foreground">{value}</div><div className="mt-1 text-xs text-body">{detail}</div></>;
  return href ? <Link href={href} className="rounded-2xl border border-border bg-card p-5 hover:border-primary/40">{content}</Link> : <div className="rounded-2xl border border-border bg-card p-5">{content}</div>;
}
function Panel({ title, icon: Icon, action, children }: { title: string; icon: React.ComponentType<{ className?: string }>; action?: React.ReactNode; children: React.ReactNode }) {
  return <div className="rounded-2xl border border-border bg-card p-5"><div className="flex items-center justify-between gap-3 mb-4"><h2 className="font-semibold text-foreground flex items-center gap-2"><Icon className="size-4 text-primary" />{title}</h2>{action}</div>{children}</div>;
}
function Ranking({ rows, empty }: { rows: Array<{ id: string; name: string; value: string; detail: string }>; empty: string }) {
  if (rows.length === 0) return <Empty text={empty} />;
  return <div className="divide-y divide-border">{rows.map((row, index) => <div key={row.id} className="flex items-center gap-3 py-3"><div className="size-7 rounded-full bg-primary/10 text-primary text-xs font-bold flex items-center justify-center">{index + 1}</div><div className="min-w-0 flex-1"><div className="text-sm font-medium text-foreground truncate">{row.name}</div><div className="text-xs text-body">{row.detail}</div></div><div className="text-sm font-semibold text-foreground">{row.value}</div></div>)}</div>;
}
function MiniAction({ href, icon: Icon, title, detail }: { href: string; icon: React.ComponentType<{ className?: string }>; title: string; detail: string }) {
  return <Link href={href} className="rounded-2xl border border-border bg-card p-4 flex items-center gap-3 hover:border-primary/40"><div className="size-10 rounded-xl bg-primary/10 flex items-center justify-center"><Icon className="size-5 text-primary" /></div><div className="flex-1"><div className="text-sm font-medium text-foreground">{title}</div><div className="text-xs text-body">{detail}</div></div><ChevronRight className="size-4 text-light-text rtl:rotate-180" /></Link>;
}
function Empty({ text }: { text: string }) { return <p className="py-5 text-center text-sm text-body">{text}</p>; }
function formatDate(value: string, locale: string) {
  // Date-only values are stored calendar dates: render the exact day via
  // the shared pinned calendar formatter instead of `new Date`, which
  // parses them as UTC midnight and shifts the day west of UTC.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    try {
      return formatCalendarDate(value, locale as RegionalLocale);
    } catch {
      return value;
    }
  }
  return new Date(value).toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric" });
}
function shortDate(value: string, locale: string) { return new Date(`${value}T00:00:00`).toLocaleDateString(locale, { month: "short", day: "numeric" }); }
