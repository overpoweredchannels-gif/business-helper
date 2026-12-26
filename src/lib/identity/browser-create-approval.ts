import type { SupabaseClient } from "@supabase/supabase-js";
import { isCreateApprovalReceipt } from "./create-approval-receipt";

export type BrowserCreateAttempt = { fingerprint: string; key: string };

/** Keep the request identity while a form retries a submission with an uncertain outcome. */
export function browserCreateAttempt(previous: BrowserCreateAttempt | null, profileId: string | undefined, input: Record<string, unknown>): BrowserCreateAttempt {
  // The approval RPC also drops the product form's regenerated timestamp.
  const fingerprint = JSON.stringify([profileId, input], (key, value) => key === "updated_at" ? undefined : value);
  return previous?.fingerprint === fingerprint ? previous : { fingerprint, key: crypto.randomUUID() };
}

export async function requestBrowserCreateApproval(
  db: SupabaseClient, action: "products.create" | "expenses.create" | "purchases.create", input: Record<string, unknown>, key: string,
) {
  const { data, error } = await db.rpc("request_browser_create_approval", {
    p_org: input.organization_id, p_action: action, p_key: key, p_input: input,
  });
  if (error?.code === "PGRST202") return null;
  if (error) throw error;
  if (isCreateApprovalReceipt(data)) return data;
  if (data && typeof data.id === "string") return { id: data.id };
  return null;
}
