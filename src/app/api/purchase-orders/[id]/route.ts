import { requirePermission } from "@/lib/identity/authorization";
import { NextRequest } from "next/server";
import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";
import { purchaseOrderMutation } from "@/lib/purchases/order-route";

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "PATCH");
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission(request, "purchases_create");
  return applyCors(await purchaseOrderMutation(request, auth, (await params).id), corsHeadersFor(request));
}
