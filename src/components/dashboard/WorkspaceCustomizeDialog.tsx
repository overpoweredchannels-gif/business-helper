"use client";

import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, X, RotateCcw, Star, LayoutGrid, SlidersHorizontal, ListTree, Monitor, Check } from "lucide-react";
import { groupNavigationItems, type NavigationItem } from "@/lib/dashboard/navigation-groups";
import { navigationText } from "@/lib/regional/navigation";
import { useRegional } from "@/components/regional/RegionalProvider";
import { navIconMap, navGroupIcons } from "./navigation-icons";
import { DisplayZoomControl } from "./DisplayZoomControl";
import { WorkspaceAppearanceControl } from "./WorkspaceAppearanceControl";
import { FOOTER_LINKS } from "@/components/branding/footer-links";
import { DesktopUpdates } from "@/components/branding/DesktopUpdates";
import type { SectionId } from "@/lib/tradeos/types";

type Tab = "navigation" | "favourites" | "display" | "support";
type DragItem = { id: SectionId; group: string; pointerId: number; x: number; y: number; handle: HTMLButtonElement };
const tabIcons = { navigation: ListTree, favourites: Star, display: Monitor, support: SlidersHorizontal };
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
  const body = useRef<HTMLDivElement>(null);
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
  // Each tab is a separate view; do not inherit the scroll offset of a long
  // navigation list when opening Display or returning to another tab.
  useEffect(() => { if (body.current) body.current.scrollTop = 0; }, [tab]);
  const drag = useRef<DragItem | null>(null);
  const frame = useRef(0);
  const [dragged, setDragged] = useState<SectionId | null>(null);
  const [dropTarget, setDropTarget] = useState<SectionId | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const reorderHint = useId();
  const rowAt = (active: DragItem) => {
    const row = document.elementFromPoint(active.x, active.y)?.closest<HTMLElement>("[data-customize-id]");
    if (!row) return null;
    const holder=row?.closest("[data-customize-group]"); return holder?.getAttribute("data-customize-group") === active.group || (active.group === "__standalone" && holder?.getAttribute("data-customize-standalone") === "true")
      ? row?.getAttribute("data-customize-id") as SectionId : null;
  };
  const finishDrag = (commit: boolean) => {
    const active = drag.current;
    if (!active) return;
    const target = commit ? rowAt(active) : null;
    drag.current = null;
    cancelAnimationFrame(frame.current);
    setDragged(null);
    setDropTarget(null);
    if (active.handle.hasPointerCapture(active.pointerId)) active.handle.releasePointerCapture(active.pointerId);
    if (target && target !== active.id) {
      onDrop?.(active.id, target);
      const group = groups.find(value => value.label === active.group);
      const targetIndex = group?.items.findIndex(item => item.id === target) ?? -1;
      setAnnouncement(`${group?.items.find(item => item.id === active.id)?.label ?? ""} · ${targetIndex + 1}/${group?.items.length ?? 0}`);
    }
  };
  const startDrag = (event: PointerEvent<HTMLButtonElement>, id: SectionId, group: string) => {
    if (!onDrop || !event.isPrimary || event.button !== 0 || drag.current) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id, group, pointerId: event.pointerId, x: event.clientX, y: event.clientY, handle: event.currentTarget };
    setDragged(id);
    const tick = () => {
      const active = drag.current;
      if (!active) return;
      const scroller = body.current;
      if (scroller) {
        const bounds = scroller.getBoundingClientRect();
        if (active.y < bounds.top + 32) scroller.scrollTop -= 8;
        else if (active.y > bounds.bottom - 32) scroller.scrollTop += 8;
      }
      const target = rowAt(active);
      setDropTarget(target === active.id ? null : target);
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };
  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.pointerId === event.pointerId) {
      drag.current.x = event.clientX;
      drag.current.y = event.clientY;
    }
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const close = () => { finishDrag(false); setConfirmReset(false); onTab(null); };
  const groups = groupNavigationItems(items);
  const hidden = new Set(hiddenIds);
  const tabs: { id: Tab; label: string }[] = [
    ...(canCustomize ? [{ id: "navigation" as const, label: "Navigation" }] : []),
    { id: "favourites", label: "Favourites" }, { id: "display", label: "Display" },
  ];
  return <dialog ref={dialog} aria-labelledby={title} data-workspace-customize data-context-help-skip onCancel={e => { e.preventDefault(); close(); }} className="workspace-customize-dialog rounded-xl border border-border bg-card text-foreground shadow-xl">
    {open && <div className="workspace-customize-shell">
      <header className="flex items-center justify-between gap-3 border-b border-border p-4">
        <h2 id={title} ref={heading} tabIndex={-1} className="min-w-0 text-lg font-semibold tracking-tight">{tr(tab === "support" ? "About & support" : "Customize your workspace")}</h2>
        <button type="button" className="workspace-customize-icon" onClick={close} aria-label={tr("Close")}><X className="size-5" /></button>
      </header>
      {tab !== "support" && <nav aria-label={tr("Customize your workspace")} className="workspace-customize-tabs border-b border-border px-4">
        {tabs.map(item => { const Icon = tabIcons[item.id]; return <button type="button" key={item.id} aria-pressed={tab === item.id} onClick={() => { finishDrag(false); setConfirmReset(false); onTab(item.id); }} className="workspace-customize-tab"><Icon aria-hidden="true" className="size-4 shrink-0" />{tr(item.label)}</button>; })}
      </nav>}
      <div ref={body} className="workspace-customize-body p-4">
        {tab === "navigation" && canCustomize && <>
          <p className="mb-3 text-sm text-muted-foreground">{tr("Drag the handle to reorder within a group. Use the eye to show or hide a page.")}</p>
          <p id={reorderHint} className="sr-only">{tr("Focus a drag handle and use the Up or Down arrow key to reorder.")}</p>
          <span className="sr-only" role="status">{announcement}</span>
          {groups.map(group => {
            const GroupIcon = group.standalone ? navIconMap[group.items[0].id] : navGroupIcons[group.label] ?? LayoutGrid;
            return <section key={group.label} data-customize-group={group.label} data-customize-standalone={group.standalone} data-standalone={group.standalone} className="workspace-customize-section mb-3 overflow-hidden rounded-xl border border-border">
              {!group.standalone && <h3 className="workspace-customize-section-title flex items-center gap-2 bg-muted px-3 py-2 text-sm font-semibold"><GroupIcon aria-hidden="true" className="size-4 shrink-0" />{tr(group.label)}</h3>}
              {group.items.map((item, index) => {
                const Icon = navIconMap[item.id];
                const isHidden = hidden.has(item.id);
                return <div key={item.id} data-customize-id={item.id} data-hidden={isHidden || undefined} data-dragging={dragged === item.id || undefined} data-drop-target={dropTarget === item.id || undefined}
                  className="workspace-customize-row border-t border-border px-2">
                  {(group.items.length > 1 || (group.standalone && item.id !== "dashboard")) && onDrop ? <button type="button" className="workspace-customize-icon workspace-reorder-handle" aria-label={tr("Drag to reorder") + ": " + item.label} aria-describedby={reorderHint}
                    onPointerDown={event => startDrag(event,item.id,group.standalone ? "__standalone" : group.label)} onPointerMove={moveDrag} onPointerUp={event => { if (drag.current?.pointerId === event.pointerId) { moveDrag(event); finishDrag(true); } }} onPointerCancel={() => finishDrag(false)} onLostPointerCapture={() => finishDrag(false)}
                    onKeyDown={event => { const direction = event.key === "ArrowUp" ? "up" : event.key === "ArrowDown" ? "down" : null; if (!direction) return; event.preventDefault(); const targetIndex = index + (direction === "up" ? -1 : 1); if (targetIndex < 0 || targetIndex >= group.items.length) return; onMove?.(item.id,direction); setAnnouncement(`${item.label} · ${targetIndex+1}/${group.items.length}`); }}><GripVertical aria-hidden="true" className="size-5" /></button> : <span className="workspace-reorder-spacer" aria-hidden="true" />}
                  <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">{Icon && <Icon className="size-4 shrink-0 text-muted-foreground" />}<span className="min-w-0 break-words">{item.label}{isHidden && <span className="block text-xs text-muted-foreground">{tr("Hidden")}</span>}</span></span>
                  <div className="flex shrink-0 items-center">
                    {item.id !== "dashboard" && <><button type="button" className="workspace-customize-icon workspace-reorder-arrow" disabled={group.standalone ? groups.filter(g=>g.standalone).flatMap(g=>g.items.map(i=>i.id)).filter(id=>id!=="dashboard").indexOf(item.id) === 0 : index === 0} onClick={() => onMove?.(item.id,"up")} aria-label={tr("Move up") + ": " + item.label}><ArrowUp className="size-4" /></button>
                    <button type="button" className="workspace-customize-icon workspace-reorder-arrow" disabled={group.standalone ? groups.filter(g=>g.standalone).flatMap(g=>g.items.map(i=>i.id)).filter(id=>id!=="dashboard").indexOf(item.id) === groups.filter(g=>g.standalone).flatMap(g=>g.items.map(i=>i.id)).filter(id=>id!=="dashboard").length - 1 : index === group.items.length - 1} onClick={() => onMove?.(item.id,"down")} aria-label={tr("Move down") + ": " + item.label}><ArrowDown className="size-4" /></button></>}
                    <button type="button" className="workspace-customize-icon workspace-visibility-toggle" onClick={() => onToggleHidden?.(item.id)} aria-label={tr(isHidden ? "Unhide section" : "Hide section") + ": " + item.label} aria-pressed={!isHidden}>{isHidden ? <EyeOff aria-hidden="true" className="size-5" /> : <Eye aria-hidden="true" className="size-5" />}</button>
                  </div>
                </div>;
              })}
            </section>;
          })}
        </>}
        {tab === "favourites" && <>
          <p className="mb-3 text-sm text-muted-foreground">{tr("Choose up to 6 favourites")} · {favourites.length}/6</p>
          {groups.map(group => <section key={group.label} data-standalone={group.standalone} className="workspace-customize-section mb-3 rounded-xl border border-border">{!group.standalone && <h3 className="workspace-customize-section-title bg-muted px-3 py-2 text-sm font-semibold">{tr(group.label)}</h3>}{group.items.map(item => {
            const Icon = navIconMap[item.id]; if (item.id === "dashboard") return null; const checked = favourites.includes(item.id); const isHidden = hidden.has(item.id);
            return <label key={item.id} className="workspace-customize-row cursor-pointer border-t border-border px-3 text-sm"><span className="flex min-w-0 flex-1 items-center gap-2">{Icon && <Icon className="size-4 shrink-0 text-muted-foreground" />}<span>{item.label}{isHidden && <span className="block text-xs text-muted-foreground">{tr("Hidden")}</span>}</span></span><input type="checkbox" aria-label={item.label} checked={checked} disabled={!checked && (favourites.length >= 6 || isHidden)} onChange={() => onToggleFavourite(item.id)} className="size-5 shrink-0 accent-primary" />{checked && <Star className="size-4 shrink-0 text-primary" />}</label>;
          })}</section>)}
        </>}
        {tab === "display" && <div className="space-y-5"><WorkspaceAppearanceControl /><div className="border-t border-border pt-4"><DisplayZoomControl /></div></div>}
        {tab === "support" && <div className="space-y-4"><div className="flex gap-3 items-center"><img src="/aankh-app-eye.png" width={36} height={36} alt="" /><div><p className="font-semibold">Aankh</p><p className="text-sm text-muted-foreground">{tr("A product by OPPRESSO")}</p></div></div><div className="grid gap-2">{FOOTER_LINKS.map(link => <a key={link.label} href={link.href} target={link.href.startsWith("https") ? "_blank" : undefined} rel="noreferrer" className="flex min-h-11 items-center rounded-lg border border-input px-3 text-sm font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">{tr(link.label)}</a>)}</div><DesktopUpdates surface="sidebar" /><p className="text-xs text-muted-foreground">© {new Date().getFullYear()} OPPRESSO</p></div>}
      </div>
      <footer className="workspace-customize-footer border-t border-border p-3">
        {tab === "navigation" && canCustomize && (confirmReset ? <div className="flex flex-wrap items-center gap-2"><span className="text-xs">{tr("Reset navigation order and hidden pages?")}</span><button type="button" className="workspace-button-secondary" onClick={() => { onReset?.(); setConfirmReset(false); }}>{tr("Reset to default order")}</button><button type="button" className="workspace-button-secondary" onClick={() => setConfirmReset(false)}>{tr("Cancel")}</button></div> : <button type="button" className="workspace-button-secondary flex items-center gap-2" onClick={() => setConfirmReset(true)}><RotateCcw className="size-4" />{tr("Reset to default order")}</button>)}
        {(tab === "navigation" || tab === "favourites") && <span className="text-xs text-muted-foreground">{tr("Changes save automatically")}</span>}
        <button type="button" className="workspace-customize-done inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring" onClick={close}><Check aria-hidden="true" className="size-4 shrink-0" />{tr(tab === "support" ? "Close" : "Done customizing")}</button>
      </footer>
    </div>}
  </dialog>;
}
