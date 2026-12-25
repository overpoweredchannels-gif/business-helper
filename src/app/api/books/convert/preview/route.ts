import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { requirePermission } from "@/lib/identity/authorization";
import { createSupabaseService } from "@/lib/supabase/server";
import { resolveBooksCurrency } from "@/lib/books/currency";
import { isCurrency } from "@/lib/regional/settings";

/** Slice 12 — currency switch dry-run. Owner-only, read-only: returns
 * control totals before and projected after at the entered rate, so the
 * consent popup shows exactly what will change. Nothing is written;
 * payment accounts keep their native currency (preserve-native). */

async function handlePost(request: NextRequest) {
  const permission = await requirePermission(request, "administration").catch(() => null);
  if (!permission?.allowed || !permission.actor?.organizationId || !permission.actor.isOwner) {
    return NextResponse.json({ ok: false, code: "books.forbidden" }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as { toCurrency?: unknown; rate?: unknown } | null;
  const toCurrency = typeof body?.toCurrency === "string" ? body.toCurrency.toUpperCase() : "";
  const rate = Number(body?.rate);
  if (!isCurrency(toCurrency)) return NextResponse.json({ ok: false, code: "books.currencyInvalid" }, { status: 400 });
  if (!Number.isFinite(rate) || rate <= 0) return NextResponse.json({ ok: false, code: "books.invalidRate" }, { status: 400 });

  const supabase = createSupabaseService();
  const orgId = permission.actor.organizationId;
  const { data: orgRow } = await supabase.from("organizations")
    .select("books_currency, regional_preferences").eq("id", orgId).maybeSingle();
  const fromCurrency = resolveBooksCurrency(
    (orgRow as { books_currency?: unknown } | null)?.books_currency,
    (orgRow as { regional_preferences?: unknown } | null)?.regional_preferences,
  );
  if (fromCurrency === toCurrency) {
    return NextResponse.json({ ok: false, code: "books.sameCurrency" }, { status: 409 });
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
      const total = Number(e.total ?? 0) || 0;
      before[name] = { total: String(e.total ?? "0"), units: Number(e.units ?? 0) || 0 };
      projectedAfter[name] = { total: (total * rate).toFixed(2), units: before[name].units };
    }
  }
  return NextResponse.json({
    ok: true, dryRun: true, fromCurrency, toCurrency, rate,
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
