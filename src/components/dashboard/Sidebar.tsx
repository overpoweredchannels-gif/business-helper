"use client";

import { cn } from "@/lib/utils";
import { PanelLeftClose, PanelLeftOpen, SquarePen, SlidersHorizontal, Search, ChevronDown, ChevronRight, CalendarClock, Clock, LayoutGrid, Info, Star } from "lucide-react";
import { navIconMap, navGroupIcons } from "./navigation-icons";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { SectionId } from "@/lib/tradeos/types";
import { WorkspaceCustomizeDialog } from "./WorkspaceCustomizeDialog";
import { DASHBOARD_SECTION_DRAG_TYPE, isDashboardSectionCard } from "@/lib/dashboard/section-cards";
import { groupNavigationItems } from "@/lib/dashboard/navigation-groups";
import { useRegional } from "@/components/regional/RegionalProvider";
import { navigationText } from "@/lib/regional/navigation";
import { DesktopUpdates } from "@/components/branding/DesktopUpdates";
import { useSidebarShortcuts } from "@/lib/preferences/sidebar-shortcuts";

interface SidebarProps {
  items: Array<{ id: SectionId; label: string }>;
  showPersonalEmployeeLinks?: boolean;
  onPersonalLinkClick?: () => void;
  activeSection: SectionId;
  onSectionChange: (id: SectionId, searchQuery?: string) => void;
  organizationName?: string;
  userName?: string;
  onOpenAccount?: () => void;
  forceVisible?: boolean;
  customizeMode?: boolean;
  hiddenIds?: string[];
  canCustomize?: boolean;
  onToggleCustomize?: () => void;
  onMoveItem?: (id: string, direction: "up" | "down") => void;
  onDropItem?: (id: string, targetId: string) => void;
  onToggleHidden?: (id: string) => void;
  onResetOrder?: () => void;
  disableCollapse?: boolean;
  /** True while the home dashboard is in edit mode, so sections can be dragged onto it. */
  dragToDashboard?: boolean;
  shortcutScope?: string;
  badges?: Partial<Record<"Home" | "Stock & products" | "Expenses", { count: number; label: string }>>;
}

