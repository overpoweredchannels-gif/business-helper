import { observePermission } from "@/lib/identity/permission-shadow";
import { NextRequest, NextResponse } from "next/server";
import { requireOrganization, requirePermissionDirect } from "@/lib/identity/authorization";
import { createSupabaseService } from "@/lib/supabase/server";
import { loadSalesmanAssignmentScope } from "@/lib/sales/salesman-workspace-service";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { collectionAccess } from "@/lib/identity/collection-access";
import { allPages } from "@/lib/supabase/all-pages";
import {
  attachSelectionToCustomerPayment,
  extractPostingSelection,
  postingColumns,
  resolvePostingSelection,
} from "@/features/business-settings/posting-server";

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
  const permission = await requireOrganization(request);
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const requestedLimit = Number(searchParams.get("limit") ?? 50);
  const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 200) : 50;

  const supabase = createSupabaseService();
  const actor = permission.actor;
  const access = await collectionAccess(actor);
  if (searchParams.get("view") === "options") {
    if (access.create !== "all") {
      const scope = access.create ? await loadSalesmanAssignmentScope({ organizationId: actor.organizationId, profileId: actor.profileId }) : null;
      return NextResponse.json({ ok: true, canCreate: Boolean(access.create), canView: Boolean(access.view), customers: scope?.customers ?? [] });
    }
    const { data, error } = await allPages((from, to) => supabase.from("customers").select("id,customer_name,shop_name")
      .eq("organization_id", actor.organizationId).eq("is_active", true).order("customer_name").order("id").range(from, to));
    if (error) throw error;
    return NextResponse.json({ ok: true, canCreate: true, canView: Boolean(access.view), customers: data });
  }
  if (!access.configured) observePermission({ route: "/api/collections", method: "GET", action: "collections.view" },
    requirePermissionDirect(actor, "sales_view"), { collectionRange: actor.isOwner ? "all" : "own" });
  if (!access.view) return NextResponse.json({ ok: false, error: "Collection viewing access required." }, { status: 403 });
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
  if (access.view === "own") query = query.eq("employee_id", access.employeeId);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(limit);

  if (error) {
    console.error("Could not load collections", error);
    return NextResponse.json({ ok: false, error: "Could not load collections." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, collections: data ?? [] });
}

async function recordCollection(request: NextRequest) {
  const permission = await requireOrganization(request);
  if (!permission.allowed || !permission.actor || !permission.actor.profileId) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }
  const actor = permission.actor;
  const access = await collectionAccess(actor);
  if (!access.configured) observePermission({ route: "/api/collections", method: "POST", action: "collections.create" },
    requirePermissionDirect(actor, "field_sales"), { collectionRange: actor.isOwner ? "all" : "own" });
  if (!access.create) return NextResponse.json({ ok: false, error: "Collection recording access required." }, { status: 403 });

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
    paymentAccountId?: string | null;
    accountCurrency?: string | null;
    accountAmount?: string | number | null;
    exchangeRate?: string | number | null;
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

  let employeeId = body.employeeId;
  const supabase = createSupabaseService();
  const canManageTeam = access.create === "all";
  if (!canManageTeam && employeeId && employeeId !== access.employeeId) {
    return NextResponse.json({ ok: false, error: "You can only record your own collections." }, { status: 403 });
  }
  employeeId ??= access.employeeId ?? undefined;
  if (!employeeId && actor.isOwner) {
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
  const { data: employee } = await supabase.from("employees").select("id").eq("id", employeeId).eq("organization_id", permission.actor.organizationId).eq("status", "active").maybeSingle();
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

  // Slice 06E: account the collection was received into (Cash = null).
  // Validated server-side: org-owned, enabled, native amount/rate exact.
  const resolvedSelection = await resolvePostingSelection(
    supabase, permission.actor.organizationId, extractPostingSelection(body));
  if ("error" in resolvedSelection) {
    return NextResponse.json(
      { ok: false, error: resolvedSelection.error, ...(resolvedSelection.setupNeeded ? { setupNeeded: true } : {}) },
      { status: resolvedSelection.status });
  }
  const selection = resolvedSelection.selection;

  const record = {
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
  };
  const { data: collection, error } = access.configured
    ? await supabase.rpc("record_granted_collection", { p_actor: actor.profileId, p_row: record })
    : await supabase.from("collections")
        .insert(selection ? { ...record, ...postingColumns(selection) } : record)
        .select().single();

  if (error) {
    if (error.code === "42501") return NextResponse.json({ ok: false, error: "The collection is outside your access scope." }, { status: 403 });
    console.error("Could not record collection", error);
    return NextResponse.json({ ok: false, error: "Could not record the collection." }, { status: 500 });
  }

  // record_granted_collection inserts an explicit column list, so the
  // account columns are attached after it returns; an auto-approved
  // collection also copies the selection onto the customer_payments
  // settlement row the approval created (found by its fixed note format).
  // Best-effort: the collection is already recorded, so a failure is an
  // honest warning, never a reason to record it twice.
  let accountWarning: string | null = null;
  const collectionRow = collection as { id?: string; status?: string } | null;
  if (selection && collectionRow?.id) {
    if (access.configured) {
      const { error: attachError } = await supabase.from("collections")
        .update(postingColumns(selection))
        .eq("id", collectionRow.id)
        .eq("organization_id", permission.actor.organizationId);
      if (attachError) accountWarning = "Collection recorded, but the payment account could not be attached to it.";
    }
    if (collectionRow.status === "approved") {
      const { data: payment } = await supabase.from("customer_payments")
        .select("id")
        .eq("organization_id", permission.actor.organizationId)
        .like("notes", `Approved collection ${collectionRow.id}%`)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const paymentId = (payment as { id?: string } | null)?.id;
      if (paymentId) {
        accountWarning = (await attachSelectionToCustomerPayment(
          supabase, permission.actor.organizationId, paymentId, selection)) ?? accountWarning;
      } else if (!accountWarning) {
        accountWarning = "Collection approved, but its payment record was not found to attach the account to.";
      }
    }
  }

  return NextResponse.json({ ok: true, collection: collection ?? null, ...(accountWarning ? { accountWarning } : {}) });
}
