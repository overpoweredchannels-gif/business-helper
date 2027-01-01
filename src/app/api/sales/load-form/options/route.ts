import { NextRequest, NextResponse } from "next/server";
import { createSupabaseService } from "@/lib/supabase/server";
import { requireSaleRead, saleCustomerIds } from "@/lib/sales/authorization";
import { readCustomerBatches } from "@/lib/sales/customer-read-scope";
import { dedupeById } from "@/lib/sales/delivery-status";

export const runtime = "nodejs";

const SALES_DESIGNATIONS = ["salesman", "field_officer", "collection_officer", "delivery_rider", "supervisor"];

export async function GET(request: NextRequest) {
  const permission = await requireSaleRead(request, "loadform");
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const organizationId = permission.actor.organizationId;
  const supabase = createSupabaseService();
  const assigned = await saleCustomerIds(permission.actor, permission.customerScope).catch(() => undefined);
  if (assigned === undefined) return NextResponse.json({ ok: false, error: "Could not load customer assignments." }, { status: 500 });

  const [customersRes, employeesRes, brandsRes] = await Promise.all([
    readCustomerBatches(assigned, (ids, from, to) => {
      const query = supabase
      .from("customers")
      .select("id, customer_name, shop_name")
      .eq("organization_id", organizationId)
      .order("customer_name", { ascending: true }).order("id").range(from, to);
      return ids ? query.in("id", ids) : query;
    }),
    supabase
      .from("employees")
      .select("profile_id, full_name")
      .eq("organization_id", organizationId)
      .in("designation", SALES_DESIGNATIONS)
      .filter("profile_id", permission.allSales ? "not.is" : "eq", permission.allSales ? null : permission.actor.profileId)
      .eq("is_active", true)
      .order("full_name", { ascending: true }),
    supabase
      .from("brands")
      .select("id, name")
      .eq("organization_id", organizationId)
      .order("name", { ascending: true }),
  ]);
  if (customersRes.error) return NextResponse.json({ ok: false, error: "Could not load customers." }, { status: 500 });

  // Dedupe by id: duplicate rows here showed as duplicate tick rows.
  const customers = dedupeById((customersRes.data ?? []).map((c) => ({
    id: c.id,
    label: c.shop_name ? `${c.shop_name} (${c.customer_name})` : c.customer_name,
  })));

  const salesmen = dedupeById((employeesRes.data ?? [])
    .filter((e) => e.profile_id)
    .map((e) => ({ id: e.profile_id as string, label: e.full_name })));

  const brands = dedupeById((brandsRes.data ?? []).map((b) => ({ id: b.id, label: b.name })));

  return NextResponse.json({ ok: true, customers, salesmen, brands });
}
