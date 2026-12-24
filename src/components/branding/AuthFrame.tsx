"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import { usePathname } from "next/navigation";
import { useRegional } from "@/components/regional/RegionalProvider";
import { AuthLanguage } from "@/components/regional/AuthLanguage";
import { authCopy } from "@/lib/regional/auth-copy";

export function AuthFrame({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { language } = useRegional();
  const copy = authCopy[language];
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setDark(system.matches);
    sync();
    system.addEventListener("change", sync);
    return () => system.removeEventListener("change", sync);
  }, []);

  return (
    <div className={dark ? "aankh-auth-frame dark" : "aankh-auth-frame"}>
      <header className="auth-brand">
        <div className="relative flex flex-col items-start lg:items-center lg:gap-6">
          <div className="flex items-center gap-1 lg:gap-3">
            <img src="/aankh-app-eye.png" alt="" width="56" height="56" className="size-8 lg:size-16" />
            <span className="font-brand text-xl font-bold lg:text-[34px]">Aankh</span>
          </div>
          <span aria-hidden className="hidden h-1 w-12 rounded-full bg-gold lg:block" />
          <p className="text-xs lg:text-center lg:text-2xl">{copy.tagline}</p>
        </div>
      </header>
      <div className="auth-tools">
        <AuthLanguage />
        <button type="button" className="auth-tool" onClick={() => setDark(!dark)}
          aria-label={dark ? copy.light : copy.dark}>
          {dark ? <Sun size={20} /> : <Moon size={20} />}
        </button>
      </div>
      <main className="flex min-w-0 flex-col items-center justify-center px-4 py-3 lg:px-8">
        <div className="w-full max-w-[420px]">
          {children}
          {path !== "/login" && path !== "/signup" && (
            <p className="mt-4 text-center text-xs text-muted-foreground">{copy.footer}</p>
          )}
        </div>
      </main>
    </div>
  );
}
