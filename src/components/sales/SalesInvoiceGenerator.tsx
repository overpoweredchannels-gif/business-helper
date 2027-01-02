"use client";

import { useEffect, useMemo, useState } from "react";
import { authorizedFetch } from "@/lib/tradeos/authorized-fetch";
import { toDateInputValue } from "@/lib/tradeos/formatters";
import { useRegional } from "@/components/regional/RegionalProvider";
import type { SalesInvoiceDoc } from "@/lib/sales/sales-invoice-service";
import { SalesInvoiceDocument } from "@/lib/sales/sales-invoice-render";
import { getInvoicePaperWidthMm, getInvoiceSheetWidthMm, type PrintTemplate } from "@/lib/print/print-template-types";
import { cloneDefaultTemplate } from "@/lib/print/default-templates";
import TemplateCustomizer from "@/components/print/TemplateCustomizer";
import { POSReceiptPreview, type Receipt } from "@/components/sales/POSReceipt";
import { LoadFormDocument } from "@/lib/sales/load-form-render";
import type { LoadFormSummary } from "@/lib/sales/load-form-service";
import {
  LOCAL_PRINTED_MARKS_KEY,
  buildLoadSummaryFromInvoiceDocs,
  invoicePrintedAt,
  isInvoicePrinted,
  parseLocalPrintedMarks,
  serializeLocalPrintedMarks,
  summarizeSelection,
  toggleGroupSelection,
  type LocalPrintedMarks,
} from "@/lib/sales/invoice-print-selection";

interface Option {
  id: string;
  label: string;
}

type RangeKey = "today" | "last7" | "last30" | "custom";

interface TemplateOption {
  id: string;
  name: string;
  description: string | null;
  config: PrintTemplate;
  is_default: boolean;
  is_builtin: boolean;
}

// The chosen print template survives leaving and returning to this tab:
// the component unmounts on tab switch, so the dropdown choice is kept
// on this device and restored instead of snapping back to the default.
const TEMPLATE_CHOICE_KEY = "tradeos-invoice-generator-template-id";

const inputCls =
  "rounded border border-border bg-card px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40";

