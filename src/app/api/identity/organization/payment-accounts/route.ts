import { NextRequest, NextResponse } from "next/server";
import { desktopPreflightResponse, withDesktopCors } from "@/lib/desktop/cors";
import { resolveActor } from "@/lib/identity/api-context";
import { createSupabaseService } from "@/lib/supabase/server";
import { AuditRepository } from "@/lib/audit/audit-repository";
import { resolveBooksCurrency } from "@/lib/books/currency";
import {
  parsePaymentAccountInput,
  toOwnerAccount,
  toSelectableAccount,
  maskIdentifier,
  type PaymentAccountInput,
} from "@/features/business-settings/payment-accounts";

/** Slice 06A — Payment Accounts management (Codex R01–R12).
 * R02: service role bypasses RLS, so this route is the authorization
 * boundary — identity/org/role come from resolveActor (profile row),
 * never from the request body; every query is org-scoped.
 * Owner: full contract + create/edit/archive. Employee: enabled,
 * unarchived pick-list only (R03), mutations 403, unauthenticated 401.
 * Saving an account creates NO ledger/drawer/income/expense entry (R04).
 * 503 { setupNeeded } until the migration has run in this environment. */

const OWNER_COLUMNS =
  "id,account_type,display_name,account_title,provider_name,account_number,iban,wallet_number,currency,opening_balance,opening_balance_as_of,is_enabled,archived_at,include_in_payment_messages,display_order,created_at,updated_at";
// Employee select is minimal: only what the masked pick-list needs.
const EMPLOYEE_COLUMNS = "id,account_type,display_name,currency,wallet_number,iban,account_number";
const missing = (e: { code?: string } | null) => e?.code === "42P01" || e?.code === "PGRST205";
const setupNeeded = () => NextResponse.json({ error: "setupNeeded", setupNeeded: true }, { status: 503 });
const today = () => new Date().toISOString().slice(0, 10);

async function actorOr401(request: Request) {
  const { actor } = await resolveActor(request);
  return actor?.organizationId ? actor : null;
}

async function booksCurrency(supabase: ReturnType<typeof createSupabaseService>, organizationId: string) {
  const { data } = await supabase
    .from("organizations")
    .select("books_currency, regional_preferences")
    .eq("id", organizationId)
    .maybeSingle();
  if (!data) return null;
  const row = data as { books_currency?: unknown; regional_preferences?: unknown } | null;
  return resolveBooksCurrency(row?.books_currency, row?.regional_preferences);
}

function toRow(v: PaymentAccountInput) {
  return {
    account_type: v.accountType,
    display_name: v.displayName,
    account_title: v.accountTitle,
    provider_name: v.providerName,
    account_number: v.accountNumber,
    iban: v.iban,
    wallet_number: v.walletNumber,
    currency: v.currency,
    opening_balance: v.openingBalance,
    opening_balance_as_of: v.openingBalanceAsOf,
    is_enabled: v.isEnabled,
    include_in_payment_messages: v.includeInPaymentMessages,
  };
}

async function audit(
  supabase: ReturnType<typeof createSupabaseService>,
  actor: { organizationId: string; profileId: string; email?: string | null },
  action: string,
  row: Record<string, unknown>,
  oldValues: Record<string, unknown> | null,
) {
  try {
    await new AuditRepository(supabase).create({
      organization_id: actor.organizationId,
      actor_profile_id: actor.profileId,
      actor_email: actor.email ?? null,
      action,
      entity_type: "payment_account",
      entity_id: String(row.id),
      entity_label: typeof row.display_name === "string" ? row.display_name : null,
      description: `Payment account ${action}`,
      old_values: oldValues,
      new_values: {
        account_type: row.account_type,
        display_name: row.display_name,
        currency: row.currency,
        opening_balance: row.opening_balance,
        opening_balance_as_of: row.opening_balance_as_of,
        is_enabled: row.is_enabled,
        archived_at: row.archived_at ?? null,
        identifier: maskIdentifier(row.wallet_number ?? row.iban ?? row.account_number),
      },
    });
  } catch (e) {
    console.error("Payment account saved but audit entry failed", e);
  }
}

async function handleGet(request: NextRequest) {
  const actor = await actorOr401(request);
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const supabase = createSupabaseService();
  let query = supabase
    .from("payment_accounts")
    .select(actor.isOwner ? OWNER_COLUMNS : EMPLOYEE_COLUMNS)
    .eq("organization_id", actor.organizationId)
    .order("display_order")
    .order("created_at");
  if (!actor.isOwner) query = query.eq("is_enabled", true).is("archived_at", null);
  const { data, error } = await query;
  if (error) return missing(error) ? setupNeeded() : NextResponse.json({ error: "Could not load accounts." }, { status: 500 });
  const rows = (data ?? []) as unknown as Record<string, unknown>[];
  return NextResponse.json({
    accounts: actor.isOwner ? rows.map(toOwnerAccount) : rows.map(toSelectableAccount),
    canManage: actor.isOwner,
  });
}

