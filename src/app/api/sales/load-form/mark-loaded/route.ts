import { NextRequest, NextResponse } from "next/server";
import { requireSaleRead, saleCustomerIds } from "@/lib/sales/authorization";
import { createSupabaseService } from "@/lib/supabase/server";
import {
  isMissingDeliveryColumnError,
  normalizeDeliveryStatus,
  type DeliveryStatus,
} from "@/lib/sales/delivery-status";

export const runtime = "nodejs";

/**
 * POST /api/sales/load-form/mark-loaded
 *
 * Persists the load-form delivery flag on sales invoices after the owner
 * confirms in the UI:
 *   { transaction_ids: string[], action: "loaded" | "delivered" | "undelivered",
 *     vehicle_number?: string, driver_name?: string }
 *
 * "loaded" stamps loaded_at/by + vehicle/driver; "delivered" stamps
 * delivered_at/by; "undelivered" is the undo (clears both stamps and the
 * vehicle/driver). All-or-nothing: if any invoice is outside the caller's
 * sales scope or not a confirmed sale, nothing is updated.
 *
 * Pre-migration databases (20270101_load_form_delivery_status.sql not run)
 * answer 503 { setupNeeded: true } — printing still works, only the flag
 * cannot be saved yet.
 */
export async function POST(request: NextRequest) {
  const permission = await requireSaleRead(request, "loadform");
  if (!permission.allowed || !permission.actor?.organizationId) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }
  const actor = permission.actor;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const rawIds = Array.isArray(body?.transaction_ids) ? body.transaction_ids : [];
  const transactionIds = [...new Set(rawIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0))];
  const action = body?.action;
  if (transactionIds.length === 0 || transactionIds.length > 200) {
    return NextResponse.json({ ok: false, error: "Select between 1 and 200 invoices." }, { status: 400 });
  }
  if (action !== "loaded" && action !== "delivered" && action !== "undelivered") {
    return NextResponse.json({ ok: false, error: "action must be loaded, delivered or undelivered." }, { status: 400 });
  }
  const vehicleNumber = typeof body?.vehicle_number === "string" ? body.vehicle_number.trim().slice(0, 80) : "";
  const driverName = typeof body?.driver_name === "string" ? body.driver_name.trim().slice(0, 80) : "";

  const supabase = createSupabaseService();
  const { data: rows, error: readError } = await supabase
    .from("sales_transactions")
    .select("id, status, customer_id, created_by_profile_id, delivery_status")
    .eq("organization_id", actor.organizationId)
    .in("id", transactionIds);
  if (readError) {
    if (isMissingDeliveryColumnError(readError)) return setupNeeded();
    return NextResponse.json({ ok: false, error: "Could not load the selected invoices." }, { status: 500 });
  }
  const sales = (rows ?? []) as Array<{
    id: string;
    status: string | null;
    customer_id: string | null;
    created_by_profile_id: string | null;
    delivery_status: string | null;
  }>;
  if (sales.length !== transactionIds.length) {
    return NextResponse.json({ ok: false, error: "Some selected invoices were not found in this business." }, { status: 404 });
  }
  if (sales.some((sale) => !["confirmed", "paid", "partially_paid"].includes(sale.status ?? ""))) {
    return NextResponse.json({ ok: false, error: "Only confirmed sales can be marked loaded or delivered." }, { status: 409 });
  }

  // Scope: view-all callers may mark any invoice; own-sales callers only
  // invoices they created or for customers assigned to them.
  if (!permission.allSales) {
    const assigned = await saleCustomerIds(actor, permission.customerScope).catch(() => undefined);
    if (assigned === undefined) {
      return NextResponse.json({ ok: false, error: "Could not load customer assignments." }, { status: 500 });
    }
    const assignedSet = assigned === null ? null : new Set(assigned);
    const outOfScope = sales.some(
      (sale) =>
        sale.created_by_profile_id !== actor.profileId &&
        !(assignedSet === null || (sale.customer_id !== null && assignedSet.has(sale.customer_id))),
    );
    if (outOfScope) {
      return NextResponse.json({ ok: false, error: "You can only mark your own or assigned customers' invoices." }, { status: 403 });
    }
  }

  const now = new Date().toISOString();
  const target: DeliveryStatus = action;
  const patch: Record<string, unknown> =
    action === "loaded"
      ? {
          delivery_status: "loaded",
          loaded_at: now,
          loaded_by_profile_id: actor.profileId,
          load_vehicle_number: vehicleNumber || null,
          load_driver_name: driverName || null,
        }
      : action === "delivered"
        ? {
            delivery_status: "delivered",
            delivered_at: now,
            delivered_by_profile_id: actor.profileId,
            // Delivered straight from undelivered still records who took it.
            ...(sales.some((sale) => normalizeDeliveryStatus(sale.delivery_status) === "undelivered")
              ? {
                  loaded_at: now,
                  loaded_by_profile_id: actor.profileId,
                  load_vehicle_number: vehicleNumber || null,
                  load_driver_name: driverName || null,
                }
              : {}),
          }
        : {
            delivery_status: "undelivered",
            loaded_at: null,
            loaded_by_profile_id: null,
            delivered_at: null,
            delivered_by_profile_id: null,
            load_vehicle_number: null,
            load_driver_name: null,
          };

  const { data: updated, error: updateError } = await supabase
    .from("sales_transactions")
    .update(patch)
    .eq("organization_id", actor.organizationId)
    .in("id", transactionIds)
    .select("id, delivery_status");
  if (updateError) {
    if (isMissingDeliveryColumnError(updateError)) return setupNeeded();
    return NextResponse.json({ ok: false, error: "Could not save the delivery status." }, { status: 500 });
  }
  if (!updated || updated.length !== transactionIds.length) {
    return NextResponse.json({ ok: false, error: "The delivery status was not saved for every invoice. Please retry." }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    delivery_status: target,
    updated_ids: updated.map((row) => row.id),
    vehicle_number: vehicleNumber || null,
    driver_name: driverName || null,
  });
}

function setupNeeded() {
  return NextResponse.json(
    {
      ok: false,
      setupNeeded: true,
      error:
        "Delivery tracking is not set up on this database yet (migration 20270101_load_form_delivery_status.sql). The load form still prints; the loaded flag will save once that setup is run.",
    },
    { status: 503 },
  );
}
