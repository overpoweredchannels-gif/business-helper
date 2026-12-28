import { observePermission } from "@/lib/identity/permission-shadow";
import { hasSalesTool, canViewAllSales } from "@/lib/sales/access";
import { requireSalesTool } from "@/lib/sales/authorization";
import { NextRequest, NextResponse } from "next/server";
import { resolveActor } from "@/lib/identity/api-context";
import { getDraftSaleService } from "@/lib/sales/services/draft-sale-service";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { conversionPauseRejection } from "@/lib/books/conversion-pause-route";

export const runtime = "nodejs";

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET, POST");
}

export function GET(request: NextRequest) {
  return withDesktopCors(request, () => handleGet(request));
}

async function handleGet(request: NextRequest) {
  const permission = await requireSalesTool(request, "orders");
  observePermission({ route: "/api/sales/drafts", method: "GET", action: permission.actor?.isOwner ? "sales.view_all" : "sales.view_own" }, permission, { customerRange: "all" });
  if (!permission.allowed || !permission.actor) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const service = getDraftSaleService();
  let result: Awaited<ReturnType<typeof service.listDrafts>>;
  try {
    result = await service.listDrafts(permission.actor, {
      status: searchParams.get("status") ?? undefined,
      customerId: searchParams.get("customerId") ?? undefined,
      createdBy: canViewAllSales(permission.actor.role) ? searchParams.get("createdBy") ?? undefined : permission.actor.profileId,
      dateFrom: searchParams.get("dateFrom") ?? undefined,
      dateTo: searchParams.get("dateTo") ?? undefined,
      limit: searchParams.get("limit") ? Number(searchParams.get("limit")) : undefined,
    });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Failed to list drafts" }, { status: 500 });
  }

  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  }

  return NextResponse.json({ ok: true, drafts: result.drafts ?? [], total: result.total ?? 0 });
}

export function POST(request: NextRequest) {
  return withDesktopCors(request, () => handlePost(request));
}

async function handlePost(request: NextRequest) {
  const context = await resolveActor(request);
  if (!context.actor) {
    return NextResponse.json({ ok: false, error: context.error ?? "Unauthorized" }, { status: context.status ?? 401 });
  }

  if (!hasSalesTool({ ...context.actor.salesAccess, role: context.actor.role }, "invoice") && !hasSalesTool({ ...context.actor.salesAccess, role: context.actor.role }, "orders")) {
    observePermission({ route: "/api/sales/drafts", method: "POST", action: "sales.create" }, { actor: context.actor, allowed: false });
    return NextResponse.json({ ok: false, error: "Sales invoice or order permission is required." }, { status: 403 });
  }

  let body: {
    customerId?: string;
    visitId?: string;
    routeId?: string;
    items?: Array<{
      productId: string;
      quantity: number;
      unitPrice: number;
      discount?: number;
      unitMode?: "main" | "subunit";
      bonus?: number;
    }>;
    notes?: string;
    expectedDate?: string;
    saleDate?: string;
    paymentType?: "cash" | "card" | "credit";
    creditDays?: number;
    invoiceDiscount?: number;
    invoiceDiscountType?: "flat" | "percent";
    taxRate?: number;
    cashReceived?: number | null;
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

  const { customerId, visitId, routeId, items, notes, expectedDate, saleDate, paymentType, creditDays, invoiceDiscount, invoiceDiscountType, taxRate, cashReceived, paymentAccountId, accountCurrency, accountAmount, exchangeRate } = body;

  // Books-currency conversion pause: a draft entered mid-conversion
  // carries old-currency prices. Database trigger is the backstop.
  const pauseRejection = await conversionPauseRejection(context.actor.organizationId);
  if (pauseRejection) {
    return NextResponse.json(pauseRejection.body, { status: pauseRejection.status });
  }

  if (!customerId || !items || !Array.isArray(items) || items.length === 0) {
    return NextResponse.json({ ok: false, error: "customerId and items are required" }, { status: 400 });
  }
  if (items.some((item) => !(Number(item.unitPrice) > 0) || !(Number(item.quantity) > 0))) {
    return NextResponse.json({ ok: false, error: "Quantity and unit price must be greater than zero." }, { status: 400 });
  }
  if (saleDate && saleDate > new Date().toISOString().slice(0, 10)) {
    return NextResponse.json({ ok: false, error: "Sale date cannot be in the future." }, { status: 400 });
  }

  const service = getDraftSaleService();
  let result: Awaited<ReturnType<typeof service.createDraft>>;
  try {
    result = await service.createDraft(context.actor, {
      customerId,
      visitId,
      routeId,
      items,
      notes,
      expectedDate,
      saleDate,
      paymentType,
      creditDays,
      invoiceDiscount,
      invoiceDiscountType,
      taxRate,
      cashReceived,
      paymentAccountId,
      accountCurrency,
      accountAmount,
      exchangeRate,
    });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Failed to create the draft" }, { status: 500 });
  }

  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  }

  const hasOrganizationCustomerAccess = context.actor.isOwner
    || context.actor.permissions?.includes("sales_manage")
    || context.actor.permissions?.includes("administration");
  observePermission(
    { route: "/api/sales/drafts", method: "POST", action: "sales.create" },
    { actor: context.actor, allowed: true },
    { customerRange: hasOrganizationCustomerAccess ? "all" : "assigned" },
  );
  return NextResponse.json({ ok: true, draft: result.draft });
}
