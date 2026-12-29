import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isActionId, type ActionId } from "../src/lib/identity/permission-actions";
import type { ShadowObservation } from "../src/lib/identity/permission-shadow";

// Only explicit ticks are inputs. These are proposals for review, never grants.
const knownTicks: Readonly<Partial<Record<string, readonly ActionId[]>>> = {
  sales: ["sales.create", "sales.view_own"],
  "sales:invoice": ["sales.create"],
  "sales:history": ["sales.view_own"],
  "sales:orders": ["sales.create", "sales.view_own"],
  "sales:returns": ["sales.return"],
  "sales:invoices": ["sales.view_own"],
  purchases: ["purchases.view", "purchases.create", "purchases.return", "purchases.review_expenses"],
  customers: ["customers.view", "customers.create", "customers.update", "customers.delete", "customers.assign"],
  products: ["products.view", "products.create", "products.update", "products.delete"],
  suppliers: ["suppliers.view", "suppliers.create", "suppliers.update", "suppliers.delete"],
  expenses: ["expenses.view", "expenses.create"],
  brands: ["brands.view", "brands.create", "brands.update", "brands.delete"],
  categories: ["categories.view", "categories.create", "categories.update", "categories.delete"],
  inventory: ["inventory.view", "inventory.adjust"],
  "customer-payments": ["collections.view", "collections.create"],
  "supplier-payments": ["supplier_payments.view", "supplier_payments.create"],
  "supplier-ledger": ["supplier_ledger.view"],
  "profit-loss": ["profit_loss.view"],
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const routeTemplate = /^\/api\/[a-z_/-]+(\[[a-z_]+\][a-z_/-]*)?$/;
const methods = new Set(["GET", "POST", "PATCH", "PUT", "DELETE"]);
const reasons = new Set([
  "allowed", "inactive_employee", "no_employee", "owner_only", "no_grant",
  "invalid_settings", "scope_missing", "scope_denied", "lookup_failed",
]);

type EmployeeTicks = { organization_id: string; employee_id: string; granted_sections: string[] };
type ReportInput = { employees: EmployeeTicks[]; observations: ShadowObservation[] };
type Finding = Pick<ShadowObservation, "action_id" | "route" | "method" | "reason">;

function newEmployee(organization_id: string, employee_id: string) {
  return {
    organization_id,
    employee_id,
    gains: [] as Finding[],
    loses: [] as Finding[],
    ambiguous: [] as Finding[],
    ticksForReview: [] as { tick: string; candidates: readonly ActionId[] }[],
    unmappedTickCount: 0,
  };
}

export function generatePermissionReport(input: ReportInput) {
  const employees = new Map<string, ReturnType<typeof newEmployee>>();
  const getEmployee = (org: string, employee: string) => {
    const key = `${org}/${employee}`;
    const entry = employees.get(key) ?? newEmployee(org, employee);
    employees.set(key, entry);
    return entry;
  };
  // Check the input at the file boundary to avoid echoing arbitrary strings.
  if (!Array.isArray(input.employees) || !Array.isArray(input.observations)) throw new Error("Expected employees and observations arrays");
  for (const employee of input.employees) {
    if (!employee || !uuid.test(employee.organization_id) || !uuid.test(employee.employee_id) ||
        !Array.isArray(employee.granted_sections) || employee.granted_sections.some((tick) => typeof tick !== "string")) {
      throw new Error("Invalid employee tick row");
    }
    const entry = getEmployee(employee.organization_id, employee.employee_id);
    const ticks = new Set(employee.granted_sections);
    for (const tick of ticks) {
      if (tick === "sales:configured" || (tick === "sales" && ticks.has("sales:configured"))) continue;
      if (Object.hasOwn(knownTicks, tick)) entry.ticksForReview.push({ tick, candidates: knownTicks[tick] ?? [] });
      else entry.unmappedTickCount++;
    }
  }

  let unlinkedObservationCount = 0;
  const seen = new Set<string>();
  for (const row of input.observations) {
    if (!row || !uuid.test(row.organization_id) || !isActionId(row.action_id) || !routeTemplate.test(row.route) ||
        !methods.has(row.method) || !reasons.has(row.reason) || typeof row.legacy_allowed !== "boolean" ||
        (row.proposed_allowed !== null && typeof row.proposed_allowed !== "boolean")) {
      throw new Error("Invalid shadow observation");
    }
    if (row.proposed_allowed === row.legacy_allowed) continue;
    if (row.employee_id === null) {
      unlinkedObservationCount++;
      continue;
    }
    if (!uuid.test(row.employee_id)) throw new Error("Invalid employee ID in shadow observation");
    const entry = getEmployee(row.organization_id, row.employee_id);
    const result = row.proposed_allowed === null ? "ambiguous" : row.proposed_allowed ? "gains" : "loses";
    const { action_id, route, method, reason } = row;
    const finding = { action_id, route, method, reason };
    const key = JSON.stringify([row.organization_id, row.employee_id, result, finding]);
    if (!seen.has(key)) entry[result].push(finding);
    seen.add(key);
  }

  return { employees: [...employees.values()], unlinkedObservationCount };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (!process.argv[2]) throw new Error("Pass a JSON snapshot path");
    const input = JSON.parse(readFileSync(process.argv[2], "utf8")) as ReportInput;
    console.log(JSON.stringify(generatePermissionReport(input), null, 2));
  } catch {
    console.error("Unable to generate the permission report. Supply a valid JSON snapshot with employees and observations.");
    process.exitCode = 1;
  }
}