async function handlePost(request: NextRequest) {
  const actor = await actorOr401(request);
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!actor.isOwner) return NextResponse.json({ error: "Only the owner can manage payment accounts." }, { status: 403 });
  const supabase = createSupabaseService();
  const fallback = await booksCurrency(supabase, actor.organizationId);
  if (!fallback) return NextResponse.json({ error: "Reload workspace currency." }, { status: 503 });
  const parsed = parsePaymentAccountInput(await request.json().catch(() => null), fallback, today());
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { data, error } = await supabase
    .from("payment_accounts")
    .insert({
      ...toRow(parsed.value),
      organization_id: actor.organizationId,
      created_by: actor.profileId,
      updated_by: actor.profileId,
    })
    .select(OWNER_COLUMNS)
    .single();
  if (error) return missing(error) ? setupNeeded() : NextResponse.json({ error: "Could not save account." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Account was not saved." }, { status: 500 });
  const row = data as unknown as Record<string, unknown>;
  await audit(supabase, actor, "created", row, null);
  return NextResponse.json({ account: toOwnerAccount(row) }, { status: 201 });
}

async function handlePatch(request: NextRequest) {
  const actor = await actorOr401(request);
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!actor.isOwner) return NextResponse.json({ error: "Only the owner can manage payment accounts." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const id = typeof body?.id === "string" ? body.id : "";
  const expectedUpdatedAt = typeof body?.expectedUpdatedAt === "string" ? body.expectedUpdatedAt : "";
  if (!id || !expectedUpdatedAt) {
    return NextResponse.json({ error: "Account id and version are required." }, { status: 400 });
  }
  const supabase = createSupabaseService();
  // Org-scoped read first: cross-org ids are indistinguishable from absent.
  const { data: existing, error: readError } = await supabase
    .from("payment_accounts")
    .select(OWNER_COLUMNS)
    .eq("id", id)
    .eq("organization_id", actor.organizationId)
    .maybeSingle();
  if (readError) return missing(readError) ? setupNeeded() : NextResponse.json({ error: "Could not save account." }, { status: 500 });
  if (!existing) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  const current = existing as unknown as Record<string, unknown>;
  if (current.updated_at !== expectedUpdatedAt) {
    return NextResponse.json({ error: "conflict", account: toOwnerAccount(current) }, { status: 409 });
  }

  const action = typeof body?.action === "string" ? body.action : null;
  let update: Record<string, unknown>;
  let auditAction = "updated";
  if (action === "archive" || action === "restore") {
    // R08: archive instead of delete; history/references preserved.
    update = { archived_at: action === "archive" ? new Date().toISOString() : null };
    auditAction = action === "archive" ? "archived" : "restored";
  } else if (action !== null) {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } else {
    const fallback = await booksCurrency(supabase, actor.organizationId);
    if (!fallback) return NextResponse.json({ error: "Reload workspace currency." }, { status: 503 });
    const parsed = parsePaymentAccountInput(body, fallback, today());
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    // Only a workspace shift can change an existing denomination.
    if (parsed.value.accountType !== current.account_type) {
      return NextResponse.json({ error: "Account type cannot be changed. Add a new account instead." }, { status: 400 });
    }
    if (parsed.value.currency !== current.currency) {
      return NextResponse.json({ error: "Reload the account after the workspace currency shift." }, { status: 400 });
    }
    update = toRow(parsed.value);
  }

  const { data, error } = await supabase
    .from("payment_accounts")
    .update({ ...update, updated_by: actor.profileId, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("organization_id", actor.organizationId)
    .eq("updated_at", expectedUpdatedAt)
    .select(OWNER_COLUMNS)
    .maybeSingle();
  if (error) return missing(error) ? setupNeeded() : NextResponse.json({ error: "Could not save account." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "conflict" }, { status: 409 });
  const row = data as unknown as Record<string, unknown>;
  await audit(supabase, actor, auditAction, row, {
    display_name: current.display_name,
    currency: current.currency,
    opening_balance: current.opening_balance,
    is_enabled: current.is_enabled,
    archived_at: current.archived_at ?? null,
  });
  return NextResponse.json({ account: toOwnerAccount(row) });
}

export function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, "GET, POST, PATCH");
}
export function GET(request: NextRequest) {
  return withDesktopCors(request, () => handleGet(request));
}
export function POST(request: NextRequest) {
  return withDesktopCors(request, () => handlePost(request));
}
export function PATCH(request: NextRequest) {
  return withDesktopCors(request, () => handlePatch(request));
}
