import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/identity/authorization";
import { createSupabaseService } from "@/lib/supabase/server";
import { customerReadScope, readCustomerBatches } from "@/lib/sales/customer-read-scope";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { employeeActionCutoverEnabled } from "@/lib/identity/action-cutover";
import { requireSaleRead } from "@/lib/sales/authorization";

export const runtime = "nodejs";

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET");
}

export function GET(request: NextRequest) {
  return withDesktopCors(request, () => handleGet(request));
}

async function handleGet(request: NextRequest) {
  const pilot = employeeActionCutoverEnabled();
  const permission = pilot ? await requireSaleRead(request, "history") : await requirePermission(request, "sales_view");
  if (!permission.allowed || !permission.actor?.organizationId) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const actor = permission.actor;
  const canViewTeamSales = actor.isOwner || ("allSales" in permission && permission.allSales === true);
  const organizationId = actor.organizationId;
  const assigned = await customerReadScope(actor).catch(() => undefined);
  if (assigned === undefined) return NextResponse.json({ ok: false, error: "Could not load customer assignments." }, { status: 500 });
  const supabase = createSupabaseService();
  let profilesQuery = supabase.from("profiles")
    .select(pilot && !actor.isOwner ? "id, display_name" : "id, display_name, email")
    .eq("organization_id", organizationId);
  if (pilot && !canViewTeamSales) profilesQuery = profilesQuery.eq("id", actor.profileId);
  const [customersResult, transactionsResult, paymentsResult, ordersResult, productsResult, profilesResult, salesReturnsResult] =
    await Promise.all([
      readCustomerBatches(assigned, (ids, from, to) => {
        const query = supabase
        .from("customers")
        .select("id, customer_name, shop_name, organization_name, contact_person, phone, whatsapp, city, area, address, shipping_address, customer_type, credit_policy, credit_limit, credit_days, is_active, notes, assigned_salesman_id, assigned_territory_id")
        .eq("organization_id", organizationId)
        .order("customer_name", { ascending: true }).order("id").range(from, to);
        return ids ? query.in("id", ids) : query;
      }),
      readCustomerBatches(assigned, (ids, from, to) => {
        let query = supabase
        .from("sales_transactions")
        .select("id, customer_id, invoice_number, invoice_type, discount_amount, tax_amount, total_amount, status, sale_date, created_at, created_by_profile_id, payment_type, credit_due_date")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false }).order("id").range(from, to);
        if (!canViewTeamSales) query = query.eq("created_by_profile_id", actor.profileId);
        return ids ? query.in("customer_id", ids) : query;
      }),
      readCustomerBatches(assigned, (ids, from, to) => {
        const query = supabase
        .from("customer_payments")
        .select("id, customer_id, amount, payment_date, payment_method, reference, notes, created_at, voided_at")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false }).order("id").range(from, to);
        return ids ? query.in("customer_id", ids) : query;
      }),
      readCustomerBatches(assigned, (ids, from, to) => {
        let query = supabase
        .from("sales_orders")
        .select("id, customer_id, so_number, status, order_date, expected_date, created_at, created_by_profile_id")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false }).order("id").range(from, to);
        if (!canViewTeamSales) query = query.eq("created_by_profile_id", actor.profileId);
        return ids ? query.in("customer_id", ids) : query;
      }),
      supabase
        .from("products")
        .select("id, name, unit_type, subunit_type")
        .eq("organization_id", organizationId),
      profilesQuery,
      readCustomerBatches(assigned, (ids, from, to) => {
        let query = supabase
        .from("sales_returns")
        .select("id, customer_id, sales_transaction_id, status")
        .eq("organization_id", organizationId)
        .order("id").range(from, to);
        if (pilot && !canViewTeamSales) query = query.eq("created_by_profile_id", actor.profileId);
        return ids ? query.in("customer_id", ids) : query;
      }),
    ]);

  const firstError = [
    customersResult.error,
    transactionsResult.error,
    paymentsResult.error,
    ordersResult.error,
    productsResult.error,
    profilesResult.error,
    salesReturnsResult.error,
  ].find(Boolean);
  if (firstError) {
    return NextResponse.json({ ok: false, error: firstError.message }, { status: 500 });
  }

  const transactionIds = (transactionsResult.data ?? []).map((row) => row.id);
  const orderIds = (ordersResult.data ?? []).map((row) => row.id);
  const returnIds = (salesReturnsResult.data ?? []).map((row) => row.id);
  const allocationsResult = await readCustomerBatches(assigned === null ? null : (paymentsResult.data ?? []).map(row => row.id), (ids, from, to) => {
    const query = supabase.from("customer_payment_allocations")
      .select("customer_payment_id, sales_transaction_id, amount")
      .eq("organization_id", organizationId).order("id").range(from, to);
    return ids ? query.in("customer_payment_id", ids) : query;
  });
  if (allocationsResult.error) return NextResponse.json({ ok: false, error: "Could not load customer allocations." }, { status: 500 });
  const [itemsResult, orderItemsResult, returnItemsResult] = await Promise.all([
    readCustomerBatches(transactionIds, (ids, from, to) => supabase
          .from("sales_items")
          .select("id, sales_transaction_id, product_id, quantity, selling_price, discount, unit_mode, created_at")
          .in("sales_transaction_id", ids ?? []).order("id").range(from, to)),
    readCustomerBatches(orderIds, (ids, from, to) => supabase
          .from("sales_order_items")
          .select("id, sales_order_id, product_id, quantity_ordered, quantity_delivered, unit_price, discount, unit_mode, created_at")
          .in("sales_order_id", ids ?? []).order("id").range(from, to)),
    readCustomerBatches(returnIds, (ids, from, to) => supabase
          .from("sales_return_items")
          .select("id, sales_return_id, quantity, unit_price, discount")
          .in("sales_return_id", ids ?? []).order("id").range(from, to)),
  ]);

  if (itemsResult.error || orderItemsResult.error || returnItemsResult.error) {
    return NextResponse.json(
      { ok: false, error: itemsResult.error?.message ?? orderItemsResult.error?.message ?? returnItemsResult.error?.message },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    customers: customersResult.data ?? [],
    transactions: transactionsResult.data ?? [],
    salesItems: itemsResult.data ?? [],
    payments: paymentsResult.data ?? [],
    allocations: allocationsResult.data ?? [],
    orders: ordersResult.data ?? [],
    orderItems: orderItemsResult.data ?? [],
    products: productsResult.data ?? [],
    profiles: profilesResult.data ?? [],
    salesReturns: salesReturnsResult.data ?? [],
    salesReturnItems: returnItemsResult.data ?? [],
  }, { headers: { "Cache-Control": "private, no-store" } });
}
