"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { Customer, Employee, EmployeeDesignation, SalesRoute, SalesRouteStop, Territory } from "@/lib/tradeos/types";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { authorizedFetch } from "@/lib/tradeos/authorized-fetch";
import { readJsonBody } from "@/lib/tradeos/safe-json";
import { formatBooksMoney } from "@/lib/tradeos/formatters";
import { buildWhatsAppUrl, buildWhatsAppInviteMessage } from "@/lib/identity/staff-invitation";
import { DEFAULT_STAFF_DESIGNATION } from "@/lib/identity/staff-roles";
import { SaveFeedbackToast, type SaveFeedback } from "@/components/settings/SaveFeedbackToast";
import { useRegional } from "@/components/regional/RegionalProvider";

const DESIGNATIONS: EmployeeDesignation[] = [
  "salesman",
  "delivery_rider",
  "field_officer",
  "collection_officer",
  "supervisor",
  "manager",
  "owner",
];

const inputStyle: React.CSSProperties = {
  minHeight: "2.75rem",
  padding: "0.5rem 0.75rem",
  border: "1px solid var(--color-input)",
  borderRadius: "0.375rem",
  fontSize: "0.875rem",
  background: "var(--color-card)",
  color: "var(--color-foreground)",
};

const emptyForm: Record<string, string> = {
  full_name: "",
  phone: "",
  cnic: "",
  email: "",
  designation: DEFAULT_STAFF_DESIGNATION,
  department: "",
  joining_date: "",
  employee_id: "",
  status: "inactive",
  assigned_supervisor_id: "",
  assigned_territory_id: "",
  assigned_route_id: "",
};

type EmployeeSummary = Employee & {
  assigned_route_name?: string | null;
  assigned_territory_name?: string | null;
  assigned_customer_count: number;
  invoice_count: number;
  authored_invoice_count: number;
  total_sales: number;
  remaining_balance: number;
  unpaid_invoices: number;
  customers: Array<{ id: string; customer_name: string; shop_name?: string | null; invoice_count: number; total_sales: number; remaining_balance: number; unpaid_invoices: number }>;
};

const actionClass = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-input bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const primaryAction = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

type InviteShare = { employee: Employee; inviteLink: string; loginId: string; expiresAt: string };
type Confirmation = { action: "delete" | "replace" | "deactivate"; employee: Employee };

