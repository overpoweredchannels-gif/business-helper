/**
 * Books-currency switch.
 *
 * POST /api/books/convert (confirmed ShiftRequest) -> owner-only. Converts
 * every stored amount in the owner's organization from its current
 * books currency to `toCurrency` at the entered switch rate
 * ("1 <current> = rate <new>") and flips organizations.books_currency.
 *
 * The conversion itself is ONE atomic Postgres function
 * (shift_workspace_books — see the SQL package
 * 20270102_books_accounts.sql): all updates, the
 * control-total reconciliation, the currency flip and the audit event
 * commit or roll back together. This route owns authentication,
 * validation and error mapping only.
 *
 * Until the migration runs, the endpoint answers 503
 * (books.migrationMissing) and the app behaves exactly as before.
 */
import { validShift, shiftRevision, type ShiftRequest } from "@/lib/books/shift";
import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/identity/authorization';
import { createSupabaseService } from '@/lib/supabase/server';
import {
  isUndefinedColumnError,
  selectWithColumnFallback,
} from '@/lib/supabase/select-with-column-fallback';
import { resolveBooksCurrency } from '@/lib/books/currency';
import {
  BooksConversionError,
  runBooksConversion,
  type BooksConversionDeps,
  type BooksConversionEvent,
  type ControlTotals,
} from '@/lib/books/service';
import {
  claimConversionPause,
  releaseConversionPause,
  type ConversionPauseClient,
} from '@/lib/books/conversion-pause';
import { applyCors, corsHeadersFor, desktopPreflightResponse } from '@/lib/desktop/cors';

export const runtime = 'nodejs';

// HYBRID Slice 6: the desktop calls this CLOUD route on the Vercel
// endpoint (cloudFetch), so preflight + CORS for the loopback desktop
// origin — same pattern as provision / staff/me / purchases.
export async function OPTIONS(request: NextRequest) {
  return desktopPreflightResponse(request, 'POST');
}

const STATUS_BY_CODE: Record<string, number> = {
  'books.stalePreview': 409,
  'books.currencyInvalid': 400,
  'books.invalidRate': 400,
  'books.sameCurrency': 409,
  // Another conversion already holds the sales/purchases pause.
  'books.conversionInProgress': 409,
  'books.unmappedColumn': 409,
  'books.forbidden': 403,
  'books.organizationNotFound': 404,
  'books.migrationMissing': 503,
  'books.reconciliationFailed': 422,
  // The SQL reconciliation is authoritative and pre-commit; this code
  // means the app-side re-verification disagreed AFTER a commit. The
  // event id is returned so the run stays auditable.
  'books.reconciliationMismatch': 500,
};

function errorResponse(code: string, extra?: Record<string, unknown>) {
  // The SQL guard names the offending column in the code
  // ('books.unmappedColumn:customers.latitude'); the HTTP status comes
  // from the BASE code, while the full code stays in the body so the
  // caller can see which column tripped. Before this, a suffixed code
  // missed the map and fell through to 500 — and the popup's exact
  // match missed it too, which is why the 2026-10-30 QA runs showed a
  // generic line for a fully diagnosed failure.
  const baseCode = code.split(':')[0];
  return NextResponse.json(
    { ok: false, error: code, code, ...extra },
    { status: STATUS_BY_CODE[baseCode] ?? 500 },
  );
}

/** Map a PostgREST / Postgres error from the conversion call to a
 * books.* code. The function raises named books.* exceptions; missing
 * schema surfaces as 42703 (column), 42883 / PGRST202 (function). */
function mapDatabaseError(error: { code?: string; message?: string }): BooksConversionError {
  const message = error?.message ?? '';
  const named = /books\.[a-zA-Z]+(?::[a-z_]+\.[a-z_]+)?/.exec(message);
  if (named) return new BooksConversionError(named[0]);
  if (
    error?.code === '42703' ||
    error?.code === '42883' ||
    error?.code === 'PGRST202' ||
    error?.code === 'PGRST205' ||
    error?.code === '42P01'
  ) {
    return new BooksConversionError('books.migrationMissing');
  }
  if (error?.code === '42501') return new BooksConversionError('books.forbidden');
  console.error('[books] conversion failed:', error);
  return new BooksConversionError('books.conversionFailed');
}

function normalizeTotals(raw: unknown): ControlTotals {
  const totals: ControlTotals = {};
  if (raw && typeof raw === 'object') {
    for (const [name, entry] of Object.entries(raw as Record<string, unknown>)) {
      const e = (entry ?? {}) as { total?: unknown; units?: unknown };
      totals[name] = {
        total: String(e.total ?? '0'),
        units: Number(e.units ?? 0) || 0,
      };
    }
  }
  return totals;
}

export async function POST(request: NextRequest) {
  return applyCors(await runPost(request), corsHeadersFor(request));
}

