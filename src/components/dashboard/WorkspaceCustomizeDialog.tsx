"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, X, RotateCcw, Star, LayoutGrid, Receipt, Warehouse, ShoppingCart, Banknote, TrendingUp, Sparkles, Settings } from "lucide-react";
import { groupNavigationItems, type NavigationItem } from "@/lib/dashboard/navigation-groups";
import { navigationText } from "@/lib/regional/navigation";
import { useRegional } from "@/components/regional/RegionalProvider";
import { navIconMap } from "./navigation-icons";
import { DisplayZoomControl } from "./DisplayZoomControl";
import { FOOTER_LINKS } from "@/components/branding/footer-links";
import { DesktopUpdates } from "@/components/branding/DesktopUpdates";
import type { SectionId } from "@/lib/tradeos/types";

type Tab = "navigation" | "favourites" | "display" | "support";
const groupIcons = { "Sales & customers": Receipt, "Stock & products": Warehouse, Purchasing: ShoppingCart, Money: Banknote, "Reports & insights": TrendingUp, "AI tools": Sparkles, "Team & admin": Settings, Home: LayoutGrid, More: LayoutGrid };
type Props = {
  tab: Tab | null; onTab: (tab: Tab | null) => void; items: NavigationItem[];
  hiddenIds: string[]; canCustomize: boolean; favourites: SectionId[];
  onToggleFavourite: (id: SectionId) => void;
  onMove?: (id: string, direction: "up" | "down") => void;
  onDrop?: (id: string, target: string) => void;
  onToggleHidden?: (id: string) => void; onReset?: () => void;
};

