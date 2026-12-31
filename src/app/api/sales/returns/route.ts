import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createSupabaseUserClient } from "@/lib/supabase/server";
import { buildOrganizationContext } from "@/lib/identity/api-context";
import { requireSalesTool } from "@/lib/sales/authorization";
import { employeeActionCutoverEnabled, requireWizardAction } from "@/lib/identity/action-cutover";
import { normalizeOptionalDate, normalizeOptionalNumber, normalizeOptionalText, validateSalesReturnInput } from "@/lib/sales/validation";
import { computeRefundSettlement, paidAllocatedForRefund } from "@/lib/sales/refund-settlement";
import { generateInvoiceNumberWithClient } from "@/lib/invoices/invoice-number-service";

export const runtime = "nodejs";

const getAccessToken = (request: NextRequest): string => {
  const authorization = request.headers.get("authorization") || request.headers.get("Authorization");
  return (authorization ?? "").replace(/^Bearer\s+/i, "").trim();
};

// Server-side sales return endpoint. Mirrors the client-side rules
// (src/lib/sales/validation.ts) and adds the quantity guard: a line can never
// return more than the quantity sold on the referenced invoice minus what has
// already been returned (partial-return support). Stock restoration is handled
// atomically by the inventory_sync_sale_return_item trigger in the Phase 4
// migration / src/lib/sales/schema.sql (movement_type 'return_in').

interface ReturnLinePayload {
  productId: string | number;
  quantity: string | number;
  unitPrice?: string | number | null;
  discount?: string | number | null;
  unitMode?: "main" | "subunit" | null;
  batchNumber?: string | null;
  expiryDate?: string | null;
  condition?: string | null;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const permission = await requireWizardAction(request, "sales.return", () => requireSalesTool(request, "returns"), { customerRange: "assigned" });
    if (!permission.allowed || !permission.actor) {
      return NextResponse.json(
        { ok: false, error: permission.reason ?? "Forbidden" },
        { status: 403 }
      );
    }

    const actor = permission.actor;
    const organizationContext = buildOrganizationContext(actor);
    const organizationId = organizationContext.actor.organizationId;

    const rawLines: ReturnLinePayload[] = Array.isArray(body?.lines) ? body.lines : [];
    if (rawLines.some((line) => line?.condition != null && line.condition !== "sellable" && line.condition !== "damaged")) {
      return NextResponse.json({ ok: false, error: "Return line condition must be sellable or damaged." }, { status: 400 });
    }
    const lines = rawLines.map((line) => ({
      product_id: line?.productId,
      quantity: line?.quantity,
      unit_price: line?.unitPrice,
      discount: line?.discount,
      unit_mode: line?.unitMode === "subunit" ? "subunit" : "main",
      batch_number: line?.batchNumber,
      expiry_date: line?.expiryDate,
      condition: line?.condition === "damaged" ? "damaged" : "sellable",
    }));

    const validation = validateSalesReturnInput({
      customer_id: body?.customerId,
      return_date: body?.returnDate,
      reason: body?.reason,
      lines,
    });

    if (!validation.ok) {
      return NextResponse.json({ ok: false, error: validation.errors.join(" ") }, { status: 400 });
    }

