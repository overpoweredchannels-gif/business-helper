import type { SectionId } from "@/lib/tradeos/types";
import type { SalesTool } from "@/lib/sales/access";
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

const businessSections: Partial<Record<SectionId, readonly ActionId[]>> = {
  sales: ["sales.create", "sales.return", ...saleReads],
  purchases: ["purchases.view", "purchases.create", "purchases.return", "purchases.review_expenses"],
  products: ["products.view", "products.create", "products.update", "products.delete"],
  inventory: ["products.view", "inventory.adjust"],
  suppliers: ["suppliers.view", "suppliers.create", "suppliers.update", "suppliers.delete"],
  "customer-credit": ["customers.view"],
  expenses: ["expenses.create"],
};

export function wizardSectionAllowed(actions: readonly ActionId[], section: SectionId): boolean {
  return section === "dashboard" || Boolean(businessSections[section]?.some(action => actions.includes(action)));
}

export function wizardSaleToolAllowed(actions: readonly ActionId[], tool: SalesTool): boolean {
  return salesActions[tool].some(action => actions.includes(action));
}

export function wizardLanding(actions: readonly ActionId[]): "/" | "/salesman" {
  return Object.values(businessSections).some(group => group.some(action => actions.includes(action))) ? "/" : "/salesman";
}
