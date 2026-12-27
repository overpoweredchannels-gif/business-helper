"use client";

import { useSyncExternalStore } from "react";
import { Check, Moon, Sun } from "lucide-react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { getAppearance, observeAppearance, setAppearance, type Appearance } from "@/lib/preferences/appearance";

const choices = [{ value: "light", Icon: Sun }, { value: "dark", Icon: Moon }] as const;

/** Both workspace entry points use the existing device appearance preference. */
export function WorkspaceAppearanceControl() {
  const { t } = useRegional();
  const appearance = useSyncExternalStore<Appearance>(observeAppearance, getAppearance, () => "light");
  return <section data-workspace-appearance className="space-y-2" data-context-help-skip>
    <h3 className="font-semibold">{t('settings.appearance')}</h3>
    <div role="group" aria-label={t('settings.appearance')} className="grid grid-cols-2 gap-2">
      {choices.map(({ value, Icon }) => <button key={value} type="button" aria-pressed={appearance === value}
        onClick={() => setAppearance(value)}
        className="workspace-appearance-choice flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg border border-input px-2 py-2 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring">
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0">{t(value === 'light' ? 'settings.appearanceLight' : 'settings.appearanceDark')}</span>
        {appearance === value && <Check className="size-4 shrink-0" aria-hidden="true" />}
      </button>)}
    </div>
  </section>;
}
