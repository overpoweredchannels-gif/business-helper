import { authorizedFetch } from "@/lib/tradeos/authorized-fetch";
import { purchaseCloudFetch } from "@/lib/desktop/cloud-endpoint";
import { isDesktopApp, isNetworkError } from "@/lib/offline/identity-cache";

async function sendOrder(path: string, method: string, body: unknown, offlineMessage: string) {
  if (!navigator.onLine) throw new Error(offlineMessage);
  const send = isDesktopApp() ? purchaseCloudFetch : authorizedFetch;
  let response: Response;
  try {
    response = await send(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch (error) {
    if (!navigator.onLine || isNetworkError(error)) throw new Error(offlineMessage);
    throw error;
  }
  const data = await response.json();
  if (!response.ok || !(method === "POST" ? data?.order?.id : data?.status === "cancelled")) {
    throw new Error(data?.error || "Purchase order request failed");
  }
}

export async function createPurchaseOrder(input: Record<string, unknown>, key: string, offlineMessage: string) {
  await sendOrder("/api/purchase-orders", "POST", { ...input, request_key: key }, offlineMessage);
}

export async function cancelPurchaseOrder(id: string, offlineMessage: string) {
  await sendOrder(`/api/purchase-orders/${encodeURIComponent(id)}`, "PATCH", { status: "cancelled" }, offlineMessage);
}
