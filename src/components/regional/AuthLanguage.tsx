"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Check, Globe, X } from "lucide-react";
import { useRegional } from "./RegionalProvider";
import { authCopy } from "@/lib/regional/auth-copy";
import {
  direction, languages, languageNativeNames, parseLanguageCookie, type Language,
} from "@/lib/regional/settings";

const helpers = { en: "English", es: "Spanish", it: "Italian", ur: "Urdu" };

export function AuthLanguage() {
  const path = usePathname();
  const { language, setLanguage, ui, t } = useRegional();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [choice, choose] = useState<Language | null>(null);
  const preview = choice ?? language;
  const copy = authCopy[preview];

  useEffect(() => {
    if (path !== "/login" || parseLanguageCookie(document.cookie)) return;
    const params = new URLSearchParams(location.search);
    if (params.has("code") || params.has("type") || params.has("token_hash") ||
        params.has("error") || /access_token|recovery/.test(location.hash)) return;
    dialog.current?.showModal();
  }, [path]);

  return (
    <>
      <button type="button" className="auth-tool" ref={trigger} aria-haspopup="dialog"
        aria-label={ui("header.selectLanguage")}
        onClick={() => { choose(language); dialog.current?.showModal(); }}>
        <Globe size={16} />{languageNativeNames[language]}
      </button>
      <dialog ref={dialog} aria-labelledby="auth-language-title" className="auth-language"
        lang={preview} dir={direction(preview)} onClose={() => trigger.current?.focus()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 id="auth-language-title" className="text-xl font-semibold">{copy.language}</h2>
          <button type="button" className="auth-tool" aria-label={t("common.close")}
            onClick={() => dialog.current?.close()}><X size={20} /></button>
        </div>
        <div className="grid gap-2">
          {languages.map(code => (
            <button key={code} type="button" aria-pressed={choice === code}
              className="auth-option" onClick={() => choose(code)}>
              <span className="grid text-start">
                <span lang={code} className="font-medium">{languageNativeNames[code]}</span>
                <span lang="en" className="text-xs text-muted-foreground">{helpers[code]}</span>
              </span>
              {choice === code && <Check className="text-primary" size={20} />}
            </button>
          ))}
        </div>
        <button type="button" disabled={!choice} className="auth-submit mt-4 w-full"
          onClick={() => {
            if (!choice) return;
            setLanguage(choice);
            dialog.current?.close();
          }}>{copy.next}</button>
      </dialog>
    </>
  );
}
