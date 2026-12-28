import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { resolveActor } from "@/lib/identity/api-context";
import { createSupabaseService } from "@/lib/supabase/server";
import type { PerformanceSale } from "@/lib/sales/performance";
import { loadSalesmanAssignmentScope } from "@/lib/sales/salesman-workspace-service";
import { personalSalesCustomerScope } from "@/lib/sales/authorization";
import { wizardActorAllows } from "@/lib/identity/action-cutover";

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET");
}

export function GET(request: NextRequest) {
  return withDesktopCors(request, () => handleGet(request));
}

async function handleGet(request: NextRequest) {
  const { actor, error, status } = await resolveActor(request);
  if (!actor) return NextResponse.json({ ok: false, error }, { status: status ?? 401 });
  try {
    const salesScope = await personalSalesCustomerScope(request, actor);
    if (salesScope === "none") return NextResponse.json({ ok: true, sales: [], customers: [] });
    const scope = await loadSalesmanAssignmentScope({ organizationId: actor.organizationId, profileId: actor.profileId });
    const eligible = salesScope === "assigned" ? new Set(scope?.eligibleCustomerIds ?? []) : null;
    const db = createSupabaseService();
    const sales: PerformanceSale[] = [];
    for (let offset = 0; ; offset += 500) {
      const readRows = (splitColumn: string) => db.from("sales_transactions")
        .select("id, invoice_number, sale_date, created_at, customer_id, total_amount, status, customers(customer_name, shop_name), sales_items(quantity, selling_price, discount, products(name, brand_id, brands(name)))" + splitColumn)
        .eq("organization_id", actor.organizationId)
        .eq("created_by_profile_id", actor.profileId)
        .order("created_at", { ascending: false }).order("id", { ascending: false })
        .range(offset, offset + 499);
      let result = await readRows(", split_tender");
      if (result.error?.code === "42703" && result.error.message.includes("split_tender")) {
        result = await readRows("");
      }
      if (result.error) throw new Error(result.error.message);
      sales.push(...(result.data as unknown as PerformanceSale[]).filter(sale => !eligible || eligible.has(String(sale.customer_id ?? ""))));
      if (result.data.length < 500) break;
    }
    const canViewCustomers = await wizardActorAllows(request, actor, "customers.view", true);
    const customers = (canViewCustomers ? scope?.customers ?? [] : []).map(customer => ({ id: customer.id, name: customer.shop_name || customer.customer_name }));
    return NextResponse.json({ ok: true, sales, customers }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (reason) {
    return NextResponse.json({ ok: false, error: reason instanceof Error ? reason.message : "Could not load your sales." }, { status: 500 });
  }
}
