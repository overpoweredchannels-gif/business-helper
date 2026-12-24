import { createSupabaseService } from "@/lib/supabase/server";
import { selectWithColumnFallback } from "@/lib/supabase/select-with-column-fallback";
import { parseEmployeeGrants } from "./employee-access-grants";
import type { ActorContext } from "./types";

export async function collectionAccess(actor: ActorContext) {
  if (actor.isOwner) return { configured: false, view: "all", create: "all", employeeId: null } as const;
  const db = createSupabaseService();
  const floor = ["id", "status", "is_active"];
  const result = await selectWithColumnFallback<{ id: string; status: string; is_active: boolean | null; action_access_revision?: number | null }>({
    columns: [...floor, "action_access_revision"], floor,
    run: fields => db.from("employees").select(fields.join(","))
      .eq("organization_id", actor.organizationId).eq("profile_id", actor.profileId).maybeSingle(),
  });
  if (result.error) throw result.error;
  const employee = result.data;
  if (!employee || employee.status !== "active" || employee.is_active === false) {
    return { configured: false, view: null, create: null, employeeId: null } as const;
  }
  if (!employee.action_access_revision) {
    if (result.columns.includes("action_access_revision")) {
      return { configured: true, employeeId: employee.id, view: null, create: null } as const;
    }
    return { configured: false, employeeId: employee.id,
      view: actor.permissions?.includes("sales_view") ? "own" : null,
      create: actor.permissions?.includes("field_sales") ? "own" : null,
    } as const;
  }
  const access = await db.rpc("read_employee_action_access", { p_org: actor.organizationId, p_employee: employee.id });
  if (access.error) throw access.error;
  const grants = parseEmployeeGrants(access.data?.grants);
  if (!grants) throw new Error("Invalid employee grants");
  return { configured: true, employeeId: employee.id,
    view: grants.find(grant => grant.action_id === "collections.view")?.settings.collection_scope ?? null,
    create: grants.find(grant => grant.action_id === "collections.create")?.settings.collection_scope ?? null,
  } as const;
}
