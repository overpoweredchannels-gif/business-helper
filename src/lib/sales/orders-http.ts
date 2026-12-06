import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireOwner } from "@/lib/identity/authorization";
import { createSupabaseService } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/identity/audit";
import { OrderError, type OrderCtx } from "./orders-service";

// Discriminated on `ok`: a plain `"error" in o` check does NOT narrow this
// union, because TS normalises the two object-literal returns so both
// members declare `error` (one as `error?: undefined`) — `o.error` would
// then type as `NextResponse | undefined` and the routes would not
// typecheck. `!o.ok` narrows correctly.
export type OwnerOrderContextResult =
  | { ok: true; ctx: OrderCtx; db: SupabaseClient }
  | { ok: false; error: NextResponse };

export async function ownerOrderContext(request: Request): Promise<OwnerOrderContextResult> {
  const auth = await requireOwner(request);
  if (!auth.allowed || !auth.actor) {
    // no actor = not authenticated (401); actor present but not owner = forbidden (403)
    return {
      ok: false,
      error: NextResponse.json(
        { error: auth.reason ?? "Not allowed.", code: auth.actor ? "forbidden" : "unauthenticated" },
        { status: auth.actor ? 403 : 401 },
      ),
    };
  }
  const ctx: OrderCtx = {
    organizationId: auth.actor.organizationId,
    actorProfileId: auth.actor.profileId,
  };
  return { ok: true, ctx, db: createSupabaseService() };
}

export async function readBody(request: Request) {
  return (await request.json().catch(() => null)) as Record<string, any> | null;
}

export function toResponse(e: unknown) {
  if (e instanceof OrderError) {
    return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
  }

  console.error("[sales/orders] unexpected", e);
  return NextResponse.json({ error: "Unexpected server error.", code: "unexpected" }, { status: 500 });
}

// Audit failure must never fail a committed write (a client retry would duplicate the order).
// Action names mirror the drafts service vocabulary (draft_sale_created,
// draft_sale_approved — snake_case, entityType "sales_order") so owner and
// draft events filter together in one audit view.
export async function auditOrder(ctx: OrderCtx, action: string, orderId: string, description?: string) {
  try {
    await logAuditEvent({
      organizationId: ctx.organizationId,
      actorProfileId: ctx.actorProfileId,
      action,
      entityType: "sales_order",
      entityId: orderId,
      description: description ?? null,
      success: true,
    });
  } catch (e) {
    console.error("[sales/orders] audit failed", e);
  }
}
