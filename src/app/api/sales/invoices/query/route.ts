import { observePermission } from "@/lib/identity/permission-shadow";
import { NextRequest, NextResponse } from "next/server";
import { requireSaleRead, saleCustomerIds } from "@/lib/sales/authorization";
import { createSupabaseService } from "@/lib/supabase/server";
import { buildSalesInvoices, SalesInvoiceFilters } from "@/lib/sales/sales-invoice-service";
import { intersectCustomerIds } from "@/lib/sales/customer-read-scope";
import { parseDeliveryStatusFilter } from "@/lib/sales/delivery-status";

export const runtime = "nodejs";

/**
 * GET /api/sales/invoices/query
 *
 * Assembles printable sales invoice documents matching the filters:
 *   customer_ids  comma-separated customer ids (OR)
 *   salesman_ids  comma-separated salesman profile ids (OR)
 *   route_ids     comma-separated sales route ids (customers on those routes)
 *   areas         comma-separated customer area names (OR)
 *   cities        comma-separated customer city names (OR)
 *   date_from     YYYY-MM-DD inclusive lower bound on sale_date
 *   date_to       YYYY-MM-DD inclusive upper bound on sale_date
 *   delivery_status undelivered | loaded | delivered | all (default all)
 *
 * Response: { ok, docs: [...] } where each doc is a ready-to-print invoice.
 */
export async function GET(request: NextRequest) {
  const permission = await requireSaleRead(request, "invoices");
  observePermission({ route: "/api/sales/invoices/query", method: "GET", action: permission.actor?.isOwner ? "sales.view_all" : "sales.view_own" }, permission, { customerRange: "all" });
  if (!permission.allowed || !permission.actor?.organizationId) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const split = (val: string | null) =>
    (val ?? "").split(",").map((s) => s.trim()).filter(Boolean);

  const filters: SalesInvoiceFilters = {
    organizationId: permission.actor.organizationId,
    customerIds: split(searchParams.get("customer_ids")),
    salesmanIds: permission.allSales ? split(searchParams.get("salesman_ids")) : [permission.actor.profileId],
    routeIds: split(searchParams.get("route_ids")),
    areas: split(searchParams.get("areas")),
    cities: split(searchParams.get("cities")),
    dateFrom: searchParams.get("date_from"),
    dateTo: searchParams.get("date_to"),
    deliveryStatus: searchParams.has("delivery_status")
      ? parseDeliveryStatusFilter(searchParams.get("delivery_status"))
      : "all",
  };

  try {
    const assigned = await saleCustomerIds(permission.actor, permission.customerScope);
    filters.customerIds = intersectCustomerIds(assigned, filters.customerIds ?? []);
    if (assigned && filters.customerIds.length === 0) return NextResponse.json({ ok: true, docs: [] });
    const supabase = createSupabaseService();

    const { data: org } = await supabase
      .from("organizations")
      .select("name, address, city, phone")
      .eq("id", permission.actor.organizationId)
      .maybeSingle();
    filters.org = org ?? null;

    const result = await buildSalesInvoices(supabase, filters);
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
    }
    return NextResponse.json({ ok: true, docs: result.docs, printed_marks_persisted: result.printed_marks_persisted ?? true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
