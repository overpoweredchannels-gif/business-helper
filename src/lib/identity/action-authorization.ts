import { createSupabaseService } from "@/lib/supabase/server";
import { resolveActor } from "./api-context";
import { actionDefinition, validGrantSettings, type ActionId, type GrantSettings } from "./permission-actions";
import type { ActorContext } from "./types";

export type ActionActor = Pick<ActorContext, "isOwner" | "isActive" | "organizationId" | "profileId">;
type EmployeeState = { id: string; status: string | null; is_active: boolean | null };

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

/** For server-authenticated actors. This helper never reads legacy roles or ticks. */
export async function can(actor: ActionActor, action: ActionId, scope?: ActionScope): Promise<ActionDecision> {
  if (actor.isOwner || !actor.isActive || !actor.organizationId || !actor.profileId) {
    return evaluateAction(actor, action, null, null, scope);
  }

  let employee: EmployeeState | null = null;
  try {
    const service = createSupabaseService();
    const result = await service.from("employees")
      .select("id, status, is_active")
      .eq("organization_id", actor.organizationId)
      .eq("profile_id", actor.profileId)
      .abortSignal(AbortSignal.timeout(2_000))
      .maybeSingle<EmployeeState>();
    if (result.error) return { allowed: false, reason: "lookup_failed", ambiguous: true };
    employee = result.data;
    if (!employee || employee.status !== "active" || employee.is_active === false ||
        actionDefinition(action).access !== "delegable") {
      return evaluateAction(actor, action, employee, null, scope);
    }
    const grant = await service.from("employee_action_grants")
      .select("settings")
      .eq("organization_id", actor.organizationId)
      .eq("employee_id", employee.id)
      .eq("action_id", action)
      .abortSignal(AbortSignal.timeout(2_000))
      .maybeSingle<{ settings: unknown }>();
    if (grant.error) return { allowed: false, reason: "lookup_failed", employeeId: employee.id, ambiguous: true };
    return evaluateAction(actor, action, employee, grant.data, scope);
  } catch {
    return { allowed: false, reason: "lookup_failed", employeeId: employee?.id, ambiguous: true };
  }
}

/** Enforcement entry point for future cutover. Shadow routes do not call it. */
export async function requireAction(request: Request, action: ActionId, scope?: ActionScope) {
  const context = await resolveActor(request).catch(() => ({ actor: undefined, status: 500 }));
  if (!context.actor) return { allowed: false as const, status: context.status ?? 401 };
  const decision = await can(context.actor, action, scope);
  return { ...decision, actor: context.actor, status: decision.allowed ? 200 : decision.reason === "lookup_failed" ? 503 : 403 };
}
