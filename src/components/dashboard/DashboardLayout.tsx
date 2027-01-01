"use client";

import "./overview.css";
import { House, Receipt, Menu } from "lucide-react";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { FloatingAI } from "./FloatingAI";
import { MobileNavigation } from "./MobileNavigation";
import { DashboardMobileTabsOutlet } from "./DashboardMobileTabs";
import { useCallback, useState } from "react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { navigationLabel } from "@/lib/regional/navigation";
import type { SectionId } from "@/lib/tradeos/types";
import type { SuggestionStatus } from "@/components/search/SuggestionPopover";

interface Notification {
  id: string;
  title: string;
  description?: string;
  severity?: "info" | "warning" | "critical";
  section?: string;
  time?: string;
  /** Real in-app notification id (only for rows backed by the notifications table). */
  notificationId?: string;
  /** Sales-order id for draft_sale notifications, so the click can open that draft. */
  entityId?: string | null;
}

interface DashboardLayoutProps {
  children: React.ReactNode;
  navigationItems: Array<{ id: SectionId; label: string }>;
  showPersonalEmployeeLinks?: boolean;
  activeSection: SectionId;
  onSectionChange: (id: SectionId, searchQuery?: string) => void;
  organizationName?: string;
  userName?: string;
  onLogout?: () => void;
  onOpenAiAssistant?: () => void;
  onAiVoice?: () => void;
  onAiChat?: () => void;
  notificationCount?: number;
  notifications?: Notification[];
  onNotificationClick?: (notification: Notification) => void;
  onSearchSubmit?: (query: string, prefill?: string, recordId?: string) => void;
  onSearchChange?: (query: string) => Array<{ id: string; label: string; detail?: string; prefill?: string; recordId?: string; section?: string; type?: "product" | "customer" | "task" | "action" }>;
  /** Remounts the header search boxes on account/organization change. */
  searchScopeKey?: string;
  /** Authoritative read state for the header's product suggestions. */
  productStatus?: SuggestionStatus;
  /** "See all results in Products" footer; omit when the user may not open Products. */
  onViewAllProducts?: (query: string) => void;
  customizeMode?: boolean;
  hiddenNavIds?: string[];
  canCustomize?: boolean;
  onToggleCustomize?: () => void;
  onMoveNavItem?: (id: string, direction: "up" | "down") => void;
  onDropNavItem?: (fromId: string, toId: string) => void;
  onToggleNavHidden?: (id: string) => void;
  onResetNavOrder?: () => void;
  /** Home dashboard edit mode: sidebar sections become draggable cards. */
  dragSectionsToDashboard?: boolean;
  /** Owner-only: forwarded to the header currency switch. */
  canSwitchCurrency?: boolean;
  navigationBadges?: React.ComponentProps<typeof Sidebar>["badges"];
}

