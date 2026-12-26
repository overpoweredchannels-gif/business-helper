/**
 * Route helper for the books-currency conversion pause: sale/purchase
 * entry routes call this before creating anything and return the
 * rejection verbatim (through their own CORS wrapper) when non-null.
 * Server-only — creates the service client; the pure guard logic
 * lives in conversion-pause.ts.
 */
import { createSupabaseService } from "@/lib/supabase/server";
import { BooksConversionError } from "./currency";
import {
  assertEntryNotPaused,
  CONVERSION_PAUSED_CODE,
  CONVERSION_PAUSED_MESSAGE,
  type ConversionPauseClient,
} from "./conversion-pause";

export interface ConversionPauseRejection {
  status: number;
  body: { error: string; code: string };
}

export async function conversionPauseRejection(
  organizationId: string,
): Promise<ConversionPauseRejection | null> {
  try {
    await assertEntryNotPaused(
      createSupabaseService() as unknown as ConversionPauseClient,
      organizationId,
    );
    return null;
  } catch (err) {
    if (err instanceof BooksConversionError && err.code === CONVERSION_PAUSED_CODE) {
      return {
        status: 409,
        body: { error: CONVERSION_PAUSED_MESSAGE, code: CONVERSION_PAUSED_CODE },
      };
    }
    // Fail closed: entry over an unknown conversion state is exactly
    // what the pause exists to prevent.
    return {
      status: 503,
      body: {
        error: "Could not verify the business currency state. Please try again.",
        code: "books.conversionStateUnknown",
      },
    };
  }
}
