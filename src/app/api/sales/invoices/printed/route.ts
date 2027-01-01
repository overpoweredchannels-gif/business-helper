import { observePermission } from "@/lib/identity/permission-shadow";
import { NextRequest, NextResponse } from "next/server";
import { requireSaleRead, saleCustomerIds } from "@/lib/sales/authorization";
import { createSupabaseService } from "@/lib/supabase/server";
import { isMissingPrintedMarkColumn } from "@/lib/sales/sales-invoice-service";

export const runtime = "nodejs";

/**
 * POST /api/sales/invoices/printed
 * Body: { transaction_ids: string[], printed?: boolean }
 *
 * Marks invoices as already printed (printed=true, the default, after the
 * Invoice Generator prints them) or clears the mark (printed=false, e.g.
 * the printer jammed). Only invoices the caller may already read through
 * the invoice generator can be marked: same organization, confirmed
 * statuses, own sales unless view-all, assigned customers only.
 *
 * Before the additive migration (20270101_invoice_printed_mark.sql) is
 * applied the columns do not exist; that answers { ok: true,
 * persisted: false } instead of an error so the client keeps the mark on
 * the device and printing is never blocked waiting on the migration.
 */
export async function POST(request: NextRequest) {
  const permission = await requireSaleRead(request, "invoices");
  observePermission(
    { route: "/api/sales/invoices/printed", method: "POST", action: permission.actor?.isOwner ? "sales.view_all" : "sales.view_own" },
    permission,
    { customerRange: "all" },
  );
  if (!permission.allowed || !permission.actor?.organizationId) {
    return NextResponse.json({ ok: false, error: permission.reason ?? "Forbidden" }, { status: 403 });
  }
  const actor = permission.actor;

  let body: { transaction_ids?: unknown; printed?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request body" }, { status: 400 });
  }
  const ids = [
    ...new Set(
      (Array.isArray(body.transaction_ids) ? body.transaction_ids : [])
        .filter((id): id is string => typeof id === "string")
        .map((id) => id.trim())
        .filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)),
    ),
  ].slice(0, 500);
  if (ids.length === 0) {
    return NextResponse.json({ ok: false, error: "No invoices selected" }, { status: 400 });
  }
  const printed = body.printed !== false;

  try {
    const supabase = createSupabaseService();
    const assigned = await saleCustomerIds(actor, permission.customerScope);

    // Read back only the rows this caller may mark, with their current
    // print count so a reprint increments it. If the printed-mark columns
    // are missing this read fails on the unknown column: report the
    // device-local fallback instead of an error.
    const readRows = (select: string) => {
      let query = supabase
        .from("sales_transactions")
        .select(select)
        .eq("organization_id", actor.organizationId)
        .in("status", ["confirmed", "paid", "partially_paid"])
        .in("id", ids);
      if (!permission.allSales) query = query.eq("created_by_profile_id", actor.profileId);
      return query;
    };

    const { data, error } = await readRows("id, customer_id, invoice_print_count");
    if (error) {
      if (isMissingPrintedMarkColumn(error.message)) {
        return NextResponse.json({ ok: true, persisted: false, marked_ids: ids, printed });
      }
      throw new Error(error.message);
    }

    const rows = ((data ?? []) as unknown as Array<Record<string, unknown>>).filter(
      (row) => !assigned || (typeof row.customer_id === "string" && assigned.includes(row.customer_id)),
    );
    if (rows.length === 0) {
      return NextResponse.json({ ok: false, error: "None of the selected invoices are available to mark" }, { status: 404 });
    }

    const now = new Date().toISOString();
    if (!printed) {
      const { error: updateError } = await supabase
        .from("sales_transactions")
        .update({ invoice_printed_at: null, invoice_print_count: 0, invoice_last_printed_by_profile_id: null })
        .eq("organization_id", actor.organizationId)
        .in("id", rows.map((r) => r.id as string));
      if (updateError) throw new Error(updateError.message);
    } else {
      // No atomic increment without an RPC; group rows by their next count
      // so a whole ticked set is a handful of updates. A simultaneous print
      // of the same invoice from two devices can under-count by one — the
      // printed_at mark itself is what the generator relies on.
      const byNextCount = new Map<number, string[]>();
      for (const row of rows) {
        const next = (Number(row.invoice_print_count) || 0) + 1;
        byNextCount.set(next, [...(byNextCount.get(next) ?? []), row.id as string]);
      }
      for (const [nextCount, rowIds] of byNextCount) {
        const { error: updateError } = await supabase
          .from("sales_transactions")
          .update({
            invoice_printed_at: now,
            invoice_print_count: nextCount,
            invoice_last_printed_by_profile_id: actor.profileId,
          })
          .eq("organization_id", actor.organizationId)
          .in("id", rowIds);
        if (updateError) throw new Error(updateError.message);
      }
    }

    return NextResponse.json({
      ok: true,
      persisted: true,
      marked_ids: rows.map((r) => r.id as string),
      printed,
      printed_at: printed ? now : null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