    const supabase = createSupabaseUserClient(getAccessToken(request));
    // Refund traceability: method/account/date from client, amount is
    // always server-computed from validated lines (never trusted).
    const refundMethod = ["cash", "card", "bank", "credit_adjust"].includes(body?.refundMethod)
      ? (body.refundMethod as string) : "cash";
    const refundPaymentAccountId = (refundMethod === "bank" || refundMethod === "card") && typeof body?.refundPaymentAccountId === "string" && body.refundPaymentAccountId
      ? body.refundPaymentAccountId : null;
    if (refundMethod === "bank" && !refundPaymentAccountId) {
      return NextResponse.json({ ok: false, error: "Select the bank/account the refund was paid from." }, { status: 400 });
    }
    const returnValue = Math.round(lines.reduce((sum, line) =>
      sum + Math.max(0, Number(line.quantity ?? 0) * Number(line.unit_price ?? 0) - Number(line.discount ?? 0)), 0) * 1000) / 1000;
    // Settlement: return clears invoice outstanding first; only excess
    // is refundable / customer credit (never refund more than paid).
    let settlement = computeRefundSettlement({ invoiceTotal: 0, paidAllocated: 0, priorReturnOffset: 0, returnValue, method: refundMethod });
    const salesTxIdForSettlement = body?.salesTransactionId || null;
    if (salesTxIdForSettlement) {
      const [{ data: txRow }, { data: allocRows }, { data: priorReturns }] = await Promise.all([
        supabase.from("sales_transactions").select("total_amount, payment_type").eq("id", salesTxIdForSettlement).eq("organization_id", organizationId).maybeSingle(),
        supabase.from("customer_payment_allocations").select("amount").eq("sales_transaction_id", salesTxIdForSettlement),
        supabase.from("sales_returns").select("id, refund_amount, refund_method, status").eq("sales_transaction_id", salesTxIdForSettlement).neq("status", "cancelled"),
      ]);
      const priorIds = (priorReturns ?? []).map((r) => r.id);
      const { data: priorItems } = priorIds.length
        ? await supabase.from("sales_return_items").select("sales_return_id, quantity, unit_price, discount").in("sales_return_id", priorIds)
        : { data: [] as Array<Record<string, unknown>> };
      const priorOffset = (priorReturns ?? []).reduce((sum, r) => {
        const lineTotal = (priorItems ?? []).filter((i) => String(i.sales_return_id) === String(r.id))
          .reduce((a, i) => a + Math.max(0, Number(i.quantity ?? 0) * Number(i.unit_price ?? 0) - Number(i.discount ?? 0)), 0);
        return sum + Math.max(0, lineTotal - Number(r.refund_amount ?? 0));
      }, 0);
      settlement = computeRefundSettlement({
        invoiceTotal: Number(txRow?.total_amount ?? 0),
        paidAllocated: paidAllocatedForRefund({
          paymentType: (txRow as { payment_type?: string } | null)?.payment_type,
          invoiceTotal: Number(txRow?.total_amount ?? 0),
          allocated: (allocRows ?? []).reduce((a, r) => a + Number(r.amount ?? 0), 0),
        }),
        priorReturnOffset: priorOffset, returnValue, method: refundMethod,
      });
    }
    const refundAmount = settlement.refundPayable;
    const refundFields = {
      refund_amount: refundAmount,
      refund_method: refundMethod,
      refund_payment_account_id: refundPaymentAccountId,
      refund_status: refundAmount > 0 ? "recorded" : "not_applicable",
      refund_recorded_by_profile_id: actor.profileId,
      refund_recorded_at: new Date().toISOString(),
      refund_date: normalizeOptionalDate(body?.refundDate) ?? normalizeOptionalDate(body?.returnDate),
      settlement_applied_amount: settlement.appliedToOutstanding,
      settlement_excess_amount: settlement.excess,
      return_value: returnValue,
    };
    // Settlement posting record: the account ledger reads this row as
    // the Sales Refund outflow (credit_adjust posts no cash). Unique
    // per return + request_key, so a sync retry never double-posts.
    const recordRefundSettlement = async (returnId: string, requestKey: string | null) => {
      let accountCurrency: string | null = null;
      if (refundPaymentAccountId) {
        const { data: account } = await supabase.from("payment_accounts")
          .select("currency").eq("id", refundPaymentAccountId)
          .eq("organization_id", organizationId).maybeSingle();
        accountCurrency = (account as { currency?: string } | null)?.currency ?? null;
        if (!accountCurrency) return false;
      }
      const { error } = await supabase.from("refund_settlements").upsert({
        organization_id: organizationId, sales_return_id: returnId,
        classification: "Sales Refund", method: refundMethod,
        amount: refundAmount,
        payment_account_id: refundAmount > 0 ? refundPaymentAccountId : null,
        account_currency: refundAmount > 0 ? accountCurrency : null,
        account_amount: refundAmount > 0 && refundPaymentAccountId ? refundAmount : null,
        exchange_rate: refundAmount > 0 && refundPaymentAccountId ? 1 : null,
        refund_date: refundFields.refund_date,
        status: "recorded", recovery_status: "not_applicable",
        request_key: requestKey ?? `return:${returnId}`,
      }, { onConflict: "organization_id,sales_return_id", ignoreDuplicates: true });
      return !error;
    };
    const salesTransactionId = body?.salesTransactionId || null;
    const customerId = String(body?.customerId ?? "");
    const requestKey =
      typeof body?.requestKey === "string" && body.requestKey.length > 0 ? body.requestKey : null;
    if (employeeActionCutoverEnabled()) {
      const { data, error } = await supabase.rpc("post_employee_sales_return", {
        p_request: requestKey, p_customer: customerId, p_invoice: salesTransactionId,
        p_date: normalizeOptionalDate(body.returnDate), p_reason: normalizeOptionalText(body.reason),
        p_lines: lines.map(line => ({ ...line, quantity: normalizeOptionalNumber(line.quantity),
          unit_price: normalizeOptionalNumber(line.unit_price), discount: normalizeOptionalNumber(line.discount) ?? 0,
          batch_number: normalizeOptionalText(line.batch_number), expiry_date: normalizeOptionalDate(line.expiry_date) })),
      });
      if (!error) {
        const returnId = (data as { returnId?: string } | null)?.returnId;
        let refundRecorded = false;
        if (returnId) {
          const { error: refundError } = await supabase.from("sales_returns")
            .update(refundFields).eq("id", returnId).eq("organization_id", organizationId);
          refundRecorded = !refundError;
          if (refundRecorded) refundRecorded = await recordRefundSettlement(returnId, requestKey);
        }
        return NextResponse.json({ ...(data as object), refundAmount, refundMethod, refundRecorded });
      }
      if (error.code === "42501") return NextResponse.json({ ok: false, error: "Sales return access required." }, { status: 403 });
      if (error.code === "22023") return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
      if (error.code?.startsWith("22")) return NextResponse.json({ ok: false, error: "Check the sales return details." }, { status: 400 });
      return NextResponse.json({ ok: false, error: "Could not save the sales return." }, { status: 503 });
    }
    // A PostgREST error for a column that does not exist yet
    // (Postgres 42703): the `request_key` column lands with the S7
    // SQL (`src/lib/migrations/returns_expenses_idempotency.sql`,
    // UMAIR runs it disposable-first). Until then, dedup is
    // degraded and the insert below retries without the key.
    const isUndefinedColumnError = (error: unknown): boolean =>
      (error as { code?: unknown } | null)?.code === "42703" ||
      /column .*request_key.* does not exist/i.test(
        (error as { message?: unknown } | null)?.message != null
          ? String((error as { message: unknown }).message)
          : "",
      );

