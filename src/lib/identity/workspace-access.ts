import type { SectionId } from "@/lib/tradeos/types";
import type { SalesTool } from "@/lib/sales/access";
import { navigationItems, isOwnerOnlySection } from "@/lib/tradeos/constants";
import type { ActionId } from "./permission-actions";

export type WorkspaceAccess = { mode: "legacy" } | { mode: "wizard"; actions: ActionId[]; salesAutoApprove: boolean };

const saleReads = ["sales.view_own", "sales.view_all"] as const;
const salesActions: Record<SalesTool, readonly ActionId[]> = {
  invoice: ["sales.create"],
  history: saleReads,
  orders: saleReads,
  returns: ["sales.return"],
  report: saleReads,
  loadform: saleReads,
  invoices: saleReads,
};

// Every sidebar menu and the exact registry actions ticked for it in the
// access wizard. This is the single menu -> action map: the wizard renders
// it, and wizardSectionAllowed below gates the sidebar/dashboard from the
// same definitions, so a tick can never open a different menu than the one
// it was ticked under. Owner-only menus (Settings, AI, Employees, setup,
// records) are listed with no actions so the wizard shows them as locked
// instead of silently omitting them.
const menuActions: Partial<Record<SectionId, readonly ActionId[]>> = {
  products: ["products.view", "products.create", "products.update", "products.delete"],
  brands: ["brands.view", "brands.create", "brands.update", "brands.delete"],
  categories: ["categories.view", "categories.create", "categories.update", "categories.delete"],
  customers: ["customers.view", "customers.create", "customers.update", "customers.delete", "customers.assign"],
  suppliers: ["suppliers.view", "suppliers.create", "suppliers.update", "suppliers.delete"],
  purchases: ["purchases.view", "purchases.create", "purchases.return", "purchases.review_expenses"],
  sales: ["sales.create", "sales.view_own", "sales.view_all", "sales.return"],
  inventory: ["inventory.view", "inventory.adjust"],
  "customer-payments": ["collections.view", "collections.create"],
  "supplier-payments": ["supplier_payments.view", "supplier_payments.create"],
  expenses: ["expenses.view", "expenses.create"],
  "profit-loss": ["profit_loss.view"],
  "supplier-ledger": ["supplier_ledger.view"],
};

// Sections that also open from a tick listed under another menu, so the
// wizard never shows the same tick twice: Customer Credit reads through
// Customers -> View, and Inventory was already opened by Products -> View
// before inventory.view existed (kept so existing grants do not lose it).
const sectionExtraActions: Partial<Record<SectionId, readonly ActionId[]>> = {
  "customer-credit": ["customers.view"],
  inventory: ["products.view"],
};

export interface AccessWizardMenu {
  section: SectionId;
  label: string;
  actions: readonly ActionId[];
  /** True when the menu is owner-only and can never be ticked. */
  ownerOnly: boolean;
  /** True for Dashboard, which every employee sees. */
  alwaysVisible: boolean;
  note?: string;
}

const menuNotes: Partial<Record<SectionId, string>> = {
  dashboard: "Every employee sees the dashboard.",
  "customer-credit": "Opens with Customers → View customers.",
  "customer-payments": "Customer collections: viewing and recording money received.",
  employees: "Owner only. Approval and field-work ticks are below.",
  "business-settings": "Owner only — currency, billing and ownership stay with the owner.",
};

export const accessWizardMenus: AccessWizardMenu[] = navigationItems.map((item) => ({
  section: item.id,
  label: item.label,
  actions: menuActions[item.id] ?? [],
  ownerOnly: isOwnerOnlySection(item.id),
  alwaysVisible: item.id === "dashboard",
  note: menuNotes[item.id],
}));

// Delegable actions that are not a sidebar menu. Together with the menus
// above these cover every delegable registry action exactly once (asserted
// in scripts/test-employee-action-permissions.ts).
export const accessWizardExtraGroups: Array<{ label: string; note?: string; actions: readonly ActionId[] }> = [
  {
    label: "Approvals",
    note: "Reviewing other employees' submissions.",
    actions: ["approvals.sales_review", "approvals.collections_review", "approvals.leave_review"],
  },
  {
    label: "Field work",
    note: "Territories, routes, visits and team tracking.",
    actions: [
      "visits.record_own",
      "territories.view_own", "territories.view_all", "territories.create", "territories.assign_customers",
      "routes.view_own", "routes.view_all", "routes.create", "routes.update", "routes.manage_stops", "routes.optimize",
      "tracking.view_team",
    ],
  },
];

// Plain-language label for every delegable action, shown in the wizard.
// The registry test asserts none is missing, so a new action cannot ship
// with a raw id as its label.
export const actionLabels: Partial<Record<ActionId, string>> = {
  "sales.create": "Create sales",
  "sales.view_own": "View own sales",
  "sales.view_all": "View all sales",
  "sales.return": "Sales returns",
  "purchases.view": "View purchases",
  "purchases.create": "Create purchases",
  "purchases.return": "Purchase returns",
  "purchases.review_expenses": "Review purchase expenses",
  "collections.view": "View collections",
  "collections.create": "Record collections",
  "customers.view": "View customers",
  "customers.create": "Create customers",
  "customers.update": "Edit customers",
  "customers.delete": "Delete customers",
  "customers.assign": "Assign customers",
  "products.view": "View products",
  "products.create": "Create products",
  "products.update": "Edit products",
  "products.delete": "Delete products",
  "brands.view": "View brands",
  "brands.create": "Create brands",
  "brands.update": "Edit brands",
  "brands.delete": "Delete brands",
  "categories.view": "View categories",
  "categories.create": "Create categories",
  "categories.update": "Edit categories",
  "categories.delete": "Delete categories",
  "inventory.view": "View inventory",
  "inventory.adjust": "Adjust stock",
  "suppliers.view": "View suppliers",
  "suppliers.create": "Create suppliers",
  "suppliers.update": "Edit suppliers",
  "suppliers.delete": "Delete suppliers",
  "expenses.view": "View expenses",
  "expenses.create": "Create expenses",
  "supplier_payments.view": "View supplier payments",
  "supplier_payments.create": "Record supplier payments",
  "supplier_ledger.view": "View supplier ledger",
  "profit_loss.view": "View profit & loss",
  "visits.record_own": "Record own visits",
  "approvals.sales_review": "Review sales",
  "approvals.collections_review": "Review collections",
  "approvals.leave_review": "Review leave",
  "territories.view_own": "View own territory",
  "territories.view_all": "View all territories",
  "territories.create": "Create territories",
  "territories.assign_customers": "Assign territory customers",
  "routes.view_own": "View own routes",
  "routes.view_all": "View all routes",
  "routes.create": "Create routes",
  "routes.update": "Edit routes",
  "routes.manage_stops": "Manage route stops",
  "routes.optimize": "Optimize routes",
  "tracking.view_team": "View team tracking",
};

export function wizardSectionAllowed(actions: readonly ActionId[], section: SectionId): boolean {
  if (section === "dashboard") return true;
  const opening = [...(menuActions[section] ?? []), ...(sectionExtraActions[section] ?? [])];
  return opening.some((action) => actions.includes(action));
}

export function wizardSaleToolAllowed(actions: readonly ActionId[], tool: SalesTool): boolean {
  return salesActions[tool].some((action) => actions.includes(action));
}

export function wizardLanding(actions: readonly ActionId[]): "/" | "/salesman" {
  const business = Object.values(menuActions).flat();
  return business.some((action) => actions.includes(action)) ? "/" : "/salesman";
}
