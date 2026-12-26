import { actionDefinition, validGrantSettings, type ActionId, type GrantSettings } from "./permission-actions";
import type { ActorContext } from "./types";

export type ActionActor = Pick<ActorContext, "isOwner" | "isActive" | "organizationId" | "profileId">;
export type EmployeeState = { id: string; status: string | null; is_active: boolean | null };

// The caller supplies a server-verified restriction on the operation. For
// example, "assigned" requires an assignment check or a scoped query.
export type ActionScope = {
  customerRange?: "assigned" | "all";
  collectionRange?: "own" | "all";
};

export type ActionDecision =
  | { allowed: true; reason: "allowed"; employeeId?: string; settings?: GrantSettings }
  | { allowed: false; reason: "owner_only" | "no_employee" | "inactive_employee" | "no_grant" | "scope_denied"; employeeId?: string }
  | { allowed: false; reason: "lookup_failed" | "invalid_settings" | "scope_missing"; employeeId?: string; ambiguous: true };

export function evaluateAction(
  actor: ActionActor,
  action: ActionId,
  employee: EmployeeState | null,
  grant: { settings: unknown } | null,
  scope: ActionScope = {},
): ActionDecision {
  if (!actor.isActive) return { allowed: false, reason: "inactive_employee" };
  if (!actor.organizationId || !actor.profileId) return { allowed: false, reason: "no_employee" };
  if (actor.isOwner) return { allowed: true, reason: "allowed" };
  if (!employee) return { allowed: false, reason: "no_employee" };
  const employeeId = employee.id;
  if (employee.status !== "active" || employee.is_active === false) {
    return { allowed: false, reason: "inactive_employee", employeeId };
  }

  const { access } = actionDefinition(action);
  if (access === "owner") return { allowed: false, reason: "owner_only", employeeId };
  if (access === "intrinsic") return { allowed: true, reason: "allowed", employeeId };
  if (!grant) return { allowed: false, reason: "no_grant", employeeId };
  if (!validGrantSettings(action, grant.settings)) {
    return { allowed: false, reason: "invalid_settings", employeeId, ambiguous: true };
  }
  const settings = grant.settings;
  if ((settings.customer_scope && !scope.customerRange) || (settings.collection_scope && !scope.collectionRange)) {
    return { allowed: false, reason: "scope_missing", employeeId, ambiguous: true };
  }
  if ((settings.customer_scope === "assigned" && scope.customerRange === "all") ||
      (settings.collection_scope === "own" && scope.collectionRange === "all")) {
    return { allowed: false, reason: "scope_denied", employeeId };
  }
  return { allowed: true, reason: "allowed", employeeId, settings };
}