export function WorkspaceCustomizeDialog({ tab, onTab, items, hiddenIds, canCustomize, favourites, onToggleFavourite, onMove, onDrop, onToggleHidden, onReset }: Props) {
  const { language } = useRegional();
  const tr = (label: string) => navigationText(label, language);
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const open = tab !== null;
  useEffect(() => {
    const node = dialog.current;
    if (open && node && !node.open) {
      trigger.current = document.activeElement as HTMLElement;
      node.showModal();
      heading.current?.focus();
    } else if (!open && node?.open) {
      node.close();
      if (trigger.current?.isConnected) trigger.current.focus();
    }
  }, [open]);
  const close = () => { setConfirmReset(false); onTab(null); };
  const groups = groupNavigationItems(items);
  const hidden = new Set(hiddenIds);
  const [dragged, setDragged] = useState<{ id: SectionId; group: string } | null>(null);
  const tabs: { id: Tab; label: string }[] = [
    ...(canCustomize ? [{ id: "navigation" as const, label: "Navigation" }] : []),
    { id: "favourites", label: "Favourites" }, { id: "display", label: "Display" },
  ];
  return <dialog ref={dialog} aria-labelledby={title} data-workspace-customize data-context-help-skip onCancel={e => { e.preventDefault(); close(); }} className="workspace-customize-dialog rounded-xl border border-border bg-card text-foreground shadow-xl">
    {open && <div className="workspace-customize-shell">
      <header className="flex items-center justify-between gap-3 border-b border-border p-4">
        <h2 id={title} ref={heading} tabIndex={-1} className="min-w-0 text-lg font-semibold">{tr(tab === "support" ? "About & support" : "Customize your workspace")}</h2>
        <button type="button" className="workspace-customize-icon" onClick={close} aria-label={tr("Close")}><X className="size-5" /></button>
      </header>
      {tab !== "support" && <nav aria-label={tr("Customize your workspace")} className="workspace-customize-tabs border-b border-border px-4">
        {tabs.map(item => <button type="button" key={item.id} aria-pressed={tab === item.id} onClick={() => { setConfirmReset(false); onTab(item.id); }} className="workspace-customize-tab">{tr(item.label)}</button>)}
      </nav>}
      <div className="workspace-customize-body p-4">
        {tab === "navigation" && canCustomize && <>
          <p className="mb-3 text-sm text-muted-foreground">{tr("Reorder pages within their task groups. Use the eye to show or hide a page.")}</p>
          {groups.map(group => {
            const GroupIcon = groupIcons[group.label as keyof typeof groupIcons] ?? LayoutGrid;
            return <section key={group.label} data-customize-group={group.label} className="mb-3 overflow-hidden rounded-lg border border-border">
              <h3 className="flex items-center gap-2 bg-muted px-3 py-2 text-sm font-semibold"><GroupIcon className="size-4 shrink-0" />{tr(group.label)}</h3>
              {group.items.map((item, index) => {
                const Icon = navIconMap[item.id];
                const isHidden = hidden.has(item.id);
                return <div key={item.id} data-customize-id={item.id} draggable={Boolean(onDrop) && group.items.length > 1}
                  onDragStart={event => { setDragged({id:item.id,group:group.label}); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", item.id); }}
                  onDragEnd={() => setDragged(null)}
                  onDragOver={event => { if (dragged?.group === group.label) event.preventDefault(); }}
                  onDrop={event => { event.preventDefault(); if (dragged?.group === group.label && dragged.id !== item.id) onDrop?.(dragged.id,item.id); setDragged(null); }}
                  className="workspace-customize-row border-t border-border px-2">
                  <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">{group.items.length > 1 && <GripVertical className="size-4 shrink-0 text-muted-foreground" />}{Icon && <Icon className="size-4 shrink-0 text-muted-foreground" />}<span className="min-w-0 break-words">{item.label}{isHidden && <span className="block text-xs text-muted-foreground">{tr("Hidden")}</span>}</span></span>
                  <div className="flex shrink-0 items-center">
                    <button type="button" className="workspace-customize-icon" disabled={index === 0} onClick={() => onMove?.(item.id,"up")} aria-label={tr("Move up") + ": " + item.label}><ArrowUp className="size-4" /></button>
                    <button type="button" className="workspace-customize-icon" disabled={index === group.items.length - 1} onClick={() => onMove?.(item.id,"down")} aria-label={tr("Move down") + ": " + item.label}><ArrowDown className="size-4" /></button>
                    <button type="button" className="workspace-customize-icon" onClick={() => onToggleHidden?.(item.id)} aria-label={tr(isHidden ? "Unhide section" : "Hide section") + ": " + item.label} aria-pressed={!isHidden}>{isHidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
                  </div>
                </div>;
              })}
            </section>;
          })}
        </>}
        {tab === "favourites" && <>
          <p className="mb-3 text-sm text-muted-foreground">{tr("Choose up to 3 favourites")} · {favourites.length}/3</p>
          {groups.map(group => <section key={group.label} className="mb-3 rounded-lg border border-border"><h3 className="bg-muted px-3 py-2 text-sm font-semibold">{tr(group.label)}</h3>{group.items.map(item => {
            const Icon = navIconMap[item.id]; const checked = favourites.includes(item.id); const isHidden = hidden.has(item.id);
            return <label key={item.id} className="workspace-customize-row cursor-pointer border-t border-border px-3 text-sm"><span className="flex min-w-0 flex-1 items-center gap-2">{Icon && <Icon className="size-4 shrink-0 text-muted-foreground" />}<span>{item.label}{isHidden && <span className="block text-xs text-muted-foreground">{tr("Hidden")}</span>}</span></span><input type="checkbox" aria-label={item.label} checked={checked} disabled={!checked && (favourites.length >= 3 || isHidden)} onChange={() => onToggleFavourite(item.id)} className="size-5 shrink-0 accent-primary" />{checked && <Star className="size-4 shrink-0 text-primary" />}</label>;
          })}</section>)}
        </>}
        {tab === "display" && <DisplayZoomControl />}
        {tab === "support" && <div className="space-y-4"><div className="flex gap-3 items-center"><img src="/aankh-app-eye.png" width={36} height={36} alt="" /><div><p className="font-semibold">Aankh</p><p className="text-sm text-muted-foreground">{tr("A product by OPPRESSO")}</p></div></div><div className="grid gap-2">{FOOTER_LINKS.map(link => <a key={link.label} href={link.href} target={link.href.startsWith("https") ? "_blank" : undefined} rel="noreferrer" className="flex min-h-11 items-center rounded-lg border border-input px-3 text-sm font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">{tr(link.label)}</a>)}</div><DesktopUpdates surface="sidebar" /><p className="text-xs text-muted-foreground">© 2026 OPPRESSO</p></div>}
      </div>
      <footer className="workspace-customize-footer border-t border-border p-3">
        {tab === "navigation" && canCustomize && (confirmReset ? <div className="flex flex-wrap items-center gap-2"><span className="text-xs">{tr("Reset navigation order and hidden pages?")}</span><button type="button" className="workspace-button-secondary" onClick={() => { onReset?.(); setConfirmReset(false); }}>{tr("Reset to default order")}</button><button type="button" className="workspace-button-secondary" onClick={() => setConfirmReset(false)}>{tr("Cancel")}</button></div> : <button type="button" className="workspace-button-secondary flex items-center gap-2" onClick={() => setConfirmReset(true)}><RotateCcw className="size-4" />{tr("Reset to default order")}</button>)}
        {(tab === "navigation" || tab === "favourites") && <span className="text-xs text-muted-foreground">{tr("Changes save automatically")}</span>}
        <button type="button" className="workspace-customize-done rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring" onClick={close}>{tr(tab === "support" ? "Close" : "Done customizing")}</button>
      </footer>
    </div>}
  </dialog>;
}