export function Sidebar({
  items,
  showPersonalEmployeeLinks,
  onPersonalLinkClick,
  activeSection,
  onSectionChange,
  organizationName,
  userName,
  onOpenAccount,
  forceVisible,
  hiddenIds,
  canCustomize,
  onMoveItem,
  onDropItem,
  onToggleHidden,
  onResetOrder,
  disableCollapse,
  dragToDashboard,
  shortcutScope,
  badges,
}: SidebarProps) {
  const { language, ui } = useRegional();
  const [compact, setCollapsed] = useState(false);
  const [menuSearch, setMenuSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<"navigation" | "favourites" | "display" | "support" | null>(null);
  const [openGroup, setOpenGroup] = useState<string | null>(() => groupNavigationItems(items).find(group => !group.standalone && group.items.some(item => item.id === activeSection))?.label ?? null);
  const [isPhone, setIsPhone] = useState(false);
  useEffect(() => { const mq = window.matchMedia("(max-width: 640px)"); const update = () => setIsPhone(mq.matches); update(); mq.addEventListener("change", update); return () => mq.removeEventListener("change", update); }, []);
  const shortcuts = useSidebarShortcuts(shortcutScope);
  // Opening an external deep link, favourite or search result reveals its
  // canonical group; a user can still browse one other group at a time.
  useEffect(() => {
    setMenuSearch("");
    setSearchFocused(false);
    if (items.some(item => item.id === activeSection) && !hiddenIds?.includes(activeSection)) shortcuts.visit(activeSection);
    setOpenGroup(groupNavigationItems(items).find(group => !group.standalone && group.items.some(item => item.id === activeSection))?.label ?? null);
    // The current destination, rather than a reorder or translation, drives expansion.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSection, shortcutScope]);
  const hiddenSet = new Set(hiddenIds || []);
  const collapsed = compact && !disableCollapse;
  const [railHint, setRailHint] = useState<{ label: string; x: number; y: number; rtl: boolean } | null>(null);
  const showRailHint = (target: EventTarget | null) => {
    if (!collapsed || !(target instanceof Element)) return;
    const control = target.closest<HTMLElement>("button[aria-label],a[aria-label]");
    const label = control?.getAttribute("aria-label");
    if (!label || !control) { setRailHint(null); return; }
    const rail = control.closest("aside")?.getBoundingClientRect();
    if (!rail) return;
    const rect = control.getBoundingClientRect();
    const rtl = getComputedStyle(control).direction === "rtl";
    setRailHint({ label, x: rtl ? innerWidth - rail.left + 8 : rail.right + 8, y: Math.min(innerHeight - 26, Math.max(26, rect.top + rect.height / 2)), rtl });
  };
  const displayItems = items.filter((item, index) =>
    !hiddenSet.has(item.id) && items.findIndex((other) => other.id === item.id) === index);
  const favourites = shortcuts.favourites.map(id => displayItems.find(item => item.id === id)).filter((item): item is SidebarProps["items"][number] => Boolean(item));
  const recent = shortcuts.recent.map(id => displayItems.find(item => item.id === id)).filter((item): item is SidebarProps["items"][number] => item !== undefined && !shortcuts.favourites.includes(item.id)).slice(0, 3);
  const selectDestination = (id: SectionId) => {
    setRailHint(null);
    setMenuSearch("");
    setSearchFocused(false);
    // Reopen the canonical group even when choosing the already-active page.
    setOpenGroup(groupNavigationItems(displayItems).find(group => !group.standalone && group.items.some(item => item.id === id))?.label ?? null);
    shortcuts.visit(id);
    onSectionChange(id, menuSearch.trim() || undefined);
  };
  const canDropOnDashboard = (id: SectionId) => Boolean(dragToDashboard) && isDashboardSectionCard(id);
  const list = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = list.current;
    if (!nav) return;
    if (menuSearch || nav.scrollHeight <= nav.clientHeight + 1) nav.scrollTop = 0;
    if (menuSearch) return;
    // Keep the selected row visible without scrolling the dashboard behind it.
    const active = nav.querySelector<HTMLElement>('[data-nav-id] [aria-current="page"]') ?? nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (!active) return;
    const scroller = active.closest<HTMLElement>(".hybrid-children");
    const row = active.getBoundingClientRect();
    const target = scroller && scroller.scrollHeight > scroller.clientHeight ? scroller : nav;
    const viewport = target.getBoundingClientRect();
    if (row.top < viewport.top) target.scrollTop += row.top - viewport.top;
    else if (row.bottom > viewport.bottom) target.scrollTop += row.bottom - viewport.bottom;
  }, [activeSection, menuSearch, collapsed, openGroup]);
  const renderItem = (item: SidebarProps["items"][number], kind: "page" | "child" | "pin" | "recent" = "page") => {
          const Icon = navIconMap[item.id];
          return (
            <div
              key={item.id}
              data-nav-id={kind === "page" || kind === "child" ? item.id : undefined}
              data-shortcut-id={kind === "pin" || kind === "recent" ? item.id : undefined}
              className={cn(
                "flex items-center gap-0.5 rounded-lg",
                kind === "child" && "hybrid-child",
                kind === "pin" && "hybrid-pin",
              )}
            >
              <button
                type="button"
                aria-label={item.label}
                aria-current={activeSection === item.id ? "page" : undefined}
                onClick={() => selectDestination(item.id)}
                draggable={canDropOnDashboard(item.id)}
                onDragStart={(event) => {
                  if (!canDropOnDashboard(item.id)) return;
                  event.dataTransfer.setData(DASHBOARD_SECTION_DRAG_TYPE, item.id);
                  event.dataTransfer.effectAllowed = "copy";
                }}
                className={cn(
                  "aankh-nav-item relative min-h-11 w-full flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors duration-150",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-on-dark",
                  activeSection === item.id
                    ? "bg-nav-active text-nav-active-foreground font-semibold"
                    : "text-nav-muted hover:text-panel-foreground hover:bg-nav-surface",
                  canDropOnDashboard(item.id) && "cursor-grab active:cursor-grabbing",
                  collapsed && "justify-center px-0",
                )}
                title={canDropOnDashboard(item.id) ? `${item.label} - ${navigationText('drag onto the home dashboard to add it as a card',language)}` : undefined}
              >
                {Icon && <Icon aria-hidden="true" className="nav-destination-icon size-5 shrink-0" />}
                {!collapsed && <span className="hybrid-nav-label min-w-0 flex-1 text-start" title={item.label}>{item.label}</span>}
                {!collapsed && kind === "pin" && <Star aria-hidden="true" className="size-3 shrink-0" />}
                {!collapsed && item.id === "dashboard" && badges?.Home && badges.Home.count > 0 && <span className="hybrid-badge" title={badges.Home.label} aria-label={badges.Home.label}>{badges.Home.count}</span>}
                {!collapsed && item.id === "expenses" && badges?.Expenses && badges.Expenses.count > 0 && <span className="hybrid-badge" title={badges.Expenses.label} aria-label={badges.Expenses.label}>{badges.Expenses.count}</span>}
              </button>
            </div>
          );
  };
  const query = menuSearch.trim().toLocaleLowerCase();
  const groups = groupNavigationItems(displayItems.filter(() =>
    true
  ))
    .map(group => ({ ...group, items: group.items.filter(item => !query || navigationText(group.label,language).toLocaleLowerCase().includes(query) || group.label.toLocaleLowerCase().includes(query) || item.label.toLocaleLowerCase().includes(query) || item.id.replace(/-/g, " ").includes(query) || (item.id === "sales" && ["returns","sales returns","refund","srn","invoice generator","invoice print","print invoices"].some(a => a.includes(query) || query.includes(a)))) }))
    .filter(group => group.items.length > 0);
  const searchResults = groups.flatMap(group => group.items);
  const exactSearchResults = searchResults.filter(item => item.label.toLocaleLowerCase() === query || item.id.replace(/-/g, " ") === query);
  const keyboardSearchResult = exactSearchResults.length === 1 ? exactSearchResults[0] : searchResults.length === 1 ? searchResults[0] : undefined;
  const shortcutIds = new Set([
    ...(!collapsed && !dragToDashboard && !query ? favourites.map((item) => item.id) : []),
    ...(!collapsed && !dragToDashboard && !query && searchFocused ? recent.map((item) => item.id) : []),
  ]);
  const workspaceItems = displayItems.filter((item) => !shortcutIds.has(item.id));
  const toggleFavourite = (id: SectionId) => shortcuts.setFavourites(shortcuts.favourites.includes(id)
    ? shortcuts.favourites.filter(value => value !== id)
    : [...shortcuts.favourites, id]);

  return (
    <aside onKeyDownCapture={event => { if (event.key === "Escape") setRailHint(null); }} onFocusCapture={event => showRailHint(event.target)} onBlurCapture={() => setRailHint(null)} onMouseOver={event => showRailHint(event.target)} onMouseLeave={() => setRailHint(null)} onScrollCapture={() => setRailHint(null)} data-compact={collapsed} data-hybrid-normal={!collapsed && !dragToDashboard} className={cn(forceVisible ? "flex" : "hidden lg:flex", "aankh-workspace-sidebar aankh-sidebar hybrid-sidebar shrink-0 flex-col bg-panel border-e border-nav-border text-panel-foreground transition-[width] duration-200 h-dvh sticky top-0", collapsed ? "w-[72px]" : "w-[252px]")}>
      <div className={cn("hybrid-workspace flex shrink-0 items-center gap-2 px-3", collapsed && "justify-center")}>
        {!collapsed && <button type="button" onClick={onOpenAccount} aria-label={organizationName || "Aankh"} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-2 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-on-dark">
          <img src="/aankh-app-eye.png" alt="" width={28} height={28} className="size-7 shrink-0" />
          <span className="min-w-0 flex-1"><span className="block font-brand text-base font-bold">Aankh</span>{organizationName && <bdi className="block truncate text-xs text-nav-muted">{organizationName}</bdi>}</span>
          {onOpenAccount && <ChevronDown className="size-3.5 shrink-0 text-nav-muted" />}
        </button>}
        {!disableCollapse && (
          <button
            type="button"
            aria-label={collapsed ? navigationText("Expand sidebar", language) : navigationText("Collapse sidebar", language)}
            aria-expanded={!collapsed}
            onClick={() => {
              setMenuSearch("");
              setRailHint(null);
              setCollapsed(!collapsed);
            }}
            className="grid size-11 shrink-0 place-items-center rounded-lg text-nav-muted hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {collapsed ? <PanelLeftOpen aria-hidden="true" className="size-5" /> : <PanelLeftClose aria-hidden="true" className="size-5" />}
          </button>
        )}
      </div>
      {!collapsed && <div data-context-help-skip className="hybrid-search shrink-0 px-3 pb-2 pt-2">
        <label className="relative block">
          <span className="sr-only">{navigationText('Find a page',language)}</span>
          <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 size-4 text-nav-muted" />
          <input type="search" value={menuSearch} onFocus={() => setSearchFocused(true)} onBlur={event => { if (!event.relatedTarget?.closest('[data-recent-shortcuts]')) setSearchFocused(false); }} onChange={event => setMenuSearch(event.target.value)} onKeyDown={event => {
            if (event.key === "Enter" && query && keyboardSearchResult) {
              event.preventDefault();
              selectDestination(keyboardSearchResult.id);
              event.currentTarget.blur();
            } else if (event.key === "Escape" && query) {
              event.preventDefault();
              event.stopPropagation();
              setMenuSearch("");
            }
          }} placeholder={navigationText('Find a page',language)} className="min-h-11 w-full rounded-lg border border-nav-input bg-nav-surface ps-9 pe-3 text-base lg:text-sm text-panel-foreground placeholder:text-nav-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-on-dark" />
        </label>
      </div>}
      <nav ref={list} aria-label={navigationText('Main navigation',language)} data-context-help-skip="" data-nav-searching={Boolean(query) || (searchFocused && recent.length > 0)} style={{ "--hybrid-group-count": groups.reduce((count, group) => count + (group.standalone ? group.items.length : 1), 0), "--hybrid-pin-count": favourites.length, "--hybrid-personal-count": showPersonalEmployeeLinks ? 2 : 0 } as CSSProperties} className="hybrid-nav flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-2 pb-1">
        {!collapsed && !dragToDashboard && !query && <>
          <div className="hybrid-section-label order-2 flex items-center justify-between px-2 text-xs font-semibold text-nav-muted">
            <span className="hybrid-section-text">{navigationText('Favourites',language)}</span>
            
          </div>
          <div className="hybrid-pins order-2">{favourites.map(item => renderItem(item, "pin"))}<button type="button" onClick={() => setWorkspaceTab("favourites")} aria-haspopup="dialog" aria-label={navigationText('Edit favourites',language)} className="hybrid-edit-favourites inline-flex items-center justify-center gap-1 rounded-md px-2 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-primary-on-dark"><SquarePen aria-hidden="true" className="size-3.5" /><span>{navigationText("Edit",language)}</span></button></div>
          {searchFocused && recent.length > 0 && <div data-recent-shortcuts className="rounded-lg border border-nav-border bg-nav-surface">
            <p className="hybrid-section-label px-2 text-xs text-nav-muted">{navigationText('Recent',language)}</p>
            {recent.map(item => renderItem(item,"recent"))}
          </div>}
          <p className="hybrid-section-label order-3 px-2 text-xs font-semibold text-nav-muted">{navigationText('Workspace',language)}</p>
        </>}
        {showPersonalEmployeeLinks && [
          { href: "/salesman/attendance", label: ui('salesman.nav.attendance'), Icon: Clock },
          { href: "/salesman/leave", label: ui('salesman.nav.leave'), Icon: CalendarClock },
        ].map(({ href, label, Icon }) => (
          <a
            key={href}
            href={href}
            aria-label={label}
            onClick={onPersonalLinkClick}
            className={cn(
              "aankh-nav-item flex min-h-11 w-full items-center gap-3 rounded-lg text-sm text-nav-muted hover:bg-nav-surface hover:text-panel-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-on-dark",
              collapsed ? "justify-center" : "px-3 py-2",
            )}
          >
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            {!collapsed && <span>{label}</span>}
          </a>
        ))}
        {(collapsed || dragToDashboard ? groupNavigationItems(displayItems).flatMap(group => group.items.map(item => renderItem(item))) : groupNavigationItems(workspaceItems).map(group => ({ ...group, items: group.items.filter(item => !query || navigationText(group.label,language).toLocaleLowerCase().includes(query) || group.label.toLocaleLowerCase().includes(query) || item.label.toLocaleLowerCase().includes(query) || item.id.replace(/-/g, " ").includes(query) || (item.id === "sales" && ["returns","sales returns","refund","srn","invoice generator","invoice print","print invoices"].some(a => a.includes(query) || query.includes(a)))) })).filter(group => group.items.length > 0).map(group => {
          if (group.standalone) return <div key={group.label} data-standalone-group={group.label} data-dashboard-pinned={group.items[0]?.id === "dashboard"} className={(!isPhone || ["Sales","Customers","Customer Credit","Employees"].includes(group.label)) ? "hybrid-standalone" : "hybrid-direct"}>{group.items.map(item => renderItem(item))}</div>;
          const isOpen = Boolean(query) || openGroup === group.label;
          const GroupIcon = navGroupIcons[group.label] ?? LayoutGrid;
          const badge = badges?.[group.label as keyof NonNullable<SidebarProps["badges"]>];
          return <div key={group.label} className="aankh-nav-group hybrid-group order-3">
            {query ? <div className="hybrid-search-heading flex min-h-11 items-center gap-3 px-3 py-2 text-sm font-medium text-nav-muted">
              <GroupIcon className="size-4 shrink-0" /><span className="hybrid-nav-label min-w-0 flex-1" title={navigationText(group.label,language)}>{navigationText(group.label, language)}</span>
            </div> : <button type="button" className={cn("hybrid-group-toggle relative flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-start text-sm font-medium text-nav-muted hover:bg-nav-surface focus-visible:ring-2 focus-visible:ring-primary-on-dark", isOpen && "bg-nav-surface")} aria-expanded={isOpen} onClick={() => setOpenGroup(isOpen ? null : group.label)}>
              <GroupIcon className="size-4 shrink-0 text-nav-muted" /><span className="hybrid-nav-label min-w-0 flex-1" title={navigationText(group.label,language)}>{navigationText(group.label,language)}</span>
              {badge && badge.count > 0 && <span className="hybrid-badge" title={badge.label} aria-label={badge.label}>{badge.count}</span>}
              {isOpen ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0 rtl:rotate-180" />}
            </button>}
            {isOpen && <div className="hybrid-children ms-4 border-s border-nav-border">{group.items.map(item => renderItem(item,"child"))}</div>}
          </div>;
        }))}
        {!collapsed && groups.length === 0 && <p role="status" className="px-3 py-2 text-sm text-nav-muted">{navigationText(query ? 'No matching pages. Try another name.' : 'No menu sections to show.',language)}</p>}
      </nav>

      {/* Footer: workspace utilities and desktop updater */}
      <footer data-context-help-skip className="sidebar-footer hybrid-footer shrink-0 border-t border-nav-border p-2">
        <div data-workspace-help-slot data-workspace-help-compact="" className="hybrid-help" />
        <button type="button" onClick={() => setWorkspaceTab(canCustomize ? "navigation" : "display")} aria-haspopup="dialog" data-help-id="sidebar-customize" aria-label={navigationText('Customize your workspace',language)} title={navigationText('Customize your workspace',language)} className={cn("workspace-customize-trigger flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-start text-xs font-semibold hover:bg-nav-surface focus-visible:ring-2 focus-visible:ring-primary-on-dark", collapsed && "justify-center px-0")}><SlidersHorizontal aria-hidden="true" className="size-5 shrink-0" />{!collapsed && <span className="hybrid-nav-label">{navigationText('Customize your workspace',language)}</span>}</button>
        {!collapsed && userName && onOpenAccount && (
          <button type="button" onClick={onOpenAccount} aria-label={userName} className="workspace-account-trigger flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-start text-sm font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-light text-primary">{Array.from(userName.trim())[0]?.toLocaleUpperCase()}</span>
            <span className="min-w-0 truncate"><bdi>{userName}</bdi></span>
          </button>
        )}
        {!collapsed && <DesktopUpdates surface="sidebar" />}
        <button type="button" onClick={() => setWorkspaceTab("support")} aria-label={navigationText("About & support",language)} aria-haspopup="dialog" className={cn("workspace-credit flex min-h-11 items-center gap-2 rounded-md px-3 text-xs text-nav-muted hover:bg-nav-surface focus-visible:ring-2 focus-visible:ring-primary-on-dark", collapsed && "justify-center px-0")}><Info className="size-4 shrink-0" />{!collapsed && <bdi>© {new Date().getFullYear()} OPPRESSO</bdi>}</button>
      </footer>
      {collapsed && railHint && !workspaceTab && createPortal(<div role="tooltip" className="workspace-rail-tooltip" dir={railHint.rtl ? "rtl" : "ltr"} style={{ top: railHint.y, ...(railHint.rtl ? { right: railHint.x } : { left: railHint.x }) }}>{railHint.label}</div>, document.body)}
      <WorkspaceCustomizeDialog tab={workspaceTab} onTab={setWorkspaceTab} items={items} hiddenIds={hiddenIds ?? []} canCustomize={Boolean(canCustomize)} favourites={shortcuts.favourites} onToggleFavourite={toggleFavourite} onMove={onMoveItem} onDrop={onDropItem} onToggleHidden={onToggleHidden} onReset={onResetOrder} />
    </aside>
  );
}
