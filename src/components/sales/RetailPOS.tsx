"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent as ReactChangeEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ScanLine } from "lucide-react";
import { BarcodeInput } from "@/components/invoices/BarcodeInput";
import { useScannerCapture } from "@/components/invoices/scanner-capture";
import { ProductSearchSelect } from "@/components/invoices/ProductSearchSelect";
import { clearPosPaymentEnter, isSamePosPaymentEnter } from "@/components/invoices/entry-navigation";
import { buildCustomerSuggestionData } from "@/components/search/suggestion-items";
import { type BarcodeLine } from "@/lib/invoices/barcode";
import { hasExactBarcodeMatch, isBarcodeShaped } from "@/lib/invoices/scan-submit";
import type { Product, Customer } from "@/lib/tradeos/types";
import type { SearchRankFields } from "@/lib/products/search-rank";
import { validateSaleDraft } from "@/lib/sales/sale-draft";
import { heldSaleCurrencyStatus, loadHeldSales, parseHeldSales, stampLegacyHeldSales, type HeldSale } from "@/lib/sales/held-sales";
import { basketTemplateCurrencyStatus, parseBasketTemplates, stampLegacyBasketTemplates, type BasketTemplate } from "@/lib/sales/basket-templates";
import { DEFAULT_DRAWER_SETTINGS, readDrawerSettings, writeDrawerSettings, type DrawerSettings } from "@/lib/print/drawer-settings";
import { hasDrawerSerial, hasDrawerUsb } from "@/lib/print/drawer-transport";
import { isNoSaleReasonValid, NO_SALE_REASON_CODES, type NoSaleReasonCode } from "@/lib/sales/drawer-gate";
import type { MessageKey } from "@/lib/regional/messages";
import { useRegional } from "@/components/regional/RegionalProvider";
import { formatBooksMoney, formatTime, getActiveBooksCurrency, toDateInputValue } from "@/lib/tradeos/formatters";
import { hasSubunit, subunitPriceFromMain } from "@/lib/tradeos/units";

export type CounterSale = {
  lines: BarcodeLine[]; customerId: string | null; date: string;
  paymentType: "cash" | "card" | "credit"; discount: string; discountType: "flat" | "percent"; tax: string; taxType?: "flat" | "percent"; wholesale?: boolean;
  /** Cash tender typed in the Cash Received box ("" when none typed). Held + restored exactly. */
  cashReceived?: string;
  /** Scan-unit preference in force for this sale. Held + restored exactly. */
  scanUnit?: "main" | "subunit";
  /** Free-text sale note ("" when none written). Held + restored exactly; saved with the sale. */
  notes?: string;
};


const NO_SALE_REASON_KEYS: Record<NoSaleReasonCode, MessageKey> = {
  "making-change": "drawer.reasonMakingChange",
  "counting-drawer": "drawer.reasonCounting",
  "pay-in": "drawer.reasonPayIn",
  "pay-out": "drawer.reasonPayOut",
  "other": "drawer.reasonOther",
};

