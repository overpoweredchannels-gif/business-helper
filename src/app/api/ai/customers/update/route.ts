import { NextRequest, NextResponse } from "next/server";
import { requireAiOwner } from "@/lib/ai/owner-guard";
import { createSupabaseService } from "@/lib/supabase/server";
import { resolveActor, buildOrganizationContext } from "@/lib/identity/api-context";
import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";

export const runtime = "nodejs";

const TEXT_FIELDS = [
  "customer_name",
  "shop_name",
  "phone",
  "whatsapp",
  "city",
  "area",
  "customer_type",
  "preferred_payment_method",
] as const;

const NUMERIC_FIELDS = ["credit_limit", "credit_days"] as const;

// HYBRID Slice 6: the desktop calls this CLOUD route on the Vercel
// endpoint (cloudFetch), so preflight + CORS for the loopback desktop
// origin — same pattern as provision / staff/me / purchases.
export async function OPTIONS(req: NextRequest) {
  return desktopPreflightResponse(req, "POST");
}

export async function POST(req: NextRequest) {
  return applyCors(await runPost(req), corsHeadersFor(req));
}

async function runPost(req: NextRequest) {
  try {
    const body = await req.json();
    const guard=await requireAiOwner(req,"src/app/api/ai/customers/update/route.ts",true); if(guard.response) return guard.response; const actor=guard.actor;
const organizationContext = buildOrganizationContext(actor);
    const organizationId = organizationContext.actor.organizationId;
    const { customer_id } = body;

    const errors: string[] = [];
    if (!customer_id) errors.push("customer_id is required");
    if (errors.length > 0) {
      return NextResponse.json({ ok: false, error: errors.join("; ") }, { status: 400 });
    }

    const supabase = createSupabaseService();
    const now = new Date().toISOString();

    const existing = await supabase
      .from("customers")
      .select("id")
      .eq("id", customer_id)
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (existing.error) {
      return NextResponse.json({ ok: false, error: existing.error.message }, { status: 500 });
    }
    if (!existing.data) {
      return NextResponse.json({ ok: false, error: "Customer not found" }, { status: 404 });
    }

    const update: Record<string, unknown> = { updated_at: now };

    for (const field of TEXT_FIELDS) {
      if (body[field] !== undefined) {
        update[field] = body[field] === null ? null : String(body[field]).trim();
      }
    }

    for (const field of NUMERIC_FIELDS) {
      if (body[field] !== undefined) {
        const value = body[field];
        update[field] = value === null || value === "" ? null : Number(value);
      }
    }

    if (body.credit_limit !== undefined && body.credit_limit !== null && body.credit_limit !== "") {
      const limit = Number(body.credit_limit);
      if (!Number.isFinite(limit)) {
        return NextResponse.json({ ok: false, error: "credit_limit must be a valid number" }, { status: 400 });
      }
      update.credit_policy = "unrestricted";
    }

    if (body.credit_policy !== undefined) {
      update.credit_policy = body.credit_policy ? String(body.credit_policy).trim() : null;
    }

    if (body.allow_over_limit !== undefined) update.allow_over_limit = Boolean(body.allow_over_limit);
    if (body.allow_overdue_sales !== undefined) update.allow_overdue_sales = Boolean(body.allow_overdue_sales);

    const updateRes = await supabase.from("customers").update(update).eq("id", customer_id).eq("organization_id", organizationId);

    if (updateRes.error) {
      return NextResponse.json(
        { ok: false, error: `Failed to update customer: ${updateRes.error.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, customerId: customer_id });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ ok: false, error: errorMessage }, { status: 500 });
  }
}
