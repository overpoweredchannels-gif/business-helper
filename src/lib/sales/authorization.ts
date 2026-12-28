import { resolveActor } from "../identity/api-context";
import { hasSalesTool, type SalesTool } from "./access";
import { readWizardGrant, employeeActionCutoverEnabled } from "../identity/action-cutover";
import { canViewAllSales } from "./access";
import { customerReadScope } from "./customer-read-scope";
import type { ActorContext } from "../identity/types";
import type { GrantSettings } from "../identity/permission-actions";

export async function requireSalesTool(request: Request, tool: SalesTool) {
  const context = await resolveActor(request);
  const actor = context.actor;
  const allowed = Boolean(actor && hasSalesTool({ ...actor.salesAccess, role: actor.role }, tool));
  return { allowed, actor, reason: allowed ? undefined : context.error ?? "The owner has not granted this sales option." };
}

export async function requireSaleRead(request: Request, tool: SalesTool) {
  const legacy = await requireSalesTool(request, tool);
  if (!employeeActionCutoverEnabled()) return {
    ...legacy, allSales: Boolean(legacy.actor && canViewAllSales(legacy.actor.role)), customerScope: undefined,
  };
  const actor = legacy.actor;
  if (!actor) return { allowed: false, actor, allSales: false, customerScope: undefined, reason: legacy.reason };
  for (const action of ["sales.view_all", "sales.view_own"] as const) {
    const grant = await readWizardGrant(request, actor, action, { customerRange: "assigned" });
    if (grant.allowed) {
      return { allowed: true, actor, allSales: action === "sales.view_all", customerScope: grant.settings?.customer_scope, reason: undefined };
    }
  }
  return { allowed: false, actor, allSales: false, customerScope: undefined, reason: "Sales viewing access required." };
}

export function saleCustomerIds(actor: ActorContext, scope?: GrantSettings["customer_scope"]) {
  return scope === "all" ? Promise.resolve(null) : customerReadScope(actor);
}

/** Personal dashboards stay restricted to the caller's sales even with a team grant. */
export async function personalSalesCustomerScope(request: Request, actor: ActorContext): Promise<"none" | "assigned" | "all"> {
  if (!employeeActionCutoverEnabled() || actor.isOwner) return "all";
  const ownScope = { customerRange: "assigned" } as const;
  const grants = await Promise.all([
    readWizardGrant(request, actor, "sales.view_own", ownScope),
    readWizardGrant(request, actor, "sales.view_all", ownScope),
  ]);
  if (grants.some(grant => grant.allowed && grant.settings?.customer_scope === "all")) return "all";
  return grants.some(grant => grant.allowed) ? "assigned" : "none";
}
