import { salesTools, type SalesTool } from "../sales/access";
import type { SectionId } from "../tradeos/types";
import { isOwnerOnlySection } from "../tradeos/constants";

// Feature registry (S1, Employee Settings reconstruction, 11 Dec 2026).
// One explicit list of every owner section, every Sales tool and every
// permission-gated API action. It registers EXISTING ids only; it does not
// create new ticks and does not change any access decision. The drift test
// (scripts/test-feature-registry.ts) fails if the nav, the Sales tools, the
// picker groups or ACTION_PERMISSION_MAP gain an id that is missing here.

export type FeatureKind = "section" | "sales-tool" | "action";

export interface FeatureDef {
  id: string;
  label: string;
  group: string;
  kind: FeatureKind;
  /** section kind: the SectionId (also the granted_sections key). */
  sectionId?: SectionId;
  /** sales-tool kind: the tool id (granted_sections key is `sales:<id>`). */
  salesTool?: SalesTool;
  /** action kind: the key in ACTION_PERMISSION_MAP. */
  action?: string;
  /** section kind: true when the section is in navigationItems. */
  inNav?: boolean;
  /** section kind: owner-only per sectionPermissionMap; never employee-visible. */
  ownerOnly?: boolean;
}

export const GROUP_ALWAYS = "Always visible";
export const GROUP_OWNER_ONLY = "Owner only (not in the picker)";
export const GROUP_UNLISTED = "Unlisted (not in the sidebar)";

const section = (
  sectionId: SectionId,
  label: string,
  group: string,
  inNav = true,
): FeatureDef => ({ id: `section:${sectionId}`, label, group, kind: "section", sectionId, inNav, ownerOnly: isOwnerOnlySection(sectionId) });

const SECTIONS: FeatureDef[] = [
  section("dashboard", "Dashboard", GROUP_ALWAYS),
  section("setup-import", "Setup & Data Import", GROUP_OWNER_ONLY),
  section("business-records", "Export Business Records", GROUP_OWNER_ONLY),
  section("staff-permissions", "Staff & Permissions", GROUP_OWNER_ONLY, false),
  section("products", "Products", "Products & Brands"),
  section("brands", "Brands", "Products & Brands"),
  section("categories", "Categories", "Products & Brands"),
  section("sales", "Sales", "Sales & Customers"),
  section("customers", "Customers", "Sales & Customers"),
  section("customer-credit", "Customer Credit", "Sales & Customers"),
  section("purchases", "Purchases", "Purchases & Suppliers"),
  section("suppliers", "Suppliers", "Purchases & Suppliers"),
  section("supplier-ledger", "Supplier Ledger", "Purchases & Suppliers"),
  section("customer-payments", "Customer Payments", "Payments & Inventory"),
  section("supplier-payments", "Supplier Payments", "Payments & Inventory"),
  section("inventory", "Inventory", "Payments & Inventory"),
  section("expenses", "Expenses", "Money & Reports"),
  section("profit-loss", "Profit & Loss", "Money & Reports"),
  section("business-intelligence", "Business Intelligence", "Money & Reports"),
  section("ai-analytics", "AI Analytics", "AI & Intelligence"),
  section("ai-assistant", "AI Assistant", "AI & Intelligence"),
  section("ai-business-query", "AI Business Query", "AI & Intelligence"),
  section("ai-voice-operator", "AI Voice Operator", "AI & Intelligence"),
  section("market-intelligence", "Market Intelligence", "AI & Intelligence"),
  section("employees", "Employees", "Staff & Field Ops"),
  section("territories", "Territories", "Staff & Field Ops", false),
  section("routes", "Routes", "Staff & Field Ops", false),
  section("staff-duty", "Staff Duty", "Staff & Field Ops", false),
  section("live-tracking", "Live Tracking", "Staff & Field Ops", false),
  section("notifications", "Notifications", "Staff & Field Ops", false),
  section("business-settings", "Business Settings", "System Settings"),
  // In sectionPermissionMap but in neither the sidebar nor the picker.
  section("task-manager", "Task Manager", GROUP_UNLISTED, false),
  section("activity-logs", "Activity Logs", GROUP_UNLISTED, false),
  section("security-check", "Security Check", GROUP_UNLISTED, false),
  section("deployment", "Deployment", GROUP_UNLISTED, false),
  section("mobile-app", "Mobile App", GROUP_UNLISTED, false),
];

const SALES_TOOLS: FeatureDef[] = salesTools.map((tool) => ({
  id: `sales-tool:${tool.id}`,
  label: tool.label,
  group: "Sales access",
  kind: "sales-tool" as const,
  salesTool: tool.id,
}));

const action = (key: string, label: string, group: string): FeatureDef => ({
  id: `action:${key}`,
  label,
  group,
  kind: "action",
  action: key,
});

const ACTIONS: FeatureDef[] = [
  action("create_sale", "Create a sale", "API actions: sales"),
  action("create_draft_sale", "Create a draft sale", "API actions: sales"),
  action("approve_draft_sale", "Approve a draft sale", "API actions: sales"),
  action("create_purchase", "Create a purchase", "API actions: purchases"),
  action("create_expense", "Create an expense", "API actions: money"),
  action("create_task", "Create a task", "API actions: money"),
  action("create_customer", "Create a customer", "API actions: master data"),
  action("create_supplier", "Create a supplier", "API actions: master data"),
  action("create_product", "Create a product", "API actions: master data"),
  action("assign_staff", "Assign staff", "API actions: staff"),
  action("reassign_staff", "Reassign staff", "API actions: staff"),
  action("remove_staff", "Remove staff", "API actions: staff"),
  action("staff_query", "Query staff", "API actions: staff"),
  action("manage_employees", "Manage employees", "API actions: staff"),
  action("manage_territories", "Manage territories", "API actions: field"),
  action("manage_routes", "Manage routes", "API actions: field"),
  action("record_visit", "Record a visit", "API actions: field"),
  action("location_query", "Query locations", "API actions: field"),
  action("inventory_query", "Query inventory", "API actions: queries"),
  action("business_query", "Business query", "API actions: queries"),
  action("market_intelligence", "Market intelligence", "API actions: queries"),
  action("view_own_reports", "View own reports", "API actions: queries"),
];

export const FEATURE_REGISTRY: readonly FeatureDef[] = [...SECTIONS, ...SALES_TOOLS, ...ACTIONS];

export function featuresOfKind(kind: FeatureKind): FeatureDef[] {
  return FEATURE_REGISTRY.filter((feature) => feature.kind === kind);
}

export function featureForSection(sectionId: string): FeatureDef | undefined {
  return FEATURE_REGISTRY.find((feature) => feature.kind === "section" && feature.sectionId === sectionId);
}

/**
 * Human label for a key stored in staff_permissions.granted_sections.
 * Returns null for internal markers that must never be shown (sales:configured)
 * and undefined when the key is not a Sales key (caller keeps its own label).
 */
export function labelForGrantKey(key: string): string | null | undefined {
  if (key === "sales:configured") return null;
  if (key.startsWith("sales:")) {
    const tool = salesTools.find((entry) => `sales:${entry.id}` === key);
    return tool ? tool.label : null;
  }
  return undefined;
}