    // Slice S7 — the fingerprint is an md5 of the canonical return
    // body (the normalized lines + party + linked invoice + date +
    // reason). The replay check below compares it, so the same key
    // with different contents is a 400 instead of a silent replay.
    const fingerprint = createHash("md5")
      .update(
        JSON.stringify({
          customerId,
          salesTransactionId,
          returnDate: body?.returnDate || null,
          reason: typeof body?.reason === "string" ? body.reason.trim() || null : null,
          refundMethod, refundPaymentAccountId,
          lines,
        }),
      )
      .digest("hex");

    // Slice S7 — idempotency (same discipline as the sale queue):
    // the client request key is the row's `request_key`. A replay of
    // the same key returns the original return instead of a second
    // return (or a second stock restoration). The check runs BEFORE
    // the quantity guard below — a replay must not re-run a guard,
    // since the quantity is already returned.
    if (requestKey) {
      const { data: existing, error: existingError } = await supabase
        .from("sales_returns")
        .select("id, return_number, request_fingerprint")
        .eq("organization_id", organizationId)
        .eq("request_key", requestKey)
        .maybeSingle();
      if (!existingError && existing) {
        if (existing.request_fingerprint && existing.request_fingerprint !== fingerprint) {
          return NextResponse.json(
            { ok: false, error: "Request key was already used for a different return" },
            { status: 400 },
          );
        }
        return NextResponse.json({
          ok: true,
          returnId: existing.id,
          returnNumber: existing.return_number,
          replayed: true,
        });
      }
      if (existingError && !isUndefinedColumnError(existingError)) {
        return NextResponse.json({ ok: false, error: existingError.message }, { status: 500 });
      }
      // An undefined-column error means the S7 SQL has not run yet
      // — fall through to the plain insert (no key stored, no dedup
      // until the SQL runs).
    }

