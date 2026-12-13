import { createSupabaseService } from "@/lib/supabase/server";
import { resolveActor } from "./api-context";
import { observePermission, type ShadowRoute } from "./permission-shadow";
import type { ActorContext } from "./types";
import type { SupabaseClient } from "@supabase/supabase-js";

type EmployeeRecord = {
  id: string;
  status: string | null;
  is_active: boolean | null;
};

export type EmployeeCheck =
  | { allowed: true; actor: ActorContext; employee: EmployeeRecord | null; supabase: SupabaseClient }
  | { allowed: false; status: number; reason: string };

export type RequireEmployeeOptions = {
  /**
   * GET only. The owner must never be blocked by a missing employee row.
   * POST passes no options, so the owner is blocked by the same 400 as
   * everyone else when there is no row.
   */
  allowOwnerWithoutRecord?: boolean;
  shadow?: ShadowRoute;
};

/**
 * Any signed-in, active employee. No permission grant is required, because
 * this is the employee-rights check — submitting leave, viewing your own
 * leave — not a capability check.
 *
 * Active means status === "active" AND is_active is not false. Either
 * column alone is not enough.
 */
export function isActiveEmployee(row: EmployeeRecord): boolean {
  return row.status === "active" && row.is_active !== false;
}

/**
 * Pure decision step of requireEmployee, factored out so the named cases
 * are executable offline (this repo has no mock runner for src — tests are
 * tsx scripts). It decides only from the resolved actor, the employee row
 * and the query error; requireEmployee below attaches the service client.
 */
export function decideEmployeeAccess(
  actor: ActorContext | null,
  row: EmployeeRecord | null,
  queryError: { message: string } | null,
  options: RequireEmployeeOptions = {},
): { allowed: true; employee: EmployeeRecord | null } | { allowed: false; status: number; reason: string } {
  if (!actor) {
    return { allowed: false, status: 401, reason: "Authentication required" };
  }
  if (!actor.profileId || !actor.organizationId) {
    return { allowed: false, status: 403, reason: "No employee profile" };
  }

  const isOwner = actor.isOwner === true || actor.role === "owner";

  if (isOwner && options.allowOwnerWithoutRecord) {
    // Owner path: never blocked by a missing, duplicate or inactive employee row.
    const employee = !queryError && row && isActiveEmployee(row) ? row : null;
    return { allowed: true, employee };
  }

  if (queryError) {
    return { allowed: false, status: 500, reason: "Unable to resolve employee record" };
  }
  if (!row || !isActiveEmployee(row)) {
    return { allowed: false, status: 403, reason: "Active employee record required" };
  }

  return { allowed: true, employee: row };
}

export async function requireEmployee(
  request: Request,
  options: RequireEmployeeOptions = {},
): Promise<EmployeeCheck> {
  let actor: ActorContext | null;
  try {
    actor = (await resolveActor(request)).actor ?? null;
  } catch {
    return { allowed: false, status: 500, reason: "Unable to resolve actor context" };
  }

  if (!actor) {
    return { allowed: false, status: 401, reason: "Authentication required" };
  }
  if (!actor.profileId || !actor.organizationId) {
    return { allowed: false, status: 403, reason: "No employee profile" };
  }

  let supabase: SupabaseClient;
  try {
    supabase = createSupabaseService();
  } catch (err) {
    return {
      allowed: false,
      status: 500,
      reason: err instanceof Error ? err.message : "Supabase is not configured.",
    };
  }

  const { data, error } = await supabase
    .from("employees")
    .select("id, status, is_active")
    .eq("profile_id", actor.profileId)
    .eq("organization_id", actor.organizationId)
    .maybeSingle();

  const row = (data ?? null) as EmployeeRecord | null;
  const decision = decideEmployeeAccess(actor, row, error, options);
  if (options.shadow) observePermission(options.shadow, { allowed: decision.allowed, actor });
  if (!decision.allowed) {
    return decision;
  }

  return { allowed: true, actor, employee: decision.employee, supabase };
}
