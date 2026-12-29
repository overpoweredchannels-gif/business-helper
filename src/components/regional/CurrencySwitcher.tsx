"use client";

import { useRef, useState } from "react";
import { clearIdentityCache } from "@/lib/offline/identity-cache";
import { Coins } from "lucide-react";
import { useRegional } from "./RegionalProvider";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { supabase } from "@/lib/supabase/client";
import { shiftCurrencies } from "@/lib/books/shift";
import { getActiveBooksCurrency } from "@/lib/tradeos/formatters";
import type { Currency } from "@/lib/regional/settings";

type Totals = Record<string, { total: string; units: number }>;
type Preview = {
  revision: string;
  controlTotalsBefore: Totals;
  projectedControlTotalsAfter: Totals;
};
const today = () => new Date().toISOString().slice(0, 10);
const field =
  "block w-full rounded-lg border border-input bg-background px-3 py-2";
const button =
  "min-h-11 rounded-lg border border-input px-3 py-2 hover:bg-muted disabled:opacity-50";

export function CurrencySwitcher({
  canSwitch,
  className,
  align,
}: {
  canSwitch?: boolean;
  className?: string;
  align?: "left" | "right";
}) {
  const { currency, setCurrency, ui } = useRegional();
  const dialog = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);
  const [from, setFrom] = useState<Currency>(currency);
  const [target, setTarget] = useState<Currency>("EUR");
  const [rate, setRate] = useState("");
  const [date, setDate] = useState(today);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!canSwitch) return null;

  function open() {
    const base = getActiveBooksCurrency();
    setFrom(base);
    setTarget(base === "EUR" ? "PKR" : "EUR");
    setRate("");
    setDate(today());
    setError("");
    setPreview(null);
    dialog.current?.showModal();
  }

  async function submit() {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    let reload = false;
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        setError(ui("header.currencySwitchForbidden"));
        return;
      }
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fromCurrency: from,
          toCurrency: target,
          rate,
          effectiveDate: date,
          revision: preview?.revision,
        }),
      };
      const response = preview
        ? await cloudFetch("/api/books/convert", options)
        : await cloudFetch("/api/books/convert/preview", options);
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setError(
          result.code === "books.migrationMissing"
            ? ui("header.currencySwitchMigration")
            : result.code === "books.stalePreview"
            ? "Books or date changed. Reload and review again."
            : `${ui("header.currencySwitchFailed")} (${result.code ?? response.status})`,
        );
        setPreview(null);
        if (result.event) reload = true;
        return;
      }
      if (!preview) {
        setPreview(result);
        return;
      }
      reload = true;
      setCurrency(target);
      try {
        localStorage.setItem("tradeos:books-shift", result.event.id);
      } catch {
        /* storage unavailable */
      }
    } catch {
      setError(
        preview
          ? "Confirmation status unknown. Reload to check the books before retrying."
          : ui("header.currencySwitchNotSent"),
      );
      setPreview(null);
    } finally {
      if (reload) {
        clearIdentityCache();
        window.location.reload();
      } else {
        locked.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <div className={className}>
      <button
        type="button"
        onClick={open}
        disabled={busy}
        aria-label={ui("header.currencySwitch")}
        data-currency-switch={currency}
        className={button + " flex items-center gap-2 text-sm font-medium"}
      >
        <Coins className="size-4" />
        {align === "left" ? "Shift currency · " : ""}
        {currency}
      </button>
      <dialog
        ref={dialog}
        aria-label="Shift workspace currency"
        onCancel={(e) => {
          if (locked.current) e.preventDefault();
        }}
        className="m-auto max-h-[90dvh] w-[min(32rem,94vw)] overflow-auto rounded-xl bg-card p-5 text-foreground shadow-xl backdrop:bg-background/80"
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!preview) void submit();
          }}
        >
          <h3 className="text-lg font-bold">Shift workspace currency</h3>
          {preview ? (
            <>
              <p>
                1 {from} = {rate} {target} · Effective immediately on {date} UTC
              </p>
              <p>
                All amounts recorded in this app, including bank, cash and wallet
                balances, convert once at this rate. Everyone will use {target}.
                Your actual bank account outside the app is unchanged.
              </p>
              <div className="overflow-auto">
                <table className="w-full text-right text-sm tabular-nums">
                  <thead>
                    <tr>
                      <th className="text-left">Category</th>
                      <th>Units</th>
                      <th>{from}</th>
                      <th>Est. {target}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(preview.controlTotalsBefore).map(
                      ([key, item]) => (
                        <tr key={key} className="border-t border-border">
                          <td className="py-2 text-left">
                            {key.replaceAll("_", " ")}
                          </td>
                          <td>{item.units}</td>
                          <td>{item.total}</td>
                          <td>
                            {preview.projectedControlTotalsAfter[key].total}
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
              <p className="text-sm">
                Totals may vary with per-entry rounding. Switching back requires
                another shift and may lose precision.
              </p>
            </>
          ) : (
            <fieldset disabled={busy} className="space-y-3">
              <label className="block">
                From {from} to
                <select
                  className={field}
                  value={target}
                  onChange={(e) => {
                    setTarget(e.target.value as Currency);
                    setRate("");
                  }}
                >
                  {shiftCurrencies
                    .filter((c) => c !== from)
                    .map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                </select>
              </label>
              <label className="block">
                Rate · 1 {from} in {target}
                <input
                  className={field}
                  required
                  type="number"
                  min="0.000001"
                  max="999999.999999"
                  step="0.000001"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                />
              </label>
              <label className="block">
                Effective date · immediate only (UTC)
                <input
                  className={field}
                  type="date"
                  required
                  min={today()}
                  max={today()}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
            </fieldset>
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {busy && (
            <div role="status">
              {preview ? "Converting books…" : "Calculating impact…"}
              <progress className="w-full" />
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </button>
            {preview && (
              <button
                type="button"
                className={button}
                disabled={busy}
                onClick={() => setPreview(null)}
              >
                Edit
              </button>
            )}
            {preview ? (
              <button
                key="confirm"
                type="button"
                className="rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
                disabled={busy}
                onClick={() => void submit()}
              >
                Confirm shift to {target}
              </button>
            ) : (
              <button
                key="preview"
                type="submit"
                className={button}
                disabled={busy}
              >
                Preview impact
              </button>
            )}
          </div>
        </form>
      </dialog>
    </div>
  );
}