    const { data: customer } = await supabase.from("customers").select("id").eq("id", customerId).eq("organization_id", organizationId).maybeSingle();
    if (!customer) return NextResponse.json({ ok: false, error: "Customer not found in this organization" }, { status: 400 });

    const productIds = [...new Set(lines.map((line) => String(line.product_id)))];
    const { data: products, error: productsError } = await supabase.from("products").select("id, units_per_pack").eq("organization_id", organizationId).in("id", productIds);
    if (productsError) return NextResponse.json({ ok: false, error: productsError.message }, { status: 500 });
    if ((products ?? []).length !== productIds.length) return NextResponse.json({ ok: false, error: "One or more products do not belong to this organization" }, { status: 400 });
    const unitsPerPack = new Map((products ?? []).map((product) => [String(product.id), Number(product.units_per_pack ?? 0)]));
    const toMainUnits = (productId: unknown, quantity: unknown, unitMode: unknown) => {
      const pack = unitsPerPack.get(String(productId)) ?? 0;
      return unitMode === "subunit" && pack > 0 ? Number(quantity ?? 0) / pack : Number(quantity ?? 0);
    };

    // Guard: returned quantity per product may never exceed what was sold on
    // the referenced invoice, minus anything already returned.
    if (salesTransactionId) {
      const { data: transaction } = await supabase.from("sales_transactions").select("id, customer_id").eq("id", salesTransactionId).eq("organization_id", organizationId).maybeSingle();
      if (!transaction || String(transaction.customer_id) !== customerId) {
        return NextResponse.json({ ok: false, error: "The selected invoice does not belong to this customer" }, { status: 400 });
      }
      const { data: soldItems, error: soldError } = await supabase
        .from("sales_items")
        .select("product_id, quantity, unit_mode")
        .eq("sales_transaction_id", salesTransactionId);

      if (soldError) {
        return NextResponse.json({ ok: false, error: soldError.message }, { status: 500 });
      }

      const { data: returnedItems, error: returnedError } = await supabase
        .from("sales_return_items")
        .select("product_id, quantity, unit_mode, sales_returns!inner(sales_transaction_id)")
        .eq("sales_returns.sales_transaction_id", salesTransactionId)
        .neq("sales_returns.status", "cancelled");

      if (returnedError) {
        return NextResponse.json({ ok: false, error: returnedError.message }, { status: 500 });
      }

      const soldByProduct = new Map<string, number>();
      for (const item of soldItems ?? []) {
        const key = String(item.product_id);
        soldByProduct.set(key, (soldByProduct.get(key) ?? 0) + toMainUnits(item.product_id, item.quantity, item.unit_mode));
      }

      const returnedByProduct = new Map<string, number>();
      for (const item of returnedItems ?? []) {
        const key = String(item.product_id);
        returnedByProduct.set(key, (returnedByProduct.get(key) ?? 0) + toMainUnits(item.product_id, item.quantity, item.unit_mode));
      }

      const quantityErrors: string[] = [];
      const requestedQtyByProduct = new Map<string, number>();
      for (const line of lines) {
        const productId = String(line.product_id);
        requestedQtyByProduct.set(
          productId,
          (requestedQtyByProduct.get(productId) ?? 0) + toMainUnits(line.product_id, line.quantity, line.unit_mode)
        );
      }
      for (const [productId, requested] of requestedQtyByProduct) {
        const sold = soldByProduct.get(productId) ?? 0;
        const alreadyReturned = returnedByProduct.get(productId) ?? 0;
        const returnable = sold - alreadyReturned;
        if (returnable <= 0) {
          quantityErrors.push(`Product ${productId} has no returnable quantity on this invoice.`);
        } else if (requested > returnable) {
          quantityErrors.push(
            `Product ${productId}: cannot return ${requested} — only ${returnable} units remain returnable on this invoice.`
          );
        }
      }
      if (quantityErrors.length > 0) {
        return NextResponse.json({ ok: false, error: quantityErrors.join(" ") }, { status: 400 });
      }
    }

    const returnNumber = await generateInvoiceNumberWithClient(supabase, organizationId, "sales_return");

