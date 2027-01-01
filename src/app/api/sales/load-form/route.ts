import { NextRequest, NextResponse } from "next/server";
import { requireSaleRead, saleCustomerIds } from "@/lib/sales/authorization";
import { intersectCustomerIds } from "@/lib/sales/customer-read-scope";
import { createSupabaseService } from "@/lib/supabase/server";
import { buildLoadForm, LoadFormFilters } from "@/lib/sales/load-form-service";
import { parseDeliveryStatusFilter } from "@/lib/sales/delivery-status";

export const runtime = "nodejs";

/**
 * GET /api/sales/load-form
 *
 * Aggregates confirmed sales into a distributor Load Form grouped by salesman
 * then brand (or customer).
 *
 * Query params:
 *   customer_ids  comma-separated customer ids (OR filter)
 *   salesman_ids  comma-separated salesman profile ids - created_by_profile_id (OR)
 *   brand_ids     comma-separated product brand ids (OR filter)
 *   date_from     YYYY-MM-DD inclusive lower bound on sale_date
 *   date_to       YYYY-MM-DD inclusive upper bound on sale_date
 *   group_by      "brand" (default) or "customer"
 *   delivery_status undelivered (default) | loaded | delivered | all
 *
 * Response: { ok, summary: { org_name, org_address, org_phone, groupBy, salesmen, ... } }
 * where each salesman has `customers`/`brands` and each group has `lines` with
 * packing/cartons/pcs/bonus/total_value/bonus_value.
 */
export async function GET(request: NextRequest) {
  const permission = await requireSaleRead(request, "loadform");
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }
  const actor = permission.actor;

  const { searchParams } = new URL(request.url);
  const splitIds = (val: string | null) =>
    (val ?? "").split(",").map((s) => s.trim()).filter(Boolean);

  const filters: LoadFormFilters = {
    organizationId: actor.organizationId ?? "",
    customerIds: splitIds(searchParams.get("customer_ids")),
    salesmanIds: permission.allSales ? splitIds(searchParams.get("salesman_ids")) : [actor.profileId],
    brandIds: splitIds(searchParams.get("brand_ids")),
    dateFrom: searchParams.get("date_from"),
    dateTo: searchParams.get("date_to"),
    groupBy: searchParams.get("group_by") === "customer" ? "customer" : "brand",
    deliveryStatus: parseDeliveryStatusFilter(searchParams.get("delivery_status")),
  };

  try {
    const assigned = await saleCustomerIds(actor, permission.customerScope);
    filters.customerIds = intersectCustomerIds(assigned, filters.customerIds ?? []);
    if (assigned === null && filters.customerIds.length === 0) filters.customerIds = undefined;
    const supabase = createSupabaseService();

    const { data: org } = await supabase
      .from("organizations")
      .select("name, address, city, phone")
      .eq("id", actor.organizationId)
      .maybeSingle();

    filters.org = org ?? null;

    const result = await buildLoadForm(supabase, filters);
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
    }
    return NextResponse.json({ ok: true, summary: result.summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
