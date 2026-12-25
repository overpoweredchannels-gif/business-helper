import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { resolveActor } from "@/lib/identity/api-context";
import { createSupabaseService } from "@/lib/supabase/server";
import { parseTransferInput } from "@/features/business-settings/payment-posting";
import { resolveBooksCurrency } from "@/lib/books/currency";

/** Slice 06B — internal transfers (Cash <-> account, account <-> account).
 * Owner-only: transfers move balances (default #5). Identity/org from
 * resolveActor, never the body. requestKey makes a retry replay instead
 * of duplicating. 503 { setupNeeded } until the 06B migration runs. */

const COLUMNS = "id,from_account_id,to_account_id,amount,currency,exchange_rate,transfer_date,notes,created_at";
const missing = (e: { code?: string } | null) => e?.code === "42P01" || e?.code === "PGRST205";
const setupNeeded = () => NextResponse.json({ error: "setupNeeded", setupNeeded: true }, { status: 503 });

async function ownerOrError(request: Request) {
  const { actor } = await resolveActor(request);
  if (!actor?.organizationId) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!actor.isOwner) return { error: NextResponse.json({ error: "Only the owner can record transfers." }, { status: 403 }) };
  return { actor };
}

async function handleGet(request: NextRequest) {
  const { actor, error } = await ownerOrError(request);
  if (error || !actor) return error;
  const supabase = createSupabaseService();
  const { data, error: dbError } = await supabase
    .from("payment_account_transfers")
    .select(COLUMNS)
    .eq("organization_id", actor.organizationId)
    .order("transfer_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(100);
  if (dbError) return missing(dbError) ? setupNeeded() : NextResponse.json({ error: "Could not load transfers." }, { status: 500 });
  return NextResponse.json({ transfers: data ?? [] });
}

async function handlePost(request: NextRequest) {
  const { actor, error } = await ownerOrError(request);
  if (error || !actor) return error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = parseTransferInput(body);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const requestKey = typeof body?.requestKey === "string" && body.requestKey ? body.requestKey : null;
  const supabase = createSupabaseService();

  // Same-currency rule: Cash is denominated in the books currency, so a
  // Cash-side transfer in any other currency would corrupt the cashbook
  // units. Reject it clearly instead of recording mixed units.
  if (!parsed.value.fromAccountId || !parsed.value.toAccountId) {
    const { data: orgRow } = await supabase.from("organizations")
      .select("books_currency, regional_preferences")
      .eq("id", actor.organizationId).maybeSingle();
    const books = resolveBooksCurrency(
      (orgRow as { books_currency?: unknown } | null)?.books_currency,
      (orgRow as { regional_preferences?: unknown } | null)?.regional_preferences,
    );
    if (parsed.value.currency !== books) {
      return NextResponse.json(
        { error: `Cash transfers must be in ${books} (the business currency). Both sides of a transfer must be the same currency.` },
        { status: 400 },
      );
    }
  }

  // Both sides must be this org's enabled, unarchived accounts in the
  // transfer currency (Cash side is null and always available).
  for (const id of [parsed.value.fromAccountId, parsed.value.toAccountId]) {
    if (!id) continue;
    const { data: account, error: readError } = await supabase
      .from("payment_accounts")
      .select("id,currency,is_enabled,archived_at")
      .eq("id", id)
      .eq("organization_id", actor.organizationId)
      .maybeSingle();
    if (readError) return missing(readError) ? setupNeeded() : NextResponse.json({ error: "Could not record transfer." }, { status: 500 });
    if (!account) return NextResponse.json({ error: "Payment account not found." }, { status: 404 });
    const row = account as { currency: string; is_enabled: boolean; archived_at: string | null };
    if (row.archived_at || !row.is_enabled) {
      return NextResponse.json({ error: "Payment account is archived or disabled." }, { status: 400 });
    }
    if (row.currency !== parsed.value.currency) {
      return NextResponse.json({ error: "Both sides of a transfer must be the same currency, and it must match both accounts." }, { status: 400 });
    }
  }

  const { data, error: insertError } = await supabase
    .from("payment_account_transfers")
    .insert({
      organization_id: actor.organizationId,
      from_account_id: parsed.value.fromAccountId,
      to_account_id: parsed.value.toAccountId,
      amount: parsed.value.amount,
      currency: parsed.value.currency,
      exchange_rate: parsed.value.exchangeRate,
      transfer_date: parsed.value.transferDate,
      notes: parsed.value.notes,
      request_key: requestKey,
      created_by: actor.profileId,
    })
    .select(COLUMNS)
    .single();
  if (insertError) {
    if (missing(insertError)) return setupNeeded();
    if (insertError.code === "23505" && requestKey) {
      const { data: existing } = await supabase
        .from("payment_account_transfers")
        .select(COLUMNS)
        .eq("organization_id", actor.organizationId)
        .eq("request_key", requestKey)
        .maybeSingle();
      if (existing) return NextResponse.json({ transfer: existing, replayed: true });
    }
    return NextResponse.json({ error: "Could not record transfer." }, { status: 500 });
  }
  return NextResponse.json({ transfer: data }, { status: 201 });
}

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET, POST");
}
export function GET(request: NextRequest) {
  return withDesktopCors(request, () => handleGet(request));
}
export function POST(request: NextRequest) {
  return withDesktopCors(request, () => handlePost(request));
}
