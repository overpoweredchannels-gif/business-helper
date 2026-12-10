import { requirePermission } from "@/lib/identity/authorization";
import { NextRequest } from "next/server";
import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";
import { purchaseOrderMutation } from "@/lib/purchases/order-route";

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "POST");
}

export async function POST(request: NextRequest) {
  const auth = await requirePermission(request, "purchases_create");
  return applyCors(await purchaseOrderMutation(request, auth), corsHeadersFor(request));
}
