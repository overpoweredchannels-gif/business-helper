import { createSupabaseService } from "@/lib/supabase/server";
import { actionDefinition, type ActionId } from "./permission-actions";
import { evaluateAction, type ActionActor, type ActionDecision, type ActionScope, type EmployeeState } from "./action-decision";

export { evaluateAction } from "./action-decision";
export type { ActionActor, ActionDecision, ActionScope } from "./action-decision";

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
