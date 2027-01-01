"use client";
import Image from "next/image";

import { cn } from "@/lib/utils";
import { Search, Bell, Sparkles, Menu, X, LogOut, User, AlertCircle, Package, Home } from "lucide-react";
import { useState, useRef, useEffect, useMemo } from "react";
import { activeSuggestionIndex } from "@/components/invoices/search-selection";
import { SuggestionPopover, type SuggestionStatus, type SuggestionStatusNote } from "@/components/search/SuggestionPopover";
import { useSuggestionPlacement } from "@/components/search/useSuggestionPlacement";
import { useRegional } from "@/components/regional/RegionalProvider";
import { LanguageSwitcher } from "@/components/regional/LanguageSwitcher";
import { CurrencySwitcher } from "@/components/regional/CurrencySwitcher";
import { navigationText } from "@/lib/regional/navigation";
import { WorkspaceAppearanceControl } from "./WorkspaceAppearanceControl";

export interface SearchSuggestion {
  id: string;
  label: string;
  detail?: string;
  /** Exact filter text to prefill when the suggestion navigates to a section. */
  prefill?: string;
  /** Record ID to pin first in the destination section (duplicate names). */
  recordId?: string;
  section?: string;
  type?: "product" | "customer" | "task" | "action";
}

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

interface HeaderProps {
  userName?: string;
  organizationName?: string;
  sectionLabel?: string;
  onSearchSubmit?: (query: string, prefill?: string, recordId?: string) => void;
  onSearchChange?: (query: string) => SearchSuggestion[];
  /** Remounts the search boxes on account/organization change, clearing old-scope state. */
  searchScopeKey?: string;
  /** Authoritative read state for the product suggestions (sections are local). */
  productStatus?: SuggestionStatus;
  /** "See all results in Products" footer; omitted when the user may not open Products. */
  onViewAllProducts?: (query: string) => void;
  onToggleMobileMenu?: () => void;
  mobileMenuOpen?: boolean;
  /** Brand link: returns to the dashboard (H1). */
  onGoHome?: () => void;
  onLogout?: () => void;
  onOpenAiAssistant?: () => void;
  notificationCount?: number;
  notifications?: Notification[];
  onNotificationClick?: (notification: Notification) => void;
  /** Owner-only: the header currency switch converts the whole business. */
  canSwitchCurrency?: boolean;
  accountOpen?: boolean;
  onAccountOpenChange?: (open: boolean) => void;
}

function suggestionIcon(type: SearchSuggestion["type"]) {
  if (type === "product") return <Package className="size-3.5 shrink-0 text-primary" />;
  if (type === "customer") return <User className="size-3.5 shrink-0 text-primary" />;
  return <Sparkles className="size-3.5 shrink-0 text-primary" />;
}

/**
 * Dashboard global search field: typing shows relevance-ranked section and
 * product suggestions in the shared compact panel (exact matches first),
 * with full keyboard support and combobox/listbox semantics. Selecting a
 * product suggestion navigates to Products with the filter prefilled to the
 * exact product name, so the record is the first row without scrolling.
 */
