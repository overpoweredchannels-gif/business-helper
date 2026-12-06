import type { SupabaseClient } from "@supabase/supabase-js";
import { generateSalesOrderWithClient } from "@/lib/invoices/invoice-number-service";

export class OrderError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export type OrderItemInput = {
  product_id: string;
  quantity: number;
  selling_price?: number | null;
  discount?: number | null;
  unit_mode?: string | null;
};

export type OrderHeaderInput = {
  customerId: string;
  orderDate?: string | null;
  expectedDate?: string | null;
  notes?: string | null;
  items: OrderItemInput[];
};

export type OrderCtx = { organizationId: string; actorProfileId: string };

// Owner may only SET these. The rest of the status check set belongs to the approval/conversion flow.
export const OWNER_SETTABLE = ["confirmed", "delivered", "cancelled"] as const;
// Orders in these states are owned by the approval/conversion flow; owner PATCH must not touch them.
const LOCKED = ["pending_approval", "approved", "rejected", "converted"];
// The owner screen also blocks any change once an order is delivered or cancelled
// (page.tsx handleUpdateSalesOrderStatus no-ops for both).
const TERMINAL_SOURCES = ["cancelled", "delivered"];

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function validate(input: OrderHeaderInput) {
  if (!input.customerId) throw new OrderError("customer_required", "A customer is required.");
  if (!Array.isArray(input.items) || input.items.length === 0)
    throw new OrderError("items_required", "At least one item is required.");
  for (const [i, it] of input.items.entries()) {
    const q = num(it.quantity);
    if (!it.product_id) throw new OrderError("product_required", `Line ${i + 1}: product is required.`);
    if (q === null || Number.isNaN(q) || q <= 0)
      throw new OrderError("quantity_invalid", `Line ${i + 1}: quantity must be greater than 0.`);
    if (Number.isNaN(num(it.selling_price)) || Number.isNaN(num(it.discount)))
      throw new OrderError("amount_invalid", `Line ${i + 1}: price or discount is not a number.`);
  }
}

async function assertOrgOwns(db: SupabaseClient, ctx: OrderCtx, input: OrderHeaderInput) {
  const { data: cust, error: cErr } = await db
    .from("customers")
    .select("id")
    .eq("id", input.customerId)
    .eq("organization_id", ctx.organizationId)
    .maybeSingle();
  if (cErr) throw new OrderError(cErr.code ?? "customer_lookup_failed", cErr.message, 500);
  if (!cust) throw new OrderError("customer_not_found", "Customer not found.", 404);

  const ids = [...new Set(input.items.map((i) => i.product_id))];
  const { data: prods, error: pErr } = await db
    .from("products")
    .select("id")
    .eq("organization_id", ctx.organizationId)
    .in("id", ids);
  if (pErr) throw new OrderError(pErr.code ?? "product_lookup_failed", pErr.message, 500);
  if ((prods?.length ?? 0) !== ids.length)
    throw new OrderError("product_not_found", "One or more products were not found.", 404);
}

function itemRows(orderId: string, items: OrderItemInput[]) {
  return items.map((l) => ({
    sales_order_id: orderId,
    product_id: l.product_id,
    quantity_ordered: Number(l.quantity),
    quantity_delivered: 0,
    unit_price: l.selling_price ? Number(l.selling_price) : null,
    discount: l.discount ? Number(l.discount) : 0,
    unit_mode: l.unit_mode ?? "main",
  }));
}

