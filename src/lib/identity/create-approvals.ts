import { createSupabaseService } from "@/lib/supabase/server";
import type { ActorContext } from "./types";
import type { ActionId } from "./permission-actions";

export { isCreateApprovalReceipt } from "./create-approval-receipt";

export async function submitEmployeeCreate(actor: ActorContext, action: ActionId, input: Record<string, unknown>, requestKey: string = crypto.randomUUID()) {
  const { data, error } = await createSupabaseService().rpc("submit_employee_create_request", {
    p_org: actor.organizationId, p_actor: actor.profileId, p_action: action, p_key: requestKey, p_input: input,
  });
  if (error && input.payment_parts && (!/^[0-9A-Z]{5}$/.test(error.code ?? "") || error.code === "PGRST202")) {
    throw Object.assign(new Error("Purchase confirmation is unavailable. All payment lines remain pending."), { status: 503 });
  }
  if (error) throw new Error(error.code === "22023" ? error.message : "The create request could not be saved.");
  return data;
}
