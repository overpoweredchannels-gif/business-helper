"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { describeControl, describeHelpId, getGuideTopics } from "@/lib/help/guide";
import { useRegional } from "@/components/regional/RegionalProvider";
import { shouldAutoShowTutorial, suppressTutorial } from "@/lib/preferences/tutorial";
import { navigationText } from "@/lib/regional/navigation";

type HelpItem = { id: number; label: string; description: string; choices: string[]; host: HTMLElement };
type ScreenTip = { label: string; description: string };

// Use the control's accessible name, not decorative initials/icons mixed
// into its visible text (e.g. the account avatar's U + UMAIR ABID).
function controlLabel(element: HTMLElement, labelNode?: Element | null) {
  const copy = (node?: Element | null) => {
    const clone = node?.cloneNode(true) as HTMLElement | undefined;
    clone?.querySelectorAll('input,select,textarea,button,small,.text-xs,[data-app-help],[aria-hidden="true"],svg').forEach(child => child.remove());
    return clone?.textContent;
  };
  const labelledBy = element.getAttribute("aria-labelledby")?.split(/\s+/).map(id => copy(document.getElementById(id))).filter(Boolean).join(" ");
  return (labelledBy || element.getAttribute("aria-label") || copy(labelNode) || element.getAttribute("placeholder") || element.getAttribute("title") || copy(element) || element.getAttribute("name") || "Option").replace(/\s+/g, " ").trim().slice(0,120);
}

const shellHelp = ".hybrid-sidebar, .aankh-workspace-header, .aankh-dashboard, .overview-dock";

