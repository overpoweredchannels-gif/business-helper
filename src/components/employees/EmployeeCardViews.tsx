"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { useRegional } from "@/components/regional/RegionalProvider";
import { readApiResponse } from "@/lib/tradeos/safe-json";
import { dayDutyStatus, employeeAccessGroups, employeePaymentActions, employeeSalesTotals, localCalendarDay } from "@/lib/identity/employee-card";
import { configureSalesTools, salesTools } from "@/lib/sales/access";
import { formatBooksMoney, formatStockQty } from "@/lib/tradeos/formatters";
import { formatRecordedDate } from "@/lib/regional/dates";
import { localeFor, type Currency } from "@/lib/regional/settings";
import { CardDialog, CardError, control, input, primary } from "./CardControls";
import { AttendanceOverride } from "./AttendanceOverride";
import { SaveFeedbackToast, type SaveFeedback } from "@/components/settings/SaveFeedbackToast";
import type { Customer, Employee, SalesRoute, SalesRouteStop, Territory } from "@/lib/tradeos/types";
import { actionDefinition, delegableActions, type ActionId, type GrantSettings } from "@/lib/identity/permission-actions";
import { newEmployeeGrant, type EmployeeGrant } from "@/lib/identity/employee-access-grants";
import { accessWizardExtraGroups, accessWizardMenus, actionLabels } from "@/lib/identity/workspace-access";
import { assignmentRepairOptions } from "@/lib/sales/employee-territory";
import { AssignedCustomerAreas } from "./AssignedCustomerAreas";
import TerritoryMapPicker, { type TerritoryGeoSelection } from "@/components/fsm/TerritoryMapPicker";
import RouteMapBuilder, { type RouteMapStop } from "@/components/fsm/RouteMapBuilder";

export const cardPath = (id: string) => `/api/identity/employees/${encodeURIComponent(id)}/card`;

function approvalPrice(value: unknown, currency?: Currency) {
  return value != null && String(value).trim() && Number.isFinite(Number(value))
    ? formatBooksMoney(value, currency) : "—";
}

function approvalField(key: string, value: unknown, currency?: Currency) {
  if (/^(amount|.*_amount|.*_price|total|discount|tax|shipping_cost|opening_balance)$/.test(key)) return approvalPrice(value, currency);
  if (/^(quantity|.*_quantity|.*_stock|reorder_level|minimum_stock_level|units_per_pack)$/.test(key)) return formatStockQty(value);
  return String(value);
}

const createRequestLabels: Record<string, string> = {
  "purchases.create": "Purchase", "customers.create": "Customer", "suppliers.create": "Supplier",
  "territories.create": "Territory", "routes.create": "Route", "products.create": "Product", "expenses.create": "Expense",
};

export function EmployeeCreateApprovals({ id, currency }: { id: string; currency?: Currency }) {
  const { language } = useRegional();
  type CreateRequest = { id: string; action_id: string; input: Record<string, unknown>; created_at: string };
  const load = useCallback(() => cardRequest<{ available: boolean; requests: CreateRequest[] }>(`${cardPath(id)}?view=create-approvals`), [id]);
  const { data, error, reload } = useCardData(load);
  const { save, busy, toast } = useCardSave();
  const [decision, setDecision] = useState<{ id: string; approve: boolean } | null>(null);
  const review = () => {
    if (!decision) return;
    setDecision(null);
    return save(async () => {
      await cardRequest(cardPath(id), "PATCH", { view: "create-approvals", requestId: decision.id, approve: decision.approve });
      await reload();
    }, decision.approve ? "Request approved" : "Request rejected");
  };
  if (error) return <CardError text="Could not load create requests." onRetry={reload} />;
  if (!data?.available) return null;
  return <section className="space-y-3 rounded-xl border border-border p-4">
    <h3 className="font-semibold text-foreground">Create requests</h3>
    {toast}
    {!data.requests.length && <p className="text-sm text-body">No pending create requests.</p>}
    {data.requests.map(request => <details key={request.id} className="rounded-xl border border-border p-3">
      <summary className={control}>{createRequestLabels[request.action_id]} · {formatRecordedDate([request.created_at], localeFor(language))}</summary>
      <dl className="mt-2 space-y-1 text-sm">
        {Object.entries(request.input).filter(([key]) => !["id", "organization_id", "request_key", "lines"].includes(key))
          .filter(([, value]) => value !== null).map(([key, value]) => <div key={key}>
            <dt className="font-medium capitalize">{key.replaceAll("_", " ")}</dt><dd className="break-words text-body">{approvalField(key, value, currency)}</dd>
          </div>)}
      </dl>
      {Array.isArray(request.input.lines) && <ul className="my-3 space-y-1 text-sm text-body">
        {request.input.lines.map((line, index) => <li key={index}>{String(line.product_id)} · {formatStockQty(line.quantity)} × {approvalPrice(line.purchase_price ?? line.unit_price, currency)}</li>)}
      </ul>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={busy} onClick={() => setDecision({ id: request.id, approve: true })}>Approve</button>
        <button type="button" className={control} disabled={busy} onClick={() => setDecision({ id: request.id, approve: false })}>Reject</button>
      </div>
    </details>)}
    {decision && <CardDialog title={decision.approve ? "Approve this request?" : "Reject this request?"} onClose={() => setDecision(null)}>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={control} onClick={() => setDecision(null)}>Cancel</button>
        <button type="button" className={primary} onClick={() => void review()}>{decision.approve ? "Approve" : "Reject"}</button>
      </div>
    </CardDialog>}
  </section>;
}

function useCardData<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(false);
  const version = useRef(0);
  const reload = useCallback(async () => {
    const request = ++version.current;
    setError(false);
    try {
      const result = await load();
      if (request === version.current) setData(result);
    } catch {
      if (request === version.current) setError(true);
    }
  }, [load]);
  useEffect(() => {
    void reload();
    return () => { ++version.current; };
  }, [reload]);
  return { data, error, reload };
}

async function cardRequest<T>(path: string, method = "GET", payload?: object) {
  const result = await readApiResponse(await cloudFetch(path, {
    method,
    ...(payload && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }),
  }), "Could not complete this request.");
  return result as T;
}

