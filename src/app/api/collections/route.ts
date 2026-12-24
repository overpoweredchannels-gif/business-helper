import { observePermission } from "@/lib/identity/permission-shadow";
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/identity/authorization";
import { createSupabaseService } from "@/lib/supabase/server";
import { loadSalesmanAssignmentScope } from "@/lib/sales/salesman-workspace-service";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";

export const runtime = "nodejs";

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET, POST");
}

export function GET(request: NextRequest) {
  return withDesktopCors(request, () => listCollections(request));
}

export function POST(request: NextRequest) {
  return withDesktopCors(request, () => recordCollection(request));
}

async function listCollections(request: NextRequest) {
  const permission = await requirePermission(request, "sales_view");
  observePermission({ route: "/api/collections", method: "GET", action: "collections.view" }, permission, { collectionRange: permission.actor?.isOwner ? "all" : "own" });
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const requestedLimit = Number(searchParams.get("limit") ?? 50);
  const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 200) : 50;

  const supabase = createSupabaseService();
  let query = supabase
    .from("collections")
    .select(`
      id, employee_id, customer_id, visit_id, amount, method, reference_number,
      cheque_date, cheque_bank, bank_transfer_ref, status, approved_by, approved_at,
      notes, images, created_at,
      customers!inner(customer_name, shop_name),
      employees!inner(full_name)
    `)
    .eq("organization_id", permission.actor.organizationId);
  const canViewTeam = permission.actor.isOwner;
  if (!canViewTeam) {
    const { data: ownEmployee } = await supabase.from("employees").select("id").eq("organization_id", permission.actor.organizationId).eq("profile_id", permission.actor.profileId).maybeSingle();
    if (!ownEmployee) return NextResponse.json({ ok: true, collections: [] });
    query = query.eq("employee_id", ownEmployee.id);
  }
  const { data, error } = await query.order("created_at", { ascending: false }).limit(limit);

  if (error) {
    console.error("Could not load collections", error);
    return NextResponse.json({ ok: false, error: "Could not load collections." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, collections: data ?? [] });
}

async function recordCollection(request: NextRequest) {
  const permission = await requirePermission(request, "field_sales");
  observePermission({ route: "/api/collections", method: "POST", action: "collections.create" }, permission, { collectionRange: permission.actor?.isOwner ? "all" : "own" });
  if (!permission.allowed || !permission.actor || !permission.actor.profileId) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  let body: {
    employeeId?: string;
    customerId?: string;
    visitId?: string;
    amount?: number;
    method?: string;
    referenceNumber?: string;
    chequeDate?: string;
    chequeBank?: string;
    bankTransferRef?: string;
    notes?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body?.customerId || typeof body.amount !== "number" || !Number.isFinite(body.amount) || body.amount <= 0 || !body.method) {
    return NextResponse.json({ ok: false, error: "customerId, amount, method are required" }, { status: 400 });
  }
  if (!["cash", "cheque", "bank_transfer"].includes(body.method)) {
    return NextResponse.json({ ok: false, error: "method must be cash, cheque, or bank_transfer" }, { status: 400 });
  }

  // Only the owner can select an employee other than their own.
  let employeeId = body.employeeId;
  const supabase = createSupabaseService();
  const canManageTeam = permission.actor.isOwner;
  if (!canManageTeam || !employeeId) {
    const { data: emp } = await supabase
      .from("employees")
      .select("id")
      .eq("profile_id", permission.actor.profileId)
      .eq("organization_id", permission.actor.organizationId)
      .maybeSingle();
    employeeId = emp?.id;
  }

  if (!employeeId) {
    return NextResponse.json({ ok: false, error: "No employee record linked to this profile" }, { status: 400 });
  }
  const { data: employee } = await supabase.from("employees").select("id").eq("id", employeeId).eq("organization_id", permission.actor.organizationId).maybeSingle();
  if (!employee) return NextResponse.json({ ok: false, error: "Employee not found in this organization" }, { status: 400 });

  if (!canManageTeam) {
    const scope = await loadSalesmanAssignmentScope({ organizationId: permission.actor.organizationId, profileId: permission.actor.profileId });
    if (!scope?.eligibleCustomerIds.includes(body.customerId)) return NextResponse.json({ ok: false, error: "This customer is not assigned to you" }, { status: 403 });
  }

  // Verify customer belongs to org
  const { data: customer } = await supabase
    .from("customers")
    .select("id")
    .eq("id", body.customerId)
    .eq("organization_id", permission.actor.organizationId)
    .maybeSingle();
  if (!customer) {
    return NextResponse.json({ ok: false, error: "Customer not found" }, { status: 400 });
  }
  if (body.visitId) {
    const { data: visit } = await supabase.from("customer_visits").select("id").eq("id", body.visitId).eq("organization_id", permission.actor.organizationId).eq("employee_id", employeeId).eq("customer_id", body.customerId).maybeSingle();
    if (!visit) return NextResponse.json({ ok: false, error: "Visit does not match this employee and customer" }, { status: 400 });
  }

  const { data: collection, error } = await supabase
    .from("collections")
    .insert({
      organization_id: permission.actor.organizationId,
      employee_id: employeeId,
      customer_id: body.customerId,
      visit_id: body.visitId ?? null,
      amount: body.amount,
      method: body.method,
      reference_number: body.referenceNumber ?? null,
      cheque_date: body.chequeDate ?? null,
      cheque_bank: body.chequeBank ?? null,
      bank_transfer_ref: body.bankTransferRef ?? null,
      status: "pending",
      notes: body.notes ?? null,
    })
    .select()
    .single();

  if (error) {
    console.error("Could not record collection", error);
    return NextResponse.json({ ok: false, error: "Could not record the collection." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, collection: collection ?? null });
}
