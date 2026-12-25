"use client";

/**
 * Books-currency conversion pause banner.
 *
 * While another tab/user converts the business currency, sales and
 * purchases are paused server-side (flag + database triggers — see
 * src/lib/books/conversion-pause.ts). This banner is the UI half of
 * that guard: it polls the flag for the signed-in organization and
 * tells the user entry is paused BEFORE they fill a sale and hit the
 * rejection. It renders nothing when no conversion is running, when
 * signed out, or on a pre-migration database (column absent).
 */
import { useEffect, useState } from "react";
import { PauseCircle } from "lucide-react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { isConversionPausedFlag } from "@/lib/books/conversion-pause";
import { supabase } from "@/lib/supabase/client";

const POLL_MS = 10_000;

export function ConversionPauseBanner({ organizationId }: { organizationId: string | null }) {
  const { t } = useRegional();
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!organizationId) return;
    let live = true;
    const check = async () => {
      try {
        const { data, error } = await supabase
          .from("organizations")
          .select("books_conversion_started_at")
          .eq("id", organizationId)
          .maybeSingle();
        if (!live) return;
        // Pre-migration database: column absent, no pause can be
        // running — stay hidden instead of erroring.
        if (error) {
          setPaused(false);
          return;
        }
        setPaused(isConversionPausedFlag(data?.books_conversion_started_at));
      } catch {
        if (live) setPaused(false);
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), POLL_MS);
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [organizationId]);

  if (!organizationId || !paused) return null;
  return (
    <div
      role="alert"
      data-testid="conversion-pause-banner"
      className="mb-4 flex items-start gap-3 rounded-2xl border border-warning bg-warning-light px-4 py-3 text-sm font-medium text-foreground"
    >
      <PauseCircle aria-hidden className="mt-0.5 size-5 shrink-0 text-warning" />
      <span>{t("settings.conversionPausedBanner")}</span>
    </div>
  );
}
