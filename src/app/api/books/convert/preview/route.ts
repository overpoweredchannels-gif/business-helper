import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { requirePermission } from "@/lib/identity/authorization";
import { createSupabaseService } from "@/lib/supabase/server";
import { resolveBooksCurrency } from "@/lib/books/currency";
import { validShift, shiftRevision, type ShiftRequest } from "@/lib/books/shift";
import { convertAmount, parseConversionRate } from "@/lib/books/currency";

/** Slice 12 — currency switch dry-run. Owner-only, read-only: returns
 * control totals before and projected after at the entered rate, so the
 * consent popup shows exactly what will change. Nothing is written;
 * payment accounts keep their native currency (preserve-native). */

async function handlePost(request: NextRequest) {
  const permission = await requirePermission(request, "administration").catch(() => null);
  if (!permission?.allowed || !permission.actor?.organizationId || !permission.actor.isOwner) {
    return NextResponse.json({ ok: false, code: "books.forbidden" }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as ShiftRequest | null;
  if (!body || !validShift(body)) return NextResponse.json({ ok: false, code: "books.invalidShift" }, { status: 400 });
  const { toCurrency, rate } = body;
  const { micro } = parseConversionRate(rate);

  const supabase = createSupabaseService();
  const orgId = permission.actor.organizationId;
  const revision = await shiftRevision(supabase, orgId, body);
  if (!revision) return NextResponse.json({ ok: false, code: "books.auditUnavailable" }, { status: 503 });
  const { data: orgRow } = await supabase.from("organizations")
    .select("books_currency, regional_preferences").eq("id", orgId).maybeSingle();
  const fromCurrency = resolveBooksCurrency(
    (orgRow as { books_currency?: unknown } | null)?.books_currency,
    (orgRow as { regional_preferences?: unknown } | null)?.regional_preferences,
  );
  if (!orgRow || fromCurrency !== body.fromCurrency) {
    return NextResponse.json({ ok: false, code: "books.stalePreview" }, { status: 409 });
  }

  const { data, error } = await supabase.rpc("books_conversion_control_totals", {
    p_organization_id: orgId,
    p_doc_currency: false,
  });
  if (error) {
    const missing = error.code === "42883" || error.code === "PGRST202" || error.code === "42P01";
    return NextResponse.json(
      { ok: false, code: missing ? "books.migrationMissing" : "books.conversionFailed" },
      { status: missing ? 503 : 500 },
    );
  }
  const before: Record<string, { total: string; units: number }> = {};
  const projectedAfter: Record<string, { total: string; units: number }> = {};
  if (data && typeof data === "object") {
    for (const [name, entry] of Object.entries(data as Record<string, unknown>)) {
      const e = (entry ?? {}) as { total?: unknown; units?: unknown };
      if (e.total == null || e.units == null) throw new Error("Missing control total");
      before[name] = { total: String(e.total ?? "0"), units: Number(e.units ?? 0) || 0 };
      projectedAfter[name] = { total: convertAmount(before[name].total, micro), units: before[name].units };
    }
  }
  if (!Object.keys(before).length) return NextResponse.json({ ok: false, code: "books.noTotals" }, { status: 503 });
  return NextResponse.json({
    revision, ok: true, dryRun: true, fromCurrency, toCurrency, rate,
    controlTotalsBefore: before, projectedControlTotalsAfter: projectedAfter,
    note: "Payment accounts keep their own currency; only books amounts convert.",
  });
}

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "POST");
}

export function POST(request: NextRequest) {
  return withDesktopCors(request, () => handlePost(request));
}
