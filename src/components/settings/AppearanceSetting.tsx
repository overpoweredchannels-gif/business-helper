"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { getAppearance, observeAppearance, setAppearance } from "@/lib/preferences/appearance";

export default function AppearanceSetting() {
  const { t } = useRegional();
  const appearance = useSyncExternalStore(observeAppearance, getAppearance, () => "light");
  const Icon = appearance === "dark" ? Moon : Sun;

  return (
    <label className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-workspace-card sm:gap-4 sm:p-5">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-light text-primary">
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1 text-[15px] font-semibold text-foreground">{t('settings.appearance')}</span>
      <select
        value={appearance}
        onChange={(event) => setAppearance(event.target.value === "dark" ? "dark" : "light")}
        className="min-h-11 rounded-lg border border-input bg-card px-3 py-2 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
      >
        <option value="light">{t('settings.appearanceLight')}</option>
        <option value="dark">{t('settings.appearanceDark')}</option>
      </select>
    </label>
  );
}