function HeaderSearchBox({
  idPrefix,
  autoFocus,
  query,
  onQueryChange,
  suggestions,
  onSelectSuggestion,
  onSubmitQuery,
  productStatus = "ready",
  onViewAllProducts,
  className,
}: {
  idPrefix: string;
  autoFocus?: boolean;
  query: string;
  onQueryChange: (query: string) => void;
  suggestions: SearchSuggestion[];
  onSelectSuggestion: (suggestion: SearchSuggestion) => void;
  onSubmitQuery: (query: string) => void;
  productStatus?: SuggestionStatus;
  onViewAllProducts?: (query: string) => void;
  className?: string;
}) {
  const listId = `${idPrefix}-suggestions`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const trimmed = query.trim();
  const showPopover = open && trimmed.length > 0;
  const activeIndex = activeSuggestionIndex(suggestions, "", active);
  const { anchorRef, placement, maxHeightPx } = useSuggestionPlacement(showPopover);
  const hasProductSuggestions = suggestions.some((suggestion) => suggestion.type === "product");
  const { ui } = useRegional();
  // The product source reports independently of local section results:
  // sections stay visible while products load or fail, with an explicit
  // product-status message. Restricted callers pass no productStatus, so they
  // never see product-source status. A failed authorized source is never
  // reported as "No matches".
  const productNote: SuggestionStatusNote | undefined =
    productStatus === "loading" && !hasProductSuggestions
      ? { text: ui('header.loadingProducts'), variant: "info" }
      : productStatus === "error" && !hasProductSuggestions
        ? { text: ui('header.productsLoadError'), variant: "error" }
        : undefined;
  const panelStatus: SuggestionStatus = productStatus === "error" && hasProductSuggestions ? "error" : "ready";

  const select = (id: string) => {
    const suggestion = suggestions.find((item) => item.id === id);
    setOpen(false);
    setActive(null);
    if (suggestion) onSelectSuggestion(suggestion);
  };

  return (
    <div ref={anchorRef} className={cn("relative min-w-0", className)}>
      <div className="aankh-header-search flex min-h-11 items-center gap-2 rounded-xl border border-input bg-muted px-3 text-sm text-muted-foreground transition-colors focus-within:bg-card focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
        <Search className="size-4 shrink-0" />
        <input
          type="text"
          role="combobox"
          data-help-id="header-search"
          aria-keyshortcuts="Control+k Meta+k"
          aria-label={ui('header.searchLabel')}
          aria-autocomplete="list"
          aria-expanded={showPopover}
          aria-controls={listId}
          aria-activedescendant={showPopover && suggestions.length ? `${listId}-${activeIndex}` : undefined}
          autoComplete="off"
          placeholder={ui('header.searchPlaceholder')}
          value={query}
          autoFocus={autoFocus}
          onChange={(e) => { onQueryChange(e.target.value); setActive(0); setOpen(true); }}
          onFocus={() => { if (trimmed) { setActive(0); setOpen(true); } }}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const direction = e.key === "ArrowDown" ? 1 : -1;
              setActive(showPopover ? activeSuggestionIndex(suggestions, "", activeIndex + direction) : 0);
              setOpen(true);
            } else if (e.key === "Enter") {
              if (showPopover && suggestions[activeIndex]) {
                e.preventDefault();
                select(suggestions[activeIndex].id);
              } else {
                setOpen(false);
                onSubmitQuery(trimmed);
              }
            } else if (e.key === "Escape") {
              e.preventDefault();
              setOpen(false);
            }
          }}
          className="min-h-11 min-w-0 flex-1 border-none bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none"
        />
        <kbd aria-hidden="true" className="hidden shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 text-xs text-muted-foreground lg:inline">Ctrl/⌘ K</kbd>
      </div>
      {showPopover && (
        <SuggestionPopover
          listId={listId}
          ariaLabel={ui('header.searchSuggestions')}
          placement={placement}
          maxHeightPx={maxHeightPx}
          items={suggestions.map((suggestion) => ({
            id: suggestion.id,
            label: suggestion.label,
            detail: suggestion.detail,
            icon: suggestionIcon(suggestion.type),
          }))}
          activeIndex={activeIndex}
          query={trimmed}
          status={panelStatus}
          staleText={ui('header.productsStale')}
          errorText={ui('header.productsError')}
          emptyText={ui('header.noMatches')}
          statusNote={productNote}
          footer={
            onViewAllProducts && hasProductSuggestions
              ? { actionLabel: ui('header.seeAllProducts'), onAction: () => { setOpen(false); onViewAllProducts(trimmed); } }
              : undefined
          }
          onSelect={select}
          onHover={setActive}
        />
      )}
    </div>
  );
}