export default function EmployeeManagement({ onViewProfile, isOwner }: { onViewProfile?: (employeeId: string) => void; isOwner: boolean }) {
  const { t, language } = useRegional();
  const designationDisplay = (d: string) => {
    const labels: Record<string, string> = {
      salesman: t('fsm.employees.designation.salesman'),
      delivery_rider: t('fsm.employees.designation.deliveryRider'),
      field_officer: t('fsm.employees.designation.fieldOfficer'),
      collection_officer: t('fsm.employees.designation.collectionOfficer'),
      supervisor: t('fsm.employees.designation.supervisor'),
      manager: t('fsm.employees.designation.manager'),
      owner: t('fsm.employees.designation.owner'),
    };
    return labels[d] ?? d;
  };
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [form, setForm] = useState<Record<string, string>>({ ...emptyForm });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [feedback, setFeedback] = useState<(SaveFeedback & { retry?: () => void }) | null>(null);
  const feedbackId = useRef(0);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const saveId = useRef<string | null>(null);
  const inviteLock = useRef(false);
  const [share, setShare] = useState<InviteShare | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [organizationName, setOrganizationName] = useState("your organization");
  const [inviting, setInviting] = useState(false);
  const [tab, setTab] = useState<"management" | "profiles">("management");
  const [territories, setTerritories] = useState<Territory[]>([]);
  const [routes, setRoutes] = useState<SalesRoute[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [routeStops, setRouteStops] = useState<SalesRouteStop[]>([]);
  const [assignmentScope, setAssignmentScope] = useState<"route_only" | "route_all" | "selected">("route_only");
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<string[]>([]);
  const [summaries, setSummaries] = useState<EmployeeSummary[]>([]);
  const [expandedProfileId, setExpandedProfileId] = useState<string | null>(null);

  const loadOrganization = async () => {
    try {
      const res = await authorizedFetch("/api/identity/organization/current");
      const data = await readJsonBody(res);
      if (data?.organization?.name) setOrganizationName(data.organization.name);
    } catch {
      // best-effort; fall back to generic label
    }
  };

  const load = async () => {
    try {
      setLoading(true);
      loadOrganization();
      const [res, optionsRes, summariesRes] = await Promise.all([
        cloudFetch("/api/identity/employees"),
        cloudFetch("/api/customers/assignment-options"),
        cloudFetch("/api/identity/employees/summaries"),
      ]);
      const [data, optionsData, summariesData] = await Promise.all([readJsonBody(res), readJsonBody(optionsRes), readJsonBody(summariesRes)]);
      if (res.status === 403) {
        setMessage({ type: "error", text: t('fsm.routes.accessDenied') });
      } else if (Array.isArray(data?.employees)) {
        setEmployees(data.employees);
      } else {
        setMessage({ type: "error", text: t('fsm.employees.loadEmployeesFailed') });
      }
      if (optionsData?.ok) {
        setTerritories(optionsData.territories ?? []);
        setRoutes(optionsData.routes ?? []);
        setRouteStops(optionsData.routeStops ?? []);
      }
      if (summariesData?.ok) setSummaries(summariesData.employees ?? []);
      const customerRes = await cloudFetch("/api/customers");
      const customerData = await readJsonBody(customerRes);
      if (customerData && Array.isArray(customerData.customers)) setCustomers(customerData.customers);
    } catch {
      setMessage({ type: "error", text: t('tracking.networkError') });
    } finally {
      setNow(Date.now());
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const clock = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(clock);
  }, []);

  const setField = (key: string, value: string) => {
    setFeedback(null);
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const resetForm = () => {
    saveId.current = null;
    setForm({ ...emptyForm });
    setEditingId(null);
    setAssignmentScope("route_only");
    setSelectedCustomerIds([]);
  };

  const startEdit = (employee: Employee) => {
    setFeedback(null);
    saveId.current = null;
    setEditingId(employee.id);
    setForm({
      full_name: employee.full_name ?? "",
      phone: employee.phone ?? "",
      cnic: employee.cnic ?? "",
      email: employee.email ?? "",
      designation: employee.designation,
      department: employee.department ?? "",
      joining_date: employee.joining_date ?? "",
      employee_id: employee.employee_id ?? "",
      status: employee.status,
      assigned_supervisor_id: employee.assigned_supervisor_id ?? "",
      assigned_territory_id: employee.assigned_territory_id ?? "",
      assigned_route_id: employee.assigned_route_id ?? "",
    });
    setAssignmentScope("selected");
    setSelectedCustomerIds(customers.filter((customer) => customer.assigned_salesman_id === employee.id).map((customer) => customer.id));
  };

  const editingEmployee = employees.find((employee) => employee.id === editingId);
  const canAssignInEdit = Boolean(editingEmployee && (
    editingEmployee.invite_status === "accepted" ||
    (editingEmployee.status === "active" && editingEmployee.invite_status === "none")
  ));
  const pendingCount = employees.filter((employee) => employee.invite_status === "pending" &&
    Date.parse(employee.invite_expires_at ?? "") > now).length;

  const save = async () => {
    if (saveLock.current) return;
    if (!form.full_name.trim()) {
      setFeedback({ id: ++feedbackId.current, kind: "error", message: t('fsm.employees.nameRequired') });
      return;
    }
    saveLock.current = true;
    setSaving(true);
    setFeedback(null);
    setMessage(null);
    try {
      if (!editingId) saveId.current ??= crypto.randomUUID();
      const res = await cloudFetch(
        editingId ? `/api/identity/employees/${editingId}` : "/api/identity/employees",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(editingId ? form : { ...form, save_id: saveId.current }),
        },
      );
      const data = await readJsonBody(res);
      if (!res.ok || !data?.employee) throw new Error("employee save failed");
      if (canAssignInEdit) {
        const assignmentRes = await cloudFetch(`/api/identity/employees/${data.employee.id}/assignment`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            territory_id: form.assigned_territory_id || null,
            route_id: form.assigned_route_id || null,
            assignment_scope: assignmentScope,
            customer_ids: selectedCustomerIds,
          }),
        });
        const assignmentData = await readJsonBody(assignmentRes);
        if (!assignmentRes.ok || !assignmentData?.ok) throw new Error("assignment save failed");
      }
      setEmployees((previous) => editingId
        ? previous.map((employee) => employee.id === editingId ? data.employee : employee)
        : [data.employee, ...previous.filter((employee) => employee.id !== data.employee.id)]);
      resetForm();
      setFeedback({ id: ++feedbackId.current, kind: "success", message: t('fsm.employees.savedSuccessfully') });
      void load();
    } catch {
      setFeedback({ id: ++feedbackId.current, kind: "error", message: t('fsm.employees.saveFailed'), retry: () => void save() });
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  const requestSave = () => {
    if (editingEmployee?.status === "active" && form.status !== "active") {
      setConfirmation({ action: "deactivate", employee: editingEmployee });
      return;
    }
    void save();
  };

  const remove = async (id: string) => {
    try {
      const res = await cloudFetch(`/api/identity/employees/${id}`, { method: "DELETE" });
      const data = await readJsonBody(res);
      if (!res.ok || !data?.success) throw new Error("employee delete failed");
      setMessage({ type: "ok", text: t('fsm.employees.employeeDeleted') });
      if (editingId === id) resetForm();
      void load();
    } catch {
      setMessage({ type: "error", text: t('fsm.employees.deleteFailed') });
    }
  };

  const generateInvite = async (employee: Employee) => {
    if (inviteLock.current) return;
    inviteLock.current = true;
    setInviting(true);
    setMessage(null);
    setFeedback(null);
    setCopied(false);
    try {
      const res = await cloudFetch("/api/identity/staff/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeId: employee.id }),
      });
      const data = await readJsonBody(res);
      if (!res.ok || !data?.loginId || !data.inviteLink || !data.expiresAt) throw new Error("invite creation failed");
      setShare({ employee, loginId: data.loginId, inviteLink: data.inviteLink, expiresAt: data.expiresAt });
      void load();
    } catch {
      setFeedback({ id: ++feedbackId.current, kind: "error", message: t('fsm.employees.inviteGenFailed'), retry: () => void generateInvite(employee) });
    } finally {
      inviteLock.current = false;
      setInviting(false);
    }
  };

  const copyInviteLink = async (invite: InviteShare) => {
    try {
      await navigator.clipboard.writeText(invite.inviteLink);
      setCopied(true);
    } catch {
      setFeedback({ id: ++feedbackId.current, kind: "error", message: t('fsm.employees.inviteCopyFailed'), retry: () => void copyInviteLink(invite) });
    }
  };

  const shareAvailable = share !== null && Date.parse(share.expiresAt) > now;
  const whatsAppLink = shareAvailable && buildWhatsAppUrl(share.employee.phone ?? "", buildWhatsAppInviteMessage({
    organizationName,
    employeeName: share.employee.full_name,
    designationLabel: designationDisplay(share.employee.designation),
    loginId: share.loginId,
    inviteLink: share.inviteLink,
    language,
  }));

  const availableRoutes = routes.filter((route) => !form.assigned_territory_id || route.territory_id === form.assigned_territory_id);
  const selectedRouteCustomerIdSet = new Set(routeStops.filter((stop) => stop.route_id === form.assigned_route_id && stop.customer_id).map((stop) => String(stop.customer_id)));
  const eligibleCustomers = customers.filter((customer) => customer.is_active !== false && (
    form.assigned_route_id
      ? selectedRouteCustomerIdSet.has(customer.id)
      : Boolean(form.assigned_territory_id) && customer.assigned_territory_id === form.assigned_territory_id
  ));
  const formatMoney = (value: number) => formatBooksMoney(value);

  return (
    <div className="operations-section py-4">
      <SaveFeedbackToast feedback={share ? null : feedback} onDismiss={() => setFeedback(null)} onRetry={feedback?.retry} retryLabel={t('dashboard.retry')} />
      {confirmation && (
        <EmployeeDialog title={t(confirmation.action === "replace" ? 'fsm.employees.replaceInvite' : confirmation.action === "deactivate" ? 'fsm.employees.deactivateEmployee' : 'fsm.employees.delete')}
          onClose={() => setConfirmation(null)}>
          <p className="mt-2 text-sm text-body">{t(confirmation.action === "replace"
            ? 'fsm.employees.replaceInviteWarning' : confirmation.action === "deactivate"
              ? 'fsm.employees.deactivateEmployeeWarning' : 'fsm.employees.deleteConfirmPrompt')}</p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" className={actionClass} onClick={() => setConfirmation(null)}>{t('common.cancel')}</button>
            <button type="button" className={confirmation.action === "replace" ? primaryAction : actionClass + " text-destructive"}
              onClick={() => {
                const { action, employee } = confirmation;
                setConfirmation(null);
                if (action === "replace") void generateInvite(employee);
                else if (action === "deactivate") void save();
                else void remove(employee.id);
              }}
            >
              {t(confirmation.action === "replace" ? 'fsm.employees.replaceInvite' : confirmation.action === "deactivate" ? 'fsm.employees.deactivateEmployee' : 'fsm.employees.confirmDelete')}
            </button>
          </div>
        </EmployeeDialog>
      )}
      {share && (
        <EmployeeDialog title={t('fsm.employees.shareInvite')} onClose={() => { setShare(null); setFeedback(null); }}>
          <p className="mt-2 text-sm text-body">{t('fsm.employees.inviteLinkExpiry')}</p>
          <input aria-label={t('fsm.employees.shareInvite')} className="mt-3 min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            readOnly value={share.inviteLink} onFocus={(event) => event.target.select()} />
          {feedback?.kind === "error" && <p role="alert" className="mt-2 text-sm text-destructive">{feedback.message}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={actionClass} disabled={!shareAvailable} onClick={() => { setFeedback(null); void copyInviteLink(share); }}>
              {t(copied ? 'fsm.employees.inviteCopied' : 'fsm.employees.copyLink')}
            </button>
            {whatsAppLink && <a className={primaryAction} href={whatsAppLink} target="_blank" rel="noreferrer">{t('fsm.employees.whatsappInvite')}</a>}
            <button type="button" className={actionClass} onClick={() => { setShare(null); setFeedback(null); }}>{t('fsm.employees.close')}</button>
          </div>
        </EmployeeDialog>
      )}
      <div className="operations-toolbar">
        <div>
          <h2 style={{ fontSize: "1.25rem", fontWeight: 600, margin: "0" }}>{t('fsm.employees.title')}</h2>
          <p style={{ fontSize: "0.875rem", color: "var(--color-muted-foreground)", margin: "0.25rem 0 0" }}>
            Field sales team, delivery riders, and supervisors.
          </p>
        </div>
        <button
          className={actionClass}
          onClick={load}
        >
          {t('fsm.routes.refresh')}
        </button>
      </div>

      {message && (
        <p
          style={{
            fontSize: "0.875rem",
            margin: "0.75rem 0",
            color: message.type === "ok" ? "var(--color-success)" : "var(--color-destructive)",
          }}
        >
          {message.text}
        </p>
      )}

      <div style={{ display: "flex", gap: "0.5rem", margin: "1rem 0", borderBottom: "1px solid var(--color-border)", paddingBottom: "0.75rem" }}>
        <button type="button" className={tab === "management" ? primaryAction : actionClass} aria-pressed={tab === "management"} onClick={() => setTab("management")}>{t('fsm.employees.tabManagement')}</button>
        <button type="button" className={tab === "profiles" ? primaryAction : actionClass} aria-pressed={tab === "profiles"} onClick={() => setTab("profiles")}>{t('fsm.employees.tabProfiles')}</button>
      </div>

      {tab === "management" ? <>

      {isOwner && (
        <fieldset disabled={saving} className="min-w-0 [&_input:focus-visible]:outline-2 [&_input:focus-visible]:outline-ring [&_select:focus-visible]:outline-2 [&_select:focus-visible]:outline-ring"
          style={{
            border: "1px solid var(--color-border)",
            borderRadius: "0.5rem",
            padding: "1rem",
            margin: "1rem 0",
            display: "grid",
            gap: "0.625rem",
            gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
          }}
        >
          <legend className="px-1 text-base font-semibold text-foreground">
            {editingId ? t('fsm.employees.edit') : t('fsm.employees.addNewEmployee')}
            {!editingId && pendingCount > 0 && <span role="status" className="ms-2 rounded-full bg-muted px-2 py-1 text-xs font-medium text-foreground">
              {t('fsm.employees.pendingInviteCount').replace('{count}', String(pendingCount))}
            </span>}
          </legend>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <label htmlFor="employee-full-name" style={{ fontSize: "0.75rem", color: "var(--color-foreground)" }}>{t('fsm.employees.fullName')}</label>
            <input id="employee-full-name" style={inputStyle} value={form.full_name} onChange={(e) => setField("full_name", e.target.value)} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <label htmlFor="employee-designation" style={{ fontSize: "0.75rem", color: "var(--color-foreground)" }}>{t('fsm.employees.designation')}</label>
            <select id="employee-designation" style={inputStyle} value={form.designation} onChange={(e) => setField("designation", e.target.value)}>
              {DESIGNATIONS.map((d) => (
                <option key={d} value={d}>
                  {designationDisplay(d)}
                </option>
              ))}
            </select>
          </div>
          {canAssignInEdit && <>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <label style={{ fontSize: "0.75rem", color: "var(--color-foreground)" }}>{t('fsm.employees.territory')}</label>
            <select style={inputStyle} value={form.assigned_territory_id} onChange={(event) => { setField("assigned_territory_id", event.target.value); setField("assigned_route_id", ""); setSelectedCustomerIds([]); }}>
              <option value="">{t('fsm.employees.noTerritory')}</option>
              {territories.map((territory) => <option key={territory.id} value={territory.id}>{territory.name}</option>)}
            </select>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <label style={{ fontSize: "0.75rem", color: "var(--color-foreground)" }}>{t('fsm.employees.route')}</label>
            <select style={inputStyle} value={form.assigned_route_id} disabled={!form.assigned_territory_id} onChange={(event) => { setField("assigned_route_id", event.target.value); setSelectedCustomerIds([]); }}>
              <option value="">{t('fsm.employees.noRoute')}</option>
              {availableRoutes.map((route) => <option key={route.id} value={route.id}>{route.name}</option>)}
            </select>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <label style={{ fontSize: "0.75rem", color: "var(--color-foreground)" }}>{t('fsm.employees.assignCustomers')}</label>
            <select style={inputStyle} value={assignmentScope} disabled={!form.assigned_territory_id} onChange={(event) => setAssignmentScope(event.target.value as "route_only" | "route_all" | "selected")}>
              <option value="route_only">{t('fsm.employees.assignRouteOnly')}</option>
              <option value="route_all">{t('fsm.employees.assignAllSelection')}</option>
              <option value="selected">{t('fsm.employees.assignSelectedOnly')}</option>
            </select>
          </div>
          {assignmentScope === "selected" && form.assigned_territory_id && (
            <div style={{ gridColumn: "1 / -1", border: "1px solid var(--color-border)", borderRadius: "0.4rem", padding: "0.75rem" }}>
              <div style={{ fontSize: "0.78rem", fontWeight: 600, marginBottom: "0.5rem" }}>Choose customers from {form.assigned_route_id ? "this route" : "this territory"}</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: "0.4rem", maxHeight: "220px", overflowY: "auto" }}>
                {eligibleCustomers.map((customer) => <label key={customer.id} style={{ display: "flex", gap: "0.45rem", border: "1px solid var(--color-border)", borderRadius: "0.35rem", padding: "0.45rem", fontSize: "0.75rem" }}><input type="checkbox" checked={selectedCustomerIds.includes(customer.id)} onChange={(event) => setSelectedCustomerIds((current) => event.target.checked ? [...current, customer.id] : current.filter((id) => id !== customer.id))} /><span>{customer.customer_name}{customer.shop_name ? ` · ${customer.shop_name}` : ""}</span></label>)}
                {eligibleCustomers.length === 0 && <span style={{ fontSize: "0.75rem", color: "var(--color-muted-foreground)" }}>{t('fsm.employees.noCustomersAvailable')}</span>}
              </div>
            </div>
          )}
          </>}
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <label htmlFor="employee-phone" style={{ fontSize: "0.75rem", color: "var(--color-foreground)" }}>{t('fsm.employees.phone')}</label>
            <input id="employee-phone" style={inputStyle} value={form.phone} onChange={(e) => setField("phone", e.target.value)} placeholder="03xx-xxxxxxx" />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <label htmlFor="employee-cnic" style={{ fontSize: "0.75rem", color: "var(--color-foreground)" }}>{t('fsm.employees.cnic')}</label>
            <input id="employee-cnic" style={inputStyle} value={form.cnic} onChange={(e) => setField("cnic", e.target.value)} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <label htmlFor="employee-email" style={{ fontSize: "0.75rem", color: "var(--color-foreground)" }}>{t('fsm.employees.email')}</label>
            <input id="employee-email" style={inputStyle} value={form.email} onChange={(e) => setField("email", e.target.value)} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <label htmlFor="employee-department" style={{ fontSize: "0.75rem", color: "var(--color-foreground)" }}>{t('fsm.employees.department')}</label>
            <input id="employee-department" style={inputStyle} value={form.department} onChange={(e) => setField("department", e.target.value)} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <label htmlFor="employee-employee_id" style={{ fontSize: "0.75rem", color: "var(--color-foreground)" }}>{t('fsm.employees.employeeId')}</label>
            <input id="employee-employee_id" style={inputStyle} value={form.employee_id} onChange={(e) => setField("employee_id", e.target.value)} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <label htmlFor="employee-joining_date" style={{ fontSize: "0.75rem", color: "var(--color-foreground)" }}>{t('fsm.employees.joiningDate')}</label>
            <input id="employee-joining_date" style={inputStyle} type="date" value={form.joining_date} onChange={(e) => setField("joining_date", e.target.value)} />
          </div>
          {editingEmployee?.profile_id && (editingEmployee.invite_status === "accepted" || editingEmployee.invite_status === "none") && <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <label htmlFor="employee-status" style={{ fontSize: "0.75rem", color: "var(--color-foreground)" }}>{t('fsm.employees.status')}</label>
            <select id="employee-status" style={inputStyle} value={form.status} onChange={(e) => setField("status", e.target.value)}>
              <option value="active">{t('products.active')}</option>
              <option value="inactive">{t('products.inactive')}</option>
              <option value="archived">{t('common.archived')}</option>
            </select>
          </div>}
          <div
            style={{
              display: "flex",
              gap: "0.5rem",
              alignItems: "flex-end",
              gridColumn: "1 / -1",
            }}
          >
            <button type="button" className={primaryAction} onClick={requestSave}>
              {saving ? t('common.saving') : t(editingId ? 'fsm.employees.saveChanges' : 'common.save')}
            </button>
            {editingId && (
              <button
                className={actionClass}
                onClick={() => { setFeedback(null); resetForm(); }}
              >
                {t('common.cancel')}
              </button>
            )}
          </div>
        </fieldset>
      )}

      {loading ? (
        <p style={{ fontSize: "0.875rem", color: "var(--color-muted-foreground)" }}>{t('fsm.employees.loadingEmployees')}</p>
      ) : employees.length === 0 ? (
        <p style={{ fontSize: "0.875rem", color: "var(--color-muted-foreground)" }}>
          No employees yet. Add your first field sales team member above.
        </p>
      ) : (
        <div className="operations-card overflow-hidden rounded-xl border border-border bg-card">
          {employees.map((emp, index) => (
            <div
              key={emp.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "0.75rem 1rem",
                borderTop: index === 0 ? "none" : "1px solid var(--color-border)",
                gap: "0.75rem",
                flexWrap: "wrap",
              }}
            >
              <div>
                <div style={{ fontWeight: 500, fontSize: "0.875rem" }}>
                  {emp.full_name}
                  {emp.status === "active" ? null : (
                    <span
                      style={{
                        marginLeft: "0.5rem",
                        fontSize: "0.7rem",
                        background: "var(--color-destructive-bg)",
                        color: "var(--color-destructive)",
                        borderRadius: "999px",
                        padding: "0.125rem 0.5rem",
                      }}
                    >
                      {emp.status}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: "0.75rem", color: "var(--color-muted-foreground)" }}>
                  {designationDisplay(emp.designation)}
                  {emp.phone ? ` · ${emp.phone}` : ""}
                  {emp.employee_id ? ` · ID: ${emp.employee_id}` : ""}
                  {emp.login_id ? ` · Profile ID: ${emp.login_id}` : ""}
                </div>
              </div>
              {isOwner && (
                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  {onViewProfile && (
                    <button
                      type="button"
                      onClick={() => onViewProfile(emp.id)}
                      className="min-h-11 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {t('employees.hub.profileTab')}
                    </button>
                  )}
                  {emp.status !== "archived" && emp.invite_status !== "accepted" &&
                    (!emp.profile_id || emp.invite_status === "pending" || emp.invite_status === "expired") && (
                    <button type="button" className={actionClass} disabled={inviting}
                      onClick={() => {
                        if (emp.invite_status === "pending" || emp.invite_status === "expired") {
                          setConfirmation({ action: "replace", employee: emp });
                        } else void generateInvite(emp);
                      }}
                    >
                      {t(emp.invite_status === "pending" || emp.invite_status === "expired" ? 'fsm.employees.replaceInvite' : 'fsm.employees.createInvite')}
                    </button>
                  )}
                  <button type="button" className={actionClass} onClick={() => startEdit(emp)}>{t('fsm.employees.edit')}</button>
                  <button type="button" className={actionClass + " text-destructive"} onClick={() => setConfirmation({ action: "delete", employee: emp })}>{t('fsm.employees.delete')}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      </> : (
        <div className="operations-card overflow-hidden rounded-xl border border-border bg-card">
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", minWidth: "980px", borderCollapse: "collapse", fontSize: "0.78rem" }}>
              <thead><tr style={{ background: "var(--color-muted)", textAlign: "left", color: "var(--color-body)" }}><th style={{ padding: "0.7rem" }}>{t('fsm.employees.colEmployee')}</th><th>{t('fsm.employees.colTerritoryRoute')}</th><th>{t('fsm.employees.colCustomers')}</th><th>{t('fsm.employees.colInvoices')}</th><th>{t('fsm.employees.colTotalSales')}</th><th>{t('fsm.employees.colRemaining')}</th><th>{t('fsm.employees.colUnpaid')}</th><th>{t('fsm.employees.colActions')}</th></tr></thead>
              <tbody>{summaries.map((employee) => <Fragment key={employee.id}>
                <tr style={{ borderTop: "1px solid var(--color-border)" }}>
                  <td style={{ padding: "0.7rem" }}><strong>{employee.full_name}</strong><div style={{ color: "var(--color-muted-foreground)", textTransform: "capitalize" }}>{designationDisplay(employee.designation)}</div></td>
                  <td>{employee.assigned_territory_name ?? "No territory"}<div style={{ color: "var(--color-muted-foreground)" }}>{employee.assigned_route_name ?? "No route"}</div></td>
                  <td>{employee.assigned_customer_count}</td><td>{employee.invoice_count}<div style={{ color: "var(--color-muted-foreground)" }}>{employee.authored_invoice_count} created by employee</div></td>
                  <td>{formatMoney(employee.total_sales)}</td><td style={{ color: employee.remaining_balance > 0 ? "var(--color-warning)" : "var(--color-success)", fontWeight: 600 }}>{formatMoney(employee.remaining_balance)}</td><td>{employee.unpaid_invoices}</td>
                  <td><div style={{ display: "flex", gap: "0.35rem" }}>{onViewProfile && (<button type="button" onClick={() => onViewProfile(employee.id)} className="min-h-11 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('employees.hub.profileTab')}</button>)}<button className={actionClass} onClick={() => setExpandedProfileId((current) => current === employee.id ? null : employee.id)}>{expandedProfileId === employee.id ? t('fsm.employees.close') : t('fsm.employees.colCustomers')}</button><button className={actionClass} onClick={() => { startEdit(employee); setTab("management"); }}>{t('fsm.employees.edit')}</button></div></td>
                </tr>
                {expandedProfileId === employee.id && <tr key={`${employee.id}-customers`}><td colSpan={8} style={{ padding: "0.8rem", background: "var(--color-muted)" }}>
                  <div style={{ fontWeight: 600, marginBottom: "0.5rem" }}>{t('fsm.employees.assignedPortfolio')}</div>
                  {employee.customers.length === 0 ? <span style={{ color: "var(--color-muted-foreground)" }}>{t('fsm.employees.noCustomersAssigned')}</span> : <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse" }}><thead><tr style={{ textAlign: "left", color: "var(--color-muted-foreground)" }}><th style={{ padding: "0.4rem" }}>{t('fsm.employees.colCustomer')}</th><th>{t('fsm.employees.colInvoices')}</th><th>{t('fsm.employees.colSales')}</th><th>{t('fsm.employees.colRemaining')}</th><th>{t('fsm.employees.colUnpaid')}</th></tr></thead><tbody>{employee.customers.map((customer) => <tr key={customer.id} style={{ borderTop: "1px solid var(--color-border)" }}><td style={{ padding: "0.45rem" }}>{customer.customer_name}{customer.shop_name ? ` · ${customer.shop_name}` : ""}</td><td>{customer.invoice_count}</td><td>{formatMoney(customer.total_sales)}</td><td>{formatMoney(customer.remaining_balance)}</td><td>{customer.unpaid_invoices}</td></tr>)}</tbody></table></div>}
                </td></tr>}
              </Fragment>)}</tbody>
            </table>
          </div>
          {!loading && summaries.length === 0 && <p style={{ padding: "1rem", color: "var(--color-muted-foreground)", fontSize: "0.8rem" }}>{t('fsm.employees.noProfilesFound')}</p>}
        </div>
      )}
    </div>
  );
}

function EmployeeDialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  return (
    <dialog ref={dialog} aria-label={title} onClose={onClose}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-border bg-card p-5 text-foreground shadow-xl backdrop:bg-foreground/30"
    >
      <h3 className="text-lg font-semibold">{title}</h3>
      {children}
    </dialog>
  );
}
