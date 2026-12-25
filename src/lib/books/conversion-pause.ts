/**
 * Books-currency conversion pause guard.
 *
 * While the books currency is being converted, new sales and purchases
 * must pause: a sale entered mid-conversion is denominated in the OLD
 * currency, but if it lands after the converter has passed its table
 * it is never converted — it would sit in the books labelled with the
 * new currency at the old amount. The conversion itself is one atomic
 * Postgres function, but plain inserts do not take the organization
 * row lock, so atomicity alone does not close that window.
 *
 * The flag is organizations.books_conversion_started_at (migration
 * 20261225_books_conversion_pause.sql):
 *   - NULL  = no conversion running, sales/purchases flow normally.
 *   - set   = a conversion claimed the pause at that instant; entry is
 *             blocked until the claim is released.
 *
 * The convert route claims the flag in its OWN committed update BEFORE
 * calling the conversion RPC (a flag set inside the conversion
 * transaction would be invisible to everyone else until commit —
 * exactly when it is too late), and releases it afterwards whether
 * the conversion succeeded or failed. The claim is a compare-and-set
 * (only from NULL), so two owners/tabs can never convert at once.
 *
 * Enforcement layers, strongest first:
 *   1. Database triggers on the sale/purchase entry tables raise
 *      books.conversionInProgress — covers every write path, including
 *      direct client inserts and the atomic RPCs.
 *   2. API routes check the flag first and answer a clean 409.
 *   3. The UI shows a pause banner (ConversionPauseBanner) and the
 *      currency-switch confirm step warns before starting.
 *
 * Recovery is developer-assisted (V1, UMAIR 24 Dec 2026): if the
 * server dies mid-conversion the flag stays set and entry stays
 * paused — deliberately. A stuck flag is visible and safe; silently
 * expiring it could reopen entry over half-converted books. The
 * migration file carries the one-line SQL to clear it after checking
 * the conversion audit events.
 */
import { BooksConversionError } from "./currency";

export const CONVERSION_PAUSED_CODE = "books.conversionInProgress";

export const CONVERSION_PAUSED_MESSAGE =
  "Sales and purchases are paused while the business currency is being converted. Please wait a moment and try again.";

/** A stored flag value means "paused" when it is a real timestamp
 * (or, defensively, boolean true from any future boolean column). */
export function isConversionPausedFlag(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value === "string" && value.trim()) {
    return Number.isFinite(new Date(value).getTime());
  }
  return false;
}

/** PostgREST/Postgres "column does not exist" — the pause migration
 * has not run on this database yet. */
export function isMissingPauseColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  return /books_conversion_started_at/.test(error.message ?? "") &&
    /(does not exist|not find|schema cache)/i.test(error.message ?? "");
}

interface PauseQueryResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
}

/** The slice of the Supabase client this module uses — structural, so
 * tests can fake it and routes can pass the service client. */
export interface ConversionPauseClient {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): {
        maybeSingle(): Promise<PauseQueryResult>;
      };
    };
    update(values: Record<string, unknown>): {
      eq(column: string, value: string): {
        is(column: string, value: null): {
          select(columns: string): Promise<PauseQueryResult>;
        };
        eq(column: string, value: string): Promise<PauseQueryResult>;
      };
    };
  };
}

/**
 * Read the pause state for an organization.
 *   - { paused: true, startedAt }  a conversion holds the pause.
 *   - { paused: false }            entry may proceed. This includes
 *     the pre-migration database (column absent): entry must not
 *     break before the migration runs; the convert route refuses to
 *     START a conversion there instead (see claimConversionPause).
 * A genuine read failure throws books.conversionStateUnknown so API
 * guards fail closed rather than waving entry through blind — the
 * database trigger remains the backstop either way.
 */
export async function readConversionPause(
  client: ConversionPauseClient,
  organizationId: string,
): Promise<{ paused: boolean; startedAt: string | null }> {
  const { data, error } = await client
    .from("organizations")
    .select("books_conversion_started_at")
    .eq("id", organizationId)
    .maybeSingle();
  if (error) {
    if (isMissingPauseColumnError(error)) return { paused: false, startedAt: null };
    console.error("[books] failed to read conversion pause flag:", error);
    throw new BooksConversionError("books.conversionStateUnknown");
  }
  const startedAt = (data as { books_conversion_started_at?: unknown } | null)
    ?.books_conversion_started_at;
  return {
    paused: isConversionPausedFlag(startedAt),
    startedAt: typeof startedAt === "string" ? startedAt : null,
  };
}

/** API guard: throws BooksConversionError(books.conversionInProgress)
 * when entry is paused. Routes map that code to 409. */
export async function assertEntryNotPaused(
  client: ConversionPauseClient,
  organizationId: string,
): Promise<void> {
  const { paused } = await readConversionPause(client, organizationId);
  if (paused) throw new BooksConversionError(CONVERSION_PAUSED_CODE);
}

/**
 * Claim the pause before converting. Compare-and-set from NULL: if a
 * conversion already holds it, this throws
 * books.conversionInProgress and nothing is converted twice. If the
 * column does not exist yet the conversion must NOT start unguarded,
 * so that is books.migrationMissing — the owner is told the database
 * needs the currency update, and no record changes.
 * Returns the claim timestamp; release with exactly that value so a
 * late release can never clear a newer conversion's claim.
 */
export async function claimConversionPause(
  client: ConversionPauseClient,
  organizationId: string,
  now: Date = new Date(),
): Promise<string> {
  const startedAt = now.toISOString();
  const { data, error } = await client
    .from("organizations")
    .update({ books_conversion_started_at: startedAt })
    .eq("id", organizationId)
    .is("books_conversion_started_at", null)
    .select("id");
  if (error) {
    if (isMissingPauseColumnError(error)) {
      throw new BooksConversionError("books.migrationMissing");
    }
    console.error("[books] failed to claim conversion pause:", error);
    throw new BooksConversionError("books.conversionFailed");
  }
  const rows = Array.isArray(data) ? data : [];
  if (rows.length === 0) {
    // Either another conversion holds the pause, or the org row is
    // gone. Distinguish so the owner gets the true reason.
    const { paused } = await readConversionPause(client, organizationId).catch(() => ({
      paused: true,
      startedAt: null,
    }));
    throw new BooksConversionError(
      paused ? CONVERSION_PAUSED_CODE : "books.organizationNotFound",
    );
  }
  return startedAt;
}

/**
 * Release a claim. Only clears the row when it still carries THIS
 * claim's timestamp. A release failure never masks the conversion
 * outcome: it is logged loudly and the flag stays for developer
 * recovery, which is the safe side to fail on.
 */
export async function releaseConversionPause(
  client: ConversionPauseClient,
  organizationId: string,
  startedAt: string,
): Promise<void> {
  try {
    const { error } = await client
      .from("organizations")
      .update({ books_conversion_started_at: null })
      .eq("id", organizationId)
      .eq("books_conversion_started_at", startedAt);
    if (error) {
      console.error(
        "[books] FAILED to release conversion pause — sales/purchases stay paused until cleared:",
        error,
      );
    }
  } catch (err) {
    console.error(
      "[books] FAILED to release conversion pause — sales/purchases stay paused until cleared:",
      err,
    );
  }
}