export function Header({
  userName,
  organizationName,
  sectionLabel,
  onSearchSubmit,
  onSearchChange,
  searchScopeKey,
  productStatus,
  onViewAllProducts,
  onToggleMobileMenu,
  mobileMenuOpen,
  onGoHome,
  onLogout,
  onOpenAiAssistant,
  notificationCount = 0,
  notifications = [],
  onNotificationClick,
  canSwitchCurrency,
  accountOpen,
  onAccountOpenChange,
}: HeaderProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [localProfileOpen, setLocalProfileOpen] = useState(false);
  const profileOpen = accountOpen ?? localProfileOpen;
  const setProfileOpen = onAccountOpenChange ?? setLocalProfileOpen;
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const notifTriggerRef = useRef<HTMLButtonElement>(null);
  const profileTriggerRef = useRef<HTMLButtonElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const { ui, language } = useRegional();

  useEffect(() => {
    if (profileOpen) profileTriggerRef.current?.focus();
  }, [profileOpen]);

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey
        || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k"
        || document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
      const input = Array.from(headerRef.current?.querySelectorAll<HTMLInputElement>('[data-help-id="header-search"]') ?? [])
        .find(field => field.getClientRects().length > 0);
      event.preventDefault();
      setProfileOpen(false);
      setNotifOpen(false);
      if (input) input.focus();
      else setSearchOpen(true);
    };
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, [setProfileOpen]);

  // Escape handler for popups: closes when focus is on trigger, help button,
  // or popup content. Returns focus to trigger. Does not intercept when a
  // modal dialog (e.g., contextual help) is open or when popup is closed.
  const handlePopupEscape = (
    e: React.KeyboardEvent,
    isOpen: boolean,
    close: () => void,
    triggerRef: React.RefObject<HTMLButtonElement | null>
  ) => {
    if (e.key !== "Escape" || !isOpen) return;
    // Don't intercept Escape for an active modal dialog
    if (document.querySelector('dialog[open]')) return;
    e.stopPropagation();
    close();
    // Return focus to the trigger after the popup unmounts
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  // Document-level Escape for portal-rendered help buttons.
  // HelpCenter renders "?" buttons via React portals. React events follow the
  // component tree, not the DOM tree, so the container onKeyDown does not
  // receive events from portal buttons even when DOM-inside the container.
  // This listener uses DOM containment (which works for portals) to close the
  // popup when Escape is pressed on an adjacent help button.
  useEffect(() => {
    if (!notifOpen && !profileOpen) return;
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector('dialog[open]')) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Check if focus is on a portal help button inside our containers
      // (DOM contains works for portals; React onKeyDown does not)
      const inNotif = notifRef.current?.contains(target);
      const inProfile = profileRef.current?.contains(target);
      if (inNotif && notifOpen) {
        e.stopPropagation();
        setNotifOpen(false);
        requestAnimationFrame(() => notifTriggerRef.current?.focus());
      } else if (inProfile && profileOpen) {
        e.stopPropagation();
        setProfileOpen(false);
        requestAnimationFrame(() => profileTriggerRef.current?.focus());
      }
    };
    document.addEventListener('keydown', onDocKeyDown, true); // capture phase
    return () => document.removeEventListener('keydown', onDocKeyDown, true);
  }, [notifOpen, profileOpen]);

  // Account/organization scope change clears the parent-owned search text.
  // The keyed HeaderSearchBox remount clears its own open/active state, but
  // the query lives here — the key alone is insufficient. The scope key is
  // userId:organizationId, so ordinary same-user token refreshes and
  // same-scope retries keep it stable and never clear the query.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional scope reset, runs only on account/org change
  useEffect(() => {
    setSearchQuery("");
  }, [searchScopeKey]);

  // Memoized so unrelated parent rerenders don't re-rank thousands of products.
  const suggestions = useMemo(
    () => (onSearchChange ? onSearchChange(searchQuery) : []),
    [onSearchChange, searchQuery],
  );

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSelectSuggestion = (suggestion: SearchSuggestion) => {
    setSearchQuery(suggestion.label);
    setSearchOpen(false);
    if (suggestion.section) onSearchSubmit?.(suggestion.section, suggestion.prefill, suggestion.recordId);
  };
  const handleSubmitQuery = (query: string) => {
    if (!query.trim()) return;
    onSearchSubmit?.(query.trim());
    setSearchOpen(false);
  };

  const severityStyles = {
    info: "border-l-primary bg-primary-light/30",
    warning: "border-l-warning bg-warning/5",
    critical: "border-l-destructive bg-destructive-bg",
  };

  const severityIcons = {
    info: AlertCircle,
    warning: AlertCircle,
    critical: Package,
  };

  return (
    <header ref={headerRef} className="aankh-workspace-header sticky top-0 z-30 border-b border-border bg-card">
      <div className="flex min-h-16 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2 sm:px-6 lg:min-h-[72px] lg:px-8">
        {/* Mobile menu + Logo */}
        <div className="flex min-w-0 items-center gap-1 sm:gap-3 lg:hidden">
          <button
            onClick={onToggleMobileMenu}
            aria-label={ui('header.openNav')}
            aria-expanded={mobileMenuOpen}
            className="size-11 shrink-0 flex items-center justify-center rounded-lg text-foreground/70 hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          <button
            type="button"
            onClick={onGoHome}
            className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <img src="/aankh-app-eye.png" alt="Aankh logo" width={28} height={28} className="size-7 shrink-0 rounded-md" />
            <span className="font-brand font-bold text-sm text-foreground hidden min-[375px]:inline">Aankh</span>
          </button>
        </div>

        <div className="hidden shrink-0 items-center gap-3 lg:flex">
          <button
            type="button"
            onClick={onGoHome}
            aria-label={navigationText("Home", language)}
            className="grid size-11 place-items-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <Home aria-hidden="true" className="size-5" />
          </button>
          {sectionLabel && <span className="max-w-40 truncate text-sm font-medium text-body">{sectionLabel}</span>}
        </div>

          <HeaderSearchBox
            key={`desktop:${searchScopeKey ?? "default"}`}
            idPrefix="header-search-desktop"
            query={searchQuery}
            onQueryChange={setSearchQuery}
            suggestions={suggestions}
            onSelectSuggestion={handleSelectSuggestion}
            onSubmitQuery={handleSubmitQuery}
            productStatus={productStatus}
            onViewAllProducts={onViewAllProducts}
            className="hidden min-w-0 max-w-[620px] flex-1 lg:block"
          />
        {/* Right: Search, AI, Notifications, Profile */}
        <div className="flex items-center gap-1">
          {/* Search */}

          <button
            onClick={() => setSearchOpen(!searchOpen)}
            aria-label={ui('header.searchLabel')}
            className="lg:hidden size-11 shrink-0 flex items-center justify-center rounded-lg text-foreground/70 hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {searchOpen ? <X className="size-4" /> : <Search className="size-4" />}
          </button>

          {/* AANKH AI */}
          <button
            onClick={onOpenAiAssistant}
            data-help-id="header-ai"
            className="hidden size-11 shrink-0 items-center justify-center rounded-lg text-primary sm:flex hover:bg-primary-light transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            title={ui('header.aiAssistant')}
            aria-label={ui('header.aiAssistant')}
          >
            <Image src="/aankh-app-eye.png" alt="" width={24} height={24} unoptimized className="rounded-full" />
          </button>

          {/* Language Switcher */}
          <div className="hidden xl:block"><LanguageSwitcher /></div>

          {/* Display currency dropdown (saved-rate conversion; records stay in books currency) */}
          <div className="hidden xl:block"><CurrencySwitcher canSwitch={canSwitchCurrency} /></div>

          {/* Notifications */}
          <div
            ref={notifRef}
            className="relative"
            onKeyDown={(e) => handlePopupEscape(e, notifOpen, () => setNotifOpen(false), notifTriggerRef)}
          >
            <button
              ref={notifTriggerRef}
              onClick={() => setNotifOpen(!notifOpen)}
              data-help-id="header-notifications"
              aria-label={ui('header.notifications')}
              aria-expanded={notifOpen}
              className="relative size-11 shrink-0 flex items-center justify-center rounded-lg text-foreground/70 hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <Bell className="size-4.5" />
              {notificationCount > 0 && (
                <span className="absolute top-1 end-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-semibold tabular-nums text-destructive-foreground">
                  {notificationCount > 99 ? "99+" : notificationCount}
                </span>
              )}
            </button>
            {notifOpen && (
              <div
                className="fixed inset-x-3 top-16 z-50 sm:absolute sm:inset-x-auto sm:end-0 sm:top-full sm:mt-1 sm:w-80 rounded-xl border border-border bg-card shadow-lg p-1 animate-scaleIn"
              >
                <div className="px-3 py-2 border-b border-border mb-1">
                  <p className="text-sm font-semibold text-foreground">{ui('header.notifications')}</p>
                </div>
                {notifications.length === 0 ? (
                  <p className="text-sm text-light-text px-3 py-6 text-center">{ui('header.noNotifications')}</p>
                ) : (
                  <div className="max-h-64 overflow-y-auto">
                    {notifications.map((n) => {
                      const Icon = severityIcons[n.severity || "info"];
                      return (
                        <button
                          key={n.id}
                          onClick={() => {
                            onNotificationClick?.(n);
                            setNotifOpen(false);
                          }}
                          className={cn(
                            "mb-0.5 flex min-h-11 w-full gap-3 rounded-lg border-s-2 px-3 py-2.5 text-start transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                            severityStyles[n.severity || "info"],
                          )}
                        >
                          <Icon className="size-4 mt-0.5 shrink-0 text-foreground/70" />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground truncate">{n.title}</p>
                            {n.description && <p className="text-xs text-light-text mt-0.5 line-clamp-2">{n.description}</p>}
                            {n.time && <p className="mt-0.5 text-xs text-muted-foreground">{n.time}</p>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onNotificationClick?.({ id: "notifications-center", title: ui('header.viewAllNotifications'), section: "notifications" });
                    setNotifOpen(false);
                  }}
                  className="min-h-11 w-full rounded-lg px-3 py-2 text-center text-xs font-medium text-primary transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  {ui('header.viewAllNotifications')}
                </button>
              </div>
            )}
          </div>

          {/* Profile */}
          <div
            ref={profileRef}
            className="relative"
            onKeyDown={(e) => handlePopupEscape(e, profileOpen, () => setProfileOpen(false), profileTriggerRef)}
          >
            <button
              ref={profileTriggerRef}
              onClick={() => setProfileOpen(!profileOpen)}
              data-help-id="header-profile"
              aria-label={userName || ui('header.userFallback')}
              aria-expanded={profileOpen}
              className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-2.5 py-1.5 text-sm text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <div aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-light text-xs font-semibold text-primary">
                {Array.from(userName?.trim() ?? "")[0]?.toLocaleUpperCase() || <User className="size-4" />}
              </div>
              <span className="hidden xl:inline text-sm font-medium max-w-[160px] truncate"><bdi>{userName || ui('header.userFallback')}</bdi></span>
            </button>
            {profileOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setProfileOpen(false)} />
                <div
                  className="workspace-profile-menu absolute end-0 top-full mt-1 z-50 w-[min(288px,calc(100vw-24px))] rounded-xl border border-border bg-card shadow-lg p-1 animate-scaleIn"
                >
                  <div className="px-3 py-2 border-b border-border mb-1">
                    <p className="text-sm font-medium text-foreground truncate"><bdi>{userName || ui('header.userFallback')}</bdi></p>
                    {organizationName && (
                      <p className="text-[11px] text-light-text truncate"><bdi>{organizationName}</bdi></p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2 border-b border-border p-3 xl:hidden"><LanguageSwitcher /><CurrencySwitcher canSwitch={canSwitchCurrency} /></div>
                  <div className="border-b border-border px-3 py-2"><WorkspaceAppearanceControl /></div>
                  <button
                    onClick={onLogout}
                    className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-destructive transition-colors hover:bg-destructive/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <LogOut className="size-4" />
                    {ui('header.signOut')}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      {searchOpen && (
        <div className="lg:hidden border-t border-border bg-card px-4 py-3 animate-slideUp">
          <HeaderSearchBox
            key={`mobile:${searchScopeKey ?? "default"}`}
            idPrefix="header-search-mobile"
            autoFocus
            query={searchQuery}
            onQueryChange={setSearchQuery}
            suggestions={suggestions}
            onSelectSuggestion={handleSelectSuggestion}
            onSubmitQuery={handleSubmitQuery}
            productStatus={productStatus}
            onViewAllProducts={onViewAllProducts}
          />
        </div>
      )}
    </header>
  );
}