export function DashboardLayout({
  children,
  navigationItems,
  showPersonalEmployeeLinks,
  activeSection,
  onSectionChange,
  organizationName,
  userName,
  onLogout,
  onOpenAiAssistant,
  onAiVoice,
  onAiChat,
  notificationCount,
  notifications,
  onNotificationClick,
  onSearchSubmit,
  onSearchChange,
  searchScopeKey,
  productStatus,
  onViewAllProducts,
customizeMode,
  hiddenNavIds,
  canCustomize,
  onToggleCustomize,
  onMoveNavItem,
  onDropNavItem,
  onToggleNavHidden,
  onResetNavOrder,
  dragSectionsToDashboard,
  canSwitchCurrency,
  navigationBadges,
}: DashboardLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [mobileTabsOutlet, setMobileTabsOutlet] = useState<HTMLDivElement | null>(null);
  const closeMenu = useCallback(() => setMobileMenuOpen(false), []);
  const openAccount = () => {
    closeMenu();
    setAccountOpen(true);
  };

  const {language} = useRegional();
  const dock = { en: ["Home","Sales","More"], ur: ["ہوم","فروخت","مزید"], es: ["Inicio","Ventas","Más"], it: ["Home","Vendite","Altro"] }[language];
  const localizedNavigation = navigationItems.map(item => ({...item,label:navigationLabel(item.id,item.label,language)}));
  return (
    <div className="aankh-workspace aankh-owner-frame flex min-h-dvh w-full min-w-0">
      <Sidebar
        items={localizedNavigation}
        showPersonalEmployeeLinks={showPersonalEmployeeLinks}
        activeSection={activeSection}
        onSectionChange={(id, q) => {
          onSectionChange(id, q);
          setMobileMenuOpen(false);
        }}
        organizationName={organizationName}
        userName={userName}
        onOpenAccount={openAccount}
        customizeMode={customizeMode}
        hiddenIds={hiddenNavIds}
        canCustomize={canCustomize}
        onToggleCustomize={onToggleCustomize}
        onMoveItem={onMoveNavItem}
        onDropItem={onDropNavItem}
        onToggleHidden={onToggleNavHidden}
        onResetOrder={onResetNavOrder}
        dragToDashboard={dragSectionsToDashboard}
        shortcutScope={searchScopeKey}
        badges={navigationBadges}
      />

      {/* Mobile sidebar overlay */}
      <MobileNavigation open={mobileMenuOpen} onClose={closeMenu}>
            <Sidebar
              items={localizedNavigation}
              showPersonalEmployeeLinks={showPersonalEmployeeLinks}
              onPersonalLinkClick={closeMenu}
              activeSection={activeSection}
              onSectionChange={(id, q) => {
                onSectionChange(id, q);
                setMobileMenuOpen(false);
              }}
              organizationName={organizationName}
              userName={userName}
              onOpenAccount={openAccount}
              forceVisible
              disableCollapse
              customizeMode={customizeMode}
              hiddenIds={hiddenNavIds}
              canCustomize={canCustomize}
              onToggleCustomize={onToggleCustomize}
              onMoveItem={onMoveNavItem}
              onDropItem={onDropNavItem}
              onToggleHidden={onToggleNavHidden}
              onResetOrder={onResetNavOrder}
              dragToDashboard={dragSectionsToDashboard}
              shortcutScope={searchScopeKey}
              badges={navigationBadges}
            />
      </MobileNavigation>

      <div className="min-w-0 flex-1 flex flex-col min-h-dvh">
        {/* One sticky stack on mobile. The tabs follow the header in normal
            flow, so a scale change cannot leave a stale measured offset. */}
        <div className="aankh-workspace-sticky">
        <Header
          userName={userName}
          organizationName={organizationName}
          sectionLabel={localizedNavigation.find(item => item.id === activeSection)?.label}
          onToggleMobileMenu={() => setMobileMenuOpen(!mobileMenuOpen)}
          mobileMenuOpen={mobileMenuOpen}
          onGoHome={() => onSectionChange("dashboard")}
          onLogout={onLogout}
          onOpenAiAssistant={onOpenAiAssistant}
          notificationCount={notificationCount}
          notifications={notifications}
          onNotificationClick={onNotificationClick}
          onSearchSubmit={onSearchSubmit}
          onSearchChange={onSearchChange}
          searchScopeKey={searchScopeKey}
          productStatus={productStatus}
          onViewAllProducts={onViewAllProducts}
          canSwitchCurrency={canSwitchCurrency}
          accountOpen={accountOpen}
          onAccountOpenChange={setAccountOpen}
        />
        <div ref={setMobileTabsOutlet} className="aankh-workspace-tabs" />
        </div>
        <main id="aankh-owner-content" data-active-section={activeSection} className="responsive-content mx-auto w-full min-w-0 max-w-[1500px] flex-1 pb-24 lg:pb-8">
          <DashboardMobileTabsOutlet.Provider value={mobileTabsOutlet}>{children}</DashboardMobileTabsOutlet.Provider>
        </main>
      </div>

      <div className="overview-dock">
        <button type="button" onClick={() => onSectionChange("dashboard")} aria-current="page"><House />{dock[0]}</button>
        {navigationItems.some(item => item.id === "sales") && !hiddenNavIds?.includes("sales") &&
          <button type="button" onClick={() => onSectionChange("sales")}><Receipt />{dock[1]}</button>}
        <div data-workspace-help-slot data-workspace-help-compact="" className="v3-dock-help" />
        <FloatingAI onVoice={onAiVoice} onChat={onAiChat} />
        <button type="button" onClick={() => setMobileMenuOpen(true)} aria-expanded={mobileMenuOpen}><Menu />{dock[2]}</button>
      </div>
    </div>
  );
}
