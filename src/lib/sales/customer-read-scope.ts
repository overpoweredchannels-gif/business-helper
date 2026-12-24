import type { ActorContext } from "@/lib/identity/types";
import { allPages } from "@/lib/supabase/all-pages";
import { loadSalesmanAssignmentScope } from "./salesman-workspace-service";

/** null means owner access. An empty list is an empty scope, even for legacy elevated roles. */
export async function customerReadScope(
  actor: Pick<ActorContext, "isOwner" | "organizationId" | "profileId">,
  load = loadSalesmanAssignmentScope,
): Promise<string[] | null> {
  if (actor.isOwner) return null;
  const scope = await load({ organizationId: actor.organizationId, profileId: actor.profileId });
  if (!scope || scope.employee.is_active === false || scope.employee.status !== "active") return [];
  return scope.eligibleCustomerIds;
}

/** A caller-supplied report filter can narrow a staff scope, never expand it. */
export function intersectCustomerIds(allowed: string[] | null, requested: string[]) {
  if (allowed === null) return requested;
  if (requested.length === 0) return allowed;
  const ids = new Set(allowed);
  return requested.filter(id => ids.has(id));
}

export async function readCustomerBatches<T>(ids: string[] | null, load: (ids: string[] | null, from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  if (ids === null) return allPages((from, to) => load(null, from, to));
  const data: T[] = [];
  for (let start = 0; start < ids.length; start += 100) {
    const batch = ids.slice(start, start + 100);
    const result = await allPages((from, to) => load(batch, from, to));
    if (result.error) return result;
    data.push(...(result.data ?? []));
  }
  return { data, error: null };
}