function useCardSave() {
  const { t } = useRegional();
  const [feedback, setFeedback] = useState<(SaveFeedback & { retry?: () => void }) | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const next = useRef(0);
  const save = async (write: () => Promise<void>, message = t('fsm.employees.savedSuccessfully')) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      await write();
      setFeedback({ id: ++next.current, kind: "success", message });
    } catch {
      setFeedback({ id: ++next.current, kind: "error", message: t('fsm.employees.saveFailed'), retry: () => void save(write, message) });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return {
    save, busy, clear: () => setFeedback(null),
    toast: <SaveFeedbackToast feedback={feedback} onDismiss={() => setFeedback(null)} onRetry={feedback?.retry} retryLabel={t('dashboard.retry')} />,
  };
}

type ActivityRow = {
  id: string; invoice_number?: string; sale_date?: string; created_at?: string; total_amount?: number; amount?: number;
  status: string; method?: string; customers?: { customer_name?: string; shop_name?: string };
};
export function EmployeeActivity({ id, kind, pendingOnly = false, currency }: { id: string; kind: "sales" | "collections"; pendingOnly?: boolean; currency?: Currency }) {
  const { language } = useRegional();
  const load = useCallback(() => cardRequest<{ rows: ActivityRow[] }>(`${cardPath(id)}?view=${kind}`), [id, kind]);
  const { data, error, reload } = useCardData(load);
  const { save, busy, toast } = useCardSave();
  const [decision, setDecision] = useState<{ row: ActivityRow; action: "approve" | "reject" } | null>(null);
  if (error) return <CardError text="Could not load employee activity." onRetry={reload} />;
  if (!data) return <div role="status" className="space-y-2"><p className="text-sm text-body">Loading activity…</p><div aria-hidden className="h-24 rounded-xl bg-muted motion-safe:animate-pulse" /></div>;
  const rows = pendingOnly ? data.rows.filter((row) => row.status === "pending") : data.rows;
  const amount = (row: ActivityRow) => Number(row.total_amount ?? row.amount ?? 0);
  const money = (value: number) => formatBooksMoney(value, currency);
  const total = rows.reduce((sum, row) => sum + amount(row), 0);
  const salesTotals = kind === "sales" ? employeeSalesTotals(data.rows, localCalendarDay()) : null;
  return (
    <div className="space-y-3">
      {toast}
      {decision && <CardDialog title={decision.action === "approve" ? "Approve collection?" : "Reject collection?"} onClose={() => setDecision(null)}>
        <p className="mb-4 text-sm text-body">{money(amount(decision.row))} · {decision.row.customers?.customer_name ?? "Collection"}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={control} onClick={() => setDecision(null)}>Cancel</button>
          <button type="button" className={primary} onClick={() => {
            const { row, action } = decision;
            setDecision(null);
            void save(async () => {
              await cardRequest(`/api/collections/${row.id}`, "PATCH", { action });
              await reload();
            }, action === "approve" ? "Collection approved" : "Collection rejected");
          }}>Confirm</button>
        </div>
      </CardDialog>}
      {!rows.length && <p className="rounded-xl border border-dashed border-border p-4 text-sm text-body">No {pendingOnly ? "pending " : ""}{kind} for this employee.</p>}
      {salesTotals ? <>
          <dl className="grid grid-cols-2 gap-2 text-sm text-foreground sm:grid-cols-4">
            {([
              ["Today", salesTotals.today], ["This month", salesTotals.month],
              ["Last 3 months", salesTotals.lastThreeMonths], ["All time", salesTotals.allTime],
            ] as const).map(([label, value]) => (
              <div key={label} className="rounded-xl bg-muted px-4 py-3">
                <dt className="text-body">{label}</dt>
                <dd className="font-semibold tabular-nums">{money(value)}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-body">{salesTotals.invoices} {salesTotals.invoices === 1 ? "invoice" : "invoices"} all time</p>
        </> : (
        <dl className="flex flex-wrap gap-4 rounded-xl bg-muted px-4 py-3 text-sm text-foreground">
          <div><dt className="text-body">Collections total</dt><dd className="font-semibold tabular-nums">{money(total)}</dd></div>
          <div><dt className="text-body">Collections</dt><dd className="font-semibold tabular-nums">{rows.length}</dd></div>
        </dl>
      )}
      <ul className="space-y-2">
        {rows.map((row) => {
          const date = formatRecordedDate([row.sale_date, row.created_at], localeFor(language));
          const customer = row.customers?.shop_name || row.customers?.customer_name;
          return <li key={row.id} className="rounded-xl border border-border bg-card">
          <details>
            <summary className="min-h-11 cursor-pointer rounded-xl p-3 text-sm focus-visible:ring-2 focus-visible:ring-ring">
              <bdi className="font-medium">{customer || row.invoice_number || "Collection"}</bdi>
              <span className="ms-2 text-body">{date}</span>
              <bdi className="ms-3 font-semibold tabular-nums">{money(amount(row))}</bdi>
            </summary>
            <dl className="grid grid-cols-2 gap-2 border-t border-border p-3 text-sm">
              <div><dt className="text-body">Status</dt><dd className="capitalize">{row.status.replaceAll("_", " ")}</dd></div>
              <div><dt className="text-body">{kind === "sales" ? "Invoice" : "Method"}</dt><dd>{row.invoice_number || row.method || "—"}</dd></div>
              <div><dt className="text-body">Date</dt><dd>{date}</dd></div>
              <div><dt className="text-body">Total</dt><dd className="font-semibold tabular-nums">{money(amount(row))}</dd></div>
            </dl>
          </details>
            {kind === "collections" && row.status === "pending" && <>
              <div className="flex flex-wrap gap-2 px-3 pb-3">
              <button type="button" className={control} disabled={busy} onClick={() => setDecision({ row, action: "approve" })}>Approve</button>
              <button type="button" className={control} disabled={busy} onClick={() => setDecision({ row, action: "reject" })}>Reject</button>
              </div>
            </>}
        </li>;})}
      </ul>
    </div>
  );
}

type Calendar = {
  month: string; today: string;
  attendance: Array<Parameters<typeof dayDutyStatus>[0] & { date: string; status: string }>;
  leave: Array<{ start_date: string; end_date: string }>;
};

export function EmployeeCalendar({ id, revision = 0 }: { id?: string; revision?: number }) {
  const [month, setMonth] = useState("");
  const load = useCallback(() => {
    const params = new URLSearchParams({ month, revision: String(revision) });
    if (id) params.set("view", "attendance");
    return cardRequest<Calendar>(`${id ? cardPath(id) : "/api/attendance"}?${params}`);
  }, [id, month, revision]);
  const { data, error, reload } = useCardData(load);
  if (error && !data) return <CardError text="Could not load attendance." onRetry={reload} />;
  if (!data) return <p role="status" className="text-sm text-body">Loading attendance…</p>;
  const displayedMonth = month || data.month;
  const loadingMonth = displayedMonth !== data.month;
  const [year, mon] = displayedMonth.split("-").map(Number);
  const first = new Date(Date.UTC(year, mon - 1, 1));
  const dayCount = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const records = new Map(data.attendance.map((record) => [record.date, record]));
  const statuses = Array.from({ length: dayCount }, (_, i) => {
    const day = i + 1;
    const date = `${data.month}-${String(day).padStart(2, "0")}`;
    const record = records.get(date);
    const leave = record?.status === "leave" || data.leave.some((item) => item.start_date <= date && date <= item.end_date);
    return { day, date, leave, absent: record?.status === "absent", hours: record?.total_hours, status: record ? dayDutyStatus(record) : undefined, present: record?.status === "present" || record?.status === "late" };
  });
  const move = (delta: number) => setMonth((selected) => {
    const [selectedYear, selectedMonth] = (selected || data.month).split("-").map(Number);
    return new Date(Date.UTC(selectedYear, selectedMonth - 1 + delta, 1)).toISOString().slice(0, 7);
  });
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <button type="button" className={control} aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft className="size-4" /></button>
        <div className="grid gap-1 text-center">
          <h3 className="text-base font-semibold" aria-live="polite">{new Intl.DateTimeFormat(undefined, { year: "numeric", month: "long", timeZone: "UTC" }).format(first)}</h3>
          <input type="month" aria-label="Attendance month" className={input} value={displayedMonth} min="2000-01" max="2099-12" onChange={event => { if (/^20\d\d-(0[1-9]|1[0-2])$/.test(event.target.value)) setMonth(event.target.value); }} />
        </div>
        <button type="button" className={control} aria-label="Next month" onClick={() => move(1)}><ChevronRight className="size-4" /></button>
      </div>
      {error ? <CardError text="Could not load this month." onRetry={reload} /> : loadingMonth ? <p role="status" className="text-sm text-body">Loading attendance…</p> : <>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["Present", statuses.filter((item) => item.present).length], ["Complete", statuses.filter((item) => item.status === "complete").length],
          ["Short", statuses.filter((item) => item.status === "short").length], ["Leave", statuses.filter((item) => item.leave).length],
          ["Absent", statuses.filter((item) => item.absent).length],
          ["Hours", data.attendance.reduce((sum, row) => sum + Number(row.total_hours ?? 0), 0).toFixed(1)],
        ].map(([label, value]) => <div key={label} className="rounded-xl bg-muted p-2.5"><dt className="text-xs text-body">{label}</dt><dd className="text-lg font-semibold tabular-nums">{value}</dd></div>)}
      </dl>
      <div className="grid grid-cols-7 gap-1.5">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <span key={day} className="text-center text-xs font-medium text-body">{day}</span>)}
        {Array.from({ length: first.getUTCDay() }, (_, i) => <span key={`blank-${i}`} />)}
        {statuses.map(({ day, date, leave, absent, hours, status, present }) => {
          const label = leave ? "Leave" : absent ? "Absent" : status === "complete" ? "Complete" : status === "short" ? "Short" : present ? "Present" : "";
          const tone = leave ? "bg-primary-light text-primary" : absent ? "bg-destructive/10 text-destructive" : status === "complete" ? "bg-success/10 text-success" : status === "short" ? "bg-warning/15 text-warning-text" : "bg-muted text-foreground";
          return <div key={date} aria-label={[date, label, hours != null ? `${formatStockQty(hours)} hours` : ""].filter(Boolean).join(", ")} className={`grid min-h-11 place-content-center rounded-lg py-1 text-center text-sm tabular-nums ${tone} ${date === data.today ? "ring-2 ring-primary/50" : ""}`}>
            <span>{day}</span>{label && <span className="text-[11px] leading-none">{label}</span>}{hours != null && <span className="text-[11px] leading-none">{formatStockQty(hours)}h</span>}
          </div>;
        })}
      </div>
      </>}
      {id && <AttendanceOverride employeeId={id} today={data.today} onSaved={reload} />}
    </div>
  );
}

