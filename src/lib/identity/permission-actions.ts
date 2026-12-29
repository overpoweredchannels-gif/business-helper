type DelegableAction = {
  access: "delegable";
  settings?: readonly ("customer_scope" | "collection_scope" | "auto_approve")[];
};
type ActionDefinition = DelegableAction | { access: "intrinsic" | "owner" };

// Stable IDs for operations implemented in the app. Feature grouping uses the
// prefix before the dot. Keep S1's diagnostic registry independent of these IDs.
export const PERMISSION_ACTIONS = {
  "sales.create": { access: "delegable", settings: ["customer_scope", "auto_approve"] },
  "sales.view_own": { access: "delegable", settings: ["customer_scope"] },
  "sales.view_all": { access: "delegable", settings: ["customer_scope"] },
  "sales.return": { access: "delegable", settings: ["customer_scope"] },
  "purchases.view": { access: "delegable" },
  "purchases.create": { access: "delegable", settings: ["auto_approve"] },
  "purchases.return": { access: "delegable" },
  "purchases.review_expenses": { access: "delegable" },
  "collections.view": { access: "delegable", settings: ["collection_scope"] },
  "collections.create": { access: "delegable", settings: ["collection_scope", "auto_approve"] },
  "customers.view": { access: "delegable" },
  "customers.create": { access: "delegable", settings: ["auto_approve"] },
  "customers.update": { access: "delegable" },
  "customers.delete": { access: "delegable" },
  "customers.assign": { access: "delegable" },
  "products.view": { access: "delegable" },
  "products.create": { access: "delegable", settings: ["auto_approve"] },
  "products.update": { access: "delegable" },
  "products.delete": { access: "delegable" },
  "brands.view": { access: "delegable" },
  "brands.create": { access: "delegable" },
  "brands.update": { access: "delegable" },
  "brands.delete": { access: "delegable" },
  "categories.view": { access: "delegable" },
  "categories.create": { access: "delegable" },
  "categories.update": { access: "delegable" },
  "categories.delete": { access: "delegable" },
  "inventory.view": { access: "delegable" },
  "inventory.adjust": { access: "delegable" },
  "suppliers.view": { access: "delegable" },
  "suppliers.create": { access: "delegable", settings: ["auto_approve"] },
  "suppliers.update": { access: "delegable" },
  "suppliers.delete": { access: "delegable" },
  "expenses.view": { access: "delegable" },
  "expenses.create": { access: "delegable", settings: ["auto_approve"] },
  "supplier_payments.view": { access: "delegable" },
  "supplier_payments.create": { access: "delegable" },
  "supplier_ledger.view": { access: "delegable" },
  "profit_loss.view": { access: "delegable" },
  "visits.record_own": { access: "delegable" },
  "approvals.sales_review": { access: "delegable" },
  "approvals.collections_review": { access: "delegable" },
  "approvals.leave_review": { access: "delegable" },
  "territories.view_own": { access: "delegable" },
  "territories.view_all": { access: "delegable" },
  "territories.create": { access: "delegable", settings: ["auto_approve"] },
  "territories.assign_customers": { access: "delegable" },
  "routes.view_own": { access: "delegable" },
  "routes.view_all": { access: "delegable" },
  "routes.create": { access: "delegable", settings: ["auto_approve"] },
  "routes.update": { access: "delegable" },
  "routes.manage_stops": { access: "delegable" },
  "routes.optimize": { access: "delegable" },
  "tracking.view_team": { access: "delegable" },
  "tracking.view_own": { access: "intrinsic" },
  "tracking.record_own": { access: "intrinsic" },
  "attendance.view_own": { access: "intrinsic" },
  "attendance.record_own": { access: "intrinsic" },
  "leave.view_own": { access: "intrinsic" },
  "leave.submit": { access: "intrinsic" },
  "profile.view_own": { access: "intrinsic" },
  "profile.update_own": { access: "intrinsic" },
  "profile.change_own_password": { access: "intrinsic" },
  "notifications.read_own": { access: "intrinsic" },
  "notifications.mark_own_read": { access: "intrinsic" },
  "notifications.delete_own": { access: "intrinsic" },
  "permissions.manage": { access: "owner" },
  "employees.deactivate": { access: "owner" },
  "employees.delete": { access: "owner" },
  "currency.change": { access: "owner" },
  "billing.manage": { access: "owner" },
  "ownership.manage": { access: "owner" },
  "feedback.manage": { access: "owner" },
} as const satisfies Record<string, ActionDefinition>;

export type ActionId = keyof typeof PERMISSION_ACTIONS;
export type GrantSettings = {
  customer_scope?: "assigned" | "all";
  collection_scope?: "own" | "all";
  auto_approve?: boolean;
};

export function isActionId(value: string): value is ActionId {
  return Object.hasOwn(PERMISSION_ACTIONS, value);
}

export function actionDefinition(action: ActionId): ActionDefinition {
  return PERMISSION_ACTIONS[action];
}

export function delegableActions(feature?: string): ActionId[] {
  return (Object.keys(PERMISSION_ACTIONS) as ActionId[])
    .filter((action) => actionDefinition(action).access === "delegable" &&
      (feature === undefined || action.startsWith(`${feature}.`)));
}

export function validGrantSettings(action: ActionId, value: unknown): value is GrantSettings {
  const definition = actionDefinition(action);
  if (definition.access !== "delegable" || !value || typeof value !== "object" || Array.isArray(value)) return false;
  const required = definition.settings ?? [];
  const settings = value as GrantSettings;
  if (Object.keys(settings).length !== required.length) return false;
  return required.every((key) => {
    if (!Object.hasOwn(settings, key)) return false;
    switch (key) {
      case "customer_scope":
        return settings.customer_scope === "assigned" || settings.customer_scope === "all";
      case "collection_scope":
        return settings.collection_scope === "own" || settings.collection_scope === "all";
      case "auto_approve":
        return typeof settings.auto_approve === "boolean";
    }
  });
}