export async function createOrder(db: SupabaseClient, ctx: OrderCtx, input: OrderHeaderInput) {
  validate(input);
  await assertOrgOwns(db, ctx, input);

  let order: { id: string; so_number: string } | null = null;
  for (let attempt = 0; attempt < 3 && !order; attempt++) {
    const soNumber = await generateSalesOrderWithClient(db, ctx.organizationId);
    const { data, error } = await db
      .from("sales_orders")
      .insert({
        organization_id: ctx.organizationId,
        so_number: soNumber,
        customer_id: input.customerId,
        order_date: input.orderDate || null,
        expected_date: input.expectedDate || null,
        notes: input.notes?.trim() || null,
        status: "draft",
        created_by_profile_id: ctx.actorProfileId,
      })
      .select("id, so_number")
      .single();
    if (!error) {
      order = data;
      break;
    }
    if (error.code !== "23505") throw new OrderError(error.code ?? "insert_failed", error.message, 500);
    // 23505 = so_number collision: loop regenerates the number and retries
  }
  if (!order) throw new OrderError("so_number_conflict", "Could not allocate an order number. Please retry.", 409);

  const { error: itemsErr } = await db.from("sales_order_items").insert(itemRows(order.id, input.items));
  if (itemsErr) {
    await db.from("sales_orders").delete().eq("id", order.id).eq("organization_id", ctx.organizationId); // our own just-created row only
    throw new OrderError(itemsErr.code ?? "items_failed", itemsErr.message, 500);
  }
  return order;
}

export async function updateOrder(db: SupabaseClient, ctx: OrderCtx, orderId: string, input: OrderHeaderInput) {
  validate(input);
  const { data: existing, error: eErr } = await db
    .from("sales_orders")
    .select("id, status")
    .eq("id", orderId)
    .eq("organization_id", ctx.organizationId)
    .maybeSingle();
  if (eErr) throw new OrderError(eErr.code ?? "lookup_failed", eErr.message, 500);
  if (!existing) throw new OrderError("order_not_found", "Order not found.", 404);
  if (existing.status !== "draft") throw new OrderError("order_not_editable", "Only draft orders can be edited.", 409);
  await assertOrgOwns(db, ctx, input);

  const { data: oldItems, error: oErr } = await db
    .from("sales_order_items")
    .select("*")
    .eq("sales_order_id", orderId);
  if (oErr) throw new OrderError(oErr.code ?? "items_read_failed", oErr.message, 500);

  const { error: hErr } = await db
    .from("sales_orders")
    .update({
      customer_id: input.customerId,
      order_date: input.orderDate || null,
      expected_date: input.expectedDate || null,
      notes: input.notes?.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", orderId)
    .eq("organization_id", ctx.organizationId);
  if (hErr) throw new OrderError(hErr.code ?? "update_failed", hErr.message, 500);

  const { error: dErr } = await db.from("sales_order_items").delete().eq("sales_order_id", orderId);
  if (dErr) throw new OrderError(dErr.code ?? "items_delete_failed", dErr.message, 500);

  const { error: iErr } = await db.from("sales_order_items").insert(itemRows(orderId, input.items));
  if (iErr) {
    if (oldItems?.length) await db.from("sales_order_items").insert(oldItems); // restore snapshot
    throw new OrderError(iErr.code ?? "items_failed", iErr.message, 500);
  }
  return { id: orderId };
}

export async function setOrderStatus(db: SupabaseClient, ctx: OrderCtx, orderId: string, next: string) {
  if (!(OWNER_SETTABLE as readonly string[]).includes(next))
    throw new OrderError("use_conversion_flow", "This status cannot be set directly.", 409);

  const { data: existing, error: eErr } = await db
    .from("sales_orders")
    .select("id, status")
    .eq("id", orderId)
    .eq("organization_id", ctx.organizationId)
    .maybeSingle();

  if (eErr) throw new OrderError(eErr.code ?? "lookup_failed", eErr.message, 500);
  if (!existing) throw new OrderError("order_not_found", "Order not found.", 404);
  if (LOCKED.includes(existing.status) || TERMINAL_SOURCES.includes(existing.status))
    throw new OrderError("status_locked", `An order in status "${existing.status}" cannot be changed here.`, 409);

  const { error } = await db
    .from("sales_orders")
    .update({ status: next, updated_at: new Date().toISOString() })
    .eq("id", orderId)
    .eq("organization_id", ctx.organizationId);
  if (error) throw new OrderError(error.code ?? "status_failed", error.message, 500);
  return { id: orderId, from: existing.status, to: next };
}
