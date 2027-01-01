import { NextRequest, NextResponse } from "next/server";
import { requireAiOwner } from "@/lib/ai/owner-guard";
import { createSupabaseService } from "@/lib/supabase/server";
import { resolveActor, buildOrganizationContext } from "@/lib/identity/api-context";
import { applyCors, corsHeadersFor, desktopPreflightResponse } from "@/lib/desktop/cors";

export const runtime = "nodejs";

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
    const guard=await requireAiOwner(req,"src/app/api/ai/customers/delete/route.ts",true); if(guard.response) return guard.response; const actor=guard.actor;
const organizationContext = buildOrganizationContext(actor);
    const organizationId = organizationContext.actor.organizationId;
    const { customer_id } = body;

    const errors: string[] = [];
    if (!customer_id) errors.push("customer_id is required");
    if (errors.length > 0) {
      return NextResponse.json({ ok: false, error: errors.join("; ") }, { status: 400 });
    }

    const supabase = createSupabaseService();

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

    const deleteRes = await supabase
      .from("customers")
      .delete()
      .eq("id", customer_id)
      .eq("organization_id", organizationId);

    if (deleteRes.error) {
      return NextResponse.json(
        { ok: false, error: `Failed to delete customer: ${deleteRes.error.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, customerId: customer_id });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ ok: false, error: errorMessage }, { status: 500 });
  }
}
