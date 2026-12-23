import { navigationItems, sectionPermissionGroups, sectionPermissionMap } from "@/lib/tradeos/constants";
import { configureSalesTools, salesTools } from "@/lib/sales/access";
import type { SectionId } from "@/lib/tradeos/types";

export function maskEmployeeCnic(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^••••(?: \d{4})?$/.test(value)) return value;
  const digits = value.replace(/\D/g, "");
  return digits.length > 4 ? `•••• ${digits.slice(-4)}` : "••••";
}

export function employeeDisplayName(...candidates: Array<string | null | undefined>) {
  return candidates.map(value => value?.trim()).find(value => value && !value.includes("@"));
}

export function employeeDirectoryStatus(employee: {
  status: string; is_active?: boolean | null; profile_id?: string | null;
  invite_status?: string | null; invite_expires_at?: string | null;
}, now: number) {
  if (employee.status === "archived") return "Archived";
  if (employee.status === "active" && employee.is_active !== false) return "Active";
  if (employee.invite_status === "pending" && Date.parse(employee.invite_expires_at ?? "") > now) return "Pending invite";
  if (employee.invite_status === "expired" || employee.invite_status === "pending") return "Invite expired";
  return employee.profile_id ? "Inactive" : "Not invited";
}

export const employeeAccessGroups = sectionPermissionGroups.map(({ group, sections }) => ({
  group,
  sections: sections.filter(({ id }) => sectionPermissionMap[id] && sectionPermissionMap[id] !== "owner_only"),
})).filter(({ sections }) => sections.length > 0);

export type EmployeeSectionPermissions = Record<string, unknown> & { granted_sections?: string[] | null };

/** Match the main workspace's explicit sections and legacy boolean fallback. */
export function employeeSectionGrants(permissions: EmployeeSectionPermissions = {}): string[] {
  const explicit = permissions.granted_sections ?? [];
  if (explicit.length) return explicit;
  return navigationItems.filter(({ id }) => {
    const key = sectionPermissionMap[id];
    return key && key !== "owner_only" && permissions[key] === true;
  }).map(({ id }) => id);
}

export const employeePaymentActions = {
  can_create_customer_payments: "Record customer payments",
  can_edit_customer_payments: "Edit customer payments",
  can_void_customer_payments: "Void customer payments",
  can_create_supplier_payments: "Record supplier payments",
  can_edit_supplier_payments: "Edit supplier payments",
  can_void_supplier_payments: "Void supplier payments",
} as const;

const paymentKeys = Object.keys(employeePaymentActions) as (keyof typeof employeePaymentActions)[];
type PaymentTicks = Record<keyof typeof employeePaymentActions, boolean>;

export function employeePaymentTicks(row: Record<string, unknown>) {
  return Object.fromEntries(paymentKeys.map((key) => [key, row[key] === true || row.can_manage_payments === true])) as PaymentTicks;
}

export function employeeAccessPayload(values: unknown[], paymentTicks: Record<string, unknown>, previous: EmployeeSectionPermissions = {}) {
  const supported = new Set<string>([
    ...employeeAccessGroups.flatMap(({ sections }) => sections.map(({ id }) => id)),
    ...salesTools.map(({ id }) => `sales:${id}`),
    "sales:configured",
  ]);
  const sections = values.filter((value): value is string => typeof value === "string" && supported.has(value));
  const granted = [...new Set(configureSalesTools(sections))].filter((id) => !id.startsWith("sales:") || sections.includes("sales"));
  const mapped = Object.fromEntries([...new Set(Object.values(sectionPermissionMap))]
    .filter((key) => key !== "owner_only")
    .map((key) => [key, granted.some((id) => sectionPermissionMap[id as SectionId] === key)]));
  const paymentActions = Object.fromEntries(paymentKeys.map((key) => [
    key, paymentTicks[key] === true && (key.includes("_customer_") ? granted.includes("customer-payments") :
      granted.includes("supplier-payments") || granted.includes("supplier-ledger")),
  ])) as PaymentTicks;
  return {
    ...mapped,
    ...paymentActions,
    can_manage_payments: paymentKeys.every((key) => paymentActions[key]),
    can_manage_inventory: granted.includes("inventory") && previous.can_manage_inventory === true,
    granted_sections: granted,
    updated_at: new Date().toISOString(),
  };
}

export function monthAfter(month: string) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 10);
}

export function dayDutyStatus(record: {
  duty_start?: string | null;
  duty_end?: string | null;
  scheduled_start?: string | null;
  scheduled_end?: string | null;
  total_hours?: number | null;
}) {
  if (!record.duty_start) return "not-started";
  if (!record.duty_end) return "working";
  const expected = (Date.parse(record.scheduled_end ?? "") - Date.parse(record.scheduled_start ?? "")) / 3_600_000;
  if (!Number.isFinite(expected) || expected <= 0 || record.total_hours == null) return "recorded";
  return record.total_hours + 0.01 >= expected ? "complete" : "short";
}
