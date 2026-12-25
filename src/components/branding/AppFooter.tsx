"use client";

import { usePathname } from "next/navigation";
import oppressoFooter from "../../../public/oppresso-footer.png";
import { Globe, Mail } from "lucide-react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { authCopy } from "@/lib/regional/auth-copy";
import { DesktopUpdates } from "./DesktopUpdates";

const FOOTER_LINKS = [
  { label: "Website", href: "https://oppresso.site/" },
  { label: "WhatsApp", href: "https://wa.me/923255355151" },
  { label: "Email", href: "mailto:contact@oppresso.site" },
  { label: "LinkedIn", href: "https://www.linkedin.com/in/umair-abid-5140aa35b/" },
] as const;

function ContactIcon({ label }: { label: typeof FOOTER_LINKS[number]["label"] }) {
  if (label === "Website") return <Globe size={20} aria-hidden="true" />;
  if (label === "Email") return <Mail size={20} aria-hidden="true" />;
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {label === "LinkedIn" ? (
        <path fillRule="evenodd" d="M4 2h16a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM5 9h3v10H5zm1.5-4.8a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5ZM10 9v10h3v-5.1c0-2.9 3.5-3.2 3.5 0V19h3v-5.9c0-5-4.8-5.1-6.5-2.8V9Z" />
      ) : (
        <>
          <path fill="none" stroke="currentColor" strokeWidth="2" d="M3.6 17A10 10 0 1 1 7 20.6L2 22Z" />
          <path d="M8 6.7q.8-.5 1.5 0l1.2 2.7q.1.4-.4 1l-.7.8q1.3 2.4 3.8 3.3l1.1-1.4q.3-.4.9-.1l2.4 1.2q.5.2.1 1.5c-.5 1.6-2.5 2.1-4.1 1.5-3.5-1.2-6.4-4.1-7.2-7.1Q6 8 8 6.7Z" />
        </>
      )}
    </svg>
  );
}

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
        <div className="mx-auto flex max-w-[1440px] flex-col items-center gap-2 px-4 py-3 text-xs md:flex-row md:justify-between md:px-8 md:py-2">
          <p className="flex items-center gap-2">
            <img src={oppressoFooter.src} alt="" width={24} height={24} />
            {copy.footer}
          </p>
          <nav aria-label={copy.contact} className="flex flex-wrap items-center justify-center gap-2">
            {FOOTER_LINKS.map(({ label, href }) => (
              <a key={href} href={href} target="_blank" rel="noreferrer"
                className="inline-flex min-h-11 min-w-11 flex-col items-center justify-center gap-2 rounded-lg px-1 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 md:flex-row md:px-3">
                <ContactIcon label={label} />
                {label === "Website" ? copy.website : label === "Email" ? copy.email : label}
              </a>
            ))}
          </nav>
        </div>
        <div className="bg-card text-center">
          <DesktopUpdates surface="footer" />
        </div>
      </footer>
    );
  }
  return (
    <footer className="aankh-global-footer border-t border-border bg-card print:hidden">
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
