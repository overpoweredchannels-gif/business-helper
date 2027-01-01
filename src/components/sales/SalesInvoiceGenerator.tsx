"use client";

import { useEffect, useMemo, useState } from "react";
import { authorizedFetch } from "@/lib/tradeos/authorized-fetch";
import { useRegional } from "@/components/regional/RegionalProvider";
import type { SalesInvoiceDoc } from "@/lib/sales/sales-invoice-service";
import { SalesInvoiceDocument } from "@/lib/sales/sales-invoice-render";
import { getInvoicePaperWidthMm, getInvoiceSheetWidthMm, type PrintTemplate } from "@/lib/print/print-template-types";
import { cloneDefaultTemplate } from "@/lib/print/default-templates";
import TemplateCustomizer from "@/components/print/TemplateCustomizer";
import { POSReceiptPreview, type Receipt } from "@/components/sales/POSReceipt";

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
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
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
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("default-sales-invoice");

  // Fetch options + org branding + templates on mount
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      authorizedFetch("/api/sales/invoices/options"),
      authorizedFetch("/api/print-templates?doc_type=sales_invoice"),
      authorizedFetch("/api/org/branding"),
      authorizedFetch("/api/identity/organization/settings"),
    ])
      .then(async ([optionsRes, templatesRes, orgRes, settingsRes]) => {
        if (cancelled) return;
        const [optionsData, templatesData, orgData, settingsData] = await Promise.all([
          optionsRes.json(),
          templatesRes.json(),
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
          const def = templatesData.templates.find((t: TemplateOption) => t.is_default);
          if (def) setSelectedTemplateId(def.id);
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
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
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
      setDocs(data.docs ?? []);
      setGenerated(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('sell.invoiceGen.loadFailed'));
    } finally {
      setLoading(false);
    }
  };

  const groupedBySalesman = useMemo(() => {
    const map = new Map<string, SalesInvoiceDoc[]>();
    for (const doc of docs) {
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
  }, [docs, t]);

  const rangeLabel = () => {
    if (rangeKey === "today") return t('sell.invoiceGen.rangeToday');
    if (rangeKey === "last7") return t('sell.invoiceGen.rangeLast7');
    if (rangeKey === "last30") return t('sell.invoiceGen.rangeLast30');
    return dateFrom && dateTo ? t('sell.invoiceGen.rangeSpan').replace('{from}', dateFrom).replace('{to}', dateTo) : t('sell.invoiceGen.rangeCustom');
  };

  const openPrint = (list: SalesInvoiceDoc[], title: string) => {
    setPrintDocs(list);
    setPrintTitle(title);
    setShowPrint(true);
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
            onChange={(e) => setSelectedTemplateId(e.target.value)}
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
            <span className="font-semibold">{rangeLabel()}</span>. Use the buttons below to print a single invoice, a
            salesman&apos;s set, or everything at once.
          </p>
          {groupedBySalesman.map((sm) => (
            <div key={sm.salesman_id} className="overflow-hidden rounded border border-border">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-primary/5 px-4 py-2">
                <span className="text-sm font-semibold text-foreground">{sm.salesman_name}</span>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-muted-foreground">{sm.docs.length} invoice{sm.docs.length > 1 ? "s" : ""}</span>
                  <button
                    type="button"
                    onClick={() => openPrint(sm.docs, t('sell.invoiceGen.printTitle').replace('{name}', sm.salesman_name).replace('{count}', String(sm.docs.length)))}
                    className="rounded border border-primary px-3 py-1 text-xs text-primary hover:bg-primary/5"
                  >
                    Print {sm.salesman_name}&apos;s Invoices
                  </button>
                </div>
              </div>
              <ul className="divide-y divide-border">
                {sm.docs.map((doc) => (
                  <li key={doc.transaction_id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm text-foreground/80">
                    <div>
                      <span className="font-medium text-foreground">Invoice {doc.invoice_number}</span>
                      <span className="ml-2 text-xs text-muted-foreground">
                        {doc.sale_date ?? "—"} · {doc.customer_name}
                        {doc.customer_city ? ` · ${doc.customer_city}` : ""}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums">{fmt(doc.grand_total)}</span>
                      <button
                        type="button"
                        onClick={() => openPrint([doc], `Invoice ${doc.invoice_number}`)}
                        className="rounded border border-primary px-3 py-1 text-xs text-primary hover:bg-primary/5"
                      >
                        Print
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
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
                <button onClick={() => window.print()} className="rounded bg-primary px-4 py-2 text-sm text-white">
                  Print / Save PDF
                </button>
              </div>
            </div>
            <div className="p-6 print:p-0">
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
  total_amount: 24500,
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
  grand_total: 24500,
  discount_total: 500,
  tax_total: 0,
};
