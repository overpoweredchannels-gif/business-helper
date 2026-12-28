import { requireWizardAction } from "@/lib/identity/action-cutover";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/identity/authorization";
import { SupplierService } from "@/lib/purchases/services/supplier-service";
import { createSupabaseUserClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const getAccessToken = (request: Request): string => {
  const authorization = request.headers.get("authorization") || request.headers.get("Authorization");
  return (authorization ?? "").replace(/^Bearer\s+/i, "").trim();
};

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireWizardAction(request, "suppliers.delete", async () => await requirePermission(request, "suppliers_manage"));
  if (!auth.allowed || !auth.actor) {
    return NextResponse.json({ error: auth.reason ?? "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const service = SupplierService.withSupabase(createSupabaseUserClient(getAccessToken(request)));

  try {
    await service.restoreSupplier(auth.actor, id);
    const supplier = await service.getSupplier(auth.actor, id);
    return NextResponse.json({ supplier });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
