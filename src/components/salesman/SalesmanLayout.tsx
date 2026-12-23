"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard, LogOut, Menu, X, Settings2, PlusCircle, Users, Route as RouteIcon,
  BarChart3, MapPin, UserRound, CalendarClock, Clock, ArrowLeft,
} from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useCallback, useState } from "react";
import { MobileNavigation } from "@/components/dashboard/MobileNavigation";
import { isOwnerOnlySection, navigationItems } from "@/lib/tradeos/constants";
import { hasSalesTool } from "@/lib/sales/access";
import { useRegional, LanguageSwitcher } from "@/components/regional/RegionalProvider";
import { navigationLabel } from "@/lib/regional/navigation";
import { DesktopUpdates } from "@/components/branding/DesktopUpdates";

interface SalesmanLayoutProps {
  organizationName?: string | null;
  userName?: string | null;
  grantedSections?: string[];
  children: React.ReactNode;
}

export default function SalesmanLayout({ organizationName, userName, grantedSections = [], children }: SalesmanLayoutProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeMenu = useCallback(() => setMobileOpen(false), []);
  const { ui, language } = useRegional();

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push("/login");
  };

  // Personal field-work tools are always available. Organization-wide ledgers
  // remain visible only when explicitly granted by the owner.
  const invoiceAllowed = hasSalesTool({ granted_sections: grantedSections }, "invoice");
  const grantedNavItems = navigationItems
    .filter((item) => grantedSections.includes(item.id) && !isOwnerOnlySection(item.id))
    .filter((item) => item.id !== "sales" || !invoiceAllowed)
    .map((item) => ({ href: `/#${item.id}`, label: navigationLabel(item.id, item.label, language), icon: Settings2 }));

  const navItems = [
    { href: "/salesman", label: ui('salesman.nav.dashboard'), icon: LayoutDashboard },
    ...(invoiceAllowed ? [{ href: "/#sales", label: ui('salesman.nav.newInvoice'), icon: PlusCircle }] : []),
    { href: "/salesman/profile#my-sales", label: ui('salesman.nav.mySales'), icon: BarChart3 },
    { href: "/salesman#customers", label: ui('salesman.nav.myCustomers'), icon: Users },
    { href: "/salesman/routes", label: ui('salesman.nav.myRoute'), icon: RouteIcon },
    { href: "/salesman/leave", label: ui('salesman.nav.leave'), icon: CalendarClock },
    { href: "/salesman/attendance", label: ui('salesman.nav.attendance'), icon: Clock },
    { href: "/salesman#tracking", label: ui('salesman.nav.liveTracking'), icon: MapPin },
    { href: "/salesman/profile", label: ui('salesman.nav.myProfile'), icon: UserRound },
    ...grantedNavItems,
  ];

  const content = (
    <aside className="flex flex-col bg-card border-e border-border transition-all duration-300 h-full w-64">
      <div className="border-b border-border flex items-center gap-3 px-5 py-5">
        <img src="/aankh-app-eye.png" alt="Aankh logo" width={32} height={32} className="size-8 shrink-0 rounded-lg" />
        <div className="min-w-0">
          <div className="font-brand font-bold text-base text-foreground truncate">Aankh</div>
          <div className="text-[10px] text-light-text truncate">{organizationName ?? ui('salesman.roleTitle')}</div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
        <Link
          href="/?workspace=main"
          onClick={closeMenu}
          className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft aria-hidden="true" className="size-4 shrink-0 rtl:rotate-180" />
          <span>{ui('owner.mainApp')}</span>
        </Link>
        {navItems.map((item) => {
          const Icon = item.icon;
          const itemPath = item.href.split(/[?#]/)[0];
          const active = !item.href.includes("#") && (pathname === itemPath || (itemPath !== "/salesman" && pathname.startsWith(`${itemPath}/`)));
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active ? "bg-primary text-primary-foreground font-medium" : "text-foreground/70 hover:text-foreground hover:bg-muted",
              )}
            >
              <Icon className="size-4.5 shrink-0" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-border p-2 space-y-1">
        <div className="flex items-center gap-3 px-3 py-2">
          <div className="size-8 rounded-full bg-secondary flex items-center justify-center text-sm font-medium text-foreground">
            {(userName ?? "S").slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-medium text-foreground truncate"><bdi>{userName ?? ui('salesman.roleFallback')}</bdi></div>
            <div className="text-[10px] text-light-text">{ui('salesman.roleTitle')}</div>
          </div>
        </div>
        <div className="px-3 py-2">
          <LanguageSwitcher />
        </div>
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-foreground/70 hover:text-foreground hover:bg-muted transition-all duration-150"
        >
          <LogOut className="size-4.5 shrink-0" />
          <span>{ui('salesman.logOut')}</span>
        </button>
        <DesktopUpdates surface="sidebar" />
      </div>
    </aside>
  );

  return (
    <div className="min-h-screen bg-background flex">
      <div className="hidden lg:flex sticky top-0 h-screen">{content}</div>

      {/* Mobile header */}
      <div className="lg:hidden fixed top-0 inset-x-0 z-40 flex items-center justify-between bg-card border-b border-border px-4 h-14">
        <div className="flex items-center gap-2">
          <img src="/aankh-app-eye.png" alt="Aankh logo" width={28} height={28} className="size-7 shrink-0 rounded-lg" />
          <span className="font-brand font-bold text-sm text-foreground">Aankh</span>
        </div>
        <button
          onClick={() => setMobileOpen(!mobileOpen)}
          className="p-2 rounded-lg text-foreground hover:bg-muted transition-colors"
          aria-label={ui('salesman.openMenu')}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>

      <MobileNavigation open={mobileOpen} onClose={closeMenu}>{content}</MobileNavigation>

      <main className="responsive-content flex-1 lg:pt-0 pt-14 min-w-0 pb-20">
        <div className="p-4 md:p-6 max-w-6xl mx-auto">{children}</div>
      </main>
    </div>
  );
}
