import { after } from "next/server";
import { createSupabaseService } from "@/lib/supabase/server";
import { can, type ActionActor, type ActionDecision, type ActionScope } from "./action-authorization";
import type { ActionId } from "./permission-actions";

export type ShadowRoute = {
  route: `/api/${string}`;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  action: ActionId;
};

export function shadowObservation(location: ShadowRoute, organizationId: string, legacyAllowed: boolean, proposed: ActionDecision) {
  const proposedAllowed = "ambiguous" in proposed ? null : proposed.allowed;
  if (legacyAllowed === proposedAllowed) return null;
  return {
    organization_id: organizationId,
    employee_id: proposed.employeeId ?? null,
    action_id: location.action,
    route: location.route,
    method: location.method,
    legacy_allowed: legacyAllowed,
    proposed_allowed: proposedAllowed,
    reason: proposed.reason,
  };
}

export type ShadowObservation = NonNullable<ReturnType<typeof shadowObservation>>;

/** Compare after the response using only the actor identity and the route template. */
export function observePermission(
  location: ShadowRoute,
  legacy: { allowed: boolean; actor?: ActionActor },
  scope?: ActionScope,
): void {
  if (process.env.EMPLOYEE_PERMISSION_SHADOW !== "1" || !legacy.actor?.organizationId) return;

  const { organizationId, profileId, isActive, isOwner } = legacy.actor;
  const legacyAllowed = legacy.allowed;
  try {
    after(async () => {
      try {
        const proposed = await can({ organizationId, profileId, isActive, isOwner }, location.action, scope);
        const row = shadowObservation(location, organizationId, legacyAllowed, proposed);
        if (!row) return;
        const { error } = await createSupabaseService().from("employee_permission_shadow_log")
          .insert(row)
          .abortSignal(AbortSignal.timeout(2_000));
        if (error) console.warn("[permission-shadow] Observation could not be stored");
      } catch {
        console.warn("[permission-shadow] Observation could not be stored");
      }
    });
  } catch {
    // A missing request lifecycle must not affect the legacy route decision.
    console.warn("[permission-shadow] Observation could not be scheduled");
  }
}
