"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { focusNextEntryField } from "./entry-navigation";
import { activeSuggestionIndex } from "./search-selection";
import { highlightSearchMatches, rankSearchResults, type SearchRankFields } from "@/lib/products/search-rank";
import { isBarcodeShaped } from "@/lib/invoices/scan-submit";
import { useSuggestionPlacement } from "@/components/search/useSuggestionPlacement";
import { useRegional } from "@/components/regional/RegionalProvider";

export function ProductSearchSelect({ value, onChange, products, label, searchPlaceholder, rankedFields, frequency, maxSuggestions = 12, onBarcodeEnter, focusSignal = 0, inputRef, onChoose, arrowCycle = false, onArrowBack, onArrowNext }: {
  value: string;
  onChange: (value: string) => void;
  products: Array<{ id: string; label: string }>;
  label?: string;
  searchPlaceholder?: string;
  /** Optional exact-barcode Enter hook (used by the sales surfaces'
   * find-product boxes): on Enter, the caller is offered the current text
   * first; when it returns true the text was an exact saved barcode and the
   * caller has added the product through its scan path, so suggestion
   * selection is skipped. Returning false keeps the dropdown behavior for
   * ordinary search text — but barcode-shaped text (see isBarcodeShaped)
   * never falls through to suggestion selection, because the ranker's
   * prefix/substring code matches would silently pick a stranger product.
   * Omitting the prop keeps the legacy behavior completely unchanged. */
  onBarcodeEnter?: (text: string) => boolean;
  /** Prebuilt id → structured rank fields, built by the caller in one pass and
   * memoized. When provided, suggestions are relevance-ranked with the shared
   * search contract (O(1) field lookup per candidate). Used for products and
   * for customers (shop name ranks as the code field, phone second, contact
   * person and city lowest). Omit only for lists without structured fields,
   * which keep the legacy label filter. */
  rankedFields?: Map<string, SearchRankFields>;
  /** Optional per-product sold-frequency (e.g. total quantity sold). Inside a
   * rank tier the most-sold product comes first; it never promotes a worse
   * tier. Omit it and the within-tier order stays alphabetical. */
  frequency?: (product: { id: string; label: string }) => number;
  /** Maximum options rendered in the popover; the ranking itself still scores
   * every candidate, so the top matches are always the most relevant ones. */
  maxSuggestions?: number;
  /** Bumping this focuses the search input (mirrors BarcodeInput's focusSignal). Callers that don't pass it are unaffected. */
  focusSignal?: number;
  /** Optional caller-owned ref to the search input, for synchronous focus
   * (e.g. a barcode box's afterScan hook) where waiting for a focusSignal
   * effect would lose a race with the box's own refocus. Callers that don't
   * pass it are unaffected. */
  inputRef?: RefObject<HTMLInputElement | null>;
  /** Return true when caller owns focus after a choice (POS customer step). */
  onChoose?: (id: string) => boolean;
  /** POS customer step: Walk-in is first in the list. ArrowUp/Down
   * only move the highlight in the open list — they never select or
   * close it (Umair 2026-12-29); typing filters by that keyword and
   * Enter selects the highlighted customer and proceeds. */
  arrowCycle?: boolean;
  /** POS arrow chain: ArrowLeft at the start of the text (or with no
   * search typed) goes back a step; ArrowRight with no search typed
   * goes to the next step. With a search typed, ArrowRight selects
   * the highlighted suggestion instead. */
  onArrowBack?: () => void;
  onArrowNext?: () => void;
}) {
  const listId = useId();
  const { t } = useRegional();
  const resolvedLabel = label ?? t('search.select.labelDefault');
  const resolvedPlaceholder = searchPlaceholder ?? t('search.select.placeholderDefault');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focusSignal > 0) input.current?.focus(); }, [focusSignal]);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState<string | null>(null);
  // A value set from outside (quick-add customer/product selected for the
  // user) must show its label: a leftover typed query (often "") would
  // otherwise keep the field looking empty while a record is selected.
  // Typing itself clears value to "", so only a non-empty change resets.
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    if (value) setQuery(null);
  }
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const selected = products.find(product => product.id === value);
  const rankedAll = useMemo(() => {
    if (!rankedFields) {
      const terms = (query ?? "").trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
      return products.filter(product => terms.every(term => product.label.toLocaleLowerCase().includes(term)));
    }
    return rankSearchResults(products, query ?? "", (product) => rankedFields.get(product.id) ?? { name: product.label }, frequency);
  }, [products, query, rankedFields, frequency]);
  // Progressive browsing: the panel stays compact, but capped results remain
  // discoverable via "Show more". The visible count resets whenever the
  // result set changes (derived during render, not in an effect).
  const [visibleCount, setVisibleCount] = useState(maxSuggestions);
  const [resetState, setResetState] = useState({ query, products, maxSuggestions });
  if (resetState.query !== query || resetState.products !== products || resetState.maxSuggestions !== maxSuggestions) {
    setResetState({ query, products, maxSuggestions });
    setVisibleCount(maxSuggestions);
  }
  const visibleMatches = rankedAll.slice(0, visibleCount);
  // Scanned-product highlight (2026-11-15): reopening a line whose product
  // sits beyond the first page of matches used to highlight the first
  // visible row instead — Enter then chose a stranger product. Keep the
  // chosen record in the visible list so it stays highlighted and Enter
  // selects it.
  const selectedProduct = value ? rankedAll.find(product => product.id === value) : undefined;
  const matches = selectedProduct && !visibleMatches.some(product => product.id === selectedProduct.id)
    ? [selectedProduct, ...visibleMatches]
    : visibleMatches;
  const activeIndex = activeSuggestionIndex(matches, value, active);
  const { anchorRef, placement, maxHeightPx } = useSuggestionPlacement(open);
  useLayoutEffect(() => {
    input.current?.setCustomValidity(selected ? "" : t('search.select.chooseFrom').replace('{label}', resolvedLabel.toLowerCase()));
  }, [selected, resolvedLabel, t]);
  useLayoutEffect(() => {
    // Keep the active option visible by scrolling the popover's own scroll
    // container only — never the page itself.
    if (!open) return;
    const popover = popoverRef.current;
    const active = document.getElementById(`${listId}-${activeIndex}`);
    if (!popover || !active) return;
    const popRect = popover.getBoundingClientRect();
    const optRect = active.getBoundingClientRect();
    if (optRect.top < popRect.top) {
      popover.scrollTop -= popRect.top - optRect.top;
    } else if (optRect.bottom > popRect.bottom) {
      popover.scrollTop += optRect.bottom - popRect.bottom;
    }
  }, [activeIndex, open, listId]);

  const choose = (id: string) => {
    onChange(id);
    setQuery(null);
    setOpen(false);
    setActive(null);
    if (onChoose?.(id)) return;
    requestAnimationFrame(() => {
      if (input.current && document.activeElement === input.current) focusNextEntryField(input.current);
    });
  };

  return <div ref={anchorRef} className="relative min-w-0">
    <input ref={node => { input.current = node; if (inputRef) inputRef.current = node; }} type="text" role="combobox" aria-label={resolvedLabel} aria-autocomplete="list"
      aria-expanded={open} aria-controls={listId} aria-activedescendant={open && matches.length ? `${listId}-${activeIndex}` : undefined}
      autoComplete="off" required placeholder={resolvedPlaceholder} value={query ?? selected?.label ?? ""}
      onFocus={event => { setActive(null); setOpen(true); if (query === null && selected) event.currentTarget.select(); }} onBlur={() => setOpen(false)}
      onChange={event => {
        // Typing over the selected record's label (e.g. the customer
        // box showing "Walk-in Customer") searches by the typed
        // keyword alone, never label+letter, which matched nobody.
        let text = event.target.value;
        if (query === null && selected && text !== selected.label) {
          if (text.startsWith(selected.label)) text = text.slice(selected.label.length);
          else if (text.endsWith(selected.label)) text = text.slice(0, -selected.label.length);
        }
        setQuery(text); setOpen(true); setActive(0); if (value) onChange("");
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault(); event.stopPropagation();
          // Highlight only: the list stays open and nothing is
          // selected until Enter (Umair 2026-12-29). This replaced
          // the arrowCycle auto-switch, which closed the customer
          // list on the first ArrowDown.
          const direction = event.key === "ArrowDown" ? 1 : -1;
          setActive(open ? activeSuggestionIndex(matches, value, activeIndex + direction) : null);
          setOpen(true);
        } else if (event.key === "Enter" && !event.shiftKey) {
          const typing = query !== null && query.trim() !== "" && query !== selected?.label;
          if (arrowCycle && !typing && value && selected && !open) {
            event.preventDefault(); event.stopPropagation();
            if (!event.repeat) choose(value);
            return;
          }
          if (!event.repeat && onBarcodeEnter) {
            const text = (query ?? "").trim();
            if (text && onBarcodeEnter(text)) {
              event.preventDefault(); event.stopPropagation();
              setQuery(null); setOpen(false); setActive(null);
              return;
            }
            if (text && isBarcodeShaped(text)) {
              // Barcode-shaped text that did not resolve to an exact saved
              // barcode must never fall through to suggestion selection:
              // the ranker awards prefix/substring code matches, so Enter
              // would silently add a different product (BUG 1). The caller
              // has already surfaced the not-found error through its scan
              // path; swallow the Enter and let the cashier correct the
              // code or pick from the dropdown deliberately.
              event.preventDefault(); event.stopPropagation();
              return;
            }
          }
          if (open) {
            event.preventDefault(); event.stopPropagation();
            if (!event.repeat && matches[activeIndex]) choose(matches[activeIndex].id);
            else input.current?.reportValidity();
          }
        } else if (event.key === "ArrowRight" && (onArrowNext || arrowCycle)) {
          const typing = query !== null && query.trim() !== "" && query !== selected?.label;
          if (typing && open && matches[activeIndex]) {
            event.preventDefault(); event.stopPropagation();
            if (!event.repeat) choose(matches[activeIndex].id);
          } else if (!typing) {
            event.preventDefault(); event.stopPropagation();
            if (arrowCycle && value && selected && matches[activeIndex]?.id === value) choose(value);
            else if (arrowCycle && open && matches[activeIndex]) choose(matches[activeIndex].id);
            else onArrowNext?.();
          }
        } else if (event.key === "ArrowLeft" && onArrowBack) {
          const typing = query !== null && query.trim() !== "" && query !== selected?.label;
          const atStart = event.currentTarget.selectionStart === 0 && event.currentTarget.selectionEnd === 0;
          if (!typing || atStart) {
            event.preventDefault(); event.stopPropagation();
            onArrowBack();
          }
        } else if (event.key === "Escape") {
          // Popup open: close it and swallow the key, as before. Popup
          // already closed: let Escape bubble so an invoice-line
          // container can skip an empty line with it.
          if (open) { event.preventDefault(); event.stopPropagation(); setOpen(false); }
        }
      }} className="w-full rounded border border-input px-3 py-2 focus:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
    {open && <div ref={popoverRef} className={`absolute left-0 right-0 z-50 overflow-y-auto rounded border border-border bg-card shadow-lg ${placement === "below" ? "top-full mt-1" : "bottom-full mb-1"}`} style={{ maxHeight: maxHeightPx }}>
      <ul id={listId} role="listbox" aria-label={t('search.footer.listSuggestions').replace('{label}', resolvedLabel)}>
        {matches.map((product, index) => <li key={product.id} id={`${listId}-${index}`} role="option" aria-selected={index === activeIndex}
          data-suggestion-id={product.id}
          onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => choose(product.id)}
          className={`flex min-h-11 cursor-pointer items-center px-3 py-2 text-sm ${index === activeIndex ? "bg-primary/10 text-primary" : "text-foreground"}`}>
          {highlightSearchMatches(product.label, query ?? "").map((segment, segmentIndex) =>
            segment.match ? (
              <mark key={segmentIndex} className="rounded-sm bg-primary/10 px-px text-inherit">{segment.text}</mark>
            ) : (
              <span key={segmentIndex}>{segment.text}</span>
            ),
          )}
        </li>)}
      </ul>
      {!matches.length && <p role="status" className="px-3 py-3 text-sm text-muted-foreground">{t('search.select.noMatches')}</p>}
      {rankedAll.length > matches.length && matches.length > 0 && (
        <div className="border-t border-border">
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setVisibleCount((count) => count + maxSuggestions)}
            className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm text-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span>
              Showing {matches.length} of {rankedAll.length} matches — <span className="underline">Show more</span>
            </span>
          </button>
        </div>
      )}
    </div>}
  </div>;
}
