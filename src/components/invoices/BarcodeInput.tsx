"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useRegional } from "@/components/regional/RegionalProvider";

export function BarcodeInput({ value, onChange, onScan, canAutoSubmit, disabled, autoFocus = false, label, focusSignal = 0, clearSignal = 0, afterScan, compact = false, onArrowNext }: { value?: string; onChange?: (value: string) => void; onScan: (value: string) => unknown; /** Optional exact-match gate for the scanner auto-detect timer: when
   * provided, a paused burst is submitted only if it returns true for the
   * current text. A mid-burst pause can leave a partial code in the field;
   * submitting that prefix used to add (or error on) the wrong thing, so
   * auto-detect now validates before submitting and otherwise waits for
   * Enter / more input. Manual Enter and the button are never gated. */
  canAutoSubmit?: (value: string) => boolean; disabled?: boolean; autoFocus?: boolean; label?: string; focusSignal?: number; /** Bumping this erases the box (used for the next-sale reset after a receipt closes). Callers that don't pass it are unaffected. */
  clearSignal?: number; /** Runs after every accepted or duplicate scan (not after a rejected code), so a keyboard-walk parent can advance focus past the barcode box — whose own Enter handler stops propagation and would otherwise swallow the walk. Callers that don't pass it are unaffected. */
  afterScan?: () => void; compact?: boolean; onArrowNext?: () => void }) {
  const { t } = useRegional();
  const fieldId = useId();
  const displayLabel = label ?? t('barcode.scanBarcode');
  const [localValue, setLocalValue] = useState(""); const input = useRef<HTMLInputElement>(null);
  const text = value ?? localValue;
  // Track input timing for scanner auto-detection (scanners type fast, humans type slow)
  const lastInputTime = useRef<number>(0);
  const inputTimer = useRef<NodeJS.Timeout | null>(null);
  // The last code actually submitted. The field now KEEPS the scanned code
  // visible, so without this guard a slow pause (auto-detect fires) followed
  // by the scanner's Enter would submit the same code twice. Any edit to
  // the field clears the marker, so deliberately re-entering the same code
  // (a second unit of the same product) still submits.
  const lastSubmitted = useRef<string | null>(null);
  
  useEffect(() => { if (focusSignal > 0 && !disabled) input.current?.focus(); }, [focusSignal, disabled]);
  useEffect(() => {
    if (clearSignal > 0) {
      setLocalValue("");
      if (input.current) input.current.value = "";
      lastSubmitted.current = null;
    }
  }, [clearSignal]);
  // Cleanup timer on unmount
  useEffect(() => { return () => { if (inputTimer.current) clearTimeout(inputTimer.current); }; }, []);
  
  const change = (value: string) => {
    if (value !== lastSubmitted.current) lastSubmitted.current = null;
    setLocalValue(value);
    onChange?.(value);
    
    // Auto-detect scanner: if input is rapid (>3 chars in <100ms) and then pauses,
    // likely a scanner without Enter suffix. Trigger scan after 150ms pause.
    const now = Date.now();
    const timeSinceLastInput = now - lastInputTime.current;
    lastInputTime.current = now;
    
    if (inputTimer.current) clearTimeout(inputTimer.current);
    
    // Only auto-trigger if: rapid input (scanner-like) AND sufficient length
    if (timeSinceLastInput < 100 && value.trim().length >= 4) {
      inputTimer.current = setTimeout(() => {
        // Double-check the value hasn't changed (user didn't keep typing)
        const currentText = input.current?.value ?? "";
        if (currentText.trim() === value.trim() && currentText.trim().length >= 4) {
          // A burst that paused mid-code leaves a partial prefix here. When
          // the caller provides an exact-match gate, only a complete code
          // may auto-submit; a partial one waits for the rest of the burst
          // or for Enter instead of being submitted as-is.
          if (canAutoSubmit && !canAutoSubmit(currentText.trim())) return;
          scan();
        }
      }, 150);
    }
  };
  const scan = () => {
    if (inputTimer.current) clearTimeout(inputTimer.current);
    // Read the live input value rather than the render-captured state: the
    // rapid-detect timer fires from an earlier render whose state lags one
    // keystroke behind the DOM it validated against, which used to submit
    // the scanned code with its last character missing.
    const scanned = (input.current?.value ?? text).trim();
    if (!scanned || disabled) return;
    if (scanned === lastSubmitted.current) {
      // Same code already submitted and untouched since — a duplicate
      // trigger (auto-detect + Enter), not a new scan. When the parent
      // owns post-scan focus (afterScan), defer to it: the box's own
      // refocus here used to yank focus back out of the customer picker
      // / line field the accepted scan had routed it to, defeating the
      // 2b walk. Parents without afterScan keep the old box focus.
      if (afterScan) { afterScan(); return; }
      input.current?.focus();
      if (value === undefined) input.current?.select();
      return;
    }
    const outcome = onScan(scanned);
    if (outcome === false || outcome === null) {
      // The parent rejected the code (no product was added). The marker is
      // set only on a confirmed add: arming it here used to poison the
      // field, swallowing an immediate rescan of the same code — e.g. the
      // cashier fixing the problem and scanning the item again — as if it
      // were a duplicate trigger.
      input.current?.focus();
      return;
    }
    lastSubmitted.current = scanned;
    input.current?.focus();
    // Uncontrolled mode: keep the scanned code visible as cashier
    // confirmation, selected so the next scan or keystroke replaces it
    // instead of appending to it. Controlled parents own the value and
    // keep their existing behavior untouched.
    if (value === undefined) input.current?.select();
    afterScan?.();
  };
  return <div className="space-y-3" data-help-topic="barcode">
    <label htmlFor={fieldId} className="block text-sm font-semibold">{displayLabel}</label>
    <div className="flex flex-col gap-2 sm:flex-row">
      <input id={fieldId} ref={input} value={text} autoFocus={autoFocus} disabled={disabled} type="text" autoComplete="off" spellCheck={false} maxLength={200} placeholder={t('barcode.placeholder')} onChange={event => change(event.target.value)} onKeyDown={event => { if ((event.key === "ArrowRight" || event.key === "ArrowDown") && onArrowNext && !text) { event.preventDefault(); onArrowNext(); } else if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); scan(); } }} className="min-h-11 min-w-0 flex-1 rounded-lg border border-input bg-card px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      <button type="button" disabled={disabled || !text.trim()} onClick={scan} className="workspace-button-secondary disabled:opacity-40">{t('barcode.useBarcode')}</button>
      <button type="button" disabled={disabled} onClick={() => input.current?.focus()} className="workspace-button-secondary">{t('barcode.readyToScan')}</button>
    </div>
    {!compact && <details className="text-xs text-muted-foreground"><summary className="min-h-8 cursor-pointer py-1 font-medium">{t('barcode.guidance')}</summary><p className="max-w-3xl py-2 leading-relaxed">{t('barcode.helpText')}</p></details>}
  </div>;
}
