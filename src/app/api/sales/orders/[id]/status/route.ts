import { NextRequest, NextResponse } from "next/server";
import { ownerOrderContext, readBody, toResponse, auditOrder } from "@/lib/sales/orders-http";
import { setOrderStatus } from "@/lib/sales/orders-service";

export const runtime = "nodejs";

type OrderContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: OrderContext) {
  const o = await ownerOrderContext(request); // 1. 401/403 before reading the body
  if (!o.ok) return o.error;
  const body = await readBody(request); // 2. bad JSON -> 400
  if (!body || typeof body.status !== "string")
    return NextResponse.json({ error: "status is required.", code: "status_required" }, { status: 400 });
  const { id } = await context.params;
  try {
    const r = await setOrderStatus(o.db, o.ctx, id, body.status);
    await auditOrder(o.ctx, "sales_order_status_changed", id, `${r.from} -> ${r.to}`);
    return NextResponse.json({ order: r });
  } catch (e) {
    return toResponse(e);
  }
}