export default function SalesInvoiceGenerator() {
  const { t } = useRegional();
  const [customers, setCustomers] = useState<Option[]>([]);
  const [salesmen, setSalesmen] = useState<Option[]>([]);
  const [routes, setRoutes] = useState<Option[]>([]);
  const [areas, setAreas] = useState<string[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [selectedCustomers, setSelectedCustomers] = useState<string[]>([]);
  const [selectedSalesmen, setSelectedSalesmen] = useState<string[]>([]);
  const [selectedRoutes, setSelectedRoutes] = useState<string[]>([]);
  const [selectedAreas, setSelectedAreas] = useState<string[]>([]);
  const [selectedCities, setSelectedCities] = useState<string[]>([]);
  // "Today" is the highlighted default, so its dates must be populated
  // before the first Generate. Blank dates meant no customer + Generate
  // silently queried all history instead of today.
  const [dateFrom, setDateFrom] = useState(() => toDateInputValue(new Date()));
  const [dateTo, setDateTo] = useState(() => toDateInputValue(new Date()));
  const [rangeKey, setRangeKey] = useState<RangeKey>("today");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [docs, setDocs] = useState<SalesInvoiceDoc[]>([]);
  const [generated, setGenerated] = useState(false);
  const [showPrint, setShowPrint] = useState(false);
  const [printDocs, setPrintDocs] = useState<SalesInvoiceDoc[]>([]);
  const [printTitle, setPrintTitle] = useState("");
  const [template, setTemplate] = useState<PrintTemplate>(() => cloneDefaultTemplate("sales_invoice"));
  const [showCustomizer, setShowCustomizer] = useState(false);
  // Which document the Customize buttons edit: the wholesale invoice or the
  // retail receipt. The switch lives here in the generator because this is
  // the template hub — previously only the wholesale template was reachable
  // from this screen, and the retail template only from the POS screen.
  const [customizerDocType, setCustomizerDocType] = useState<"sales_invoice" | "retail_receipt">("sales_invoice");
  const [saleFooterText, setSaleFooterText] = useState<string | null>(null);
  const [orgBranding, setOrgBranding] = useState<{ name?: string; address?: string; city?: string; phone?: string } | null>(null);
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(() => {
    if (typeof window === "undefined") return "default-sales-invoice";
    try {
      return window.localStorage.getItem(TEMPLATE_CHOICE_KEY) || "default-sales-invoice";
    } catch {
      return "default-sales-invoice";
    }
  });
  const chooseTemplate = (id: string) => {
    setSelectedTemplateId(id);
    try {
      window.localStorage.setItem(TEMPLATE_CHOICE_KEY, id);
    } catch {
      // non-blocking: the choice still applies for this visit
    }
  };
  // Tick-selection + already-printed marks. Printed marks persist on the
  // sale (invoice_printed_at) once the additive migration is applied;
  // until then — and as an immediate mark after printing — they are kept
  // on this device so an invoice is never printed twice by accident.
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [localPrinted, setLocalPrinted] = useState<LocalPrintedMarks>(() => {
    // Device-local marks; read once on the client. They only affect the
    // generated list (never the first paint), so no hydration mismatch.
    if (typeof window === "undefined") return {};
    try {
      return parseLocalPrintedMarks(window.localStorage.getItem(LOCAL_PRINTED_MARKS_KEY));
    } catch {
      return {};
    }
  });
  const [printedPersisted, setPrintedPersisted] = useState<boolean | null>(null);
  const [printedFilter, setPrintedFilter] = useState<"all" | "unprinted" | "printed">("all");
  const [marking, setMarking] = useState(false);
  const [markMessage, setMarkMessage] = useState<string | null>(null);
  const [printLoadSummary, setPrintLoadSummary] = useState<LoadFormSummary | null>(null);
  const [loadTemplate, setLoadTemplate] = useState<PrintTemplate>(() => cloneDefaultTemplate("load_form"));

  const saveLocalPrinted = (next: LocalPrintedMarks) => {
    setLocalPrinted(next);
    try {
      window.localStorage.setItem(LOCAL_PRINTED_MARKS_KEY, serializeLocalPrintedMarks(next));
    } catch {
      // non-blocking
    }
  };

  // Fetch options + org branding + templates on mount
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      authorizedFetch("/api/sales/invoices/options"),
      authorizedFetch("/api/print-templates?doc_type=sales_invoice"),
      authorizedFetch("/api/print-templates?doc_type=load_form"),
      authorizedFetch("/api/org/branding"),
      authorizedFetch("/api/identity/organization/settings"),
    ])
      .then(async ([optionsRes, templatesRes, loadTemplatesRes, orgRes, settingsRes]) => {
        if (cancelled) return;
        const [optionsData, templatesData, loadTemplatesData, orgData, settingsData] = await Promise.all([
          optionsRes.json(),
          templatesRes.json(),
          loadTemplatesRes.json().catch(() => null),
          orgRes.json(),
          settingsRes.json().catch(() => null),
        ]);
        setSaleFooterText(typeof settingsData?.saleFooterText === "string" ? settingsData.saleFooterText : null);
        if (cancelled) return;
        if (optionsData?.ok) {
          if (Array.isArray(optionsData.customers)) setCustomers(optionsData.customers);
          if (Array.isArray(optionsData.salesmen)) setSalesmen(optionsData.salesmen);
          if (Array.isArray(optionsData.routes)) setRoutes(optionsData.routes);
          if (Array.isArray(optionsData.areas)) setAreas(optionsData.areas);
          if (Array.isArray(optionsData.cities)) setCities(optionsData.cities);
        }
        if (templatesData?.ok && Array.isArray(templatesData.templates)) {
          setTemplates(templatesData.templates as TemplateOption[]);
          // Keep the remembered dropdown choice when it still exists;
          // only fall back to the org default when there is none.
          const remembered = (() => {
            try {
              return window.localStorage.getItem(TEMPLATE_CHOICE_KEY);
            } catch {
              return null;
            }
          })();
          if (!remembered || !templatesData.templates.some((t: TemplateOption) => t.id === remembered)) {
            const def = templatesData.templates.find((t: TemplateOption) => t.is_default);
            if (def) setSelectedTemplateId(def.id);
          }
        }
        if (loadTemplatesData?.ok && Array.isArray(loadTemplatesData.templates)) {
          const def = loadTemplatesData.templates.find((t: TemplateOption) => t.is_default);
          if (def) setLoadTemplate(def.config);
        }
        if (orgData?.ok) {
          setOrgBranding(orgData.branding ?? null);
        }
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load selected template config when template changes
  useEffect(() => {
    const tpl = templates.find((t) => t.id === selectedTemplateId);
    if (tpl) {
      setTemplate(tpl.config);
    } else {
      setTemplate(cloneDefaultTemplate("sales_invoice"));
    }
  }, [selectedTemplateId, templates]);

  const toggle = (list: string[], id: string, setList: (v: string[]) => void) =>
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const toggleText = (list: string[], value: string, setList: (v: string[]) => void) =>
    setList(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);

  const applyRangeKey = (key: RangeKey) => {
    setRangeKey(key);
    const today = new Date();
    const fmt = toDateInputValue;
    if (key === "today") {
      setDateFrom(fmt(today));
      setDateTo(fmt(today));
    } else if (key === "last7") {
      const from = new Date(today);
      from.setDate(today.getDate() - 6);
      setDateFrom(fmt(from));
      setDateTo(fmt(today));
    } else if (key === "last30") {
      const from = new Date(today);
      from.setDate(today.getDate() - 29);
      setDateFrom(fmt(from));
      setDateTo(fmt(today));
    } else {
      setDateFrom("");
      setDateTo("");
    }
  };

  const setCustomDate = (setter: (v: string) => void, value: string) => {
    setter(value);
    setRangeKey("custom");
  };

  const generate = async () => {
    setLoading(true);
    setError(null);
    setGenerated(false);
    setDocs([]);
    setSelectedIds([]);
    setMarkMessage(null);
    try {
      const params = new URLSearchParams();
      if (selectedCustomers.length > 0) params.set("customer_ids", selectedCustomers.join(","));
      if (selectedSalesmen.length > 0) params.set("salesman_ids", selectedSalesmen.join(","));
      if (selectedRoutes.length > 0) params.set("route_ids", selectedRoutes.join(","));
      if (selectedAreas.length > 0) params.set("areas", selectedAreas.join(","));
      if (selectedCities.length > 0) params.set("cities", selectedCities.join(","));
      if (dateFrom) params.set("date_from", dateFrom);
      if (dateTo) params.set("date_to", dateTo);
      const res = await authorizedFetch(`/api/sales/invoices/query?${params.toString()}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || t('sell.invoiceGen.loadFailed'));
      const loaded = (data.docs ?? []) as SalesInvoiceDoc[];
      setDocs(loaded);
      setPrintedPersisted(data.printed_marks_persisted !== false);
      // Tick everything not printed yet — the daily run is "print what is
      // new"; already-printed invoices stay unticked so they are not
      // printed again by accident. Clear / re-tick freely below.
      setSelectedIds(
        loaded.filter((doc) => !isInvoicePrinted(doc, localPrinted)).map((doc) => doc.transaction_id),
      );
      setGenerated(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('sell.invoiceGen.loadFailed'));
    } finally {
      setLoading(false);
    }
  };

  const visibleDocs = useMemo(
    () =>
      docs.filter((doc) =>
        printedFilter === "all"
          ? true
          : printedFilter === "printed"
            ? isInvoicePrinted(doc, localPrinted)
            : !isInvoicePrinted(doc, localPrinted),
      ),
    [docs, printedFilter, localPrinted],
  );

  const selection = useMemo(
    () => summarizeSelection(docs, selectedIds, localPrinted),
    [docs, selectedIds, localPrinted],
  );
  const selectedDocs = useMemo(
    () => docs.filter((doc) => selectedIds.includes(doc.transaction_id)),
    [docs, selectedIds],
  );

  const groupedBySalesman = useMemo(() => {
    const map = new Map<string, SalesInvoiceDoc[]>();
    for (const doc of visibleDocs) {
      const key = doc.salesman_id ?? "unassigned";
      const list = map.get(key);
      if (list) list.push(doc);
      else map.set(key, [doc]);
    }
    return [...map.entries()].map(([id, list]) => ({
      salesman_id: id,
      salesman_name: list[0]?.salesman_name ?? t('sell.invoiceGen.salesmanFallback'),
      docs: list,
      total: list.reduce((s, d) => s + d.grand_total, 0),
    }));
  }, [visibleDocs, t]);

  const rangeLabel = () => {
    if (rangeKey === "today") return t('sell.invoiceGen.rangeToday');
    if (rangeKey === "last7") return t('sell.invoiceGen.rangeLast7');
    if (rangeKey === "last30") return t('sell.invoiceGen.rangeLast30');
    return dateFrom && dateTo ? t('sell.invoiceGen.rangeSpan').replace('{from}', dateFrom).replace('{to}', dateTo) : t('sell.invoiceGen.rangeCustom');
  };

  const openPrint = (list: SalesInvoiceDoc[], title: string, withLoadSummary = false) => {
    setPrintDocs(list);
    setPrintTitle(title);
    // Combined print: the load summary for exactly these invoices prints
    // first (warehouse picking sheet), then each invoice on its own page.
    setPrintLoadSummary(
      withLoadSummary ? buildLoadSummaryFromInvoiceDocs(list, { org: orgBranding }) : null,
    );
    setShowPrint(true);
  };

  // Mark (or clear) the already-printed flag. Device-local first so the
  // badge shows immediately and survives a missing migration / offline
  // mark call; the API then persists it on the sale for every device.
  const markPrinted = async (list: SalesInvoiceDoc[], printed: boolean) => {
    if (list.length === 0) return;
    const ids = list.map((doc) => doc.transaction_id);
    const now = new Date().toISOString();
    const nextLocal = { ...localPrinted };
    for (const id of ids) {
      if (printed) nextLocal[id] = now;
      else delete nextLocal[id];
    }
    saveLocalPrinted(nextLocal);
    // Just-printed invoices untick themselves so the same set is not
    // printed again by a second tap; re-tick to reprint on purpose.
    if (printed) setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    setDocs((prev) =>
      prev.map((doc) =>
        ids.includes(doc.transaction_id)
          ? {
              ...doc,
              printed_at: printed ? now : null,
              print_count: printed ? (doc.print_count ?? 0) + 1 : 0,
            }
          : doc,
      ),
    );
    setMarking(true);
    try {
      const res = await authorizedFetch("/api/sales/invoices/printed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transaction_ids: ids, printed }),
      });
      const data = await res.json().catch(() => null);
      if (data?.ok && data.persisted) {
        setPrintedPersisted(true);
        setMarkMessage(
          printed
            ? `${ids.length} invoice(s) marked as already printed.`
            : `Printed mark cleared for ${ids.length} invoice(s).`,
        );
      } else if (data?.ok) {
        setPrintedPersisted(false);
        setMarkMessage("Printed mark saved on this device only — it will show on every device once the database update is applied.");
      } else {
        setMarkMessage("Printed mark saved on this device; it could not be saved for other devices right now.");
      }
    } catch {
      setMarkMessage("Printed mark saved on this device; it could not be saved for other devices right now.");
    } finally {
      setMarking(false);
    }
  };

  const count = docs.length;

  return (
    <div className="sales-generator space-y-4">
      {/* Template Selector Bar */}
      <div className="sales-generator-toolbar flex flex-wrap items-center gap-3 rounded border border-border bg-muted/30 p-3">
        <label className="flex items-center gap-2 text-sm text-foreground/80">
          <span className="font-medium">{t('sell.invoiceGen.templateLabel')}</span>
          <select
            value={selectedTemplateId}
            onChange={(e) => chooseTemplate(e.target.value)}
            className="rounded border border-border bg-card px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.is_builtin ? " (default)" : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowCustomizer(true)}
            className="rounded border border-primary px-3 py-1.5 text-xs text-primary hover:bg-primary/5"
          >
            Customize
          </button>
        </label>
        {/* Template switch: which document Customize edits — wholesale
            invoice or retail receipt. Both open the same customizer; the
            key below remounts it so it loads the switched document's
            saved template instead of keeping the previous one. */}
        <div role="group" aria-label={t('print.template.customizeDoc')} className="flex flex-wrap gap-1.5">
          {([
            { doc: "sales_invoice" as const, label: t('print.template.docSalesInvoice') },
            { doc: "retail_receipt" as const, label: t('print.template.docRetailReceipt') },
          ]).map((option) => (
            <button
              key={option.doc}
              type="button"
              aria-pressed={customizerDocType === option.doc}
              onClick={() => setCustomizerDocType(option.doc)}
              className={`min-h-11 rounded-lg border px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                customizerDocType === option.doc
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground hover:bg-muted"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        {orgBranding && (
          <span className="text-xs text-muted-foreground">
            Business: {orgBranding.name}
          </span>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded border border-border bg-muted/30 p-4">
          <h3 className="mb-2 text-sm font-medium text-foreground">{t('sell.invoiceGen.customersHeading')}</h3>
          {customers.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t('sell.invoiceGen.loadingCustomers')}</p>
          ) : (
            <div className="max-h-44 space-y-1 overflow-y-auto">
              {customers.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm text-foreground/80">
                  <input
                    type="checkbox"
                    checked={selectedCustomers.includes(c.id)}
                    onChange={() => toggle(selectedCustomers, c.id, setSelectedCustomers)}
                    className="accent-primary"
                  />
                  <span className="truncate">{c.label}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="rounded border border-border bg-muted/30 p-4">
          <h3 className="mb-2 text-sm font-medium text-foreground">{t('sell.invoiceGen.salesmenHeading')}</h3>
          {salesmen.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t('sell.invoiceGen.loadingSalesmen')}</p>
          ) : (
            <div className="max-h-44 space-y-1 overflow-y-auto">
              {salesmen.map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-sm text-foreground/80">
                  <input
                    type="checkbox"
                    checked={selectedSalesmen.includes(s.id)}
                    onChange={() => toggle(selectedSalesmen, s.id, setSelectedSalesmen)}
                    className="accent-primary"
                  />
                  <span className="truncate">{s.label}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="rounded border border-border bg-muted/30 p-4">
          <h3 className="mb-2 text-sm font-medium text-foreground">{t('sell.invoiceGen.routesHeading')}</h3>
          {routes.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t('sell.invoiceGen.loadingRoutes')}</p>
          ) : (
            <div className="max-h-44 space-y-1 overflow-y-auto">
              {routes.map((r) => (
                <label key={r.id} className="flex items-center gap-2 text-sm text-foreground/80">
                  <input
                    type="checkbox"
                    checked={selectedRoutes.includes(r.id)}
                    onChange={() => toggle(selectedRoutes, r.id, setSelectedRoutes)}
                    className="accent-primary"
                  />
                  <span className="truncate">{r.label}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="rounded border border-border bg-muted/30 p-4">
          <h3 className="mb-2 text-sm font-medium text-foreground">{t('sell.invoiceGen.areasHeading')}</h3>
          {areas.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t('sell.invoiceGen.noAreas')}</p>
          ) : (
            <div className="max-h-44 space-y-1 overflow-y-auto">
              {areas.map((a) => (
                <label key={a} className="flex items-center gap-2 text-sm text-foreground/80">
                  <input
                    type="checkbox"
                    checked={selectedAreas.includes(a)}
                    onChange={() => toggleText(selectedAreas, a, setSelectedAreas)}
                    className="accent-primary"
                  />
                  <span className="truncate">{a}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="rounded border border-border bg-muted/30 p-4">
          <h3 className="mb-2 text-sm font-medium text-foreground">{t('sell.invoiceGen.citiesHeading')}</h3>
          {cities.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t('sell.invoiceGen.noCities')}</p>
          ) : (
            <div className="max-h-44 space-y-1 overflow-y-auto">
              {cities.map((c) => (
                <label key={c} className="flex items-center gap-2 text-sm text-foreground/80">
                  <input
                    type="checkbox"
                    checked={selectedCities.includes(c)}
                    onChange={() => toggleText(selectedCities, c, setSelectedCities)}
                    className="accent-primary"
                  />
                  <span className="truncate">{c}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="rounded border border-border bg-muted/30 p-4">
          <h3 className="mb-2 text-sm font-medium text-foreground">{t('sell.invoiceGen.periodHeading')}</h3>
          <div className="flex flex-wrap gap-2">
            {(["today", "last7", "last30"] as RangeKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => applyRangeKey(key)}
                className={`rounded px-2.5 py-1 text-xs ${
                  rangeKey === key ? "bg-primary text-white" : "border border-border text-foreground/80"
                }`}
              >
                {key === "today" ? t('sell.invoiceGen.rangeToday') : key === "last7" ? t('sell.invoiceGen.range7days') : t('sell.invoiceGen.range30days')}
              </button>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <input type="date" value={dateFrom} onChange={(e) => setCustomDate(setDateFrom, e.target.value)} className={inputCls} aria-label={t('sell.invoiceGen.dateFromAria')} />
            <input type="date" value={dateTo} onChange={(e) => setCustomDate(setDateTo, e.target.value)} className={inputCls} aria-label={t('sell.invoiceGen.dateToAria')} />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={generate}
          disabled={loading}
          className="rounded bg-primary px-5 py-2.5 text-sm font-medium text-white hover:bg-primary/90 disabled:opacity-50"
        >
          {loading ? t('sell.invoiceGen.generating') : t('sell.invoiceGen.generate')}
        </button>
        <button
          type="button"
          onClick={() => setShowCustomizer(true)}
          className="rounded border border-primary px-5 py-2.5 text-sm font-medium text-primary hover:bg-primary/5"
        >
          Customize Template
        </button>
        {generated && count > 0 && (
          <button
            type="button"
            onClick={() => openPrint(docs, `All Invoices (${count})`)}
            className="rounded border border-primary px-5 py-2.5 text-sm font-medium text-primary hover:bg-primary/5"
          >
            Print All ({count})
          </button>
        )}
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {generated && count === 0 && (
        <p className="text-sm text-muted-foreground">{t('sell.invoiceGen.noInvoices')}</p>
      )}

      {generated && count > 0 && (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            <span className="font-semibold">{count}</span> invoice{count > 1 ? "s" : ""} found for period{" "}
            <span className="font-semibold">{rangeLabel()}</span> ·{" "}
            <span className="font-semibold">{selection.printedIds.length}</span> already printed,{" "}
            <span className="font-semibold">{selection.unprintedIds.length}</span> not printed yet. Not-printed
            invoices are ticked for you — tick or untick any invoice, then print the ticked set together with its
            load summary.
          </p>

          {/* Tick-selection bar */}
          <div className="space-y-3 rounded border border-border bg-muted/30 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-foreground">
                {selection.selectedCount} selected · <span className="tabular-nums">{fmt(selection.selectedTotal)}</span>
                {selection.selectedPrintedCount > 0
                  ? ` · ${selection.selectedPrintedCount} already printed`
                  : ""}
              </span>
              <div className="flex-1" />
              <div role="group" aria-label="Show invoices" className="flex flex-wrap gap-1.5">
                {([
                  { key: "all" as const, label: `All (${count})` },
                  { key: "unprinted" as const, label: `Not printed (${selection.unprintedIds.length})` },
                  { key: "printed" as const, label: `Already printed (${selection.printedIds.length})` },
                ]).map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    aria-pressed={printedFilter === option.key}
                    onClick={() => setPrintedFilter(option.key)}
                    className={`min-h-11 rounded-lg border px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      printedFilter === option.key
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-foreground hover:bg-muted"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedIds(visibleDocs.map((doc) => doc.transaction_id))}
                className="min-h-11 rounded border border-border bg-card px-3 text-sm text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Select shown
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(selection.unprintedIds)}
                className="min-h-11 rounded border border-border bg-card px-3 text-sm text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Select not printed
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                disabled={selection.selectedCount === 0}
                className="min-h-11 rounded border border-border bg-card px-3 text-sm text-foreground hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Clear ticks
              </button>
              <div className="flex-1" />
              <button
                type="button"
                disabled={selection.selectedCount === 0 || marking}
                onClick={() => void markPrinted(selectedDocs, true)}
                className="min-h-11 rounded border border-success px-3 text-sm font-medium text-success hover:bg-success-light disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Mark selected printed
              </button>
              <button
                type="button"
                disabled={selection.selectedPrintedCount === 0 || marking}
                onClick={() =>
                  void markPrinted(
                    selectedDocs.filter((doc) => isInvoicePrinted(doc, localPrinted)),
                    false,
                  )
                }
                className="min-h-11 rounded border border-border bg-card px-3 text-sm text-foreground hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Clear printed mark
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={selection.selectedCount === 0}
                onClick={() =>
                  openPrint(
                    selectedDocs,
                    `Load summary + ${selection.selectedCount} invoice(s)`,
                    true,
                  )
                }
                className="min-h-11 rounded bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Print selected + load summary ({selection.selectedCount})
              </button>
              <button
                type="button"
                disabled={selection.selectedCount === 0}
                onClick={() => openPrint(selectedDocs, `Selected invoices (${selection.selectedCount})`)}
                className="min-h-11 rounded border border-primary px-5 text-sm font-medium text-primary hover:bg-primary/5 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Print selected only
              </button>
              {printedPersisted === false && (
                <span className="text-xs text-muted-foreground">
                  Already-printed marks are saved on this device only until the database update is applied.
                </span>
              )}
            </div>
            {markMessage && <p className="text-sm text-muted-foreground">{markMessage}</p>}
          </div>

          {visibleDocs.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {printedFilter === "printed"
                ? "No invoice in this list has been printed yet."
                : "Every invoice in this list is already printed."}
            </p>
          )}

          {groupedBySalesman.map((sm) => {
            const groupIds = sm.docs.map((doc) => doc.transaction_id);
            const groupSelected = groupIds.filter((id) => selectedIds.includes(id)).length;
            return (
            <div key={sm.salesman_id} className="overflow-hidden rounded border border-border">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-primary/5 px-4 py-2">
                <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-foreground">
                  <input
                    type="checkbox"
                    checked={groupSelected === groupIds.length && groupIds.length > 0}
                    ref={(el) => {
                      if (el) el.indeterminate = groupSelected > 0 && groupSelected < groupIds.length;
                    }}
                    onChange={() => setSelectedIds(toggleGroupSelection(selectedIds, groupIds))}
                    className="h-5 w-5 accent-primary"
                    aria-label={`Select all of ${sm.salesman_name}'s invoices`}
                  />
                  {sm.salesman_name}
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-muted-foreground">
                    {groupSelected}/{sm.docs.length} selected · {sm.docs.length} invoice{sm.docs.length > 1 ? "s" : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => openPrint(sm.docs, t('sell.invoiceGen.printTitle').replace('{name}', sm.salesman_name).replace('{count}', String(sm.docs.length)))}
                    className="min-h-11 rounded border border-primary px-3 text-xs text-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Print {sm.salesman_name}&apos;s Invoices
                  </button>
                </div>
              </div>
              <ul className="divide-y divide-border">
                {sm.docs.map((doc) => {
                  const printedAt = invoicePrintedAt(doc, localPrinted);
                  const printed = isInvoicePrinted(doc, localPrinted);
                  return (
                  <li key={doc.transaction_id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm text-foreground/80">
                    <label className="flex min-h-11 flex-wrap items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(doc.transaction_id)}
                        onChange={() => toggle(selectedIds, doc.transaction_id, setSelectedIds)}
                        className="h-5 w-5 accent-primary"
                        aria-label={`Select invoice ${doc.invoice_number}`}
                      />
                      <span className="font-medium text-foreground">Invoice {doc.invoice_number}</span>
                      <span className="text-xs text-muted-foreground">
                        {doc.sale_date ?? "—"} · {doc.shop_name ? `${doc.shop_name} (${doc.customer_name})` : doc.customer_name}
                        {doc.customer_city ? ` · ${doc.customer_city}` : ""}
                        {` · ${doc.lines.length} item${doc.lines.length === 1 ? "" : "s"}`}
                      </span>
                      {printed && (
                        <span className="rounded-full bg-success-light px-2 py-1 text-xs font-medium text-success">
                          Already printed
                          {printedAt ? ` · ${printedAt.slice(0, 10)}` : ""}
                          {(doc.print_count ?? 0) > 1 ? ` · ${doc.print_count} times` : ""}
                        </span>
                      )}
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums">{fmt(doc.grand_total)}</span>
                      <button
                        type="button"
                        onClick={() => openPrint([doc], `Invoice ${doc.invoice_number}`)}
                        className="min-h-11 rounded border border-primary px-3 text-xs text-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Print
                      </button>
                    </div>
                  </li>
                  );
                })}
              </ul>
            </div>
            );
          })}
        </div>
      )}

      {showPrint && (
        <div className="fixed inset-0 z-[110] overflow-y-auto bg-foreground/20 p-4">
          {/* The sheet shows at its true width: thermal slip, A4, or A3.
              The @page rule below switches with it. */}
          <div
            className="mx-auto max-w-[297mm] rounded border border-border bg-white shadow-xl"
            style={{ maxWidth: `${getInvoicePaperWidthMm(template) ?? getInvoiceSheetWidthMm(template) ?? 210}mm` }}
          >
            <div className="mb-3 flex justify-between border-b border-border px-4 py-3 print:hidden">
              <h2 className="text-lg font-semibold text-foreground">{printTitle}</h2>
              <div className="flex gap-2">
                <button
                  onClick={() => setShowPrint(false)}
                  className="rounded border border-border bg-white px-4 py-2 text-sm text-foreground"
                >
                  Close
                </button>
                <button
                  onClick={() => {
                    window.print();
                    // Printing marks these invoices already printed, so the
                    // next Generate leaves them unticked. If the print was
                    // cancelled or jammed, "Clear printed mark" undoes it.
                    void markPrinted(printDocs, true);
                  }}
                  className="min-h-11 rounded bg-primary px-4 py-2 text-sm text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Print / Save PDF
                </button>
              </div>
            </div>
            <p className="px-4 pb-3 text-xs text-muted-foreground print:hidden">
              Printing marks {printDocs.length} invoice(s) as already printed
              {printLoadSummary ? ", with the load summary for the ticked invoices first" : ""}. Cancelled or
              jammed? Close this and use “Clear printed mark” on the ticked invoices.
            </p>
            <div className="p-6 print:p-0">
              {printLoadSummary && (
                <div style={{ pageBreakAfter: printDocs.length > 0 ? "always" : undefined }}>
                  <LoadFormDocument
                    summary={printLoadSummary}
                    template={loadTemplate}
                    salesmanLabels={[...new Set(printDocs.map((doc) => doc.salesman_name))].join(", ")}
                    rangeLabel={rangeLabel()}
                  />
                </div>
              )}
              {printDocs.map((doc, i) => (
                <div key={doc.transaction_id} style={{ pageBreakAfter: i < printDocs.length - 1 ? "always" : undefined }}>
                  <SalesInvoiceDocument doc={doc} template={template} rangeLabel={rangeLabel()} saleFooterText={saleFooterText} />
                </div>
              ))}
            </div>
          </div>
          <style>{`
            @page { size: ${(() => {
              const thermal = getInvoicePaperWidthMm(template);
              if (thermal !== null) return `${thermal}mm auto; margin: 0`;
              return getInvoiceSheetWidthMm(template) === 297 ? "A3; margin: 8mm" : "A4; margin: 8mm";
            })()}; }
            @media print {
              html, body { background: #fff !important; }
              body * { visibility: hidden; }
              .fixed,
              .fixed * { visibility: visible; }
              .fixed {
                position: absolute;
                inset: 0;
                overflow: visible;
                background: #fff;
                padding: 0;
              }
              .fixed > div {
                max-width: 100% !important;
                box-shadow: none !important;
                border: none !important;
              }
            }
          `}</style>
        </div>
      )}

      {showCustomizer && (
        <TemplateCustomizer
          key={customizerDocType}
          docType={customizerDocType}
          previewRenderer={(t) =>
            customizerDocType === "retail_receipt" ? (
              <POSReceiptPreview receipt={sampleReceipt} template={t} saleFooterText={saleFooterText} />
            ) : (
              <SalesInvoiceDocument
                doc={previewDoc}
                template={t}
                rangeLabel={rangeLabel()}
                saleFooterText={saleFooterText}
              />
            )
          }
          onClose={() => setShowCustomizer(false)}
          onSaved={(t) => {
            // Only the wholesale template feeds this screen's print view;
            // a retail save must never overwrite it.
            if (customizerDocType === "sales_invoice") setTemplate(t);
          }}
          orgBranding={orgBranding}
        />
      )}
    </div>
  );
}

function fmt(n: number): string {
  return new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0);
}

// Sample receipt used as the live preview when the customizer switch is on
// retail. Fixed sample data only — never a live clock call during render.
// Sample invoice used as the live preview inside the customizer.
const sampleReceipt: Receipt = {
  scope: "sample",
  business: "Your Business",
  number: "S-100000",
  date: "29-Oct-2026",
  customer: "Walk-in customer",
  lineSubtotal: 300,
  lineDiscount: 0,
  subtotal: 300,
  invoiceDiscount: 0,
  tax: 0,
  taxRate: 0,
  total: 300,
  received: 500,
  change: 200,
  payment: "cash",
  lines: [
    { name: "Sample Product A", quantity: "2", unit: "Pcs", price: "100", discount: "0" },
    { name: "Sample Product B", quantity: "1", unit: "Pcs", price: "100", discount: "0" },
  ],
};
const previewDoc: SalesInvoiceDoc = {
  transaction_id: "preview",
  invoice_number: "S-100123",
  sale_date: "2026-08-19",
  payment_type: "cash",
  total_amount: 24200,
  discount_amount: 500,
  tax_rate: 0,
  tax_amount: 0,
  credit_due_date: null,
  customer_id: "preview-customer",
  customer_name: "Sample Shop",
  shop_name: "Al-Noor General Store",
  customer_city: "Faisalabad",
  customer_area: "Peoples Colony",
  customer_phone: null,
  salesman_id: "preview-salesman",
  salesman_name: "Mohammad Aslam",
  delivery_status: "undelivered",
  loaded_at: null,
  delivered_at: null,
  load_vehicle_number: null,
  load_driver_name: null,
  org_name: "Aankh Distributors",
  org_address: "Main Bazaar, Faisalabad",
  org_phone: "0300-1234567",
  lines: [
    {
      product_id: 1,
      product_name: "Cotton 220g",
      unit_type: "Cotton",
      subunit_type: "Box",
      main_unit_label: "Cotton",
      subunit_unit_label: "Box",
      unit_mode: "main",
      quantity: 5,
      quantity_text: "5 Cotton",
      selling_price: 4200,
      discount: 0,
      line_total: 21000,
    },
    {
      product_id: 2,
      product_name: "Rice 1kg",
      unit_type: "Bag",
      subunit_type: "Pouch",
      main_unit_label: "Bag",
      subunit_unit_label: "Pouch",
      unit_mode: "subunit",
      quantity: 12,
      quantity_text: "12 Pouch",
      selling_price: 350,
      discount: 500,
      line_total: 3700,
    },
  ],
  grand_total: 24200,
  discount_total: 500,
  tax_total: 0,
};
