"use client";

import { usePathname } from "next/navigation";
import { useRegional } from "@/components/regional/RegionalProvider";
import { authCopy } from "@/lib/regional/auth-copy";
import { DesktopUpdates } from "./DesktopUpdates";

const FOOTER_LINKS = [
  { label: "Website", href: "https://oppresso.site/" },
  { label: "WhatsApp", href: "https://wa.me/923255355151" },
  { label: "Email", href: "mailto:contact@oppresso.site" },
  { label: "LinkedIn", href: "https://www.linkedin.com/in/umair-abid-5140aa35b/" },
] as const;

/**
 * Global Aankh footer. Rendered once in the root layout, so it appears on
 * every route (login, signup, owner app, manager, salesman, supervisor).
 * It is hidden in print so it never lands on invoices or receipts.
 */
export function AppFooter() {
  const path = usePathname();
  const { language } = useRegional();
  const copy = authCopy[language];
  if (path === "/login" || path === "/signup") {
    return (
      <footer className="auth-contact print:hidden">
        <nav aria-label={copy.contact} className="flex flex-wrap items-center justify-center gap-2">
          {FOOTER_LINKS.map(({ label, href }) => (
            <a key={href} href={href} target="_blank" rel="noreferrer"
              className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-xs hover:underline">
              {label === "Website" ? copy.website : label === "Email" ? copy.email : label}
            </a>
          ))}
        </nav>
        <DesktopUpdates surface="footer" />
      </footer>
    );
  }
  return (
    <footer className="border-t border-border bg-card print:hidden">
      <div className="mx-auto flex w-full max-w-[1440px] flex-col items-center justify-between gap-2 px-4 py-3 sm:flex-row sm:px-6">
        <div className="flex items-center gap-2"><img src="/aankh-app-eye.png" alt="" width={24} height={24} className="size-6" /><p className="text-xs text-muted-foreground">Aankh <span aria-hidden="true">·</span> <a href="https://oppresso.site/" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-lg font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">A product by OPPRESSO</a></p></div>
        <nav aria-label="OPPRESSO contact links" className="flex flex-wrap items-center justify-center gap-1">
          {FOOTER_LINKS.map((link, index) => (
            <span key={link.label} className="flex items-center">
              {index > 0 && <span aria-hidden="true" className="mx-1 text-muted-foreground">·</span>}
              <a
                href={link.href}
                {...(link.href.startsWith("http")
                  ? { target: "_blank", rel: "noreferrer" }
                  : {})}
                className="inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {link.label}
              </a>
            </span>
          ))}
        </nav>

        <div className="text-center sm:text-end">
          <DesktopUpdates surface="footer" />
          <p className="text-[11px] text-light-text">© 2026 OPPRESSO</p>
        </div>
      </div>
    </footer>
  );
}
