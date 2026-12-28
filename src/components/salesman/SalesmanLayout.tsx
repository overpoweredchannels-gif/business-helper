"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard, LogOut, Menu, X, Settings2, PlusCircle, Users, Route as RouteIcon,
  BarChart3, MapPin, UserRound, CalendarClock, Clock, ArrowLeft, ClipboardList,
} from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useCallback, useState } from "react";
import { MobileNavigation } from "@/components/dashboard/MobileNavigation";
import { isOwnerOnlySection, navigationItems } from "@/lib/tradeos/constants";
import { hasSalesTool } from "@/lib/sales/access";
import { wizardSaleToolAllowed, wizardSectionAllowed, type WorkspaceAccess } from "@/lib/identity/workspace-access";
import { useRegional, LanguageSwitcher } from "@/components/regional/RegionalProvider";
import { navigationLabel } from "@/lib/regional/navigation";
import { DesktopUpdates } from "@/components/branding/DesktopUpdates";
import { useEmployeeAnchor } from "./EmployeeAnchor";
import { clearIdentityCache } from "@/lib/offline/identity-cache";

interface SalesmanLayoutProps {
  organizationName?: string | null;
  userName?: string | null;
  grantedSections?: string[];
  workspaceAccess?: WorkspaceAccess;
  canUseCollections?: boolean;
  children: React.ReactNode;
}

export default function SalesmanLayout({ organizationName, userName, grantedSections = [], workspaceAccess, canUseCollections = false, children }: SalesmanLayoutProps) {
  const pathname = usePathname();
  const hash = useEmployeeAnchor();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const closeMenu = useCallback(() => setMobileOpen(false), []);
  const { t, ui, language } = useRegional();

  const handleLogout = async () => {
    if (signingOut) return;
    setSignOutError(false);
    setSigningOut(true);
    try {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) throw error;
      clearIdentityCache();
      router.replace("/login");
    } catch {
      setSigningOut(false);
      setSignOutError(true);
    }
  };

  // Personal tools keep their intrinsic access. Business links follow the
  // same access mode as the main workspace.
  const invoiceAllowed = workspaceAccess?.mode === "wizard"
    ? wizardSaleToolAllowed(workspaceAccess.actions, "invoice")
    : workspaceAccess?.mode === "legacy" && hasSalesTool({ granted_sections: grantedSections }, "invoice");
  const grantedNavItems = navigationItems
    .filter((item) => workspaceAccess?.mode === "wizard"
      ? item.id !== "dashboard" && wizardSectionAllowed(workspaceAccess.actions, item.id)
      : workspaceAccess?.mode === "legacy" && grantedSections.includes(item.id) && !isOwnerOnlySection(item.id))
    .filter((item) => item.id !== "customers" && (item.id !== "sales" || !invoiceAllowed))
    .map((item) => ({ href: `/?workspace=main#${item.id}`, label: navigationLabel(item.id, item.label, language), icon: Settings2 }));
  const actions = workspaceAccess?.mode === "wizard" ? workspaceAccess.actions : null;

  const navItems = [
    { href: "/salesman", label: ui('salesman.nav.dashboard'), icon: LayoutDashboard },
    ...(invoiceAllowed ? [{ href: "/?workspace=main#sales", label: ui('salesman.nav.newInvoice'), icon: PlusCircle }] : []),
    ...(!actions || wizardSaleToolAllowed(actions, "history") ? [{ href: "/salesman/profile#my-sales", label: ui('salesman.nav.mySales'), icon: BarChart3 }] : []),
    ...(!actions || actions.includes("customers.view") ? [{ href: "/salesman#customers", label: ui('salesman.nav.myCustomers'), icon: Users }] : []),
    ...(!actions || actions.includes("routes.view_own") || actions.includes("routes.view_all")
      ? [{ href: "/salesman/routes", label: ui('salesman.nav.myRoute'), icon: RouteIcon }] : []),
    ...(canUseCollections ? [{ href: "/salesman/collections", label: t('salesman.collections.title'), icon: ClipboardList }] : []),
    { href: "/salesman/leave", label: ui('salesman.nav.leave'), icon: CalendarClock },
    { href: "/salesman/attendance", label: ui('salesman.nav.attendance'), icon: Clock },
    { href: "/salesman#tracking", label: ui('salesman.nav.liveTracking'), icon: MapPin },
    { href: "/salesman/profile", label: ui('salesman.nav.myProfile'), icon: UserRound },
    ...grantedNavItems,
  ];
  const currentHref = navItems.some((item) => item.href === pathname + hash) ? pathname + hash
    : pathname.startsWith("/salesman/routes/") ? "/salesman/routes" : pathname;

  const content = (
    <aside className="aankh-workspace-sidebar flex h-full min-h-0 w-64 flex-col border-e border-nav-border bg-panel text-panel-foreground">
      <div className="border-b border-border flex items-center gap-3 px-5 py-5">
        <img src="/aankh-app-eye.png" alt="Aankh logo" width={32} height={32} className="size-8 shrink-0 rounded-lg" />
        <div className="min-w-0">
          <div className="font-brand font-bold text-base text-foreground truncate">Aankh</div>
          <div className="text-[10px] text-light-text truncate">{organizationName ?? ui('salesman.roleTitle')}</div>
        </div>
      </div>

      <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
        <Link
          href="/?workspace=main"
          onClick={closeMenu}
          onNavigate={(event) => {
            event.preventDefault();
            window.location.assign("/?workspace=main");
          }}
          className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft aria-hidden="true" className="size-4 shrink-0 rtl:rotate-180" />
          <span>{ui('owner.mainApp')}</span>
        </Link>
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = item.href === currentHref;
          const ItemLink = item.href.includes("#") ? "a" : Link;
          return (
            <ItemLink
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
            </ItemLink>
          );
        })}
      </nav>

      <div className="max-h-[45dvh] shrink-0 space-y-1 overflow-y-auto border-t border-border p-2">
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
          type="button"
          disabled={signingOut}
          onClick={handleLogout}
          className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-body transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
        >
          <LogOut className="size-4.5 shrink-0" />
          <span>{ui('salesman.logOut')}</span>
        </button>
        {signOutError && <p role="alert" className="px-3 text-sm text-destructive">Could not sign out. Try again.</p>}
        <DesktopUpdates surface="sidebar" />
      </div>
    </aside>
  );

  return (
    <div className="aankh-workspace min-h-screen bg-background flex">
      <div className="hidden lg:flex sticky top-0 h-screen">{content}</div>

      {/* Mobile header */}
      <header className="aankh-workspace-header lg:hidden fixed top-0 inset-x-0 z-40 flex items-center justify-between bg-card border-b border-border px-4 h-14">
        <div className="flex items-center gap-2">
          <img src="/aankh-app-eye.png" alt="Aankh logo" width={28} height={28} className="size-7 shrink-0 rounded-lg" />
          <span className="font-brand font-bold text-sm text-foreground">Aankh</span>
        </div>
        <button
          onClick={() => setMobileOpen(!mobileOpen)}
          className="grid min-h-11 min-w-11 place-items-center rounded-lg text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={ui('salesman.openMenu')}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </header>

      <MobileNavigation open={mobileOpen} onClose={closeMenu}>{content}</MobileNavigation>

      <main className="responsive-content flex-1 lg:pt-0 pt-14 min-w-0 pb-20">
        <div className="p-4 md:p-6 max-w-6xl mx-auto">{children}</div>
      </main>
    </div>
  );
}