async function runPost(request: NextRequest) {
  // These two calls sit outside the conversion try/catch below, so a
  // throw here used to surface as a codeless platform 500 — which the
  // header could only render as its generic line. The 2026-10-30 QA
  // runs proved that hiding a failure is worse than the failure, so
  // every throw here now returns a coded books.* answer instead.
  let permission: Awaited<ReturnType<typeof requirePermission>>;
  try {
    permission = await requirePermission(request, 'administration');
  } catch (err) {
    console.error('[books] permission check failed:', err);
    return errorResponse('books.conversionFailed');
  }
  if (!permission.allowed || !permission.actor?.organizationId) {
    return NextResponse.json(
      { ok: false, error: permission.reason ?? 'Forbidden', code: 'books.forbidden' },
      { status: 403 },
    );
  }
  if (!permission.actor.isOwner) {
    return NextResponse.json(
      { ok: false, error: 'Owner access required', code: 'books.forbidden' },
      { status: 403 },
    );
  }

  const orgId = permission.actor.organizationId;
  const profileId = permission.actor.profileId;

  let body: ShiftRequest;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 });
  }
  if (!validShift(body) || !body.revision) return errorResponse('books.stalePreview');
  const rateText = body.rate;

  let supabase: ReturnType<typeof createSupabaseService>;
  try {
    supabase = createSupabaseService();
  } catch (err) {
    console.error('[books] service client failed:', err);
    return errorResponse('books.conversionFailed');
  }

  const deps: BooksConversionDeps = {
    async loadState(organizationId) {
      // Tolerant read: regional_preferences predates books_currency but
      // is itself missing on older databases, so drop whichever column
      // is absent. "Missing" (→ books.migrationMissing) means the
      // books_currency column itself is not there — the floor attempt
      // failed on it — not that some other column was.
      const { data, error } = await selectWithColumnFallback<any>({
        columns: ['books_currency', 'regional_preferences'],
        floor: ['books_currency'],
        run: (columns) =>
          supabase
            .from('organizations')
            .select(columns.join(', '))
            .eq('id', organizationId)
            .maybeSingle(),
      });
      if (error) {
        if (isUndefinedColumnError(error)) {
          return { kind: 'missing' };
        }
        console.error('[books] failed to read organization:', error);
        throw new BooksConversionError('books.conversionFailed');
      }
      if (!data) throw new BooksConversionError('books.organizationNotFound');
      return {
        kind: 'ready',
        currency: resolveBooksCurrency(data.books_currency, data.regional_preferences),
      };
    },
    // Sales/purchases pause: claim before the RPC, release after —
    // each its own committed update, visible to entry guards and the
    // database triggers for the whole conversion window.
    claimPause: (organizationId) =>
      claimConversionPause(supabase as unknown as ConversionPauseClient, organizationId),
    releasePause: (organizationId, claim) =>
      releaseConversionPause(supabase as unknown as ConversionPauseClient, organizationId, claim),
    async execute(input) {
      const current = await deps.loadState(input.organizationId);
      const revision = await shiftRevision(supabase, orgId, body);
      if (current.kind !== 'ready' || current.currency !== body.fromCurrency ||
          input.fromCurrency !== body.fromCurrency || !validShift(body) ||
          !revision || revision.token !== body.revision) {
        throw new BooksConversionError('books.stalePreview');
      }
      const { data, error } = await supabase.rpc('shift_workspace_books', {
        p_organization_id: input.organizationId,
        p_actor_profile_id: input.actorProfileId,
        p_new_currency: input.toCurrency,
        p_rate: input.rateText,
        p_from: input.fromCurrency,
        p_revision: revision.count,
      });
      if (error) throw mapDatabaseError(error);
      const raw = (data ?? {}) as Record<string, unknown>;
      const event: BooksConversionEvent = {
        id: String(raw.id ?? ''),
        organizationId: String(raw.organizationId ?? input.organizationId),
        actorProfileId: String(raw.actorProfileId ?? input.actorProfileId),
        fromCurrency: input.fromCurrency,
        toCurrency: input.toCurrency,
        rate: String(raw.rate ?? input.rateText),
        controlTotalsBefore: normalizeTotals(raw.controlTotalsBefore),
        controlTotalsAfter: normalizeTotals(raw.controlTotalsAfter),
      };
      return event;
    },
  };

  try {
    const event = await runBooksConversion(deps, {
      organizationId: orgId,
      actorProfileId: profileId,
      toCurrency: typeof body.toCurrency === 'string' ? body.toCurrency.toUpperCase() : body.toCurrency,
      rate: rateText,
    });
    return NextResponse.json({ ok: true, event });
  } catch (err) {
    if (err instanceof BooksConversionError) {
      const withEvent = err as BooksConversionError & { event?: BooksConversionEvent };
      return errorResponse(err.code, withEvent.event ? { event: withEvent.event } : undefined);
    }
    console.error('[books] conversion failed:', err);
    return errorResponse('books.conversionFailed');
  }
}
