import { parseConversionRate } from "./currency";
import type { createSupabaseService } from "../supabase/server";

export const shiftCurrencies = ["EUR", "PKR", "USD", "GBP"] as const;
export type ShiftRequest = {
  fromCurrency: string;
  toCurrency: string;
  effectiveDate: string;
  rate: string;
  revision?: string;
};

// The audit timestamp is the effective instant. No backdating or scheduled writes.
export function validShift(body: ShiftRequest | null, now = new Date()) {
  if (!body || body.effectiveDate !== now.toISOString().slice(0, 10) ||
      !shiftCurrencies.some(c => c === body.toCurrency) ||
      typeof body.fromCurrency !== "string" || body.fromCurrency === body.toCurrency) return false;
  try {
    return parseConversionRate(body.rate).micro <= BigInt("999999999999");
  } catch {
    return false;
  }
}

// Include the append-only event count so a preview cannot be replayed even
// after a round trip to the same base. Recheck under the writer pause.
export async function shiftRevision(db: ReturnType<typeof createSupabaseService>, org: string, body: ShiftRequest) {
  const { count, error } = await db.from("currency_conversion_events")
    .select("id", { count: "exact", head: true }).eq("organization_id", org);
  if (error || count === null) return null;
  return { count, token: JSON.stringify([org, count, body.fromCurrency, body.toCurrency, body.rate, body.effectiveDate]) };
}