export function RetailPOS({ scope, sale, products, customers, busy, owner, productNameFallback, staffDirectSale = false, walkInState = "idle", onRetryWalkIn, cashReceived, focusSignal, clearSignal = 0, onScan, onAdd, onUnit, onCustomer, onQuickAddCustomer, onLine, onRemove, onSave, onCashReceived, onDiscount, onDiscountType, onNotes, onAdvanced, onRestore, onClear, onPaymentType, drawerNoSaleAllowed = false, onDrawerNoSale, onDrawerTestOpen, onDrawerConnect, onCustomizeReceipt, paymentAccountSlot, wholesaleMode = false, onWholesaleMode, onTax, onTaxType, invoiceNumberPreview, onSaleDate }: {
  scope: string; sale: CounterSale; products: Product[]; customers: Customer[]; busy: boolean; owner: boolean;
  /** Names of products scanned/added while the products list was stale:
   * a line whose product is missing from `products` shows its scanned
   * name instead of "Product unavailable". */
  productNameFallback?: Record<string, string>;
  /** Staff sale under the owner's "direct" setting: saves like an owner
   * sale instead of going to the approval pipeline, so the primary action
   * is labelled Pay & Save. Owner/admin sales never need this flag. */
  staffDirectSale?: boolean;
  /** Walk-in customer preparation state from the parent. When it failed,
   * the payment bar explains the blocked save and offers a retry instead
   * of leaving Pay & Save silently disabled. */
  walkInState?: "idle" | "preparing" | "failed";
  onRetryWalkIn?: () => void;
  scanUnit: "main" | "subunit"; cashReceived: string; focusSignal: number; /** Bumped by the parent when a receipt closes, so the barcode box erases for the next sale. */
  clearSignal?: number; onScan: (code: string, options?: { reportNotFound?: boolean }) => string | null; onAdd: (id: string) => void;
  onUnit: (unit: "main" | "subunit") => void; onCustomer: (id: string) => void;
  /** Phase C (user-visit UX): opens the parent's quick-add customer
   * dialog. Optional so older call sites keep working. */
  onQuickAddCustomer?: () => void;
  onLine: (index: number, field: keyof BarcodeLine, value: string) => void; onRemove: (index: number) => void;
  onSave: (cashReceivedOverride?: string, autoPrintReceipt?: boolean) => void; onCashReceived: (amount: string) => void;
  onDiscount: (amount: string) => void; onDiscountType: (type: "flat" | "percent") => void;
  onNotes: (value: string) => void;
  onAdvanced: () => void; onRestore: (sale: CounterSale) => void; onClear: () => void;
  /** Tender switch for the payment bar: Cash / Card. Credit stays
   * selectable in the full invoice form and is shown as the active
   * tender here when it is already chosen. */
  onPaymentType: (type: "cash" | "card" | "credit") => void;
  /** Cash drawer: whether this user may open the drawer outside a sale
   * (owner/admin always; staff only with the owner's setting — the
   * parent computes the gate). The Open drawer button renders only
   * when onDrawerNoSale is provided. */
  drawerNoSaleAllowed?: boolean;
  onDrawerNoSale?: (reason: { reasonCode: NoSaleReasonCode; reasonNote: string | null }) => void;
  /** Test Open from the till's drawer settings (setup diagnostics;
   * recorded as a test event, never counted as a No Sale). */
  onDrawerTestOpen?: () => void;
  /** Pair the direct-route printer (user gesture). Resolves false when
   * pairing was cancelled or is unavailable on this browser. */
  onDrawerConnect?: (route: "serial" | "usb") => Promise<boolean>;
  /**
   * Opens the receipt template customizer with a sample receipt, so the
   * counter receipt can be set up before the first sale. Rendered only
   * when provided; the saved template applies to the next sale's dialog.
   * A plain button, so it never joins the Enter-key walk.
   */
  onCustomizeReceipt?: () => void;
  paymentAccountSlot?: ReactNode;
  /** Wholesale mode (Umair 2026-12-28): same POS screen, toggle adds
   * Credit payment, bonus lines, sale date + invoice number. No
   * separate wholesale section/screen. */
  wholesaleMode?: boolean;
  onWholesaleMode?: (on: boolean) => void;
  onTax?: (value: string) => void;
  onTaxType?: (type: "flat" | "percent") => void;
  invoiceNumberPreview?: string;
  onSaleDate?: (date: string) => void;
}) {
  const [held, setHeld] = useState<HeldSale[]>([]);
  const [heldOpen, setHeldOpen] = useState(false);
  const [discardTarget, setDiscardTarget] = useState<HeldSale | null>(null);
  const [templates, setTemplates] = useState<BasketTemplate[]>([]);
  const [templateName, setTemplateName] = useState("");
  const [storedSearch, setStoredSearch] = useState("");
  const [storageReady, setStorageReady] = useState(false);
  const [notice, setNotice] = useState("");
  // Cash drawer, per till: settings persist in browser storage keyed by
  // scope (drawer-settings seam); the parent reads the same store when
  // a cash event completes, so this state only drives the settings UI.
  const [drawerSettings, setDrawerSettings] = useState<DrawerSettings>(DEFAULT_DRAWER_SETTINGS);
  const [noSaleOpen, setNoSaleOpen] = useState(false);
  const [noSaleReason, setNoSaleReason] = useState<NoSaleReasonCode>("making-change");
  const [noSaleNote, setNoSaleNote] = useState("");
  const [drawerDirectAvailable, setDrawerDirectAvailable] = useState(false);
  const [drawerConnectState, setDrawerConnectState] = useState<"idle" | "connected" | "failed">("idle");
  const [searchKey, setSearchKey] = useState(0);
  const [focusQuantityFor, setFocusQuantityFor] = useState<number | null>(null);
  // Umair POS flow (2026-12-28): first product in a fresh tab asks
  // customer next, then returns to that line's unit/quantity. Later
  // products go straight to their line.
  const customerStepPending = useRef(false);
  const customerStepDone = useRef(false);
  useEffect(() => { if (!sale.lines.length) { customerStepPending.current = false; customerStepDone.current = false; } }, [sale.lines.length]);
  // Barcode auto-focus must survive the walk-in preparation: the barcode
  // box mounts disabled while the walk-in customer is being prepared, so
  // the mount-time autoFocus can never land, and nothing refocused it
  // afterwards — the cashier had to click Barcode before scanning. When
  // preparation finishes (preparing → idle), focus the barcode box so
  // Sales opens scan-ready, as the keyboard chain requires.
  const prevWalkInState = useRef(walkInState);
  useEffect(() => {
    const prev = prevWalkInState.current;
    prevWalkInState.current = walkInState;
    if (prev !== "preparing" || walkInState !== "idle") return;
    const box = document.querySelector("[data-pos-barcode-box] input");
    if (box instanceof HTMLInputElement) { box.focus(); box.select(); }
  }, [walkInState]);
  // Product selector options + rank fields, built in one pass and memoized so
  // the selector neither rebuilds nor re-ranks on parent renders.
  const productOptions = useMemo(
    () => products.map((p) => ({ id: String(p.id), label: [p.name, p.sku, p.barcode].filter(Boolean).join(" — ") })),
    [products]
  );
  const productRankFields = useMemo(() => {
    const map = new Map<string, SearchRankFields>();
    for (const p of products) map.set(String(p.id), { name: p.name, sku: p.sku, barcode: p.barcode });
    return map;
  }, [products]);
  // Customer picker rank fields: shop name ranks as the code field, phone
  // second, contact person / city lowest — same shared contract as products.
  const customerRankFields = useMemo(
    () => buildCustomerSuggestionData(customers).rankFields,
    [customers],
  );
  // Memoized: the customer option array must keep its identity across
  // unrelated parent rerenders, or the picker's "Show more" expansion
  // collapses when the parent re-renders.
  const customerOptions = useMemo(
    () => [...customers]
      .sort((a, b) => Number(/walk[- ]?in/i.test(b.customer_name)) - Number(/walk[- ]?in/i.test(a.customer_name)))
      .map((c) => ({ id: c.id, label: [c.customer_name, c.shop_name, c.phone].filter(Boolean).join(" — ") })),
    [customers],
  );
  const { t } = useRegional();
  useEffect(() => {
    try { setDrawerSettings(readDrawerSettings(localStorage, scope)); } catch { setDrawerSettings(DEFAULT_DRAWER_SETTINGS); }
    // Loaded once per scope, like the held-sales store above.
  }, [scope]);
  useEffect(() => {
    setDrawerDirectAvailable(drawerSettings.route === "serial" ? hasDrawerSerial() : hasDrawerUsb());
    setDrawerConnectState("idle");
  }, [drawerSettings.route]);
  const updateDrawerSettings = (next: DrawerSettings) => {
    setDrawerSettings(next);
    try { writeDrawerSettings(localStorage, scope, next); } catch { /* in-session settings still apply */ }
  };
  const openNoSaleDialog = () => {
    if (!drawerNoSaleAllowed) { setNotice(t("drawer.notAllowed")); return; }
    setNoSaleReason("making-change");
    setNoSaleNote("");
    setNoSaleOpen(true);
  };
  const confirmNoSale = () => {
    if (!isNoSaleReasonValid({ reasonCode: noSaleReason, reasonNote: noSaleNote })) return;
    onDrawerNoSale?.({ reasonCode: noSaleReason, reasonNote: noSaleNote.trim() || null });
    setNoSaleOpen(false);
  };
  const connectDrawer = async () => {
    if (!onDrawerConnect || drawerSettings.route === "print") return;
    setDrawerConnectState("idle");
    const ok = await onDrawerConnect(drawerSettings.route);
    setDrawerConnectState(ok ? "connected" : "failed");
  };
  const holdLock = useRef(false);
  const storageKey = `tradeos-pos-held-v1:${scope}`;
  const templateStorageKey = `tradeos-pos-baskets-v1:${scope}`;
  // Strict read for the hold/resume write paths: corruption there must
  // refuse, never guess. The mount load below uses the recovering loader.
  const readHeld = (): HeldSale[] => parseHeldSales(localStorage.getItem(storageKey));
  const readTemplates = (): BasketTemplate[] => parseBasketTemplates(localStorage.getItem(templateStorageKey));
  const persistTemplates = (next: BasketTemplate[]) => {
    try {
      localStorage.setItem(templateStorageKey, JSON.stringify(next));
      setTemplates(next);
      return true;
    } catch {
      setNotice(t("pos.basketTemplatesSaveFailed"));
      return false;
    }
  };
  useEffect(() => {
    // A corrupt held-sales value must not brick Hold for this browser
    // profile: the loader quarantines it under a backup key and starts
    // from an empty list. Whatever happens — including storage being
    // unavailable at all — storageReady is set, so the Hold button is
    // never silently disabled forever; a genuine storage failure then
    // surfaces through the hold action's own notice.
    let heldFailed = false;
    try {
      const loaded = loadHeldSales(localStorage, storageKey);
      // Stamp pre-stamping (legacy) rows with the books currency in
      // force now — the currency their amounts are denominated in —
      // so a later books switch marks them stale instead of letting
      // them resume under the new currency. Best-effort persist: the
      // in-memory stamps still guard this session if storage refuses.
      const backfill = stampLegacyHeldSales(loaded.sales, getActiveBooksCurrency());
      if (backfill.stamped) {
        try { localStorage.setItem(storageKey, JSON.stringify(backfill.rows)); } catch { /* in-memory stamps still apply */ }
      }
      setHeld(backfill.rows);
      heldFailed = loaded.quarantined;
    } catch { heldFailed = true; setHeld([]); }
    try {
      // Same stamp backfill as held sales above: a pre-stamping
      // template's prices are denominated in the books currency in
      // force now, so stamp it at load — a later books switch then
      // marks it stale instead of letting it load under the new label.
      const templateBackfill = stampLegacyBasketTemplates(readTemplates(), getActiveBooksCurrency());
      if (templateBackfill.stamped) {
        try { localStorage.setItem(templateStorageKey, JSON.stringify(templateBackfill.rows)); } catch { /* in-memory stamps still apply */ }
      }
      setTemplates(templateBackfill.rows);
    } catch { setTemplates([]); }
    if (heldFailed) setNotice(t("pos.heldLoadFailed"));
    setStorageReady(true);
    // The component is keyed by account and business; storage is loaded once per scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);
  useEffect(() => { if (!sale.lines.length) { onCashReceived(""); holdLock.current = false; } }, [sale.lines.length, onCashReceived]);
  useEffect(() => {
    if (focusQuantityFor === null) return;
    const frame = requestAnimationFrame(() => {
      const field = Array.from(document.querySelectorAll<HTMLInputElement>(`[data-pos-quantity="${focusQuantityFor}"]`)).find(input => input.getClientRects().length > 0);
      if (field) { field.focus(); field.select(); setFocusQuantityFor(null); }
    });
    return () => cancelAnimationFrame(frame);
  }, [focusQuantityFor, sale.lines.length]);
  // Scan-focus for two-unit products: the unit select is the first stop
  // after a scan (it auto-opens on keyboard focus, like the discount-type
  // selects), and picking the unit advances to Quantity. One-unit
  // products skip it and land on Quantity directly.
  const [focusUnitFor, setFocusUnitFor] = useState<number | null>(null);
  useEffect(() => {
    if (focusUnitFor === null) return;
    const frame = requestAnimationFrame(() => {
      const field = Array.from(document.querySelectorAll<HTMLSelectElement>(`[data-pos-unit="${focusUnitFor}"]`)).find(select => select.getClientRects().length > 0);
      if (field) { field.focus(); setFocusUnitFor(null); }
    });
    return () => cancelAnimationFrame(frame);
  }, [focusUnitFor, sale.lines.length]);
  useEffect(() => {
    if (!sale.lines.length) return;
    const warn = (event: Event) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("aankh:before-install-update", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("aankh:before-install-update", warn);
    };
  }, [sale.lines.length]);
  // One scan path for every way a barcode can arrive (barcode box, global
  // scanner capture, find-product Enter): the parent adds the line through
  // the shared scan choke point, then focus moves to that line's quantity
  // field. Scan adds merge on the product alone, so the line lookup is by
  // product only — the line a scan landed on may carry a different unit
  // mode than the ambient scanUnit.
  const handleScannedCode = (code: string, options?: { reportNotFound?: boolean }): boolean => {
    const productId = onScan(code, options);
    if (!productId) return false;
    const lineIndex = sale.lines.findIndex(line => String(line.product_id) === productId);
    const targetIndex = lineIndex >= 0 ? lineIndex : sale.lines.length;
    // Unit-first scan focus: a two-unit product stops at its Unit select
    // (which pops open on keyboard focus); a one-unit product skips it
    // and lands on Quantity directly.
    const product = products.find(item => String(item.id) === productId);
    if (!sale.lines.length && !customerStepDone.current) {
      customerStepPending.current = true;
      requestAnimationFrame(() => focusVisible("[data-pos-customer] input"));
    } else if (product && hasSubunit(product)) setFocusUnitFor(targetIndex);
    else setFocusQuantityFor(targetIndex);
    return true;
  };
  // Scanner-wedge capture, shared with the detailed invoice form (see
  // scanner-capture.ts). A wedge scanner "types" the code with inhumanly
  // even, tiny gaps and finishes with Enter. When focus sits on a sale
  // line field (quantity, price, discount value, discount type), on bare
  // page, a button, or a checkbox, a rapid burst ending in Enter is a
  // scan: it is routed through the scan handler instead of landing in
  // the focused field, and focus then moves to the new line's quantity
  // — so a cashier can scan product after product without clicking.
  // Previously only quantity fields were covered, so a scan arriving
  // after Quantity Enter (focus in Price, discount type, or discount
  // value) typed the barcode into that field and added nothing.
  useScannerCapture({
    disabled: busy,
    identifyField: (target) => {
      if (target instanceof HTMLInputElement) {
        if (target.dataset.posQuantity !== undefined) return { kind: "quantity", index: Number(target.dataset.posQuantity) };
        if (target.dataset.posPrice !== undefined) return { kind: "price", index: Number(target.dataset.posPrice) };
        if (target.dataset.posDiscountValue !== undefined) return { kind: "discount", index: Number(target.dataset.posDiscountValue) };
        if (target.dataset.posCashReceived !== undefined) return { kind: "cashReceived" };
        if (target.dataset.posInvoiceDiscount !== undefined) return { kind: "invoiceDiscount" };
      }
      if (target instanceof HTMLSelectElement) {
        if (target.dataset.posUnit !== undefined) return { kind: "unit", index: Number(target.dataset.posUnit) };
        if (target.dataset.posDiscountType !== undefined) return { kind: "discountType", index: Number(target.dataset.posDiscountType) };
        if (target.dataset.posInvoiceDiscountType !== undefined) return { kind: "invoiceDiscountType" };
        if (target.dataset.posScanUnit !== undefined) return { kind: "scanUnit" };
      }
      return null;
    },
    restoreField: (field, value) => {
      switch (field.kind) {
        case "quantity":
        case "price":
        case "discount":
        case "discountType":
        case "unit":
          onLine(field.index ?? 0, field.kind === "price" ? "selling_price" : field.kind === "discountType" ? "discount_type" : field.kind === "unit" ? "unit_mode" : field.kind, value);
          return;
        case "cashReceived":
          onCashReceived(value);
          return;
        case "invoiceDiscount":
          onDiscount(value);
          return;
        case "invoiceDiscountType":
          onDiscountType(value as "flat" | "percent");
          return;
        case "scanUnit":
          onUnit(value as "main" | "subunit");
          return;
        default:
          return;
      }
    },
    handleScan: handleScannedCode,
  });
  const persist = (rows: HeldSale[]) => {
    try { localStorage.setItem(storageKey, JSON.stringify(rows)); setHeld(rows); return true; }
    catch { setNotice(t("pos.storageFull")); return false; }
  };
  const hold = () => {
    if (holdLock.current || busy || !sale.lines.length || !storageReady) return;
    let latest: HeldSale[];
    try { latest = readHeld(); } catch { setNotice(t("pos.heldReadFailedOpen")); return; }
    if (latest.length >= 50) { setNotice(t("pos.heldLimit")); return; }
    holdLock.current = true;
    if (persist([...latest, { id: crypto.randomUUID(), savedAt: new Date().toISOString(), currency: getActiveBooksCurrency(), sale }])) { onClear(); setHeldOpen(true); setNotice(t("pos.saleHeld")); }
    else holdLock.current = false;
  };
  const resume = (row: HeldSale) => {
    if (sale.lines.length || busy) return;
    try {
      const latest = readHeld();
      const saved = latest.find(item => item.id === row.id);
      if (!saved) { setHeld(latest); setNotice(t("pos.alreadyResumed")); return; }
      // Currency guard: a sale held before a books-currency switch is
      // denominated in the old currency (browser storage is never
      // converted). Block the resume and keep the row untouched —
      // resuming would book old-currency amounts under the new label.
      if (heldSaleCurrencyStatus(saved, getActiveBooksCurrency()) === "stale") {
        setNotice(t("pos.heldCurrencyMismatch").replace("{held}", String(saved.currency)).replace("{books}", getActiveBooksCurrency()));
        return;
      }
      if (persist(latest.filter(item => item.id !== row.id))) { onRestore(saved.sale); setNotice(t("pos.saleResumed")); }
    } catch { setNotice(t("pos.heldReadFailedUnchanged")); }
  };
  // Discard one held sale: re-read storage first (another window may
  // already have resumed/discarded it), remove ONLY that row, and keep
  // every other held sale untouched. The row is confirmed in-app first
  // (discardTarget dialog below) — never window.confirm. Unlike resume,
  // discarding is allowed while a current sale is open: it touches no
  // basket state, only the held list.
  const discardHeld = (row: HeldSale) => {
    if (busy) return;
    try {
      const latest = readHeld();
      if (!latest.some(item => item.id === row.id)) { setHeld(latest); setDiscardTarget(null); setNotice(t("pos.heldAlreadyRemoved")); return; }
      if (persist(latest.filter(item => item.id !== row.id))) { setDiscardTarget(null); setNotice(t("pos.saleDiscarded")); }
    } catch { setDiscardTarget(null); setNotice(t("pos.heldReadFailedUnchanged")); }
  };
  const draftResult = validateSaleDraft({
    lines: sale.lines,
    invoiceDiscount: sale.discount,
    invoiceDiscountType: sale.discountType,
    taxRate: sale.tax,
    taxType: sale.taxType ?? "percent",
    paymentType: sale.paymentType,
    currency: getActiveBooksCurrency(),
    cashReceived,
    validateCash: owner,
    allowInvoiceAdjustments: owner,
  });
  const total = draftResult.amounts?.total ?? null;
  const fieldIssue = (field: "quantity" | "selling_price" | "discount" | "bonus", lineIndex: number) => draftResult.issues.find(issue => issue.field === field && issue.lineIndex === lineIndex)?.message;
  const bonusIssue = (lineIndex: number) => draftResult.issues.find(issue => issue.field === "bonus" && issue.lineIndex === lineIndex)?.message;
  const getSaleTotal = (draft: CounterSale) => validateSaleDraft({
    lines: draft.lines,
    invoiceDiscount: draft.discount,
    invoiceDiscountType: draft.discountType,
    taxRate: draft.tax,
    taxType: draft.taxType ?? "percent",
    paymentType: draft.paymentType,
    allowInvoiceAdjustments: true,
  }).amounts?.total ?? null;
  // Price transparency (Bug 2): when a line's price is exactly the
  // subunit price derived from its product's main price, say so under
  // the Price field — 1500 ÷ 10 per pack explains a "150" that is not
  // a truncation. An edited price no longer matches the derivation, so
  // the caption disappears rather than mislead.
  const subunitPriceCaption = (line: BarcodeLine, product: Product | undefined): string | null => {
    if (line.unit_mode !== "subunit" || !product) return null;
    const pack = Number(product.units_per_pack);
    const main = Number(product.default_selling_price);
    if (!(pack > 0) || !(main > 0)) return null;
    if (String(subunitPriceFromMain(main, pack)) !== line.selling_price.trim()) return null;
    return t("pos.subunitCaption").replace("{money}", formatBooksMoney(main)).replace("{pack}", String(pack));
  };
  const saleRows = sale.lines.map((line, index) => {
    const product = products.find(item => String(item.id) === line.product_id);
    const lineTotal = draftResult.lineTotals[index];
    const fallbackName = line.product_id ? productNameFallback?.[line.product_id] : undefined;
    return { line, index, product, lineTotal, productName: product?.name ?? fallbackName ?? t("pos.productUnavailable"), subunitCaption: subunitPriceCaption(line, product) };
  });
  const quickCashPresets = total === null ? [] : [
    { label: t("pos.exactPreset"), value: total },
    { label: t("pos.roundPreset"), value: Math.ceil(total / 100) * 100 },
    { label: t("pos.add500Preset"), value: total + 500 },
    { label: t("pos.add1000Preset"), value: total + 1000 },
  ];
  const visibleHeld = held.filter(row => {
    const query = storedSearch.trim().toLowerCase();
    if (!query) return true;
    const customerName = customers.find(c => c.id === row.sale.customerId)?.customer_name ?? t("receipt.walkInCustomer");
    const productNames = row.sale.lines.map(line => products.find(p => String(p.id) === line.product_id)?.name ?? "").filter(Boolean).join(" ");
    const summary = [customerName, productNames, row.sale.paymentType, row.sale.notes ?? "", new Date(row.savedAt).toLocaleDateString(), getSaleTotal(row.sale) === null ? "unavailable" : String(getSaleTotal(row.sale)), row.id].join(" ").toLowerCase();
    return summary.includes(query);
  });
  const saveBasket = () => {
    if (!sale.lines.length) return;
    const name = templateName.trim() || `Basket ${new Date().toLocaleDateString()} ${formatTime(new Date(), { hour: "2-digit", minute: "2-digit" })}`;
    const existing = readTemplates();
    const next = [{ id: crypto.randomUUID(), name, sale, savedAt: new Date().toISOString(), currency: getActiveBooksCurrency() }, ...existing.filter(item => item.name !== name)].slice(0, 10);
    if (persistTemplates(next)) {
      setTemplateName("");
      setNotice(`Saved basket “${name}”. You can load it again from the basket library.`);
    }
  };
  const applyTemplate = (basket: BasketTemplate) => {
    if (sale.lines.length) return;
    // Currency guard, same rule as held-sale resume: re-read so a
    // template changed in another window is judged as stored, and
    // block a stale one — its prices belong to the old books currency
    // and were never converted. The template is kept exactly as stored.
    let current = basket;
    try { current = readTemplates().find(item => item.id === basket.id) ?? basket; } catch { /* judge the loaded row */ }
    if (basketTemplateCurrencyStatus(current, getActiveBooksCurrency()) === "stale") {
      setNotice(t("pos.basketCurrencyMismatch").replace("{held}", String(current.currency)).replace("{books}", getActiveBooksCurrency()));
      return;
    }
    onRestore(current.sale);
    setNotice(`Loaded basket “${current.name}”. Review lines before saving.`);
  };
  // Why Pay & Save is unavailable, when the reason is not already printed
  // by the draft issues above: a failed or in-flight walk-in preparation
  // used to leave the button silently disabled (its customerId never
  // arrives), and an empty basket gave no hint at all. Draft-validation
  // blocks keep their specific messages and get no generic hint.
  const saveDisabled = busy || !sale.lines.length || !sale.customerId || !draftResult.valid;
  const saveHint = !saveDisabled ? null
    : walkInState === "failed" ? t("pos.saveBlockedWalkInFailed")
    : walkInState === "preparing" ? t("pos.saveBlockedWalkInPreparing")
    : !sale.lines.length ? t("pos.saveBlockedEmptyBasket")
    : !sale.customerId ? t("pos.saveBlockedNoCustomer")
    : null;

  // Keyboard-only sale flow. Every handler here stops propagation so the
  // section-level entry navigation (which advances through ALL visible
  // inputs and only then clicks Pay & Save) cannot double-fire behind
  // it — that is what used to walk Enter on Cash Received into the
  // basket, held-sale and drawer fields instead of saving.
  const focusVisible = (selector: string) => {
    const field = Array.from(document.querySelectorAll<HTMLElement>(selector)).find(el => el.getClientRects().length > 0);
    if (field) {
      field.focus();
      if (field instanceof HTMLInputElement) field.select();
    }
    return field;
  };
  const focusFirstIssueField = () => {
    const issue = draftResult.issues[0];
    if (issue?.lineIndex !== undefined) {
      if (focusVisible(`[data-pos-quantity="${issue.lineIndex}"]`)) return;
    }
    focusVisible("#pos-invoice-discount");
  };
  const focusPaymentOption = () => focusVisible("[data-pay-option][aria-pressed=\"true\"]") ?? focusVisible("[data-pay-option]");
  // Umair POS keyboard flow (2026-12-29): ArrowRight/Enter = next,
  // ArrowLeft = back, everywhere in the product-line chain:
  // unit -> quantity -> price -> discount type -> discount value ->
  // (bonus) -> Add Product Line -> Remove -> payment options.
  // ArrowLeft from a line's unit goes to the previous line's Remove
  // (or the customer box on the first line).
  const lineChain = (index: number) => [
    `[data-pos-unit="${index}"]`, `[data-pos-quantity="${index}"]`, `[data-pos-price="${index}"]`,
    `[data-pos-discount-type="${index}"]`, `[data-pos-discount-value="${index}"]`,
    ...(wholesaleMode ? [`[data-pos-bonus="${index}"]`] : []),
    `[data-pos-add-line="${index}"]`, `[data-pos-remove="${index}"]`,
  ];
  const moveInLine = (index: number, current: string, delta: 1 | -1) => {
    const chain = lineChain(index);
    const at = chain.indexOf(current);
    const next = chain[at + delta];
    if (next && focusVisible(next)) return;
    if (delta > 0) { focusPaymentOption(); return; }
    if (index > 0 && focusVisible(`[data-pos-remove="${index - 1}"]`)) return;
    focusVisible("[data-pos-customer] input");
  };
  const handleLineFieldKeyDown = (index: number, selector: string, event: ReactKeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    // Enter on Add Product Line / Remove keeps its native button
    // action (add another line / remove this one); only the arrows
    // move along the chain from those two buttons.
    if (event.key === "Enter" && (selector.includes("add-line") || selector.includes("remove"))) return;
    if (event.key === "Enter" || event.key === "ArrowRight") {
      event.preventDefault(); event.stopPropagation(); moveInLine(index, selector, 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault(); event.stopPropagation(); moveInLine(index, selector, -1);
    }
  };
  // POS dropdowns (unit, discount type Amount/%): ArrowUp/Down change
  // the value in place and stay on the dropdown; ArrowRight/Enter move
  // to the next field without needing Enter to commit, ArrowLeft goes
  // back. The native popup no longer auto-opens on focus — an open
  // native popup swallows ArrowRight/Left, which broke the chain.
  // Clicking still opens the popup, and picking with the mouse still
  // advances (the change handlers below).
  const handlePosSelectKeyDown = (
    next: string | (() => void), prev: string | (() => void),
    apply: (value: string) => void, event: ReactKeyboardEvent<HTMLSelectElement>,
  ) => {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault(); event.stopPropagation();
      const options = Array.from(event.currentTarget.options).map(option => option.value);
      if (options.length < 2) return;
      const at = options.indexOf(event.currentTarget.value);
      const value = options[(at + (event.key === "ArrowDown" ? 1 : options.length - 1)) % options.length];
      if (value !== event.currentTarget.value) apply(value);
      return;
    }
    if (event.key === "Enter" || event.key === "ArrowRight") {
      event.preventDefault(); event.stopPropagation();
      if (typeof next === "string") focusVisible(next); else next();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault(); event.stopPropagation();
      if (typeof prev === "string") focusVisible(prev); else prev();
    }
  };
  const handleLineDiscountTypeChange = (index: number, event: ReactChangeEvent<HTMLSelectElement>) => {
    // Stop here on purpose: the section-level entry navigation would
    // otherwise advance past the discount value to the next line. The
    // cashier types the discount amount next, so land there instead.
    event.stopPropagation();
    onLine(index, "discount_type", event.target.value);
    const target = event.currentTarget;
    requestAnimationFrame(() => {
      if (document.activeElement === target) focusVisible(`[data-pos-discount-value="${index}"]`);
    });
  };
  // Unit pick advance, mirroring the discount-type select: picking the
  // unit lands on Quantity next, completing the scan → unit → quantity
  // chain with no click. The no-change Enter case is covered by the
  // shared select key handler on the unit select itself.
  const handleLineUnitChange = (index: number, event: ReactChangeEvent<HTMLSelectElement>) => {
    event.stopPropagation();
    onLine(index, "unit_mode", event.target.value);
    const target = event.currentTarget;
    requestAnimationFrame(() => {
      if (document.activeElement === target) focusVisible(`[data-pos-quantity="${index}"]`);
    });
  };
  const handleTotalBillDiscountKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === "ArrowLeft") { event.preventDefault(); event.stopPropagation(); if (!focusVisible("#pos-invoice-discount-type")) focusPaymentOption(); return; }
    if ((event.key !== "Enter" && event.key !== "ArrowRight") || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    // Total Bill Tax next (amount/%), then cash received / save.
    if (focusVisible("#pos-invoice-tax-type")) return;
    if (sale.paymentType === "cash" && !document.querySelector("[data-split-amount]")) { focusVisible("#pos-cash-received"); return; }
    clearPosPaymentEnter();
    if (saveDisabled) { focusFirstIssueField(); return; }
    onSave();
  };
  const handleTotalBillTaxKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === "ArrowLeft") { event.preventDefault(); event.stopPropagation(); focusVisible("#pos-invoice-tax-type"); return; }
    if ((event.key !== "Enter" && event.key !== "ArrowRight") || event.nativeEvent.isComposing) return;
    event.preventDefault(); event.stopPropagation();
    if (sale.paymentType === "cash" && !document.querySelector("[data-split-amount]")) { focusVisible("#pos-cash-received"); return; }
    clearPosPaymentEnter();
    if (saveDisabled) { focusFirstIssueField(); return; }
    onSave();
  };
  // Complete the sale at a preset amount (Exact/Round/...): cash
  // received is set to the preset, Pay & Save runs with that exact
  // amount (override, so a stale typed value cannot save), and the
  // receipt auto-prints. Validity is judged with the preset amount,
  // not the amount typed so far — an empty/short Cash Received must
  // not block Exact.
  const completeCashPreset = (value: number) => {
    clearPosPaymentEnter();
    onCashReceived(String(value));
    const presetValid = !busy && sale.lines.length > 0 && Boolean(sale.customerId) &&
      !draftResult.issues.some(issue => issue.field !== "cash_received");
    if (!presetValid) { focusFirstIssueField(); return; }
    onSave(String(value), true);
  };
  // Cash Received Enter saves (Umair flow 2026-12-28) and receipt opens.
  // E = Exact (Umair 2026-12-28): pressing E here sets cash received to
  // the exact total and completes the sale at once, same as Enter on
  // the Exact preset. ArrowDown reaches the Exact/Round/500/1000
  // presets — handled in the capture phase with a retry, because after
  // typing an amount the bubble-phase handler intermittently lost the
  // key to re-render/focus churn and focus stayed in the amount field.
  const handleCashReceivedKeyDown = (event: ReactKeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault(); event.stopPropagation();
      const go = () => Boolean(focusVisible('[data-pos-cash-preset="0"]'));
      if (!go()) requestAnimationFrame(go);
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault(); event.stopPropagation();
      if (!focusVisible("#pos-invoice-tax") && !focusVisible("#pos-invoice-discount")) focusPaymentOption();
      return;
    }
    if ((event.key === "e" || event.key === "E") && total !== null) {
      event.preventDefault(); event.stopPropagation();
      completeCashPreset(total);
      return;
    }
    if (event.key !== "Enter") return;
    event.preventDefault();
    event.stopPropagation();
    clearPosPaymentEnter();
    if (saveDisabled) { focusFirstIssueField(); return; }
    onSave();
  };
  // Exact/Round presets (Umair 2026-12-28): ArrowDown from Cash Received
  // lands here, Left/Right move between presets, ArrowUp returns to the
  // amount, and Enter on a preset completes the sale at once — cash
  // received is set to the preset, Pay & Save runs with that exact
  // amount (override, so a stale state value cannot save), and the
  // receipt auto-prints. A click only fills the amount for review.
  const handleCashPresetKeyDown = (presetIndex: number, value: number, event: ReactKeyboardEvent) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault(); event.stopPropagation();
      const presets = Array.from(document.querySelectorAll<HTMLElement>("[data-pos-cash-preset]")).filter(el => el.getClientRects().length > 0);
      const at = presetIndex + (event.key === "ArrowLeft" ? -1 : 1);
      if (at < 0) { focusVisible("#pos-cash-received"); return; }
      if (at >= presets.length) { focusVisible("[data-pos-pay-save]"); return; }
      presets[at]?.focus();
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault(); event.stopPropagation();
      focusVisible("#pos-cash-received");
      return;
    }
    if ((event.key === "e" || event.key === "E") && !event.ctrlKey && !event.metaKey && !event.altKey && total !== null) {
      event.preventDefault(); event.stopPropagation();
      completeCashPreset(total);
      return;
    }
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault(); event.stopPropagation();
    completeCashPreset(value);
  };
  const emptyBasket = (
    <div className="retail-pos-empty">
      <span className="surface-icon" aria-hidden="true"><ScanLine className="size-5" /></span>
      <p>{t("pos.emptyBasket")}</p>
      <button type="button" disabled={busy} className="workspace-button-secondary" onClick={() => focusVisible("[data-pos-product-search] input")}>
        {t("pos.findProduct")}
      </button>
    </div>
  );
  return <div className="retail-pos-workspace space-y-2" data-context-help-skip>
    <div className="retail-pos-header flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted-foreground">{t("pos.scanHint").replace("{action}", owner || staffDirectSale ? t("pos.hintPayAndSave") : t("pos.sendForApproval"))}</p>
      <span className="text-sm font-medium tabular-nums">{invoiceNumberPreview ? `#${invoiceNumberPreview}` : ""}</span><button type="button" role="switch" aria-checked={wholesaleMode} data-pos-wholesale-toggle disabled={busy} onClick={() => { if (onWholesaleMode) onWholesaleMode(!wholesaleMode); else onAdvanced(); requestAnimationFrame(() => focusVisible("[data-pos-barcode-box] input")); }} className="flex min-h-11 sm:min-h-9 items-center gap-2 rounded-lg border border-input bg-background px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><span>{t("pos.wholesaleButton")}</span><span aria-hidden="true" className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${wholesaleMode ? "bg-primary" : "bg-muted"}`}><span className={`absolute top-1 size-4 rounded-full bg-card shadow transition-all ${wholesaleMode ? "left-6" : "left-1"}`} /></span></button>{wholesaleMode && onSaleDate && <input aria-label={t("sell.saleDate")} type="date" value={sale.date} max={toDateInputValue(new Date())} onChange={e => onSaleDate(e.target.value)} className="min-h-11 rounded border border-input bg-background px-2 text-sm" />}
      {onDrawerNoSale && <button type="button" disabled={busy} onClick={openNoSaleDialog} className="min-h-11 rounded-lg border px-4 text-sm font-medium disabled:opacity-40">{t("drawer.openDrawer")}</button>}
    </div>
    <fieldset disabled={busy} className="retail-pos-entry grid min-w-0 gap-2 rounded-xl border bg-card p-2 sm:p-3 md:grid-cols-2 lg:grid-cols-3">
      <div data-pos-barcode-box><BarcodeInput onArrowNext={() => focusVisible("[data-pos-product-search] input")} compact label={t("inventory.import.field.barcode")} autoFocus disabled={busy} focusSignal={focusSignal} clearSignal={clearSignal} onScan={handleScannedCode} canAutoSubmit={code => hasExactBarcodeMatch(products, code)} /></div>
      <div className="space-y-1"><label className="block text-xs font-medium">{t("pos.findProduct")}</label><div data-pos-product-search><ProductSearchSelect key={searchKey} onArrowBack={() => focusVisible("[data-pos-barcode-box] input")} onArrowNext={() => focusVisible("[data-pos-customer] input")} value="" products={productOptions} rankedFields={productRankFields} onBarcodeEnter={text => {
        // Every Enter text is offered to the shared scan choke point
        // first: an exact saved barcode adds through the scan path instead
        // of needing a dropdown pick. Plain search text reports no error
        // and returns false, keeping the normal suggestion behavior;
        // barcode-shaped text that matches nothing reports the not-found
        // error there, and ProductSearchSelect blocks its fuzzy fallback
        // so a near-match stranger is never added instead.
        return handleScannedCode(text, { reportNotFound: isBarcodeShaped(text) });
      }} onChange={id => { if (id) { const picked = products.find(item => String(item.id) === id); if (!sale.lines.length && !customerStepDone.current) { customerStepPending.current = true; requestAnimationFrame(() => focusVisible("[data-pos-customer] input")); } else if (picked && hasSubunit(picked)) setFocusUnitFor(sale.lines.length); else setFocusQuantityFor(sale.lines.length); onAdd(id); setSearchKey(key => key + 1); } }} /></div>
      </div>
      <div className="space-y-1"><label className="block text-xs font-medium">{t("pos.customer")}</label><div data-pos-customer><ProductSearchSelect arrowCycle onArrowBack={() => focusVisible("[data-pos-product-search] input")} onArrowNext={() => { if (sale.lines.length) { if (!focusVisible(`[data-pos-unit="0"]`)) focusVisible(`[data-pos-quantity="0"]`); } else focusVisible("[data-pos-barcode-box] input"); }} label={t("pos.customer")} value={sale.customerId ?? ""} rankedFields={customerRankFields} products={customerOptions} onChange={onCustomer} onChoose={() => { if (!customerStepPending.current) return false; customerStepPending.current = false; customerStepDone.current = true; const first = sale.lines[0]; const picked = first ? products.find(item => String(item.id) === first.product_id) : undefined; if (picked && hasSubunit(picked)) setFocusUnitFor(0); else setFocusQuantityFor(0); return true; }} /></div>
        {onQuickAddCustomer && <button type="button" onClick={onQuickAddCustomer} className="min-h-11 sm:min-h-9 self-start rounded border border-primary px-3 py-1 text-sm font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">+ {t("pos.newCustomer")}</button>}
      </div>
    </fieldset>
    <div data-pos-desktop-table className="hidden overflow-x-auto rounded-xl border bg-card sm:block"><table className="w-full min-w-[680px] text-sm"><thead className="bg-muted text-left"><tr>{[t("sell.product"), t("pos.unit"), t("sell.quantity"), t("pos.price"), t("common.discount"), ...(wholesaleMode ? [t("sell.bonus")] : []), t("common.total"), ""].map((text, index) => <th key={index} className="px-2 py-1.5">{text}</th>)}</tr></thead>
      <tbody>{saleRows.map(({ line, index, product, lineTotal, productName, subunitCaption }) => <tr key={index} className="border-t">
        <td className="px-2 py-1.5 font-medium">{productName}{Number(line.bonus) > 0 && <small className="block">{t("pos.bonusFree").replace("{count}", String(line.bonus))}</small>}{bonusIssue(index) && <small className="block text-destructive" role="alert">{bonusIssue(index)}</small>}</td>
        <td className="p-1.5"><select data-pos-unit={index} aria-label={t("pos.ariaUnit").replace("{product}", productName)} value={line.unit_mode ?? "main"} disabled={busy} onKeyDown={event => handlePosSelectKeyDown(`[data-pos-quantity="${index}"]`, () => moveInLine(index, `[data-pos-unit="${index}"]`, -1), value => onLine(index, "unit_mode", value), event)} onChange={event => handleLineUnitChange(index, event)} className="min-h-11 rounded border border-input bg-background px-2"><option value="main">{product?.unit_type || t("pos.unitMain")}</option>{Number(product?.units_per_pack) > 0 && <option value="subunit">{product?.subunit_type || t("pos.unitPiece")}</option>}</select></td>
        {(["quantity", "selling_price", "discount"] as const).map(field => <td key={field} className="p-2">
          <div className="flex items-center gap-2">
            {field === "discount" && <select data-pos-discount-type={index} aria-label={t("pos.ariaDiscountType").replace("{product}", productName)} value={line.discount_type ?? "flat"} disabled={busy} onKeyDown={event => handlePosSelectKeyDown(`[data-pos-discount-value="${index}"]`, `[data-pos-price="${index}"]`, value => onLine(index, "discount_type", value), event)} onChange={event => handleLineDiscountTypeChange(index, event)} className="min-h-11 rounded border border-input bg-background px-2 text-sm"><option value="flat">{t("pos.discountAmount")}</option><option value="percent">%</option></select>}
            <input data-pos-quantity={field === "quantity" ? index : undefined} data-pos-price={field === "selling_price" ? index : undefined} data-pos-discount-value={field === "discount" ? index : undefined} aria-label={field === "selling_price" ? t("pos.ariaPrice").replace("{product}", productName) : field === "quantity" ? t("pos.ariaQuantity").replace("{product}", productName) : t("pos.ariaDiscount").replace("{product}", productName)} type="text" inputMode="decimal" value={line[field]} disabled={busy} onChange={event => onLine(index, field, event.target.value)} onKeyDown={event => handleLineFieldKeyDown(index, field === "quantity" ? `[data-pos-quantity="${index}"]` : field === "selling_price" ? `[data-pos-price="${index}"]` : `[data-pos-discount-value="${index}"]`, event)} className="min-h-11 sm:min-h-9 w-20 rounded border border-input bg-background px-2 tabular-nums" />
          </div>
          {field === "selling_price" && subunitCaption && <span className="mt-1 block text-xs text-muted-foreground tabular-nums">{subunitCaption}</span>}
          {fieldIssue(field, index) && <span className="block max-w-32 text-xs text-destructive" role="alert">{fieldIssue(field, index)}</span>}
        </td>)}
        {wholesaleMode && <td className="p-1.5"><input data-pos-bonus={index} aria-label={t("sell.bonus")} type="text" inputMode="decimal" value={line.bonus ?? ""} disabled={busy} onChange={event => onLine(index, "bonus", event.target.value)} onKeyDown={event => handleLineFieldKeyDown(index, `[data-pos-bonus="${index}"]`, event)} className="min-h-11 w-16 rounded border border-input bg-background px-2 tabular-nums" /></td>}<td className="px-2 py-1.5 font-medium tabular-nums">{lineTotal === null ? <span className="text-muted-foreground">{t("sell.unavailable")}</span> : formatBooksMoney(lineTotal)}</td>
        <td className="p-1.5"><div className="flex gap-1.5"><button type="button" data-pos-add-line={index} disabled={busy} onKeyDown={event => handleLineFieldKeyDown(index, `[data-pos-add-line="${index}"]`, event)} onClick={() => focusVisible("[data-pos-barcode-box] input")} className="min-h-11 whitespace-nowrap rounded border border-primary px-3 font-medium text-primary">{t("sell.addProductLine")}</button><button type="button" data-pos-remove={index} disabled={busy} aria-label={t("pos.ariaRemove").replace("{product}", productName)} onKeyDown={event => handleLineFieldKeyDown(index, `[data-pos-remove="${index}"]`, event)} onClick={() => onRemove(index)} className="min-h-11 rounded border border-destructive/40 px-3 text-destructive">{t("sell.remove")}</button></div></td>
      </tr>)}{!sale.lines.length && <tr><td colSpan={wholesaleMode ? 8 : 7} className="p-2">{emptyBasket}</td></tr>}</tbody></table></div>
    <div data-pos-mobile-basket className="space-y-3 sm:hidden" aria-label={t("pos.basketLabel")}>
      {saleRows.map(({ line, index, product, lineTotal, productName, subunitCaption }) => <article data-pos-mobile-row key={index} className="rounded-xl border border-border bg-card p-3">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-medium [overflow-wrap:anywhere]">{productName}</p>{Number(line.bonus) > 0 && <small className="block">{t("pos.bonusFree").replace("{count}", String(line.bonus))}</small>}{bonusIssue(index) && <small className="block text-destructive" role="alert">{bonusIssue(index)}</small>}</div><p className="shrink-0 font-semibold tabular-nums">{lineTotal === null ? <span className="text-muted-foreground">{t("sell.unavailable")}</span> : formatBooksMoney(lineTotal)}</p></div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="min-w-0 text-xs font-medium">{t("sell.quantity")}<input data-pos-quantity={index} aria-label={t("pos.ariaQuantity").replace("{product}", productName)} type="text" inputMode="decimal" value={line.quantity} disabled={busy} onChange={event => onLine(index, "quantity", event.target.value)} onKeyDown={event => handleLineFieldKeyDown(index, `[data-pos-quantity="${index}"]`, event)} className="mt-1 min-h-11 w-full rounded border border-input bg-background px-2 text-sm tabular-nums" />{fieldIssue("quantity", index) && <span className="mt-1 block text-xs text-destructive" role="alert">{fieldIssue("quantity", index)}</span>}</label>
          <label className="min-w-0 text-xs font-medium">{t("pos.unit")}<select data-pos-unit={index} aria-label={t("pos.ariaUnit").replace("{product}", productName)} value={line.unit_mode ?? "main"} disabled={busy} onKeyDown={event => handlePosSelectKeyDown(`[data-pos-quantity="${index}"]`, () => moveInLine(index, `[data-pos-unit="${index}"]`, -1), value => onLine(index, "unit_mode", value), event)} onChange={event => handleLineUnitChange(index, event)} className="mt-1 min-h-11 w-full rounded border border-input bg-background px-2 text-sm"><option value="main">{product?.unit_type || t("pos.unitMain")}</option>{Number(product?.units_per_pack) > 0 && <option value="subunit">{product?.subunit_type || t("pos.unitPiece")}</option>}</select></label>
          <details className="col-span-2">
            <summary className="flex min-h-11 cursor-pointer items-center rounded border border-border px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t("pos.mobileSummary")}</summary>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <label className="text-xs font-medium">{t("pos.price")}<input data-pos-price={index} aria-label={t("pos.ariaPrice").replace("{product}", productName)} type="text" inputMode="decimal" value={line.selling_price} disabled={busy} onChange={event => onLine(index, "selling_price", event.target.value)} onKeyDown={event => handleLineFieldKeyDown(index, `[data-pos-price="${index}"]`, event)} className="mt-1 min-h-11 w-full rounded border border-input bg-background px-2 text-sm tabular-nums" />{subunitCaption && <span className="mt-1 block text-xs text-muted-foreground tabular-nums">{subunitCaption}</span>}{fieldIssue("selling_price", index) && <span className="mt-1 block text-xs text-destructive" role="alert">{fieldIssue("selling_price", index)}</span>}</label>
              <div className="text-xs font-medium"><span>{t("common.discount")}</span><div className="mt-1 flex gap-2">{/* type first */}<select data-pos-discount-type={index} aria-label={t("pos.ariaDiscountType").replace("{product}", productName)} value={line.discount_type ?? "flat"} disabled={busy} onKeyDown={event => handlePosSelectKeyDown(`[data-pos-discount-value="${index}"]`, `[data-pos-price="${index}"]`, value => onLine(index, "discount_type", value), event)} onChange={event => handleLineDiscountTypeChange(index, event)} className="min-h-11 rounded border border-input bg-background px-2 text-sm"><option value="flat">{t("pos.discountAmount")}</option><option value="percent">%</option></select><input data-pos-discount-value={index} aria-label={t("pos.ariaDiscount").replace("{product}", productName)} type="text" inputMode="decimal" value={line.discount} disabled={busy} onChange={event => onLine(index, "discount", event.target.value)} onKeyDown={event => handleLineFieldKeyDown(index, `[data-pos-discount-value="${index}"]`, event)} className="min-h-11 w-full rounded border border-input bg-background px-2 text-sm tabular-nums" /></div>{fieldIssue("discount", index) && <span className="mt-1 block text-xs text-destructive" role="alert">{fieldIssue("discount", index)}</span>}</div>
              {wholesaleMode && <label className="text-xs font-medium">{t("sell.bonus")}<input data-pos-bonus={index} aria-label={t("sell.bonus")} type="text" inputMode="decimal" value={line.bonus ?? ""} disabled={busy} onChange={event => onLine(index, "bonus", event.target.value)} onKeyDown={event => handleLineFieldKeyDown(index, `[data-pos-bonus="${index}"]`, event)} className="mt-1 min-h-11 w-full rounded border border-input bg-background px-2 text-sm tabular-nums" /></label>}<button type="button" data-pos-add-line={index} disabled={busy} onKeyDown={event => handleLineFieldKeyDown(index, `[data-pos-add-line="${index}"]`, event)} onClick={() => focusVisible("[data-pos-barcode-box] input")} className="min-h-11 rounded border border-primary px-3 font-medium text-primary">{t("sell.addProductLine")}</button><button type="button" data-pos-remove={index} disabled={busy} aria-label={t("pos.ariaRemove").replace("{product}", productName)} onKeyDown={event => handleLineFieldKeyDown(index, `[data-pos-remove="${index}"]`, event)} onClick={() => onRemove(index)} className="min-h-11 rounded border border-destructive/40 px-3 text-destructive">{t("pos.removeProduct")}</button>
            </div>
          </details>
        </div>
      </article>)}
      {!sale.lines.length && emptyBasket}
    </div>
    {draftResult.issues.filter(issue => issue.field === "invoice_discount").map(issue => <p key={issue.message} className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" role="alert">{issue.message}</p>)}
    <div data-pos-payment-bar className="relative z-auto flex flex-col gap-2 rounded-xl border border-primary/30 bg-card p-2 shadow-lg sm:p-3">
      {paymentAccountSlot}
      {wholesaleMode && <button type="button" data-pay-option="credit" aria-pressed={sale.paymentType === "credit"} disabled={busy} onClick={() => onPaymentType("credit")} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); onPaymentType("credit"); requestAnimationFrame(() => focusVisible("#pos-invoice-discount-type")); } if (event.key === "ArrowRight" || event.key === "ArrowDown") { event.preventDefault(); event.stopPropagation(); focusVisible("#pos-invoice-discount-type"); } if (event.key === "ArrowLeft" || event.key === "ArrowUp") { event.preventDefault(); event.stopPropagation(); if (sale.lines.length) focusVisible(`[data-pos-remove="${sale.lines.length - 1}"]`); } }} className={`min-h-11 self-start rounded border px-4 text-sm font-medium ${sale.paymentType === "credit" ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background"}`}>{t("sell.paymentCredit")}</button>}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0"><div className="retail-pos-total"><span className="text-sm">{t("pos.totalPayable").replace("{method}", sale.paymentType === "card" ? t("sell.paymentCard") : sale.paymentType === "credit" ? t("sell.paymentCredit") : t("sell.paymentCash"))}</span><div className="text-2xl font-bold leading-tight tabular-nums">{total === null ? <span className="text-lg">{t("sell.unavailable")}</span> : formatBooksMoney(total)}</div></div>{total === null && <p className="mt-1 text-sm text-destructive">{t("pos.totalHint")}</p>}{draftResult.issues.filter(issue => issue.lineIndex === undefined && issue.field !== "cash_received" && issue.field !== "invoice_discount").map(issue => <p key={issue.field + issue.message} className="mt-1 text-sm text-destructive" role="alert">{issue.message}</p>)}{Number(sale.tax) > 0 && <small>{t("pos.taxNote")}</small>}
      {owner && <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <label htmlFor="pos-invoice-discount" className="text-sm font-medium">{t("sell.totalBillDiscount")}</label>
        <select id="pos-invoice-discount-type" data-pos-invoice-discount-type aria-label={t("pos.discountTypeAria")} value={sale.discountType} disabled={busy} onKeyDown={event => handlePosSelectKeyDown("#pos-invoice-discount", () => focusPaymentOption(), value => onDiscountType(value as "flat" | "percent"), event)} onChange={event => { event.stopPropagation(); onDiscountType(event.target.value as "flat" | "percent"); const target = event.currentTarget; requestAnimationFrame(() => { if (document.activeElement === target) focusVisible("#pos-invoice-discount"); }); }} className="min-h-11 rounded border border-input bg-background px-3 text-base">
          <option value="flat">{t("pos.discountAmount")}</option><option value="percent">{t("pos.discountPercent")}</option>
        </select>
        <input id="pos-invoice-discount" data-pos-invoice-discount aria-label={sale.discountType === "percent" ? t("pos.discountPercentAria") : t("pos.discountAmountAria")} type="text" inputMode="decimal" value={sale.discount} disabled={busy} onChange={event => onDiscount(event.target.value)} onKeyDown={handleTotalBillDiscountKeyDown} placeholder={sale.discountType === "percent" ? "0–100" : "0.00"} className="min-h-11 sm:min-h-9 w-28 rounded border border-input bg-background px-3 text-base tabular-nums" />
      </div>}
      {owner && onTax && <div className="mt-1.5 flex flex-wrap items-center gap-2"><label htmlFor="pos-invoice-tax" className="text-sm font-medium">{t("sell.totalBillTax")}</label><select id="pos-invoice-tax-type" data-pos-invoice-tax-type aria-label={t("sell.totalBillTax")} value={sale.taxType ?? "percent"} disabled={busy} onKeyDown={event => handlePosSelectKeyDown("#pos-invoice-tax", "#pos-invoice-discount", value => onTaxType?.(value as "flat" | "percent"), event)} onChange={event => { event.stopPropagation(); onTaxType?.(event.target.value as "flat" | "percent"); const target = event.currentTarget; requestAnimationFrame(() => { if (document.activeElement === target) focusVisible("#pos-invoice-tax"); }); }} className="min-h-11 rounded border border-input bg-background px-3 text-base"><option value="flat">{t("pos.discountAmount")}</option><option value="percent">{t("pos.discountPercent")}</option></select><input id="pos-invoice-tax" data-pos-invoice-tax type="text" inputMode="decimal" value={sale.tax} disabled={busy} onChange={event => onTax(event.target.value)} onKeyDown={handleTotalBillTaxKeyDown} placeholder={(sale.taxType ?? "percent") === "percent" ? "0–100" : "0.00"} className="min-h-11 sm:min-h-9 w-28 rounded border border-input bg-background px-3 text-base tabular-nums" /></div>}
      {owner && draftResult.amounts && Number(sale.discount) > 0 && <p className="mt-2 text-sm tabular-nums">{t("pos.discountBeforeTax").replace("{amount}", formatBooksMoney(draftResult.amounts.invoiceDiscount))}</p>}</div>
      {sale.paymentType === "cash" && <div className="sm:min-w-52"><label className="block text-sm">{t("pos.cashReceived")}<input id="pos-cash-received" data-pos-cash-received aria-label={t("pos.cashReceived")} type="text" inputMode="decimal" value={cashReceived} placeholder={total === null ? t("pos.saleTotalUnavailable") : String(total)} onChange={event => onCashReceived(event.target.value)} onKeyDownCapture={handleCashReceivedKeyDown} disabled={busy} className={`mt-1 block min-h-11 w-full rounded border px-3 tabular-nums sm:w-40 ${total !== null && cashReceived.trim() !== "" && Number(cashReceived) === total ? "border-success bg-success/10 text-success" : "border-destructive bg-destructive/5 text-destructive"}`} /></label><div className="mt-1 flex flex-wrap gap-1.5">{quickCashPresets.map((preset, presetIndex) => <button key={preset.label} type="button" data-pos-cash-preset={presetIndex} aria-keyshortcuts={presetIndex === 0 ? "e" : undefined} disabled={busy} className="min-h-11 rounded border px-2 text-xs disabled:opacity-40" onKeyDown={event => handleCashPresetKeyDown(presetIndex, preset.value, event)} onClick={() => onCashReceived(String(preset.value))}>{preset.label}{presetIndex === 0 ? " (E)" : ""}</button>)}</div>{draftResult.issues.filter(issue => issue.field === "cash_received").map(issue => <p key={issue.message} className="mt-1 text-xs text-destructive" role="alert">{draftResult.cashSummary?.status === "cash-short" ? <>{t("pos.cashShortBy")}{" "}<span className="tabular-nums">{formatBooksMoney(draftResult.cashSummary.shortfall)}</span>.</> : issue.message}</p>)}{!draftResult.issues.some(issue => issue.field === "cash_received") && (cashReceived.trim() === "" ? <p className="mt-1 text-xs text-muted-foreground">{t("pos.cashBlankHint")}</p> : draftResult.cashSummary ? <p className="mt-1 text-xs">{t("pos.changeDueLabel")}{" "}<span className="tabular-nums">{formatBooksMoney(draftResult.cashSummary.change)}</span></p> : <p className="mt-1 text-xs text-muted-foreground">{t("pos.cashSummaryUnavailable")}</p>)}</div>}
      {/* Sale notes (Phase A): written here, held with the sale, saved
          with the invoice and printed on its receipt. data-entry-skip
          keeps the Enter walk unchanged — the walk still ends at Pay &
          Save; the cashier reaches Notes by tap/click when needed. */}
      <div><label className="block text-sm font-medium" htmlFor="pos-sale-notes">{t("sell.notesOptional")}<input id="pos-sale-notes" data-pos-sale-notes data-entry-skip type="text" maxLength={500} value={sale.notes ?? ""} disabled={busy} onChange={event => onNotes(event.target.value)} placeholder={t("sell.notesOptional")} className="mt-1 block min-h-11 w-full rounded border border-input bg-background px-3 text-base" /></label></div>
      <div className="flex flex-col gap-2 sm:flex-row"><button type="button" disabled={busy || !sale.lines.length || !storageReady} onClick={hold} className="min-h-12 sm:min-h-10 rounded-lg border border-primary px-4 font-semibold disabled:opacity-40">{t("pos.holdSale")}</button><button data-entry-add data-pos-pay-save type="button" disabled={busy || !sale.lines.length || !sale.customerId || !draftResult.valid} onKeyUp={event => { if (event.key === "Enter" && isSamePosPaymentEnter()) { event.preventDefault(); event.stopPropagation(); } }} onClick={event => { if (event.detail === 0 && isSamePosPaymentEnter()) return; onSave(); }} className="min-h-12 sm:min-h-10 w-full rounded-lg bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-40 sm:w-auto">{busy ? t("pos.saving") : owner || staffDirectSale ? sale.paymentType === "credit" ? t("pos.saveCreditSale") : t("pos.payAndSave") : t("pos.sendForApproval")}</button>{onCustomizeReceipt && <button type="button" onClick={onCustomizeReceipt} className="min-h-12 sm:min-h-10 rounded-lg border border-border px-4 font-semibold text-foreground/80 hover:bg-muted/40">{t("pos.customizeReceipt")}</button>}</div>
      </div>
      {saveHint && <p data-pos-save-hint role="status" className="text-sm text-muted-foreground">{saveHint}{walkInState === "failed" && onRetryWalkIn && <button type="button" onClick={onRetryWalkIn} className="ml-3 min-h-11 rounded border border-input px-3 font-medium text-foreground">{t("pos.retry")}</button>}</p>}
    </div>
    {notice && <p role="status" className="rounded-lg border p-3 text-sm">{notice}</p>}
    <div className="grid gap-2 lg:grid-cols-3"><details className="rounded-xl border bg-card p-2 sm:p-3"><summary className="cursor-pointer font-semibold">{t("pos.basketsTitle").replace("{count}", String(templates.length))}</summary>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input value={templateName} onChange={event => setTemplateName(event.target.value)} placeholder={t("pos.basketNamePlaceholder")} className="min-h-11 rounded border border-input bg-background px-3" />
        <button type="button" disabled={busy || !sale.lines.length} onClick={saveBasket} className="min-h-11 rounded border px-4 text-sm">{t("pos.saveBasket")}</button>
      </div>
      <div className="mt-3 space-y-2">
        {templates.length === 0 ? <p className="text-sm text-muted-foreground">{t("pos.noBaskets")}</p> : templates.map(template => <div key={template.id} className="flex flex-wrap items-center justify-between gap-3 rounded border p-2"><div><p className="font-medium">{template.name}</p><p className="text-xs text-muted-foreground">{new Date(template.savedAt).toLocaleString()} · {t("pos.basketLines").replace("{count}", String(template.sale.lines.length))}</p></div><button type="button" disabled={busy || sale.lines.length > 0} onClick={() => applyTemplate(template)} className="min-h-11 rounded border border-primary px-4 text-sm text-primary disabled:opacity-40">{t("pos.load")}</button></div>)}
      </div>
    </details>
    <details className="rounded-xl border bg-card p-2 sm:p-3" open={heldOpen} onToggle={event => setHeldOpen(event.currentTarget.open)}><summary className="cursor-pointer font-semibold">{t("pos.heldTitle").replace("{count}", String(held.length))}</summary><p className="my-3 text-sm text-muted-foreground">{t("pos.heldIntro")}</p>
      <label className="mb-3 block text-sm">{t("pos.heldSearchLabel")}<input type="search" value={storedSearch} onChange={event => setStoredSearch(event.target.value)} placeholder={t("pos.heldSearchPlaceholder")} className="mt-1 min-h-11 w-full rounded border border-input bg-background px-3" /></label>
      {visibleHeld.length === 0 ? <p className="text-sm text-muted-foreground">{t("pos.heldNoMatch")}</p> : visibleHeld.map(row => { const heldTotal = getSaleTotal(row.sale); return <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 border-t py-3"><span>{customers.find(c => c.id === row.sale.customerId)?.customer_name ?? t("pos.customer")} · {t("pos.basketLines").replace("{count}", String(row.sale.lines.length))} · {new Date(row.savedAt).toLocaleString()} · {heldTotal === null ? t("pos.totalUnavailable") : formatBooksMoney(heldTotal)}{row.sale.notes ? <> · {row.sale.notes}</> : null}</span><span className="flex flex-wrap gap-2"><button type="button" disabled={busy || sale.lines.length > 0} onClick={() => resume(row)} className="min-h-11 rounded border border-primary px-4 text-primary disabled:opacity-40">{t("pos.resume")}</button><button type="button" disabled={busy} onClick={() => setDiscardTarget(row)} className="min-h-11 rounded border border-destructive/40 px-4 text-destructive disabled:opacity-40">{t("pos.discard")}</button></span></div>; })}
    </details>
    <details className="rounded-xl border bg-card p-2 sm:p-3"><summary className="cursor-pointer font-semibold">{t("drawer.settingsTitle")}</summary>
      <div className="mt-3 space-y-3">
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={drawerSettings.enabled} onChange={event => updateDrawerSettings({ ...drawerSettings, enabled: event.target.checked })} className="h-5 w-5 shrink-0" />{t("drawer.enabled")}</label>
        <label className="block text-sm font-medium">{t("drawer.routeLabel")}<select value={drawerSettings.route} onChange={event => updateDrawerSettings({ ...drawerSettings, route: event.target.value as DrawerSettings["route"] })} className="mt-1 min-h-11 w-full rounded border border-input bg-background px-3 text-base"><option value="print">{t("drawer.routePrint")}</option><option value="serial">{t("drawer.routeSerial")}</option><option value="usb">{t("drawer.routeUsb")}</option></select></label>
        <label className="block text-sm font-medium">{t("drawer.pinLabel")}<select value={drawerSettings.pin} onChange={event => updateDrawerSettings({ ...drawerSettings, pin: event.target.value === "5" ? 5 : 2 })} className="mt-1 min-h-11 w-full rounded border border-input bg-background px-3 text-base"><option value="2">{t("drawer.pinOption").replace("{pin}", "2")}</option><option value="5">{t("drawer.pinOption").replace("{pin}", "5")}</option></select></label>
        {drawerSettings.route !== "print" && (drawerDirectAvailable
          ? <div className="flex flex-wrap items-center gap-3"><button type="button" onClick={() => void connectDrawer()} className="min-h-11 rounded border px-4 text-sm font-medium">{t("drawer.connectPrinter")}</button>{drawerConnectState === "connected" && <span role="status" className="text-sm">{t("drawer.connected")}</span>}{drawerConnectState === "failed" && <span role="alert" className="text-sm text-destructive">{t("drawer.connectFailed")}</span>}</div>
          : <p className="text-sm text-muted-foreground">{t("drawer.directUnavailable")}</p>)}
        {onDrawerTestOpen && <button type="button" disabled={!drawerSettings.enabled} onClick={onDrawerTestOpen} className="min-h-11 rounded border border-primary px-4 text-sm font-medium text-primary disabled:opacity-40">{t("drawer.testOpen")}</button>}
      </div>
    </details></div>
    {noSaleOpen && createPortal(
      <div data-context-help-skip role="dialog" aria-modal="true" aria-label={t("drawer.noSaleTitle")} className="fixed inset-0 z-[100] overflow-auto bg-black/30 p-4">
        <div className="mx-auto max-w-md space-y-4 rounded-xl bg-card p-4 shadow-xl">
          <h3 className="font-semibold">{t("drawer.noSaleTitle")}</h3>
          <label className="block text-sm font-medium">{t("drawer.reasonLabel")}<select value={noSaleReason} onChange={event => setNoSaleReason(event.target.value as NoSaleReasonCode)} className="mt-1 min-h-11 w-full rounded border border-input bg-background px-3 text-base">{NO_SALE_REASON_CODES.map(code => <option key={code} value={code}>{t(NO_SALE_REASON_KEYS[code])}</option>)}</select></label>
          <label className="block text-sm font-medium">{t("drawer.reasonNoteLabel")}<input type="text" value={noSaleNote} onChange={event => setNoSaleNote(event.target.value)} className="mt-1 min-h-11 w-full rounded border border-input bg-background px-3 text-base" /></label>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setNoSaleOpen(false)} className="min-h-11 min-w-11 rounded border px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t("common.cancel")}</button>
            <button type="button" disabled={!isNoSaleReasonValid({ reasonCode: noSaleReason, reasonNote: noSaleNote })} onClick={confirmNoSale} className="min-h-11 min-w-11 rounded bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">{t("drawer.confirmOpen")}</button>
          </div>
        </div>
      </div>,
      document.body,
    )}
    {discardTarget && createPortal(
      <div data-context-help-skip role="dialog" aria-modal="true" aria-label={t("pos.discardHeldTitle")} className="fixed inset-0 z-[100] overflow-auto bg-black/30 p-4">
        <div className="mx-auto max-w-md space-y-4 rounded-xl bg-card p-4 shadow-xl">
          <h3 className="font-semibold">{t("pos.discardHeldTitle")}</h3>
          <p className="text-sm text-muted-foreground">{t("pos.discardHeldBody").replace("{customer}", customers.find(c => c.id === discardTarget.sale.customerId)?.customer_name ?? t("pos.customer")).replace("{total}", (() => { const heldTotal = getSaleTotal(discardTarget.sale); return heldTotal === null ? t("pos.totalUnavailable") : formatBooksMoney(heldTotal); })())}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setDiscardTarget(null)} className="min-h-11 min-w-11 rounded border px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t("common.cancel")}</button>
            <button type="button" disabled={busy} onClick={() => discardHeld(discardTarget)} className="min-h-11 min-w-11 rounded border border-destructive/40 px-3 py-2 text-sm font-medium text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">{t("pos.discard")}</button>
          </div>
        </div>
      </div>,
      document.body,
    )}
  </div>;
}
