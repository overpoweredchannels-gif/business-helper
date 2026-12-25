"use client";

import { cn } from "@/lib/utils";
import { PanelLeftClose, PanelLeftOpen, Eye, EyeOff, ArrowDown, ArrowUp, Pencil, RotateCcw, X, GripVertical, Search, ChevronDown, ChevronRight, CalendarClock, Clock, Receipt, Warehouse, ShoppingCart, Banknote, TrendingUp, Sparkles, Settings, LayoutGrid } from "lucide-react";
import { navIconMap } from "./navigation-icons";
import { useEffect, useRef, useState } from "react";
import type { SectionId } from "@/lib/tradeos/types";
import { DisplayZoomControl } from "./DisplayZoomControl";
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
  onSectionChange: (id: SectionId) => void;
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
  badges?: Partial<Record<"Home" | "Stock & products" | "Money", { count: number; label: string }>>;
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
  customizeMode,
  hiddenIds,
  canCustomize,
  onToggleCustomize,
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
  const [editingPins, setEditingPins] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(() => groupNavigationItems(items).find(group => group.label !== "Home" && group.items.some(item => item.id === activeSection))?.label ?? null);
  const shortcuts = useSidebarShortcuts(shortcutScope);
  // Opening an external deep link, favourite or search result reveals its
  // canonical group; a user can still browse one other group at a time.
  useEffect(() => {
    setMenuSearch("");
    setSearchFocused(false);
    setEditingPins(false);
    if (items.some(item => item.id === activeSection) && !hiddenIds?.includes(activeSection)) shortcuts.visit(activeSection);
    setOpenGroup(groupNavigationItems(items).find(group => group.label !== "Home" && group.items.some(item => item.id === activeSection))?.label ?? null);
    // The current destination, rather than a reorder or translation, drives expansion.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSection, shortcutScope]);
  const hiddenSet = new Set(hiddenIds || []);
  const customizing = Boolean(customizeMode) && Boolean(canCustomize);
  const collapsed = compact && !customizing && !disableCollapse;
  const displayItems = customizing ? items : items.filter((item) => !hiddenSet.has(item.id));
  const favourites = shortcuts.favourites.map(id => displayItems.find(item => item.id === id)).filter((item): item is SidebarProps["items"][number] => Boolean(item));
  const recent = shortcuts.recent.map(id => displayItems.find(item => item.id === id)).filter((item): item is SidebarProps["items"][number] => item !== undefined && !shortcuts.favourites.includes(item.id)).slice(0, 3);
  const groupIcons = { "Sales & customers": Receipt, "Stock & products": Warehouse, Purchasing: ShoppingCart, Money: Banknote, "Reports & insights": TrendingUp, "AI tools": Sparkles, "Team & admin": Settings, More: LayoutGrid };
  const selectDestination = (id: SectionId) => {
    setMenuSearch("");
    setSearchFocused(false);
    setEditingPins(false);
    // Reopen the canonical group even when choosing the already-active page.
    setOpenGroup(groupNavigationItems(displayItems).find(group => group.label !== "Home" && group.items.some(item => item.id === id))?.label ?? null);
    shortcuts.visit(id);
    onSectionChange(id);
  };
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const dragPointerStart = useRef<number | null>(null);

  const startDrag = (e: React.PointerEvent<HTMLElement>, id: string) => {
    if (!customizing) return;
    e.preventDefault();
    dragPointerStart.current = e.pointerId;
    if ((e.currentTarget as Element).setPointerCapture) {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    }
    setDragId(id);
    setDropTargetId(null);
  };

  const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragId || e.pointerId !== dragPointerStart.current) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const row = hit?.closest?.("[data-nav-id]") as HTMLElement | null;
    const id = row?.getAttribute("data-nav-id");
    if (id && id !== dragId) setDropTargetId(id);
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragId || e.pointerId !== dragPointerStart.current) return;
    const fromId = dragId;
    const targetId = dropTargetId;
    setDragId(null);
    setDropTargetId(null);
    dragPointerStart.current = null;
    if (fromId && targetId && targetId !== fromId) {
      onDropItem?.(fromId, targetId);
    }
  };

  const canDropOnDashboard = (id: SectionId) => Boolean(dragToDashboard) && isDashboardSectionCard(id);
  const list = useRef<HTMLElement>(null);
  const utilities = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const nav = list.current;
    if (!nav) return;
    if (menuSearch) {
      nav.scrollTop = 0;
      return;
    }
    // Keep the selected row visible without scrolling the dashboard behind it.
    const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (!active) return;
    const row = active.getBoundingClientRect();
    const viewport = nav.getBoundingClientRect();
    if (row.top < viewport.top) nav.scrollTop += row.top - viewport.top;
    else if (row.bottom > viewport.bottom) nav.scrollTop += row.bottom - viewport.bottom;
  }, [activeSection, menuSearch, collapsed, customizing, openGroup]);
  const renderItem = (item: SidebarProps["items"][number], index: number, kind: "page" | "child" | "pin" | "recent" = "page") => {
          const Icon = navIconMap[item.id];
          const isHidden = hiddenSet.has(item.id);
          const isDragging = dragId === item.id;
          const isDropTarget = dropTargetId === item.id;
          return (
            <div
              key={item.id}
              data-nav-id={kind === "page" || kind === "child" ? item.id : undefined}
              data-shortcut-id={kind === "pin" || kind === "recent" ? item.id : undefined}
              className={cn(
                "flex items-center gap-0.5 rounded-lg",
                kind === "child" && "hybrid-child",
                kind === "pin" && "hybrid-pin",
                customizing && "flex-wrap bg-panel-foreground/10",
                isDragging && "opacity-50 ring-2 ring-primary touch-none",
                isDropTarget && "border-t-2 border-primary",
              )}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              {customizing && (
                <>
                  <button
                    type="button"
                    onPointerDown={(e) => startDrag(e, item.id)}
                    className="min-h-11 min-w-11 shrink-0 cursor-grab touch-none rounded-md text-nav-muted hover:text-panel-foreground active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-on-dark"
                    title={navigationText('Drag to reorder',language)}
                  >
                    <GripVertical className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMoveItem?.(item.id, "up")}
                    disabled={index === 0}
                    className="min-h-11 min-w-11 shrink-0 rounded-md text-nav-muted hover:text-panel-foreground disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-on-dark"
                    title={navigationText('Move up',language)}
                  >
                    <ArrowUp className="size-3.5" />
                  </button>
                </>
              )}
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
                  isHidden && !customizing && "opacity-40",
                  collapsed && "justify-center px-0",
                )}
                title={canDropOnDashboard(item.id) ? `${item.label} - ${navigationText('drag onto the home dashboard to add it as a card',language)}` : collapsed ? item.label : undefined}
              >
                {Icon && (kind !== "child" || collapsed) && <Icon className="size-4.5 shrink-0" />}
                {!collapsed && <span className="min-w-0 flex-1 break-words text-start">{item.label}</span>}
                {!collapsed && item.id === "dashboard" && badges?.Home && badges.Home.count > 0 && <span className="hybrid-badge" title={badges.Home.label} aria-label={badges.Home.label}>{badges.Home.count}</span>}
              </button>
              {customizing && (
                <>
                  <button
                    type="button"
                    onClick={() => onMoveItem?.(item.id, "down")}
                    disabled={index === displayItems.length - 1}
                    className="min-h-11 min-w-11 shrink-0 rounded-md text-nav-muted hover:text-panel-foreground disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-on-dark"
                    title={navigationText('Move down',language)}
                  >
                    <ArrowDown className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleHidden?.(item.id)}
                    className={cn(
                      "min-h-11 min-w-11 shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-on-dark",
                      isHidden ? "text-success hover:text-success/80" : "text-panel-foreground/70 hover:text-destructive",
                    )}
                    title={isHidden ? navigationText('Unhide section',language) : navigationText('Hide section',language)}
                  >
                    {isHidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </button>
                </>
              )}
            </div>
          );
  };
  const query = menuSearch.trim().toLocaleLowerCase();
  const pinEditor = editingPins && !customizing && !collapsed && !dragToDashboard && !query;
  const groups = groupNavigationItems(displayItems)
    .map(group => ({ ...group, items: group.items.filter(item => !query || navigationText(group.label,language).toLocaleLowerCase().includes(query) || group.label.toLocaleLowerCase().includes(query) || item.label.toLocaleLowerCase().includes(query) || item.id.replace(/-/g, " ").includes(query)) }))
    .filter(group => group.items.length > 0);
  const searchResults = groups.flatMap(group => group.items);
  const exactSearchResults = searchResults.filter(item => item.label.toLocaleLowerCase() === query || item.id.replace(/-/g, " ") === query);
  const keyboardSearchResult = exactSearchResults.length === 1 ? exactSearchResults[0] : searchResults.length === 1 ? searchResults[0] : undefined;
  const toggleFavourite = (id: SectionId) => shortcuts.setFavourites(shortcuts.favourites.includes(id)
    ? shortcuts.favourites.filter(value => value !== id)
    : [...shortcuts.favourites.filter(value => displayItems.some(item => item.id === value)), id]);

  return (
    <aside data-compact={collapsed} data-hybrid-normal={!collapsed && !customizing && !pinEditor && !dragToDashboard} className={cn(forceVisible ? "flex" : "hidden lg:flex", "aankh-workspace-sidebar aankh-sidebar hybrid-sidebar shrink-0 flex-col bg-panel border-e border-nav-border text-panel-foreground transition-[width] duration-200 h-dvh sticky top-0", collapsed ? "w-[72px]" : "w-[252px]")}>
      <div className={cn("hybrid-workspace flex shrink-0 items-center gap-2 px-3", collapsed && "justify-center")}>
        {!collapsed && <button type="button" onClick={onOpenAccount} aria-label={organizationName || "Aankh"} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-2 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-on-dark">
          <img src="/aankh-app-eye.png" alt="" width={28} height={28} className="size-7 shrink-0" />
          <span className="min-w-0 flex-1"><span className="block font-brand text-base font-bold">Aankh</span>{organizationName && <bdi className="block truncate text-xs text-nav-muted">{organizationName}</bdi>}</span>
          {onOpenAccount && <ChevronDown className="size-3.5 shrink-0 text-nav-muted" />}
        </button>}
        {!disableCollapse && !customizing && (
          <button
            type="button"
            aria-label={collapsed ? navigationText("Expand sidebar", language) : navigationText("Collapse sidebar", language)}
            aria-expanded={!collapsed}
            onClick={() => {
              if (utilities.current) utilities.current.open = false;
              setMenuSearch("");
              setCollapsed(!collapsed);
            }}
            className="grid size-11 shrink-0 place-items-center rounded-lg text-nav-muted hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {collapsed ? <PanelLeftOpen aria-hidden="true" className="size-5" /> : <PanelLeftClose aria-hidden="true" className="size-5" />}
          </button>
        )}
      </div>
      {!collapsed && !customizing && <div data-context-help-skip className="hybrid-search shrink-0 px-3 pb-2 pt-2">
        <label className="relative block">
          <span className="sr-only">{navigationText('Find a page',language)}</span>
          <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 size-4 text-nav-muted" />
          <input type="search" value={menuSearch} onFocus={() => setSearchFocused(true)} onBlur={event => { if (!event.relatedTarget?.closest('[data-recent-shortcuts]')) setSearchFocused(false); }} onChange={event => { setEditingPins(false); setMenuSearch(event.target.value); }} onKeyDown={event => {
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
      <nav ref={list} aria-label={navigationText('Main navigation',language)} data-context-help-skip="" className="hybrid-nav min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-1">
        {!collapsed && !customizing && !dragToDashboard && !query && <>
          <div className={cn("hybrid-section-label flex items-center justify-between px-2 text-xs font-semibold text-nav-muted", pinEditor && "sticky top-0 z-10 bg-panel py-1")}>
            {navigationText('Favourites',language)}
            <button type="button" onClick={() => setEditingPins(value => !value)} aria-expanded={editingPins} aria-label={navigationText(editingPins ? 'Done customizing' : 'Edit favourites',language)} className="rounded px-2 text-xs focus-visible:ring-2 focus-visible:ring-primary-on-dark">{editingPins ? navigationText('Done customizing',language) : <Pencil className="size-3.5" />}</button>
          </div>
          {editingPins ? <div className="space-y-1 px-1">
            <p className="px-2 text-xs text-nav-muted">{navigationText('Choose up to 3 favourites',language)}</p>
            {displayItems.map(item => <label key={item.id} className="flex min-h-11 items-center gap-2 rounded px-2 text-sm hover:bg-nav-surface">
              <input type="checkbox" checked={shortcuts.favourites.includes(item.id)} disabled={!shortcuts.favourites.includes(item.id) && favourites.length >= 3} onChange={() => toggleFavourite(item.id)} className="size-4 shrink-0" />{item.label}
            </label>)}
          </div> : favourites.map((item, index) => renderItem(item, index, "pin"))}
          {!pinEditor && searchFocused && recent.length > 0 && <div data-recent-shortcuts className="rounded-lg border border-nav-border bg-nav-surface">
            <p className="hybrid-section-label px-2 text-xs text-nav-muted">{navigationText('Recent',language)}</p>
            {recent.map((item,index) => renderItem(item,index,"recent"))}
          </div>}
          {!pinEditor && <p className="hybrid-section-label px-2 text-xs font-semibold text-nav-muted">{navigationText('Workspace',language)}</p>}
        </>}
        {!pinEditor && showPersonalEmployeeLinks && [
          { href: "/salesman/attendance", label: ui('salesman.nav.attendance'), Icon: Clock },
          { href: "/salesman/leave", label: ui('salesman.nav.leave'), Icon: CalendarClock },
        ].map(({ href, label, Icon }) => (
          <a
            key={href}
            href={href}
            aria-label={label}
            title={collapsed ? label : undefined}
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
        {!pinEditor && (customizing || collapsed || dragToDashboard ? displayItems.map((item,index) => renderItem(item,index)) : groups.map(group => {
          if (group.label === "Home") return group.items.map((item,index) => renderItem(item,index));
          const isOpen = Boolean(query) || openGroup === group.label;
          const GroupIcon = groupIcons[group.label as keyof typeof groupIcons] ?? LayoutGrid;
          const badge = badges?.[group.label as keyof NonNullable<SidebarProps["badges"]>];
          return <div key={group.label} className={cn("aankh-nav-group hybrid-group", group.label === "Team & admin" && "hybrid-admin")}>
            {query ? <div className="hybrid-search-heading flex min-h-11 items-center gap-3 px-3 py-2 text-sm font-semibold text-nav-muted">
              <GroupIcon className="size-4 shrink-0" /><span className="min-w-0 flex-1">{navigationText(group.label, language)}</span>
            </div> : <button type="button" className={cn("hybrid-group-toggle relative flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-start text-sm font-semibold text-panel-foreground hover:bg-nav-surface focus-visible:ring-2 focus-visible:ring-primary-on-dark", isOpen && "bg-nav-surface")} aria-expanded={isOpen} onClick={() => setOpenGroup(isOpen ? null : group.label)}>
              <GroupIcon className="size-4 shrink-0 text-nav-muted" /><span className="min-w-0 flex-1">{navigationText(group.label,language)}</span>
              {badge && badge.count > 0 && <span className="hybrid-badge" title={badge.label} aria-label={badge.label}>{badge.count}</span>}
              {isOpen ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0 rtl:rotate-180" />}
            </button>}
            {isOpen && <div className="hybrid-children ms-4 border-s border-nav-border">{group.items.map((item,index) => renderItem(item,index,"child"))}</div>}
          </div>;
        }))}
        {!customizing && !collapsed && groups.length === 0 && <p role="status" className="px-3 py-2 text-sm text-nav-muted">{navigationText(query ? 'No matching pages. Try another name.' : 'No menu sections to show.',language)}</p>}
        {customizing && displayItems.length === 0 && (
          <p className="px-3 py-2 text-xs text-panel-foreground/70">{navigationText('No menu sections to show.',language)}</p>
        )}
      </nav>

      {/* Footer: workspace utilities and desktop updater */}
      <div className="sidebar-footer hybrid-footer shrink-0 border-t border-nav-border p-2">
        <div data-workspace-help-slot data-workspace-help-compact="" className="hybrid-help" />
        <details ref={utilities} open={customizing} className="sidebar-utilities">
          <summary onClick={() => { if (collapsed) setCollapsed(false); }} aria-label={navigationText('Customize your workspace',language)} className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-3 text-sm text-panel-foreground hover:bg-nav-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-on-dark"><Pencil className="size-4 shrink-0" />{!collapsed && <span className="flex-1 text-xs">{navigationText('Customize your workspace',language)}</span>}{!collapsed && <ChevronDown className="size-3" />}</summary>
          <div className="mt-2 space-y-1 rounded-lg bg-nav-surface p-1">
        {customizing && (
          <div data-context-help-skip className="flex items-center justify-between rounded-lg px-3 py-2 text-xs text-panel-foreground/70">
            <span>{navigationText('Reorder pages within their task groups. Use the eye to show or hide a page.',language)}</span>
            <div className="flex shrink-0 gap-1">
              <button
                type="button"
                onClick={onResetOrder}
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded p-1.5 text-panel-foreground/70 hover:text-panel-foreground hover:bg-panel-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-on-dark"
                title={navigationText('Reset to default order',language)}
              >
                <RotateCcw className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={onToggleCustomize}
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded p-1.5 text-primary-on-dark hover:bg-panel-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-on-dark"
                title={navigationText('Done customizing',language)}
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>
        )}
        {!customizing && canCustomize && (
          <button
            type="button"
            onClick={() => { setCollapsed(false); onToggleCustomize?.(); }}
            data-help-id="sidebar-customize"
            aria-label={navigationText('Reorder or hide menu sections',language)}
            className="min-h-11 w-full flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-nav-muted hover:text-panel-foreground hover:bg-nav-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-on-dark"
          >
            <Pencil className="size-3.5" />
            {!collapsed && <span>{navigationText('Reorder / hide sections',language)}</span>}
          </button>
        )}
        <DisplayZoomControl collapsed={collapsed} />
          </div>
        </details>
        {!collapsed && userName && onOpenAccount && (
          <button type="button" onClick={onOpenAccount} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-start text-sm font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-light text-primary">{Array.from(userName.trim())[0]?.toLocaleUpperCase()}</span>
            <span className="min-w-0 truncate"><bdi>{userName}</bdi></span>
          </button>
        )}
        <DesktopUpdates surface="dashboard" collapsed={collapsed} />
      </div>
    </aside>
  );
}
