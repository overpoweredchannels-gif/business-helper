import { NextRequest, NextResponse } from "next/server";
import { ownerOrderContext, readBody, toResponse, auditOrder } from "@/lib/sales/orders-http";
import { createOrder } from "@/lib/sales/orders-service";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const o = await ownerOrderContext(request); // 1. 401/403 before reading the body
  if (!o.ok) return o.error;
  const body = await readBody(request); // 2. bad JSON -> 400
  if (!body) return NextResponse.json({ error: "Invalid JSON body.", code: "bad_json" }, { status: 400 });
  try {
    const order = await createOrder(o.db, o.ctx, {
      // 3. org/actor from session only, never from body
      customerId: body.customerId,
      orderDate: body.orderDate,
      expectedDate: body.expectedDate,
      notes: body.notes,
      items: body.items,
    });
    await auditOrder(o.ctx, "sales_order_created", order.id, `so_number: ${order.so_number}`);
    return NextResponse.json({ order }, { status: 201 });
  } catch (e) {
    return toResponse(e);
  }
}
