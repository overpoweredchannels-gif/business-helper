import { NextRequest, NextResponse } from "next/server";
import { corsHeadersFor } from "@/lib/desktop/cors";
import type { AuthorizationResult } from "@/lib/identity/authorization";
import { createSupabaseService } from "@/lib/supabase/server";
import { validatePurchaseOrderInput } from "./validation";

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function onlyKeys(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).every(key => keys.includes(key));
}

function optionalText(value: unknown) {
  return value == null || typeof value === "string";
}

export function orderInputError(body: Record<string, unknown>): string | undefined {
  if (!onlyKeys(body, ["request_key","supplier_id","order_date","expected_date","notes","lines"])) return "Unknown order field";
  if (typeof body.request_key !== "string" || !body.request_key.trim() || body.request_key.length > 200) return "Invalid request key";
  if (typeof body.supplier_id !== "string" || !Array.isArray(body.lines) ||
      ![body.order_date, body.expected_date, body.notes].every(optionalText)) return "Invalid purchase order";
  for (const line of body.lines) {
    if (!record(line) || !onlyKeys(line, ["product_id","quantity","unit_price","unit_mode","batch_number","expiry_date"])) return "Invalid line fields";
    if (!Number.isSafeInteger(line.product_id) || !Number.isFinite(line.quantity) ||
        (line.unit_price != null && !Number.isFinite(line.unit_price)) ||
        (line.unit_mode != null && !["main","subunit"].includes(String(line.unit_mode))) ||
        ![line.batch_number,line.expiry_date].every(optionalText)) return "Invalid purchase order line";
  }
  return validatePurchaseOrderInput({
    supplier_id: body.supplier_id, order_date: body.order_date as string | null,
    expected_date: body.expected_date as string | null, notes: body.notes as string | null, lines: body.lines,
  }).errors[0];
}

export async function purchaseOrderMutation(request: NextRequest, auth: AuthorizationResult, id?: string) {
  const reply = (data: unknown, status: number) => NextResponse.json(data, { status, headers: corsHeadersFor(request) });
  if (!auth.allowed || !auth.actor) return reply({ error: auth.reason }, auth.actor ? 403 : 401);
  const body: unknown = await request.json().catch(() => null);
  if (!record(body)) return reply({ error: "A JSON object is required" }, 400);
  const errorMessage = id === undefined ? orderInputError(body)
    : (!onlyKeys(body, ["status"]) || body.status !== "cancelled" ? "Expected cancelled status only" : undefined);
  if (errorMessage) return reply({ error: errorMessage }, 400);
  const actor = { p_actor_profile_id: auth.actor.profileId, p_organization_id: auth.actor.organizationId };
  try {
    const db = createSupabaseService();
    const { data, error } = id === undefined
      ? await db.rpc("create_purchase_order_atomic", { ...actor, p_input: body })
      : await db.rpc("cancel_purchase_order_atomic", { ...actor, p_id: id });
    if (error) {
      const status = error.code === "PT404" ? 404 : error.code === "PT409" ? 409 : error.code === "42501" ? 403
        : error.code.startsWith("22") || error.code.startsWith("23") || error.code === "P0001" ? 400 : 500;
      return reply({ error: status === 500 ? "Purchase order request failed" : error.message }, status);
    }
    return reply(data, id === undefined ? 201 : 200);
  } catch {
    return reply({ error: "Purchase order service unavailable" }, 503);
  }
}
