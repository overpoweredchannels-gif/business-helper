"use client";
import { useEffect, useState } from "react";
import { Loader2, Smartphone } from "lucide-react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { normalizeMobileNumber } from "@/lib/auth/phone";

type RequestFn = (url: string, init?: RequestInit) => Promise<Response>;

/** Owner mobile number for mobile + password sign-in (no OTP).
 * Saves to the owner's own profile phone (PATCH /api/identity/profile/
 * current), which normalizes to E.164 and refuses a number already
 * registered to another account. Empty + save removes mobile sign-in. */
export function OwnerMobileCard({ request }: { request: RequestFn }) {
  const { t } = useRegional();
  const [value, setValue] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    request("/api/identity/profile/current")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!live) return;
        if (!res.ok) { setErr(t("settings.ownerMobileLoadFailed")); return; }
        const phone = typeof data?.profile?.phone === "string" ? data.profile.phone : "";
        setValue(phone);
        setSaved(phone ? normalizeMobileNumber(phone) : null);
      })
      .catch(() => { if (live) setErr(t("settings.ownerMobileLoadFailed")); })
      .finally(() => { if (live) setLoaded(true); });
    return () => { live = false; };
    // Load once on mount; t identity changes must not refetch/overwrite typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  const normalized = value.trim() ? normalizeMobileNumber(value) : null;
  const invalid = Boolean(value.trim()) && !normalized;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null); setErr(null);
    if (invalid) { setErr(t("settings.ownerMobileInvalid")); return; }
    setBusy(true);
    try {
      const res = await request("/api/identity/profile/current", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: normalized }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const serverError = typeof data?.error === "string" ? data.error : "";
        setErr(/already registered/i.test(serverError)
          ? t("settings.ownerMobileDuplicate")
          : /valid mobile/i.test(serverError)
            ? t("settings.ownerMobileInvalid")
            : serverError || t("settings.ownerMobileLoadFailed"));
        return;
      }
      const phone = typeof data?.profile?.phone === "string" ? data.profile.phone : "";
      setValue(phone);
      setSaved(phone ? normalizeMobileNumber(phone) : null);
      setMsg(phone
        ? t("settings.ownerMobileSaved").replace("{number}", normalizeMobileNumber(phone) ?? phone)
        : t("settings.ownerMobileRemoveHint"));
    } catch {
      setErr(t("settings.ownerMobileLoadFailed"));
    } finally {
      setBusy(false);
    }
  }

  const input = "min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-foreground tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
  return (
    <form onSubmit={submit} className="bs-section-card space-y-4" data-owner-mobile>
      <h4 className="bs-card-title"><Smartphone aria-hidden="true" />{t("settings.ownerMobile")}</h4>
      <p className="text-sm text-muted-foreground">{t("settings.ownerMobileHint")}</p>
      <label className="flex min-w-0 flex-col gap-2 text-sm sm:max-w-sm">
        <span className="font-medium">{t("settings.ownerMobileLabel")}</span>
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="0300 1234567"
          value={value}
          disabled={!loaded || busy}
          aria-invalid={invalid || undefined}
          onChange={(e) => { setValue(e.target.value); setMsg(null); setErr(null); }}
          className={input}
        />
      </label>
      {normalized && normalized !== saved && (
        <p className="text-xs text-muted-foreground tabular-nums">{normalized}</p>
      )}
      {invalid && <p role="alert" className="text-sm font-medium text-destructive">{t("settings.ownerMobileInvalid")}</p>}
      {err && !invalid && <p role="alert" className="text-sm font-medium text-destructive">{err}</p>}
      {msg && <p role="status" className="text-sm font-medium text-success">{msg}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={!loaded || busy || invalid} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
          {busy && <Loader2 className="size-4 animate-spin" />}{t("settings.ownerMobileSave")}
        </button>
        <span className="text-xs text-muted-foreground">{t("settings.ownerMobileRemoveHint")}</span>
      </div>
    </form>
  );
}