    const returnInsert = {
      organization_id: organizationId,
      return_number: returnNumber,
      customer_id: customerId,
      sales_transaction_id: salesTransactionId,
      return_date: body?.returnDate || null,
      reason: typeof body?.reason === "string" ? body.reason.trim() || null : null,
      status: "confirmed",
      created_by_profile_id: actor.profileId,
      // Slice S7 — the client request key (see the replay check
      // above). Omitted while the S7 SQL has not run yet.
      ...(requestKey ? { request_key: requestKey, request_fingerprint: fingerprint } : {}),
      ...refundFields,
    };
    let { data: returnData, error: returnError } = await supabase
      .from("sales_returns")
      .insert(returnInsert)
      .select("id")
      .single();

    if (returnError && (returnError as { code?: unknown }).code === "42703") {
      const { refund_amount: _ra, refund_method: _rm, refund_payment_account_id: _rp,
        refund_status: _rs, refund_recorded_by_profile_id: _rb, refund_recorded_at: _rt,
        refund_date: _rd, settlement_applied_amount: _sa, settlement_excess_amount: _se, return_value: _rv, ...insertWithoutRefund } = returnInsert as Record<string, unknown>;
      void _ra; void _rm; void _rp; void _rs; void _rb; void _rt; void _rd;
      ({ data: returnData, error: returnError } = await supabase
        .from("sales_returns").insert(insertWithoutRefund).select("id").single());
    }
    if (returnError && requestKey && isUndefinedColumnError(returnError)) {
      // Transitional fallback: the `request_key` column does not
      // exist yet — retry the insert without the key (and without
      // the fingerprint, which lands in the same SQL) so the return
      // still saves (dedup is degraded until the SQL runs).
      const { request_key: _requestKey, request_fingerprint: _requestFingerprint, ...insertWithoutKey } = returnInsert;
      void _requestKey;
      void _requestFingerprint;
      ({ data: returnData, error: returnError } = await supabase
        .from("sales_returns")
        .insert(insertWithoutKey)
        .select("id")
        .single());
    }

    if (returnError && requestKey && (returnError as { code?: unknown }).code === "23505") {
      // A concurrent replay already inserted this key: return the
      // original return instead of a second one.
      const { data: existing } = await supabase
        .from("sales_returns")
        .select("id, return_number")
        .eq("organization_id", organizationId)
        .eq("request_key", requestKey)
        .maybeSingle();
      if (existing) {
        return NextResponse.json({
          ok: true,
          returnId: existing.id,
          returnNumber: existing.return_number,
          replayed: true,
        });
      }
    }

    if (returnError) {
      return NextResponse.json({ ok: false, error: returnError.message }, { status: 400 });
    }

    const returnId = returnData?.id;
    if (!returnId) {
      return NextResponse.json({ ok: false, error: "Failed to create sales return" }, { status: 500 });
    }

    const itemsToInsert = lines.map((line) => ({
        sales_return_id: returnId,
        organization_id: organizationId,
        product_id: line.product_id,
        quantity: Number(line.quantity),
        unit_price: line.unit_price != null ? Number(line.unit_price) : null,
        discount: line.discount != null ? Number(line.discount) : 0,
        unit_mode: line.unit_mode,
        batch_number: line.batch_number || null,
        expiry_date: line.expiry_date || null,
        condition: line.condition,
    }));

    let { error: itemsError } = await supabase.from("sales_return_items").insert(itemsToInsert);
    if (itemsError && (itemsError as { code?: unknown }).code === "42703") {
      // Condition column lands with the damaged-returns migration;
      // until then the return still saves (condition not persisted).
      ({ error: itemsError } = await supabase.from("sales_return_items")
        .insert(itemsToInsert.map(({ condition: _condition, ...rest }) => { void _condition; return rest; })));
    }
    if (itemsError) {
      await supabase.from("sales_returns").delete().eq("id", returnId);
      return NextResponse.json({ ok: false, error: itemsError.message }, { status: 400 });
    }

    const refundRecorded = await recordRefundSettlement(returnId, requestKey);
    return NextResponse.json({ ok: true, returnId, returnNumber, refundAmount, refundMethod, refundRecorded });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create sales return";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
