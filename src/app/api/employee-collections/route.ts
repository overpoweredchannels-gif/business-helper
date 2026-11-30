import { NextRequest, NextResponse } from "next/server";
import { requireOwner } from "@/lib/identity/authorization";
import { createSupabaseService } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/identity/audit";

export const runtime = "nodejs";

// Employee cash collections (Employee Settings hub, slice 3, 30 Nov 2026).
//
// Only cash sales made BY an employee need collection: the customer paid
// the sale in full, but the cash sits with the employee until the owner
// receives it from them. The handover events live in the
// employee_cash_collections table (see
// src/lib/migrations/employees_phase_cash_collections.sql) — NOT in
// public.collections, whose approve RPC would treat the money as a
// customer payment against credit invoices and decrease the customer's
// outstanding_balance. One row per cash receipt; the per-sale state is
// derived by summing them:
//   collected = sum(amount_collected)
//   credited  = sum(remainder_amount where remainder_action = 'credit')
//   remaining = sale total - collected - credited
// A sale is settled when remaining hits 0. A short payment leaves a
// remainder the owner either moves to the customer's credit balance
// (remainder_action 'credit') or keeps pending from the employee
// (remainder_action 'pending', the default).
//
// GET modes (all owner-only):
//   mode=day&employeeId&date=YYYY-MM-DD — that employee's cash sales for
//     the date, with items and per-sale collection state.
//   mode=pending&employeeId — that employee's unsettled cash sales, all dates.
//   mode=pending — org-wide unsettled cash sales (hub overview), each sale
//     carries its employee.
//   mode=states — saleId -> { collected, credited, remaining, status } for
//     the main sales-history marks in page.tsx.
// POST (owner-only): record one cash receipt for a sale.
//
// The table must exist before this route can answer: run the migration
// first. Until then the GET/POST answer an honest JSON 500, never an
// empty body (slice-2 hardening pattern). Routes stay USER-JWT, not
// flipped to CLOUD — same rationale as slice 2.

const round2 = (n: number) => Math.round(n * 100) / 100;

type CollectionSaleItem = {
  product_id: string;
  name: string;
  quantity: number;
  selling_price: number;
  discount: number;
};

type CollectionSale = {
  id: string;
  invoice_number: string;
  customer_id: string;
  customer_name: string;
  shop_name: string | null;
  employee_id: string;
  employee_name: string;
  sale_date: string;
  created_at: string;
  total_amount: number;
  collected: number;
  credited: number;
  remaining: number;
  status: "pending" | "collected";
  items: CollectionSaleItem[];
};

type EmployeeRow = { id: string; profile_id: string | null; full_name: string };

async function loadEmployees(
  supabase: ReturnType<typeof createSupabaseService>,
  organizationId: string,
  employeeId?: string | null,
): Promise<EmployeeRow[]> {
  let query = supabase
    .from("employees")
    .select("id, profile_id, full_name")
    .eq("organization_id", organizationId);
  if (employeeId) query = query.eq("id", employeeId);
  const { data, error } = await query.limit(500);
  if (error) throw new Error(error.message);
  return (data ?? []) as EmployeeRow[];
}

