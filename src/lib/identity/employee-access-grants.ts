import { actionDefinition, delegableActions, isActionId, validGrantSettings, type ActionId, type GrantSettings } from "./permission-actions";

export type EmployeeGrant = { action_id: ActionId; settings: GrantSettings };

export function parseEmployeeGrants(value: unknown): EmployeeGrant[] | null {
  if (!Array.isArray(value) || value.length > delegableActions().length) return null;
  const grants: EmployeeGrant[] = [];
  const seen = new Set<string>();
  for (const row of value) {
    if (!row || typeof row.action_id !== "string" || !isActionId(row.action_id) ||
        seen.has(row.action_id) || !validGrantSettings(row.action_id, row.settings)) return null;
    seen.add(row.action_id);
    grants.push({ action_id: row.action_id, settings: row.settings });
  }
  return grants;
}

export function newEmployeeGrant(action: ActionId, complete = false): EmployeeGrant {
  const settings: GrantSettings = {};
  const definition = actionDefinition(action);
  for (const key of definition.access === "delegable" ? definition.settings ?? [] : []) {
    if (key === "customer_scope") settings.customer_scope = complete ? "all" : "assigned";
    if (key === "collection_scope") settings.collection_scope = complete ? "all" : "own";
    if (key === "auto_approve") settings.auto_approve = false;
  }
  return { action_id: action, settings };
}