export function HelpCenter({ userId }: { userId: string }) {
  const { t, language } = useRegional();
  const topics = getGuideTopics(language);
  const [icons, setIcons] = useState(true); const [items, setItems] = useState<HelpItem[]>([]);
  const [controlsHost, setControlsHost] = useState<HTMLElement | null>(null);
  const [compactControls, setCompactControls] = useState(false);
  useEffect(() => {
    const locate = () => { const host = [...document.querySelectorAll<HTMLElement>("[data-workspace-help-slot]")].find(node => node.getClientRects().length > 0) ?? null; setControlsHost(host); setCompactControls(!host || host.hasAttribute("data-workspace-help-compact")); };
    const observer = new MutationObserver(locate);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "hidden", "class", "data-workspace-help-compact"] });
    window.addEventListener("resize", locate); locate();
    return () => { observer.disconnect(); window.removeEventListener("resize", locate); };
  }, []);
  const [selected, setSelected] = useState<HelpItem | null>(null); const [tour, setTour] = useState<number | null>(null); const [search, setSearch] = useState("");
  const [screenTips, setScreenTips] = useState<ScreenTip[]>([]);
  const dialog = useRef<HTMLDialogElement>(null); const signature = useRef(""); const previousFocus = useRef<HTMLElement | null>(null);
  // The actual associated control, retained at help activation.
  // Stored in a ref map (not state) to avoid React serialization issues with DOM nodes.
  // Keyed by HelpItem id.
  const helpControlMap = useRef<Map<number, HTMLElement>>(new Map());
  const helpControl = useRef<HTMLElement | null>(null);
  const isOpen = selected !== null || tour !== null;
  useEffect(() => {
    try { setIcons(localStorage.getItem(`tradeos-help-icons:${userId}`) !== "hidden"); } catch { /* Browser storage is optional. */ }
    if (shouldAutoShowTutorial(userId)) setTour(0);
  }, [userId]);
  useEffect(() => {
    const element = dialog.current;
    if (isOpen && element && !element.open) {
      previousFocus.current = document.activeElement as HTMLElement;
      element.showModal();
    }
    if (!isOpen && element?.open) {
      element.close();
      // Restore focus to the retained control (captured at activation).
      // Fall back to previousFocus if control is gone.
      const ctrl = helpControl.current;
      if (ctrl?.isConnected) {
        ctrl.focus();
      } else if (previousFocus.current?.isConnected) {
        previousFocus.current.focus();
      }
      helpControl.current = null;
    }
  }, [isOpen]);
  useEffect(() => {
    if (!icons || isOpen) return;
    const ids = new WeakMap<Element, number>(); const marked = new Set<HTMLElement>(); const hosts = new Map<HTMLElement, HTMLSpanElement>(); const parents = new Map<HTMLElement, string>(); let nextId = 0; let frame = 0;
    signature.current = "";
    const measure = () => {
      frame = 0;
      marked.forEach(element => { if (!element.isConnected || element.getBoundingClientRect().width < 96 || element.closest("[data-context-help-skip]")) { element.removeAttribute("data-context-help-target"); element.style.removeProperty("--tradeos-help-padding"); marked.delete(element); } });
      const result: HelpItem[] = [];
      const dialogs = [...document.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"]')].filter(element => !element.closest("[data-app-help]") && element.getClientRects().length);
      const root = dialogs.at(-1) ?? document;
      const seen = new Set<HTMLElement>();
      // Contextual icons remain available on actual form fields. The shell
      // and dashboard use the single Help entry point and its curated tips;
      // don't inject extra targets beside every heading, action or card.
      root.querySelectorAll<HTMLElement>('input:not([type="hidden"]), select, textarea, [data-help-id]').forEach(element => {
        if (element.closest(`[data-app-help], [data-context-help-skip], [aria-hidden="true"], [hidden], ${shellHelp}`) || !element.getClientRects().length) return;
        // DEF-005: never nest the "?" help button inside another
        // interactive element (invalid HTML, click/focus confusion) —
        // controls inside a button/link get no separate help icon.
        const interactiveAncestor = element.closest('button, a[href]');
        if (interactiveAncestor && interactiveAncestor !== element) return;
        const toggle = element instanceof HTMLInputElement && ["checkbox", "radio"].includes(element.type);
        const anchor = toggle ? element.labels?.[0] ?? element.closest("label") ?? element : element;
        let rect = anchor.getBoundingClientRect();
        // Compact action buttons keep their existing labels/tooltips. A second
        // clickable target inside them would intercept the original action.
        if (rect.width < 96 || rect.height < 24) return;
        const parent = anchor.parentElement;
        if (!parent) return;
        seen.add(anchor);
        let host = hosts.get(anchor);
        if (!host) {
          host = document.createElement("span");
          host.setAttribute("data-app-help", "");
          host.style.cssText = "position:absolute;width:24px;height:24px;z-index:1;pointer-events:none";
          if (getComputedStyle(parent).position === "static") { parents.set(parent, parent.style.position); parent.style.position = "relative"; }
          parent.appendChild(host); hosts.set(anchor, host); ids.set(element, ++nextId);
        }
        if (!marked.has(anchor)) {
          const reserve = element.tagName === "SELECT" || (element as HTMLInputElement).type === "number" ? 44 : 26;
          anchor.style.setProperty("--tradeos-help-padding", `${(parseFloat(getComputedStyle(anchor).paddingInlineEnd) || 0) + reserve}px`);
          anchor.setAttribute("data-context-help-target", ""); marked.add(anchor);
          rect = anchor.getBoundingClientRect();
        }
        const field = element as HTMLInputElement;
        const isField = ["INPUT", "SELECT", "TEXTAREA"].includes(element.tagName);
        const siblingLabel = element.previousElementSibling?.tagName === "LABEL" ? element.previousElementSibling : null;
        const labelNode = field.labels?.[0] ?? element.closest("label") ?? (isField ? siblingLabel ?? element.parentElement?.querySelector(":scope > label") : null);
        const label = controlLabel(element, labelNode);
        if (!label) return;
        const context = element.closest("section")?.querySelector("h1,h2,h3")?.textContent?.trim() ?? "";
        const topic = element.closest("[data-help-topic]")?.getAttribute("data-help-topic");
        const choices = element.tagName === "SELECT" ? [...(element as HTMLSelectElement).options].filter(option => option.value).slice(0, 25).map(option => option.text) : [];
        if (!ids.has(element)) ids.set(element, ++nextId);
        const rightInset = element.tagName === "SELECT" || field.type === "number" ? 42 : 24;
        const parentRect = parent.getBoundingClientRect();
        const rtl = getComputedStyle(anchor).direction === "rtl";
        host.style.left = `${(rtl ? rect.left + rightInset - 24 : rect.right - rightInset) - parentRect.left + parent.scrollLeft - parent.clientLeft}px`;
        host.style.top = `${rect.top - parentRect.top + parent.scrollTop - parent.clientTop + (rect.height - 24) / 2}px`;
        // A fully visible target is required; never leave a half-clipped icon
        // at a viewport or nested scrolling edge. Re-evaluate during scroll.
        const bounds = host.getBoundingClientRect();
        let clipLeft = 0, clipTop = 0, clipRight = document.documentElement.clientWidth, clipBottom = document.documentElement.clientHeight;
        for (let ancestor: HTMLElement | null = parent; ancestor; ancestor = ancestor.parentElement) {
          const style = getComputedStyle(ancestor);
          const box = ancestor.getBoundingClientRect();
          if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) { clipLeft = Math.max(clipLeft,box.left+ancestor.clientLeft); clipRight = Math.min(clipRight,box.left+ancestor.clientLeft+ancestor.clientWidth); }
          if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) { clipTop = Math.max(clipTop,box.top+ancestor.clientTop); clipBottom = Math.min(clipBottom,box.top+ancestor.clientTop+ancestor.clientHeight); }
        }
        host.style.visibility = bounds.left >= clipLeft && bounds.right <= clipRight && bounds.top >= clipTop && bounds.bottom <= clipBottom ? "visible" : "hidden";
        // Stable help IDs take precedence over label matching, so translated
        // controls resolve to localized explanations without parsing display text.
        const helpId = element.getAttribute("data-help-id");
        const description = (helpId && describeHelpId(helpId, language))
          ?? describeControl(label, element.tagName === "SELECT" ? "select" : field.type, context || topic || "");
        const itemId = ids.get(element)!;
        result.push({ id: itemId, label, description, choices, host });
        // Retain the actual control element (not in state, to avoid React issues)
        helpControlMap.current.set(itemId, element as HTMLElement);
      });
      // Prune map entries for controls that no longer exist in this collection.
      const liveIds = new Set(result.map(item => item.id));
      for (const key of helpControlMap.current.keys()) {
        if (!liveIds.has(key)) helpControlMap.current.delete(key);
      }
      hosts.forEach((host, anchor) => { if (!seen.has(anchor)) { host.remove(); hosts.delete(anchor); anchor.removeAttribute("data-context-help-target"); anchor.style.removeProperty("--tradeos-help-padding"); marked.delete(anchor); } });
      const next = JSON.stringify(result.map(({ host, ...item }) => ({ ...item, connected: host.isConnected })));
      if (next !== signature.current) { signature.current = next; setItems(result); }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const observer = new MutationObserver(records => { if (records.some(record => !(record.target instanceof Element ? record.target : record.target.parentElement)?.closest("[data-app-help]"))) schedule(); });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "aria-hidden", "open", "class"] });
    const resize = new ResizeObserver(schedule); resize.observe(document.body);
    window.addEventListener("resize", schedule); window.addEventListener("scroll", schedule, true); schedule();
    return () => { observer.disconnect(); resize.disconnect(); cancelAnimationFrame(frame); hosts.forEach(host => host.remove()); parents.forEach((position, parent) => { parent.style.position = position; }); window.removeEventListener("resize", schedule); window.removeEventListener("scroll", schedule, true); marked.forEach(element => { element.removeAttribute("data-context-help-target"); element.style.removeProperty("--tradeos-help-padding"); }); helpControlMap.current.clear(); /* helpControl.current is intentionally preserved: it was captured at activation and is consumed by the dialog-close restoration. */ };
  }, [icons, isOpen, language]);
  const close = () => { if (tour !== null) { try { localStorage.setItem(`tradeos-guide-v1:${userId}`, "complete"); } catch {} } setSelected(null); setTour(null); setSearch(""); };
  const toggleIcons = () => setIcons(current => { try { localStorage.setItem(`tradeos-help-icons:${userId}`, current ? "hidden" : "visible"); } catch { /* Browser storage is optional. */ } return !current; });
  const complete = () => { suppressTutorial(userId); close(); };
  const iconLayer = icons && !isOpen ? items.filter(item => item.host.isConnected).map(item => createPortal(<button data-app-help type="button" aria-label={`${t('help.helpPrefix')} ${item.label}`} title={`${t('help.helpPrefix')} ${item.label}`} onClick={event => { event.preventDefault(); event.stopPropagation(); // Retain the actual associated control (not the portal button).
        // Retrieved from the ref map populated during field collection.
        const ctrl = helpControlMap.current.get(item.id) || null;
        helpControl.current = ctrl;
        setSelected(item); }} style={{ width: 24, height: 24, minWidth: 24, minHeight: 24, padding: 4, border: 0, background: "transparent", pointerEvents: "auto", display: "flex", alignItems: "center", justifyContent: "center" }}><span style={{ width: 14, height: 14, fontSize: 10, lineHeight: "12px" }} className="rounded-full border border-primary bg-background text-center font-semibold text-primary">?</span></button>, item.host, String(item.id))) : null;
  const openGuide = () => {
    const tips = new Map<string, ScreenTip>();
    document.querySelectorAll<HTMLElement>("[data-help-id]").forEach(element => {
      const id = element.getAttribute("data-help-id")!;
      const description = describeHelpId(id,language);
      if (description && element.getClientRects().length && !element.closest('[aria-hidden="true"], [hidden]')) tips.set(id,{ label:controlLabel(element), description });
    });
    setScreenTips([...tips.values()]); setSelected(null); setTour(0);
  };
  const controls = <div data-app-help className={controlsHost ? "flex flex-col gap-2" : "fixed bottom-3 left-3 z-[75] flex gap-2 rounded-lg border bg-background p-2 shadow-lg print:hidden"}><button type="button" onClick={openGuide} className="min-h-11 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus-visible:ring-2 focus-visible:ring-primary" aria-label={t('help.helpAndTutorial')}>{compactControls ? t('help.help') : t('help.helpAndTutorial')}</button>{!compactControls && <button type="button" aria-pressed={icons} onClick={toggleIcons} className="min-h-11 rounded-lg border px-3 py-2 text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary">{icons ? t('help.hideIcons') : t('help.showIcons')}</button>}</div>;
  return <div data-app-help className="print:hidden">
    <style>{"@media screen{[data-context-help-target]{padding-inline-end:var(--tradeos-help-padding,26px)!important}}@media print{[data-app-help],[data-app-help]::backdrop{display:none!important}}"}</style>
    {iconLayer}
    {controlsHost ? createPortal(controls, controlsHost) : controls}
    <dialog ref={dialog} aria-labelledby="tradeos-help-title" data-app-help onCancel={(e) => { e.preventDefault(); close(); }} className="m-auto max-h-[85dvh] w-[min(680px,94vw)] overflow-y-auto rounded-xl border border-border bg-background p-6 text-foreground shadow-xl backdrop:bg-black/40">
      <div className="flex items-start justify-between gap-4"><h2 id="tradeos-help-title" className="text-xl font-semibold">{selected?.label ?? topics[tour ?? 0].title}</h2><button type="button" aria-label={t('help.closeHelp')} onClick={close}>✕</button></div>
      <button type="button" aria-pressed={icons} onClick={toggleIcons} className="mt-4 min-h-11 rounded-lg border px-4 py-2 text-sm">{icons ? t('help.hideIcons') : t('help.showIcons')}</button>{selected ? <div className="mt-4 space-y-4"><p>{selected.description}</p>{selected.choices.length > 0 && <div><h3 className="font-medium">{t('help.availableChoices')}</h3><ul className="list-disc pl-5">{selected.choices.map((choice, index) => <li key={index}>{choice}</li>)}</ul><p className="mt-2 text-sm">{t('help.chooseValue')}</p></div>}<button type="button" className="underline" onClick={() => { setSelected(null); setTour(0); }}>{t('help.openTutorial')}</button></div> : <div className="mt-4 space-y-4">
        <p>{topics[tour ?? 0].description}</p><ol className="list-decimal space-y-3 pl-6">{topics[tour ?? 0].steps.map(step => <li key={step}>{step}</li>)}</ol>
        <div className="flex flex-wrap items-center gap-3"><button type="button" disabled={(tour ?? 0) === 0} onClick={() => setTour(value => Math.max(0, (value ?? 0) - 1))} className="rounded border px-3 py-2 disabled:opacity-40">{t('help.previous')}</button><span>{(tour ?? 0) + 1} / {topics.length}</span>{(tour ?? 0) < topics.length - 1 ? <button type="button" onClick={() => setTour(value => (value ?? 0) + 1)} className="rounded bg-primary px-3 py-2 text-primary-foreground">{t('help.next')}</button> : <button type="button" onClick={complete} className="rounded bg-primary px-3 py-2 text-primary-foreground">{t('help.finishTutorial')}</button>}<button type="button" onClick={complete} className="text-sm underline">{t('help.doNotShowAgain')}</button></div>
        {screenTips.length > 0 && <details><summary className="cursor-pointer font-medium">{navigationText("Help on this screen",language)}</summary><dl className="mt-3 space-y-3">{screenTips.map(tip => <div key={tip.label}><dt className="font-medium">{tip.label}</dt><dd className="text-sm text-muted-foreground">{tip.description}</dd></div>)}</dl></details>}
        <details><summary className="cursor-pointer font-medium">{t('help.findTopic')}</summary><input aria-label={t('help.searchTutorial')} value={search} onChange={event => setSearch(event.target.value)} className="my-3 w-full rounded border bg-background p-2" placeholder={t('help.searchPlaceholder')} /><div className="flex flex-wrap gap-2">{topics.map((topic, index) => ({ topic, index })).filter(({ topic }) => `${topic.title} ${topic.description} ${topic.steps.join(" ")}`.toLowerCase().includes(search.toLowerCase())).map(({ topic, index }) => <button key={topic.title} type="button" className="rounded border p-2 text-sm" onClick={() => setTour(index)}>{topic.title}</button>)}</div></details>
      </div>}
    </dialog>
  </div>;
}
