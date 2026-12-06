import { NextRequest, NextResponse } from "next/server";
import { ownerOrderContext, readBody, toResponse, auditOrder } from "@/lib/sales/orders-http";
import { updateOrder } from "@/lib/sales/orders-service";

export const runtime = "nodejs";

type OrderContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: OrderContext) {
  const o = await ownerOrderContext(request); // 1. 401/403 before reading the body
  if (!o.ok) return o.error;
  const body = await readBody(request); // 2. bad JSON -> 400
  if (!body) return NextResponse.json({ error: "Invalid JSON body.", code: "bad_json" }, { status: 400 });
  const { id } = await context.params;
  try {
    await updateOrder(o.db, o.ctx, id, {
      customerId: body.customerId,
      orderDate: body.orderDate,
      expectedDate: body.expectedDate,
      notes: body.notes,
      items: body.items,
    });
    await auditOrder(o.ctx, "sales_order_updated", id);
    return NextResponse.json({ order: { id } });
  } catch (e) {
    return toResponse(e);
  }
}