async function loadCashSales(
  supabase: ReturnType<typeof createSupabaseService>,
  organizationId: string,
  employees: EmployeeRow[],
  date?: string | null,
): Promise<CollectionSale[]> {
  const byProfile = new Map<string, EmployeeRow>();
  for (const emp of employees) {
    if (emp.profile_id) byProfile.set(emp.profile_id, emp);
  }
  if (byProfile.size === 0) return [];

  let query = supabase
    .from("sales_transactions")
    .select(
      "id, invoice_number, customer_id, sale_date, created_at, total_amount, payment_type, status, created_by_profile_id, customers(customer_name, shop_name)",
    )
    .eq("organization_id", organizationId)
    .eq("payment_type", "cash")
    .not("status", "in", "(cancelled,void)")
    .in("created_by_profile_id", [...byProfile.keys()])
    .order("sale_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(500);
  if (date) query = query.eq("sale_date", date);
  const { data: sales, error } = await query;
  if (error) throw new Error(error.message);
  if (!sales || sales.length === 0) return [];

  const saleIds = sales.map((s: Record<string, unknown>) => String(s.id));
  const { data: items, error: itemsError } = await supabase
    .from("sales_items")
    .select("sales_transaction_id, product_id, quantity, selling_price, discount, products(name)")
    .eq("organization_id", organizationId)
    .in("sales_transaction_id", saleIds);
  if (itemsError) throw new Error(itemsError.message);

  const itemsBySale = new Map<string, CollectionSaleItem[]>();
  for (const item of items ?? []) {
    const row = item as Record<string, unknown>;
    const list = itemsBySale.get(String(row.sales_transaction_id)) ?? [];
    const product = row.products as { name?: string | null } | null;
    list.push({
      product_id: String(row.product_id),
      name: product?.name ?? "Unknown product",
      quantity: Number(row.quantity ?? 0),
      selling_price: Number(row.selling_price ?? 0),
      discount: Number(row.discount ?? 0),
    });
    itemsBySale.set(String(row.sales_transaction_id), list);
  }

  const { data: receipts, error: receiptsError } = await supabase
    .from("employee_cash_collections")
    .select("sales_transaction_id, amount_collected, remainder_amount, remainder_action")
    .eq("organization_id", organizationId)
    .in("sales_transaction_id", saleIds);
  if (receiptsError) throw new Error(receiptsError.message);

  const sums = new Map<string, { collected: number; credited: number }>();
  for (const r of receipts ?? []) {
    const row = r as Record<string, unknown>;
    const key = String(row.sales_transaction_id);
    const cur = sums.get(key) ?? { collected: 0, credited: 0 };
    cur.collected = round2(cur.collected + Number(row.amount_collected ?? 0));
    if (row.remainder_action === "credit") {
      cur.credited = round2(cur.credited + Number(row.remainder_amount ?? 0));
    }
    sums.set(key, cur);
  }

  return sales.map((s) => {
    const row = s as Record<string, unknown>;
    const emp = byProfile.get(String(row.created_by_profile_id)) as EmployeeRow;
    const customer = row.customers as { customer_name?: string | null; shop_name?: string | null } | null;
    const total = round2(Number(row.total_amount ?? 0));
    const sum = sums.get(String(row.id)) ?? { collected: 0, credited: 0 };
    const remaining = round2(total - sum.collected - sum.credited);
    return {
      id: String(row.id),
      invoice_number: String(row.invoice_number ?? ""),
      customer_id: String(row.customer_id ?? ""),
      customer_name: customer?.customer_name ?? "Unknown",
      shop_name: customer?.shop_name ?? null,
      employee_id: emp.id,
      employee_name: emp.full_name,
      sale_date: String(row.sale_date ?? ""),
      created_at: String(row.created_at ?? ""),
      total_amount: total,
      collected: sum.collected,
      credited: sum.credited,
      remaining,
      status: remaining > 0 ? ("pending" as const) : ("collected" as const),
      items: itemsBySale.get(String(row.id)) ?? [],
    };
  });
}

export async function GET(request: NextRequest) {
  const permission = await requireOwner(request);
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode") ?? "day";
  const employeeId = searchParams.get("employeeId");
  const date = searchParams.get("date");

  if (mode === "day" && !date) {
    return NextResponse.json({ ok: false, error: "date is required for mode=day" }, { status: 400 });
  }
  if (mode === "day" && !employeeId) {
    return NextResponse.json({ ok: false, error: "employeeId is required for mode=day" }, { status: 400 });
  }
  if (!["day", "pending", "states"].includes(mode)) {
    return NextResponse.json({ ok: false, error: "mode must be day, pending, or states" }, { status: 400 });
  }

  let supabase: ReturnType<typeof createSupabaseService>;
  try {
    supabase = createSupabaseService();
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to connect to the database" },
      { status: 500 },
    );
  }

  try {
    const employees = await loadEmployees(supabase, permission.actor.organizationId, employeeId);
    if (employeeId && employees.length === 0) {
      return NextResponse.json({ ok: false, error: "Employee not found in this organization" }, { status: 404 });
    }
    const sales = await loadCashSales(supabase, permission.actor.organizationId, employees, mode === "day" ? date : null);

    if (mode === "states") {
      const states: Record<string, { collected: number; credited: number; remaining: number; status: string }> = {};
      for (const sale of sales) {
        states[sale.id] = { collected: sale.collected, credited: sale.credited, remaining: sale.remaining, status: sale.status };
      }
      return NextResponse.json({ ok: true, states });
    }
    if (mode === "pending") {
      const pending = sales.filter((s) => s.status === "pending");
      const employee = employeeId ? employees[0] : null;
      return NextResponse.json({ ok: true, employee, sales: pending });
    }
    return NextResponse.json({ ok: true, employee: employees[0] ?? null, date, sales });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load employee collections" },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  const permission = await requireOwner(request);
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  let body: { salesTransactionId?: string; amountCollected?: number; remainderAction?: string; notes?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.salesTransactionId) {
    return NextResponse.json({ ok: false, error: "salesTransactionId is required" }, { status: 400 });
  }
  if (typeof body.amountCollected !== "number" || !Number.isFinite(body.amountCollected) || body.amountCollected <= 0) {
    return NextResponse.json({ ok: false, error: "amountCollected must be a number greater than 0" }, { status: 400 });
  }
  if (body.remainderAction !== undefined && body.remainderAction !== "credit" && body.remainderAction !== "pending") {
    return NextResponse.json({ ok: false, error: "remainderAction must be 'credit' or 'pending'" }, { status: 400 });
  }

  let supabase: ReturnType<typeof createSupabaseService>;
  try {
    supabase = createSupabaseService();
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to connect to the database" },
      { status: 500 },
    );
  }

  try {
    const { data: sale, error: saleError } = await supabase
      .from("sales_transactions")
      .select("id, invoice_number, customer_id, total_amount, payment_type, status, created_by_profile_id")
      .eq("id", body.salesTransactionId)
      .eq("organization_id", permission.actor.organizationId)
      .maybeSingle();
    if (saleError) throw new Error(saleError.message);
    if (!sale) {
      return NextResponse.json({ ok: false, error: "Sale not found in this organization" }, { status: 404 });
    }
    if (sale.payment_type !== "cash") {
      return NextResponse.json({ ok: false, error: "Only cash sales need collection" }, { status: 400 });
    }
    if (sale.status === "cancelled" || sale.status === "void") {
      return NextResponse.json({ ok: false, error: "This sale is cancelled or void" }, { status: 400 });
    }

    const { data: employee, error: employeeError } = await supabase
      .from("employees")
      .select("id, full_name")
      .eq("profile_id", sale.created_by_profile_id)
      .eq("organization_id", permission.actor.organizationId)
      .maybeSingle();
    if (employeeError) throw new Error(employeeError.message);
    if (!employee) {
      return NextResponse.json({ ok: false, error: "This sale was not made by an employee" }, { status: 400 });
    }

    const { data: receipts, error: receiptsError } = await supabase
      .from("employee_cash_collections")
      .select("amount_collected, remainder_amount, remainder_action")
      .eq("organization_id", permission.actor.organizationId)
      .eq("sales_transaction_id", sale.id);
    if (receiptsError) throw new Error(receiptsError.message);

    let collected = 0;
    let credited = 0;
    for (const r of receipts ?? []) {
      collected = round2(collected + Number((r as Record<string, unknown>).amount_collected ?? 0));
      if ((r as Record<string, unknown>).remainder_action === "credit") {
        credited = round2(credited + Number((r as Record<string, unknown>).remainder_amount ?? 0));
      }
    }
    const total = round2(Number(sale.total_amount ?? 0));
    const remaining = round2(total - collected - credited);
    if (remaining <= 0) {
      return NextResponse.json({ ok: false, error: "This sale is already settled" }, { status: 400 });
    }

    const amount = round2(body.amountCollected);
    if (amount > remaining) {
      return NextResponse.json(
        { ok: false, error: `Cash received cannot exceed the remaining ${remaining}` },
        { status: 400 },
      );
    }
    const remainder = round2(remaining - amount);
    // A short payment leaves a remainder: the owner either moves it to the
    // customer's credit balance or keeps it pending from the employee (the
    // default). A full payment settles the sale outright.
    const remainderAction: "credit" | "pending" | null =
      remainder > 0 ? (body.remainderAction === "credit" ? "credit" : "pending") : null;

    if (remainderAction === "credit") {
      // No engine path exists for adding to a customer's credit balance
      // (credit sales add it; payments subtract it; customer_payments
      // rejects negative amounts). The stored balance is bumped with the
      // same plain update the credit-sale approval uses, and the choice is
      // recorded on the collection row so it stays auditable. Caveat: the
      // reconcile report will list this customer as drifted (stored above
      // derived) until a proper receivable document exists for it.
      const { data: customer, error: customerError } = await supabase
        .from("customers")
        .select("id, outstanding_balance")
        .eq("id", sale.customer_id)
        .eq("organization_id", permission.actor.organizationId)
        .maybeSingle();
      if (customerError) throw new Error(customerError.message);
      if (!customer) {
        return NextResponse.json({ ok: false, error: "Customer not found in this organization" }, { status: 400 });
      }
      const { error: balanceError } = await supabase
        .from("customers")
        .update({ outstanding_balance: round2(Number(customer.outstanding_balance ?? 0) + remainder) })
        .eq("id", customer.id)
        .eq("organization_id", permission.actor.organizationId);
      if (balanceError) throw new Error(balanceError.message);
    }

    const { data: inserted, error: insertError } = await supabase
      .from("employee_cash_collections")
      .insert({
        organization_id: permission.actor.organizationId,
        employee_id: employee.id,
        sales_transaction_id: sale.id,
        customer_id: sale.customer_id,
        sale_total: total,
        amount_collected: amount,
        remainder_amount: remainder,
        remainder_action: remainderAction,
        collected_by_profile_id: permission.actor.profileId,
        notes: body.notes ?? null,
      })
      .select("id, created_at")
      .single();
    if (insertError) throw new Error(insertError.message);

    await logAuditEvent({
      organizationId: permission.actor.organizationId,
      actorProfileId: permission.actor.profileId,
      actorEmail: permission.actor.email,
      action: "employee_cash_collected",
      entityType: "employee_cash_collection",
      entityId: inserted?.id ?? null,
      description:
        `Collected ${amount} for sale ${sale.invoice_number} from ${employee.full_name}` +
        (remainder > 0
          ? remainderAction === "credit"
            ? `; remainder ${remainder} moved to customer credit`
            : `; remainder ${remainder} kept pending`
          : "; sale settled"),
      success: true,
    });

    const newCollected = round2(collected + amount);
    const newCredited = round2(credited + (remainderAction === "credit" ? remainder : 0));
    const newRemaining = round2(total - newCollected - newCredited);
    return NextResponse.json({
      ok: true,
      collection: inserted,
      sale: {
        id: sale.id,
        invoice_number: sale.invoice_number,
        collected: newCollected,
        credited: newCredited,
        remaining: newRemaining,
        status: newRemaining > 0 ? "pending" : "collected",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to record the collection" },
      { status: 500 },
    );
  }
}