type AssignmentOptions = { territories: Territory[]; routes: SalesRoute[]; routeStops: SalesRouteStop[]; customers: Customer[];
  assignment?: { territoryId: string | null; routeId: string | null; customerIds: string[] } };
export function EmployeeArea({ employee, customersOnly, onAssigned, onOpenArea }: {
  employee: Employee; customersOnly?: boolean; onAssigned: (territory: Territory | undefined, routeId: string | null) => void; onOpenArea?: () => void;
}) {
  const load = useCallback(() => cardRequest<AssignmentOptions>(`${cardPath(employee.id)}?view=assignment`), [employee.id]);
  const { data, error, reload } = useCardData(load);
  if (error) return <CardError text="Could not load assignment options." onRetry={reload} />;
  if (!data) return <p role="status" className="text-sm text-body">Loading assignment options…</p>;
  return <AssignmentForm key={employee.id + String(customersOnly)} employee={employee} options={data} customersOnly={customersOnly} onAssigned={onAssigned} onOpenArea={onOpenArea} />;
}

function AssignmentForm({ employee, options, customersOnly, onAssigned, onOpenArea }: {
  employee: Employee; options: AssignmentOptions; customersOnly?: boolean;
  onOpenArea?: () => void;
  onAssigned: (territory: Territory | undefined, routeId: string | null) => void;
}) {
  const [territories, setTerritories] = useState(options.territories);
  const [routes, setRoutes] = useState(options.routes);
  const [customers, setCustomers] = useState(() => [...new Map(options.customers.map((customer) => [customer.id, customer])).values()]);
  const [stops, setStops] = useState(options.routeStops);
  const assignedRoute = options.routes.find(({ id }) => id === (options.assignment ? options.assignment.routeId : employee.assigned_route_id));
  const savedTerritoryId = options.assignment ? options.assignment.territoryId : (employee.assigned_territory_id ?? assignedRoute?.territory_id);
  const [territoryId, setTerritory] = useState(savedTerritoryId ?? "");
  const [routeId, setRoute] = useState(assignedRoute?.id ?? "");
  const [savedArea, setSavedArea] = useState({ territoryId, routeId });
  const [selected, setSelected] = useState(() => options.assignment?.customerIds ?? options.customers.filter((customer) => customer.assigned_salesman_id === employee.id).map((customer) => customer.id));
  const [savedSelection, setSavedSelection] = useState(selected);
  const [creating, setCreating] = useState<"territory" | "route" | null>(null);
  const [name, setName] = useState("");
  const [geo, setGeo] = useState<TerritoryGeoSelection | null>(null);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const [routeFrom, setRouteFrom] = useState("");
  const [routeTo, setRouteTo] = useState("");
  const [search, setSearch] = useState("");
  const [member, setMember] = useState("");
  const [confirm, setConfirm] = useState(false);
  const { save, busy, toast, clear } = useCardSave();
  const routeStops = new Set(stops.filter((stop) => stop.route_id === routeId).map((stop) => stop.customer_id));
  const eligible = customers.filter((customer) => customer.is_active !== false &&
    (territoryId ? customer.assigned_territory_id === territoryId : !routeId && savedSelection.includes(customer.id)));
  const eligibleIds = new Set(eligible.map(({ id }) => id));
  const selections = selected.filter((id) => eligibleIds.has(id));
  const customerSelectionChanged = selected.length !== savedSelection.length || selected.some(id => !savedSelection.includes(id));
  const assignmentChanged = territoryId !== savedArea.territoryId || routeId !== savedArea.routeId || customerSelectionChanged;
  const selectedRoute = routes.find((route) => route.id === routeId);
  const { mismatch: assignmentMismatch, matchingTerritory } = assignmentRepairOptions(territoryId, selectedRoute,
    territories.find(territory => territory.id === selectedRoute?.territory_id));
  const chooseTerritory = (id: string, keepRoute = false) => {
    clear();
    if (id && id !== territoryId && assignmentMismatch) {
      // A mismatch can hide a saved direct link. Keep it when the corrected
      // territory makes it eligible again. Other customers remain unselected.
      const restored = customers.filter(customer => customer.is_active !== false &&
        customer.assigned_salesman_id === employee.id && customer.assigned_territory_id === id);
      setSelected(current => [...new Set([...current, ...restored.map(customer => customer.id)])]);
    }
    setTerritory(id);
    if (!keepRoute) setRoute("");
    setMember("");
  };
  const candidates = customers.filter((customer) => customer.is_active !== false && (routeId
    ? customer.assigned_territory_id === territoryId && !routeStops.has(customer.id)
    : !customer.assigned_territory_id));
  const movesCustomers = eligible.some(({ id, assigned_salesman_id }) => selections.includes(id) &&
    assigned_salesman_id && assigned_salesman_id !== employee.id);
  const write = () => save(async () => {
    await cardRequest(`/api/identity/employees/${employee.id}/assignment`, "PATCH", {
      territory_id: territoryId || null, route_id: routeId || null, assignment_scope: "selected", customer_ids: selections,
    });
    setSelected(selections);
    setSavedSelection(selections);
    setSavedArea({ territoryId, routeId });
    onAssigned(territories.find((territory) => territory.id === territoryId), routeId || null);
  }, "Assignment saved");
  const routeName = name.trim() || [routeFrom.trim(), routeTo.trim()].filter(Boolean).join(" → ");
  const create = () => save(async () => {
    if (creating === "territory") {
      const result = await cardRequest<{ territory: Territory }>("/api/territories", "POST", {
        name: name.trim() || geo?.name || "",
        description: geo?.description ?? "",
        center_lat: geo?.centerLat ?? null,
        center_lng: geo?.centerLng ?? null,
        radius_km: geo?.radiusKm ?? null,
      });
      setTerritories((rows) => [...rows, result.territory]);
      setTerritory(result.territory.id);
      setRoute("");
    } else {
      const result = await cardRequest<{ route: SalesRoute }>("/api/routes", "POST", { territory_id: territoryId, name: routeName });
      setRoutes((rows) => [...rows, result.route]);
      setRoute(result.route.id);
    }
    setCreating(null);
    setName("");
    setGeo(null);
    setRouteFrom("");
    setRouteTo("");
  }, creating === "territory" ? "Territory created" : "Route created");
  const addMember = () => save(async () => {
    if (routeId) {
      const customer = candidates.find(({ id }) => id === member);
      if (!customer) return;
      const { stop } = await cardRequest<{ stop: SalesRouteStop }>(`/api/routes/${routeId}`, "POST", {
        action: "add_stop", customer_id: customer.id, address: customer.address,
        latitude: customer.latitude, longitude: customer.longitude,
      });
      setStops((current) => [...current, stop]);
    } else {
      const path = `/api/territories/${territoryId}/customers`;
      await cardRequest(path, "PATCH", { add_customer_id: member });
      setCustomers((current) => current.map((customer) => customer.id === member ? { ...customer, assigned_territory_id: territoryId } : customer));
    }
    setMember("");
  }, routeId ? "Route stop added" : "Customer added to territory");

  const selectedTerritory = territories.find((territory) => territory.id === territoryId);
  const territoryArea = selectedTerritory?.center_lat != null && selectedTerritory?.center_lng != null
    ? { centerLat: selectedTerritory.center_lat, centerLng: selectedTerritory.center_lng, radiusKm: Number(selectedTerritory.radius_km ?? 3) }
    : null;
  const mapStops: RouteMapStop[] = stops
    .filter((stop) => stop.route_id === routeId && stop.latitude != null && stop.longitude != null)
    .map((stop) => {
      const customer = customers.find(({ id }) => id === stop.customer_id);
      return {
        key: stop.id, customerId: stop.customer_id, customerName: customer?.customer_name,
        label: stop.label ?? customer?.customer_name ?? "Stop", address: stop.address ?? "",
        latitude: Number(stop.latitude), longitude: Number(stop.longitude),
      };
    });
  const pinStop = async (stop: RouteMapStop) => {
    if (!routeId) return;
    const { stop: saved } = await cardRequest<{ stop: SalesRouteStop }>(`/api/routes/${routeId}`, "POST", {
      action: "add_stop", customer_id: stop.customerId ?? null, label: stop.label,
      address: stop.address, latitude: stop.latitude, longitude: stop.longitude,
    });
    setStops((current) => [...current, saved]);
    if (stop.customerId) setSelected((current) => current.includes(stop.customerId!) ? current : [...current, stop.customerId!]);
  };

  return (
    <div className="space-y-4">
      {toast}
      {!customersOnly && (selectedTerritory || selectedRoute) && (
        <section aria-label="Assigned area and route" className="space-y-2 rounded-xl border border-border p-3">
          <p className="text-sm">
            <span className="font-semibold">{selectedTerritory?.name ?? "No territory"}</span>
            {territoryArea && <span className="text-body"> · {territoryArea.radiusKm} km radius</span>}
            {selectedRoute && <span className="text-body"> · Route: <span className="font-medium text-foreground">{selectedRoute.name}</span></span>}
          </p>
          {territoryArea
            ? <RouteMapBuilder key={`${territoryId}-${routeId}`} readOnly territoryArea={territoryArea} stops={mapStops}
                fallback={<AssignedCustomerAreas customers={customers.filter(customer => savedSelection.includes(customer.id))} noArea="Area unspecified" />} />
            : <p className="text-sm text-body">This territory has no saved map area yet. Create a territory on the map to set its radius, then pin route shops inside it.</p>}
        </section>
      )}
      {assignmentMismatch && <div className="space-y-2 rounded-xl bg-warning/10 p-3 text-sm text-warning-text">
        <p>The current territory and route do not match. Choose how to correct the assignment, then save.</p>
        {!customersOnly && <div className="flex flex-wrap gap-2">
          {matchingTerritory && <button type="button" className={control} disabled={busy} onClick={() => chooseTerritory(matchingTerritory.id, true)}>
            Use {matchingTerritory.name} and keep route
          </button>}
          <button type="button" className={control} disabled={busy} onClick={() => chooseTerritory(territoryId)}>Remove route from employee</button>
        </div>}
        {onOpenArea && <button type="button" className={control} onClick={onOpenArea}>Open Area &amp; routes</button>}
      </div>}
      {!customersOnly && <>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-medium">Territory
            <select className={input} value={territoryId} onChange={(event) => chooseTerritory(event.target.value)}>
              <option value="">Unassigned</option>
              {territories.filter((territory) => territory.is_active !== false || territory.id === territoryId).map((territory) => <option value={territory.id} key={territory.id}>{territory.name}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium">Route
            <select aria-label="Route" className={input} disabled={!territoryId && !routeId} value={routeId} onChange={(event) => { clear(); setRoute(event.target.value); setMember(""); }}>
              <option value="">Unassigned</option>
              {routes.filter((route) => route.id === routeId || (route.territory_id === territoryId && route.is_active !== false)).map((route) => <option value={route.id} key={route.id}>{route.name}</option>)}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={control} onClick={() => { clear(); setCreating("territory"); setName(""); setGeo(null); setMapUnavailable(false); }}>Create territory</button>
          <button type="button" className={control} onClick={() => { clear(); setCreating("route"); setName(""); setRouteFrom(""); setRouteTo(""); }}>Create route</button>
        </div>
        {creating === "territory" && <form className="space-y-3 rounded-xl border border-border bg-muted/30 p-3" onSubmit={(event) => { event.preventDefault(); if ((name.trim() || geo?.name) && (geo || mapUnavailable)) void create(); }}>
          <label className="grid gap-1 text-sm font-medium">Territory name
            <input className={input} value={name} placeholder={geo?.name || "e.g. Kotla Arab Ali Khan"} onChange={(event) => setName(event.target.value)} />
          </label>
          <p className="text-sm text-body">Search or tap the area on the map, then set the radius (2 km, 3 km, or your choice). That circle becomes the territory.</p>
          <TerritoryMapPicker onSelect={(selection) => { setGeo(selection); if (selection?.name) setName((current) => current.trim() ? current : selection.name); }}
            onUnavailable={() => setMapUnavailable(true)} />
          {!geo && !mapUnavailable && <p role="status" className="text-sm text-body">Pick the territory area on the map first.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primary} disabled={busy || !(name.trim() || geo?.name) || (!geo && !mapUnavailable)}>Create territory</button>
            <button type="button" className={control} onClick={() => setCreating(null)}>Cancel</button>
          </div>
        </form>}
        {creating === "route" && <form className="space-y-3 rounded-xl border border-border bg-muted/30 p-3" onSubmit={(event) => { event.preventDefault(); if (territoryId && routeName) void create(); }}>
          <label className="grid gap-1 text-sm font-medium">Territory for this route
            <select className={input} value={territoryId} required onChange={(event) => chooseTerritory(event.target.value)}>
              <option value="">Select territory first</option>
              {territories.filter((territory) => territory.is_active !== false).map((territory) => <option value={territory.id} key={territory.id}>{territory.name}</option>)}
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">From
              <input className={input} value={routeFrom} placeholder="Current location" onChange={(event) => setRouteFrom(event.target.value)} />
            </label>
            <label className="grid gap-1 text-sm font-medium">To
              <input className={input} value={routeTo} placeholder="e.g. Lala Musa" onChange={(event) => setRouteTo(event.target.value)} />
            </label>
          </div>
          <label className="grid gap-1 text-sm font-medium">Route name
            <input className={input} value={name} placeholder={routeName || "From → To"} onChange={(event) => setName(event.target.value)} />
          </label>
          <p className="text-sm text-body">The route is created inside the selected territory. After creating it, pin each shop on the map inside the territory radius and pick or quick-create its customer.</p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primary} disabled={busy || !territoryId || !routeName}>Create route</button>
            <button type="button" className={control} onClick={() => setCreating(null)}>Cancel</button>
          </div>
        </form>}
        {routeId && territoryId && !assignmentMismatch && (
          <section aria-label="Pin route shops" className="space-y-2 rounded-xl border border-border p-3">
            <h3 className="text-sm font-semibold">Pin shops on this route</h3>
            <p className="text-sm text-body">Tap a shop inside the territory circle. A popup lists your customers — select one or quick-create a new customer for that pin.</p>
            <RouteMapBuilder key={`pin-${routeId}`} territoryArea={territoryArea} stops={mapStops}
              customers={customers.filter((customer) => customer.is_active !== false && (!customer.assigned_territory_id || customer.assigned_territory_id === territoryId))}
              onJoinTerritory={async (customerId) => {
                await cardRequest(`/api/territories/${territoryId}/customers`, "PATCH", { add_customer_id: customerId });
                setCustomers((current) => current.map((customer) => customer.id === customerId ? { ...customer, assigned_territory_id: territoryId } : customer));
              }}
              onCreateCustomer={async (pin) => {
                const result = await cardRequest<{ customer: Customer }>("/api/customers", "POST", { ...pin, assigned_territory_id: territoryId });
                if (!result.customer?.id) throw new Error("Unable to create customer.");
                const customer = { ...result.customer, assigned_territory_id: territoryId };
                setCustomers((current) => [...current.filter(({ id }) => id !== customer.id), customer]);
                return customer;
              }}
              onAddStop={(stop) => { void save(async () => pinStop(stop), "Shop pinned on route"); }}
              onRemoveStop={(key) => { void save(async () => {
                await cardRequest(`/api/routes/${routeId}`, "DELETE", { stop_id: key });
                setStops((current) => current.filter((stop) => stop.id !== key));
              }, "Pin removed"); }} />
          </section>
        )}
      </>}
      {!customersOnly && !assignmentMismatch && territoryId && !!candidates.length && (
        <form className="flex flex-wrap items-end gap-2 rounded-xl border border-border p-3" onSubmit={(event) => { event.preventDefault(); if (member) void addMember(); }}>
          <label className="grid min-w-40 flex-1 gap-1 text-sm font-medium">{routeId ? "Customer stop" : "Unassigned customer"}
            <select className={input} value={member} onChange={(event) => { clear(); setMember(event.target.value); }}>
              <option value="">Select customer</option>
              {candidates.map(({ id, customer_name, shop_name, area, phone }) => <option key={id} value={id}>{[customer_name, shop_name !== customer_name ? shop_name : null, area, phone].filter(Boolean).join(" · ")}</option>)}
            </select>
          </label>
          <button type="submit" className={control} disabled={busy || !member}>{routeId ? "Add route stop" : "Add to territory"}</button>
        </form>
      )}
      {customersOnly && <>
        <label className="grid gap-1 text-sm font-medium">Find customers
          <input className={input} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        {!eligible.length && <div className="space-y-2 rounded-xl border border-border bg-muted p-4">
          <p className="text-sm text-body">{routeId ? "This route has no eligible customer stops." : territoryId ? "This territory has no eligible customers." : "Assign a territory before choosing customers."}</p>
          {onOpenArea && <button type="button" onClick={onOpenArea} className={control}>Open Area &amp; routes</button>}
        </div>}
        {!!eligible.length && !eligible.some((customer) => [customer.customer_name, customer.shop_name].join(" ").toLowerCase().includes(search.toLowerCase())) &&
          <p role="status" className="text-sm text-body">No customers match this search.</p>}
        <ul className="max-h-80 divide-y divide-border overflow-y-auto">
          {eligible.filter((customer) => [customer.customer_name, customer.shop_name].join(" ").toLowerCase().includes(search.toLowerCase())).map((customer) => (
            <li key={customer.id}><label className="flex min-h-11 items-center gap-3 px-2 text-sm">
              <input className="size-5 shrink-0 accent-primary focus-visible:outline-ring" type="checkbox" checked={selected.includes(customer.id)} onChange={(event) => {
                clear();
                setSelected(event.target.checked ? [...selected, customer.id] : selected.filter((id) => id !== customer.id));
              }} /> <span>{customer.customer_name}{customer.shop_name ? ` · ${customer.shop_name}` : ""}</span>
            </label></li>
          ))}
        </ul>
      </>}
      <button type="button" className={primary} disabled={busy || Boolean(creating) || assignmentMismatch || (customersOnly ? !eligible.length || !customerSelectionChanged : !assignmentChanged)} onClick={() => {
        if (movesCustomers || selected.length !== selections.length || selectedRoute?.assigned_salesman_id && selectedRoute.assigned_salesman_id !== employee.id) setConfirm(true);
        else void write();
      }}>Save {customersOnly ? "customers" : "assignment"}</button>
      {confirm && <CardDialog title="Replace assignment?" onClose={() => setConfirm(false)}>
        <p className="mb-4 text-sm text-body">Saving can unassign customers outside the new area, move customers from another employee, or transfer the route.</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={control} onClick={() => setConfirm(false)}>Cancel</button>
          <button type="button" className={primary} onClick={() => { setConfirm(false); void write(); }}>Save assignment</button>
        </div>
      </CardDialog>}
    </div>
  );
}

export function EmployeeAccess({ employee }: { employee: Employee }) {
  const load = useCallback(async () => {
    const [legacy, actions] = await Promise.all([
      cardRequest<{ sections: string[]; paymentTicks?: Record<string, boolean> }>(`${cardPath(employee.id)}?view=access`),
      cardRequest<{ available: boolean; revision: number; grants: EmployeeGrant[] }>(`${cardPath(employee.id)}?view=action-access`),
    ]);
    return { legacy, actions };
  }, [employee.id]);
  const { data, error, reload } = useCardData(load);
  if (!employee.profile_id || employee.status !== "active" || employee.is_active === false) return <p className="text-sm text-body">Activate this employee before setting access.</p>;
  if (error) return <CardError text="Could not load employee access." onRetry={reload} />;
  if (!data) return <p role="status" className="text-sm text-body">Loading access…</p>;
  const legacy = <AccessForm employeeId={employee.id} initial={data.legacy.sections} initialPayments={data.legacy.paymentTicks ?? {}} />;
  if (!data.actions.available) return <div className="space-y-3"><p className="text-sm text-body">Individual actions require the employee access database upgrade.</p>{legacy}</div>;
  return <div className="space-y-4">
    <ActionAccessForm employeeId={employee.id} initial={data.actions} />
    <details className="rounded-xl border border-border p-3">
      <summary className="min-h-11 cursor-pointer text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring">Existing feature permissions</summary>
      {legacy}
    </details>
  </div>;
}

const actions = delegableActions();

function ActionAccessForm({ employeeId, initial }: {
  employeeId: string; initial: { revision: number; grants: EmployeeGrant[] };
}) {
  const [grants, setGrants] = useState(() => new Map(initial.grants.map(grant => [grant.action_id, grant.settings])));
  const [baseline, setBaseline] = useState(grants);
  const [revision, setRevision] = useState(initial.revision);
  const { save, busy, toast, clear } = useCardSave();
  const complete = grants.size === actions.length && [...grants.values()].every(settings =>
    (settings.customer_scope === undefined || settings.customer_scope === "all") &&
    (settings.collection_scope === undefined || settings.collection_scope === "all"));
  const dirty = grants.size !== baseline.size || [...grants].some(([action, settings]) =>
    Object.entries(settings).some(([key, value]) => baseline.get(action)?.[key as keyof GrantSettings] !== value) || !baseline.has(action));
  const update = (action: ActionId, settings: GrantSettings | null) => {
    clear();
    setGrants(current => {
      const next = new Map(current);
      if (settings) next.set(action, settings);
      else next.delete(action);
      return next;
    });
  };
  const primaryAction = revision === 0 ? "Activate action access" : "Save action access";
  const toggleGroup = (groupActions: readonly ActionId[], checked: boolean) => {
    clear();
    setGrants(current => {
      const next = new Map(current);
      for (const action of groupActions) {
        if (checked) {
          if (!next.has(action)) next.set(action, newEmployeeGrant(action).settings);
        } else next.delete(action);
      }
      return next;
    });
  };
  const renderAction = (action: ActionId) => {
    const settings = grants.get(action);
    const definition = actionDefinition(action);
    const keys = definition.access === "delegable" ? definition.settings ?? [] : [];
    return <li className="rounded-xl border border-border p-3" key={action}>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input type="checkbox" className="size-5 shrink-0 accent-primary focus-visible:outline-ring" checked={Boolean(settings)}
          onChange={event => update(action, event.target.checked ? newEmployeeGrant(action).settings : null)} />
        {actionLabels[action] ?? action}
      </label>
      {settings && keys.includes("customer_scope") && <label className="grid gap-1 text-sm">Customer scope
        <select className={input} value={settings.customer_scope} onChange={event => update(action, { ...settings, customer_scope: event.target.value as GrantSettings["customer_scope"] })}>
          <option value="assigned">Assigned customers</option><option value="all">All customers</option>
        </select>
      </label>}
      {settings && keys.includes("collection_scope") && <label className="grid gap-1 text-sm">Collection scope
        <select aria-label={action === "collections.view" ? "Viewing scope" : "Recording scope"} className={input} value={settings.collection_scope} onChange={event => update(action, { ...settings, collection_scope: event.target.value as GrantSettings["collection_scope"] })}>
          <option value="own">Own</option><option value="all">All</option>
        </select>
      </label>}
      {settings && keys.includes("auto_approve") && <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" className="size-5 shrink-0 accent-primary focus-visible:outline-ring" checked={settings.auto_approve === true}
          onChange={event => update(action, { ...settings, auto_approve: event.target.checked })} />
        Auto-approve
      </label>}
    </li>;
  };
  const renderGroup = (label: string, groupActions: readonly ActionId[], note?: string) => {
    const grantedCount = groupActions.filter(action => grants.has(action)).length;
    return <details key={label} open={grantedCount > 0} className="rounded-xl border border-border p-3">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring">
        <span>{label}</span>
        <span className="text-xs font-medium text-body">{grantedCount} of {groupActions.length} ticked</span>
      </summary>
      {note && <p className="mt-1 text-xs text-body">{note}</p>}
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input type="checkbox" className="size-5 shrink-0 accent-primary focus-visible:outline-ring"
          aria-label={`Tick all ${label} actions`}
          checked={grantedCount === groupActions.length}
          ref={element => { if (element) element.indeterminate = grantedCount > 0 && grantedCount < groupActions.length; }}
          onChange={event => toggleGroup(groupActions, event.target.checked)} />
        All {label} actions
      </label>
      <ul className="space-y-2">{groupActions.map(renderAction)}</ul>
    </details>;
  };
  return <div className="space-y-4">
    {toast}
    <p className="text-sm text-body">Every menu is listed below with its own actions — tick exactly what this employee may do in each menu. Wizard grants control employee access when cutover is active. Personal tools stay available.</p>
    <fieldset disabled={busy} className="space-y-3">
      <legend className="text-sm font-semibold">Choose employee access</legend>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input type="checkbox" className="size-5 shrink-0 accent-primary focus-visible:outline-ring" checked={complete}
          onChange={event => {
            clear();
            setGrants(event.target.checked ? new Map(actions.map(action => [action, { ...newEmployeeGrant(action, true).settings,
              ...("auto_approve" in (grants.get(action) ?? {}) ? { auto_approve: grants.get(action)?.auto_approve } : {}),
            }])) : new Map());
          }} />
        Complete Owner Access
      </label>
      <p className="text-xs text-body">Includes all delegable actions in every menu below. Account ownership and owner-only controls stay with the owner.</p>
      {accessWizardMenus.map(menu => menu.actions.length > 0
        ? renderGroup(menu.label, menu.actions, menu.note)
        : <div key={menu.section} className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border p-3">
            <span className="text-sm font-semibold">{menu.label}</span>
            <span className="text-xs font-medium text-body">{menu.alwaysVisible ? "Always visible" : menu.note ?? "Owner only"}</span>
          </div>)}
      {accessWizardExtraGroups.map(group => renderGroup(group.label, group.actions, group.note))}
    </fieldset>
    <button className={primary} type="button" disabled={busy || (!dirty && revision > 0)} onClick={() => void save(async () => {
      const result = await cardRequest<{ revision: number }>(cardPath(employeeId), "PATCH", { view: "action-access", revision,
        grants: [...grants].map(([action_id, settings]) => ({ action_id, settings })),
      });
      setRevision(result.revision);
      setBaseline(grants);
    }, "Action access saved")}>{primaryAction}</button>
  </div>;
}

function AccessForm({ employeeId, initial, initialPayments }: { employeeId: string; initial: string[]; initialPayments: Record<string, boolean> }) {
  const [sections, setSections] = useState(() => configureSalesTools(initial));
  const [paymentTicks, setPaymentTicks] = useState(initialPayments);
  const [baselineSections, setBaselineSections] = useState(() => configureSalesTools(initial));
  const [baselinePayments, setBaselinePayments] = useState(initialPayments);
  const { save, busy, toast, clear } = useCardSave();
  const toggle = (id: string, checked: boolean) => {
    clear();
    setSections((current) => configureSalesTools(checked ? [...current, id] : current.filter((item) => item !== id && (id !== "sales" || !item.startsWith("sales:")))));
  };
  const checkbox = (id: string, label: string) => (
    <label key={id} className="flex min-h-11 items-center gap-3 text-sm">
      <input className="size-5 shrink-0 accent-primary focus-visible:outline-ring" type="checkbox" checked={sections.includes(id)}
        onChange={(event) => toggle(id, event.target.checked)} />{label}
    </label>
  );
  const visiblePaymentActions = Object.entries(employeePaymentActions).filter(([id]) => id.includes("_customer_")
    ? sections.includes("customer-payments") : sections.includes("supplier-payments") || sections.includes("supplier-ledger"));
  const salesWithoutTools = sections.includes("sales") && !salesTools.some(({ id }) => sections.includes(`sales:${id}`));
  const sectionsChanged = sections.length !== baselineSections.length || sections.some((id) => !baselineSections.includes(id));
  const paymentsChanged = visiblePaymentActions.some(([id]) => Boolean(paymentTicks[id]) !== Boolean(baselinePayments[id]));
  return (
    <div className="space-y-4">
      {toast}
      <div className="grid gap-3 sm:grid-cols-2">
        {employeeAccessGroups.map((group) => (
          <fieldset key={group.group} disabled={busy} className="rounded-xl border border-border px-3 pb-2">
            <legend className="px-1 text-sm font-semibold">{group.group}</legend>
            {group.sections.map(({ id, label }) => checkbox(id, label))}
          </fieldset>
        ))}
        {sections.includes("sales") && <fieldset disabled={busy} className="rounded-xl border border-border px-3 pb-2">
          <legend className="px-1 text-sm font-semibold">Sales tools</legend>
          {salesTools.map(({ id, label }) => checkbox(`sales:${id}`, label))}
        </fieldset>}
        {!!visiblePaymentActions.length && <fieldset disabled={busy} className="rounded-xl border border-border px-3 pb-2">
          <legend className="px-1 text-sm font-semibold">Payment actions</legend>
          {visiblePaymentActions.map(([id, label]) => <label key={id} className="flex min-h-11 items-center gap-3 text-sm">
            <input className="size-5 shrink-0 accent-primary focus-visible:outline-ring" type="checkbox" checked={paymentTicks[id] === true}
              onChange={(event) => { clear(); setPaymentTicks({ ...paymentTicks, [id]: event.target.checked }); }} />{label}
          </label>)}
        </fieldset>}
      </div>
      {salesWithoutTools && <p role="status" className="text-sm text-body">Choose a sales tool or untick Sales.</p>}
      <button type="button" className={primary} disabled={busy || salesWithoutTools || (!sectionsChanged && !paymentsChanged)} onClick={() => void save(async () => {
        const effectivePayments = Object.fromEntries(visiblePaymentActions.map(([id]) => [id, paymentTicks[id] === true]));
        await cardRequest(cardPath(employeeId), "PATCH", { view: "access", sections, paymentTicks: effectivePayments });
        setPaymentTicks(effectivePayments);
        setBaselineSections(sections);
        setBaselinePayments(effectivePayments);
      }, "Access saved")}>Save access</button>
    </div>
  );
}

type Hours = { duty_start?: string; duty_end?: string; timezone?: string };
export function EmployeeDuty({ id }: { id: string }) {
  const load = useCallback(() => cardRequest<{ override: Hours | null; defaults: Hours | null }>(`${cardPath(id)}?view=duty`), [id]);
  const { data, error, reload } = useCardData(load);
  if (error) return <CardError text="Could not load duty hours." onRetry={reload} />;
  if (!data) return <p role="status" className="text-sm text-body">Loading duty hours…</p>;
  return <DutyForm id={id} {...data} />;
}

function DutyForm({ id, override, defaults }: { id: string; override: Hours | null; defaults: Hours | null }) {
  const defaultStart = defaults?.duty_start || "08:00";
  const defaultEnd = defaults?.duty_end || "16:00";
  const [inherit, setInherit] = useState(!override);
  const [start, setStart] = useState(override?.duty_start || defaultStart);
  const [end, setEnd] = useState(override?.duty_end || defaultEnd);
  const [savedHours, setSavedHours] = useState(override);
  const changed = inherit ? savedHours !== null : !savedHours || start !== savedHours.duty_start || end !== savedHours.duty_end;
  const { save, busy, toast, clear } = useCardSave();
  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save(async () => {
      const hours = inherit ? null : { duty_start: start, duty_end: end };
      await cardRequest(cardPath(id), "PATCH", { view: "duty", hours });
      setSavedHours(hours);
    }, "Duty hours saved"); }}>
      {toast}
      <p className="text-sm text-body">Changes apply at the next clock-in. Duty stops automatically at the scheduled end.</p>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input type="checkbox" className="size-5 accent-primary focus-visible:outline-ring" checked={inherit} onChange={(event) => { clear(); setInherit(event.target.checked); }} /> Use organization defaults
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="grid gap-1 text-sm font-medium">Start<input required disabled={inherit || busy} type="time" className={input} value={inherit ? defaultStart : start} onChange={(event) => { clear(); setStart(event.target.value); }} /></label>
        <label className="grid gap-1 text-sm font-medium">End<input required disabled={inherit || busy} type="time" className={input} value={inherit ? defaultEnd : end} onChange={(event) => { clear(); setEnd(event.target.value); }} /></label>
      </div>
      <p className="text-xs text-body">{defaults?.timezone || "Asia/Karachi"}</p>
      {!inherit && !!start && !!end && start >= end && <p role="alert" className="text-sm text-destructive">End time must be later than the start time.</p>}
      <button type="submit" disabled={busy || !changed || (!inherit && (!start || !end || start >= end))} className={primary}>Save duty hours</button>
    </form>
  );
}
