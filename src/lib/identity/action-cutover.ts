import { createSupabaseUserClient } from "@/lib/supabase/server";
import { resolveActor } from "./api-context";
import { evaluateAction, type ActionActor, type ActionDecision, type ActionScope } from "./action-decision";
import type { ActionId, GrantSettings } from "./permission-actions";
import type { ActorContext } from "./types";
import type { AuthorizationResult } from "./authorization";

/** Read only the verified caller's grant with their own bearer token. */
export async function readWizardGrant(request: Request, actor: ActionActor, action: ActionId, scope?: ActionScope): Promise<ActionDecision> {
  if (actor.isOwner || !actor.isActive) return evaluateAction(actor, action, null, null, scope);
  const token = (request.headers.get("authorization") ?? "").slice(7).trim();
  try {
    const { data, error } = await createSupabaseUserClient(token).rpc("current_employee_action_grant", {
      p_org: actor.organizationId, p_action: action,
    }).abortSignal(AbortSignal.timeout(2_000));
    if (error) return { allowed: false, reason: "lookup_failed", ambiguous: true };
    return evaluateAction(actor, action, data?.employee ?? null, data?.grant ?? null, scope);
  } catch {
    return { allowed: false, reason: "lookup_failed", ambiguous: true };
  }
}

export async function requireAction(request: Request, action: ActionId, scope?: ActionScope) {
  const context = await resolveActor(request).catch(() => ({ actor: undefined, status: 500 }));
  if (!context.actor) return { allowed: false as const, status: context.status ?? 401 };
  const decision = await readWizardGrant(request, context.actor, action, scope);
  return { ...decision, actor: context.actor, status: decision.allowed ? 200 : decision.reason === "lookup_failed" ? 503 : 403 };
}

export function employeeActionCutoverEnabled() {
  return process.env.EMPLOYEE_ACTION_CUTOVER === "1";
}

type WizardAuthorization = AuthorizationResult & { settings?: GrantSettings; employeeId?: string; status?: number };

/** Keep a staged deployment usable before the grant migration is approved. */
export async function requireWizardAction(
  request: Request,
  action: ActionId,
  legacy: () => Promise<AuthorizationResult>,
  scope?: ActionScope,
): Promise<WizardAuthorization> {
  if (!employeeActionCutoverEnabled()) return legacy();
  const result = await requireAction(request, action, scope);
  return result.allowed
    ? { allowed: true, actor: result.actor, settings: result.settings, employeeId: result.employeeId }
    : { allowed: false, reason: result.status === 503 ? "Employee permissions are unavailable." : "Action access required.", status: result.status };
}

export async function wizardActorAllows(request: Request, actor: ActorContext, action: ActionId, legacy: boolean, scope?: ActionScope) {
  if (!employeeActionCutoverEnabled()) return legacy;
  return (await readWizardGrant(request, actor, action, scope)).allowed;
}

/** Resolve a grant hierarchy explicitly. An own grant never widens the handler's query. */
export async function wizardReadScope(
  request: Request, actor: ActorContext, own: ActionId, all: ActionId, legacy: "own" | "all" | null, scope?: ActionScope,
): Promise<"own" | "all" | null> {
  if (!employeeActionCutoverEnabled()) return legacy;
  if ((await readWizardGrant(request, actor, all, scope)).allowed) return "all";
  return (await readWizardGrant(request, actor, own, scope)).allowed ? "own" : null;
}

/** For routes whose write posts immediately. Approval-first actions must use a draft workflow. */
export async function requireImmediateWizardAction(
  request: Request,
  action: ActionId,
  legacy: () => Promise<AuthorizationResult>,
): Promise<WizardAuthorization> {
  const result = await requireWizardAction(request, action, legacy);
  if (result.allowed && result.settings?.auto_approve === false) {
    return { allowed: false, status: 403, reason: "This action requires approval before posting." };
  }
  return result;
}
