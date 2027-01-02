"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import { authorizedFetch } from "@/lib/tradeos/authorized-fetch";
import { useRegional } from "@/components/regional/RegionalProvider";
import {
  COLUMN_PALETTE,
  PRINT_FONTS,
  getInvoicePaper,
  getInvoiceSheetWidthMm,
  type PrintColumn,
  type PrintDocumentType,
  type PrintTemplate,
  type ReceiptLanguage,
} from "@/lib/print/print-template-types";
import { normalizeReceiptWidthMm } from "@/lib/print/retail-receipt";
import { ReferenceTemplateReview } from "./ReferenceTemplateReview";
import { cloneDefaultTemplate } from "@/lib/print/default-templates";

export interface TemplateCustomizerProps {
  docType: PrintDocumentType;
  /** Renders the live preview for the current template config. */
  previewRenderer: (template: PrintTemplate) => React.ReactNode;
  onClose: () => void;
  /** Label for the back button that returns to wherever the customizer
   * was opened from (Retail POS, the receipt dialog, …). Defaults to a
   * plain "Back". */
  backLabel?: string;
  /** Called after a template is saved; gives the persisted config. */
  onSaved?: (template: PrintTemplate) => void;
  /** Organization branding for presets (from settings). */
  orgBranding?: { name?: string; address?: string; city?: string; phone?: string } | null;
}

interface TemplateOption {
  id: string;
  name: string;
  description: string | null;
  config: PrintTemplate;
  is_default: boolean;
  is_builtin: boolean;
}

const inputCls =
  "min-h-11 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Drag-and-drop reorder helper for arrays of objects with unique id/key. */
function useDragReorder<T extends { key: string }>(items: T[], onReorder: (newItems: T[]) => void) {
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const dragRefs = useRef<Array<HTMLDivElement | null>>([]);

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) {
      setDraggedIndex(null);
      return;
    }
    const newItems = [...items];
    const [removed] = newItems.splice(draggedIndex, 1);
    newItems.splice(index, 0, removed);
    onReorder(newItems);
    setDraggedIndex(null);
  };

  const handleDragEnd = () => setDraggedIndex(null);

  const setRef = (index: number) => (el: HTMLDivElement | null) => {
    dragRefs.current[index] = el;
  };

  return { draggedIndex, handleDragStart, handleDragOver, handleDrop, handleDragEnd, setRef };
}

/** Drag-and-drop reorder helper for string arrays (e.g. headerOrder). */
function useDragReorderStrings(items: string[], onReorder: (newItems: string[]) => void) {
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const dragRefs = useRef<Array<HTMLDivElement | null>>([]);

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) {
      setDraggedIndex(null);
      return;
    }
    const newItems = [...items];
    const [removed] = newItems.splice(draggedIndex, 1);
    newItems.splice(index, 0, removed);
    onReorder(newItems);
    setDraggedIndex(null);
  };

  const handleDragEnd = () => setDraggedIndex(null);

  const setRef = (index: number) => (el: HTMLDivElement | null) => {
    dragRefs.current[index] = el;
  };

  return { draggedIndex, handleDragStart, handleDragOver, handleDrop, handleDragEnd, setRef };
}

export default function TemplateCustomizer({
  docType,
  previewRenderer,
  onClose,
  onSaved,
  orgBranding,
  backLabel,
}: TemplateCustomizerProps) {
  const { t } = useRegional();
  const SECTIONS: { key: keyof PrintTemplate["header"]; label: string }[] = [
    { key: "showSalesman", label: t('print.template.sectionSalesman') },
    { key: "showCustomer", label: t('print.template.sectionCustomer') },
    { key: "showCustomerCity", label: t('print.template.sectionCustomerCity') },
    { key: "showDate", label: t('print.template.sectionDate') },
    { key: "showInvoiceNo", label: t('print.template.sectionInvoiceNo') },
  ];
  const SIZE_FIELDS: { key: string; label: string }[] = [
    { key: "header.orgNameSizePx", label: t('print.template.sizeBusinessName') },
    { key: "header.contactSizePx", label: t('print.template.sizeAddressPhone') },
    { key: "header.headingSizePx", label: t('print.template.sizeHeading') },
    { key: "header.metaSizePx", label: t('print.template.sizeMetaParty') },
    { key: "columns.headerSizePx", label: t('print.template.sizeTableHeader') },
    { key: "columns.rowSizePx", label: t('print.template.sizeTableRows') },
    { key: "groups.groupSizePx", label: t('print.template.sizeGroupTitles') },
    { key: "salesman.sizePx", label: t('print.template.sizeSalesmanSection') },
    { key: "footer.labelSizePx", label: t('print.template.sizeTotalsLabel') },
    { key: "footer.valueSizePx", label: t('print.template.sizeTotalsValue') },
    { key: "footer.footnoteSizePx", label: t('print.template.sizeFootnote') },
  ];
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [selectedId, setSelectedId] = useState<string>(() => `default-${docType}`);
  const [name, setName] = useState(() => `${cloneDefaultTemplate(docType).name} (Custom)`);
  const [description, setDescription] = useState(() => cloneDefaultTemplate(docType).description ?? "");
  // Edits made before the saved list loads (or after a delete, when no
  // option is selected yet) live here instead of being silently dropped.
  const [draftConfig, setDraftConfig] = useState<PrintTemplate | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Header section order for drag-and-drop
  const [headerOrder, setHeaderOrder] = useState<string[]>(() => [
    "orgName",
    "contact",
    "heading",
    "meta",
  ]);

  useEffect(() => {
    let cancelled = false;
    authorizedFetch(`/api/print-templates?doc_type=${docType}`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.ok && Array.isArray(data.templates)) {
          setTemplates(data.templates as TemplateOption[]);
          const def = (data.templates as TemplateOption[]).find((t) => t.is_default);
          if (def) {
            setSelectedId(def.id);
            setName(def.is_builtin ? `${def.name} (Custom)` : def.name);
            setDescription(def.description ?? def.config.description ?? "");
            setDraftConfig(null);
            setHeaderOrder(def.config.header.headerOrder ?? ["orgName", "contact", "heading", "meta"]);
          }
        }
      })
      .catch(() => setError(t('print.template.loadFailed')));
    return () => {
      cancelled = true;
    };
  }, [docType, t]);

  const selected = useMemo(
    () => templates.find((t) => t.id === selectedId) ?? null,
    [templates, selectedId],
  );

  const working = useMemo(() => {
    if (selected) return selected.config;
    return draftConfig ?? cloneDefaultTemplate(docType);
  }, [selected, draftConfig, docType]);

  const update = (patch: Partial<PrintTemplate>) => {
    const next = { ...working, ...patch };
    if (selected) {
      setTemplates((prev) =>
        prev.map((t) => (t.id === selectedId ? { ...t, config: next } : t)),
      );
    } else {
      setDraftConfig(next);
    }
  };

  const setSize = (field: string, value: number) => {
    const next = structuredClone(working) as PrintTemplate;
    const [section, prop] = field.split(".") as [keyof PrintTemplate, string];
    const sectionObj = next[section] as Record<string, unknown>;
    sectionObj[prop] = value;
    update(next);
  };

  const setHeaderToggle = (key: keyof PrintTemplate["header"], value: boolean) => {
    update({ header: { ...working.header, [key]: value } });
  };

  const moveColumn = (index: number, dir: -1 | 1) => {
    const labels = [...working.columns.labels];
    const target = index + dir;
    if (target < 0 || target >= labels.length) return;
    [labels[index], labels[target]] = [labels[target]!, labels[index]!];
    update({ columns: { ...working.columns, labels } });
  };

  const renameColumn = (index: number, label: string) => {
    const labels = working.columns.labels.map((c, i) => (i === index ? { ...c, label } : c));
    update({ columns: { ...working.columns, labels } });
  };

  const setColumnWidth = (index: number, widthPct: number) => {
    const labels = working.columns.labels.map((c, i) => (i === index ? { ...c, widthPct } : c));
    update({ columns: { ...working.columns, labels } });
  };

  // Field palette: add any renderer-understood column the template does not
  // already have (e.g. Discount/Bonus on a receipt whose default has neither,
  // Main/Subunit Qty on a load form), and remove any column except product.
  // A removed column stays offered in the palette, so it can always be added
  // back; the live preview updates immediately because it renders `working`.
  const addColumn = (column: PrintColumn) => {
    if (working.columns.labels.some((c) => c.key === column.key)) return;
    update({ columns: { ...working.columns, labels: [...working.columns.labels, { ...column }] } });
  };

  const removeColumn = (index: number) => {
    if (working.columns.labels[index]?.key === "product") return;
    update({ columns: { ...working.columns, labels: working.columns.labels.filter((_, i) => i !== index) } });
  };

  const reorderHeaderSections = (newOrder: string[]) => {
    setHeaderOrder(newOrder);
    // The renderer reads headerOrder from template - we'll add it to the template
    update({ header: { ...working.header, headerOrder: newOrder } });
  };

  const handleSelect = (id: string) => {
    setSelectedId(id);
    setDraftConfig(null);
    const t = templates.find((x) => x.id === id);
    if (t) {
      if (t.is_builtin) setName(`${t.name} (Custom)`);
      else setName(t.name);
      setDescription(t.description ?? t.config.description ?? "");
      // Initialize headerOrder from template if present
      if (t.config.header.headerOrder) setHeaderOrder(t.config.header.headerOrder);
      else setHeaderOrder(["orgName", "contact", "heading", "meta"]);
    }
    setMessage(null);
    setError(null);
  };

  const handleSave = async () => {
    const finalName = name.trim() || t('print.template.customTemplate');
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const configToSave = {
        ...working,
        name: finalName,
        description: description.trim() || undefined,
        header: { ...working.header, headerOrder },
      };
      const res = await authorizedFetch("/api/print-templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doc_type: docType,
          name: finalName,
          description: description.trim() || null,
          config: configToSave,
        }),
      });
      const data = await res.json();
      if (!data?.ok) throw new Error(data?.error || t('print.template.saveFailed'));
      setMessage(t('print.template.saved').replace('{name}', finalName));
      onSaved?.(data.template?.config ?? configToSave);
      await reloadTemplates();
      if (data.template?.id) setSelectedId(data.template.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('print.template.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selected || selected.is_builtin) return;
    setError(null);
    setMessage(null);
    try {
      const res = await authorizedFetch(`/api/print-templates/${selected.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!data?.ok) throw new Error(data?.error || t('print.template.deleteFailed'));
      setMessage(t('print.template.deleted').replace('{name}', selected.name));
      await reloadTemplates();
      const def = templates.find((t) => t.is_builtin);
      setDraftConfig(null);
      if (def) {
        setSelectedId(def.id);
        setName(`${def.name} (Custom)`);
        setDescription(def.description ?? def.config.description ?? "");
        setHeaderOrder(def.config.header.headerOrder ?? ["orgName", "contact", "heading", "meta"]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('print.template.deleteFailed'));
    }
  };

  const reloadTemplates = async () => {
    const res = await authorizedFetch(`/api/print-templates?doc_type=${docType}`);
    const data = await res.json();
    if (data?.ok && Array.isArray(data.templates)) {
      setTemplates(data.templates as TemplateOption[]);
    }
  };

  // Drag-and-drop for header sections (string array)
  const {
    draggedIndex: headerDraggedIndex,
    handleDragStart: headerDragStart,
    handleDragOver: headerDragOver,
    handleDrop: headerDrop,
    handleDragEnd: headerDragEnd,
    setRef: setHeaderRef,
  } = useDragReorderStrings(headerOrder, reorderHeaderSections);

  // Drag-and-drop for columns
  const {
    draggedIndex: columnDraggedIndex,
    handleDragStart: columnDragStart,
    handleDragOver: columnDragOver,
    handleDrop: columnDrop,
    handleDragEnd: columnDragEnd,
    setRef: setColumnRef,
  } = useDragReorder(working.columns.labels, (newLabels) => {
    update({ columns: { ...working.columns, labels: newLabels } });
  });

  const headerSectionItems = [
    { id: "orgName", label: t('print.template.sizeBusinessName'), enabled: working.header.showOrgName },
    { id: "contact", label: t('print.template.sizeAddressPhone'), enabled: working.header.showOrgAddress || working.header.showOrgPhone },
    { id: "heading", label: t('print.template.previewDocumentHeading'), enabled: true },
    { id: "meta", label: t('print.template.previewMetaFields'), enabled: true },
  ];

  return (
    <div className="fixed inset-0 z-[120] flex flex-col bg-background">
      <ReferenceTemplateReview docType={docType} previewRenderer={previewRenderer} onAccept={template => {
        const option = { id: template.id, name: template.name, description: t('print.template.fromReferenceDesc'), config: template, is_default: false, is_builtin: true };
        setTemplates(previous => [...previous.filter(t => t.id !== template.id), option]);
        setSelectedId(template.id); setDraftConfig(null); setName(template.name); setDescription(option.description);
        setHeaderOrder(template.header.headerOrder ?? ["orgName", "contact", "heading", "meta"]);
        setMessage(t('print.template.referenceConfirmed').replace('{save}', t('print.template.saveTemplate')));
      }} />
      {/* ------------------------------- Toolbar ------------------------------ */}
      <div className="flex flex-wrap items-center gap-3 border-b border-border bg-card px-4 py-3">
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 min-w-11 rounded-lg border border-input bg-background px-3 py-2 text-sm font-semibold text-foreground hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span aria-hidden="true" className="inline-block rtl:rotate-180">← </span>{backLabel ?? t('common.back')}
        </button>
        <h2 className="text-lg font-semibold text-foreground">
          {t('print.template.customize').replace('{doc}', docType === "sales_invoice" ? t('print.template.docSalesInvoice') : docType === "retail_receipt" ? t('print.template.docRetailReceipt') : t('print.template.docLoadForm'))}
        </h2>
        <div className="flex-1" />
        <select value={selectedId} onChange={(e) => handleSelect(e.target.value)} className={inputCls + " w-auto"}>
          {templates.map((tpl) => (
            <option key={tpl.id} value={tpl.id}>
              {tpl.name}
              {tpl.is_builtin ? t('print.template.builtinSuffix') : ""}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {saving ? t('print.template.saving') : t('print.template.saveTemplate')}
        </button>
        {selected && !selected.is_builtin && (
          <button
            type="button"
            onClick={handleDelete}
            className="min-h-11 rounded-lg border border-destructive px-4 py-2 text-sm text-destructive hover:bg-destructive/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t('common.delete')}
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 rounded-lg border border-input px-4 py-2 text-sm text-foreground/80 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t('common.close')}
        </button>
      </div>

      {/* Which document this template controls: the receipt dialog after
          every sale uses the retail receipt template, never the sales
          invoice template — the strip says so plainly so a customization
          is never expected to change the wrong document. */}
      <p className="border-b border-border bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
        {docType === "retail_receipt" ? t('print.template.controlsReceipt') : docType === "load_form" ? t('print.template.controlsLoadForm') : t('print.template.controlsInvoice')}
      </p>

      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[420px_minmax(0,1fr)] lg:overflow-hidden">
        {/* ------------------------------ Controls ----------------------------- */}
        <div className="border-b border-border bg-background p-4 lg:min-h-0 lg:overflow-y-auto lg:border-b-0 lg:border-r">
          {message && <p className="mb-3 rounded border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-primary">{message}</p>}
          {error && <p className="mb-3 rounded border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}

        <div className="space-y-4">
          {/* Template identity + receipt basics. These persist in the
              existing print_templates config (name/description columns
              plus config jsonb) — no separate storage. */}
          <section className="space-y-4 rounded-2xl border border-border bg-card p-4 shadow-sm">
            <label className="flex flex-col gap-1.5 text-sm text-foreground/80">
              <span className="font-semibold text-foreground">{t('print.template.templateName')}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder={t('print.template.customTemplate')} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm text-foreground/80">
              <span className="font-semibold text-foreground">{t('print.template.description')}</span>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                className={inputCls}
                placeholder="e.g. Store copy — black serif, big rows"
              />
            </label>
            {docType === "retail_receipt" && (
              <>
                <label className="flex flex-col gap-1.5 text-sm text-foreground/80">
                  <span className="font-semibold text-foreground">{t('print.template.sizeBusinessName')}</span>
                  <input
                    value={working.receiptBusinessName ?? ""}
                    onChange={(e) => update({ receiptBusinessName: e.target.value })}
                    className={inputCls}
                    placeholder={orgBranding?.name || t('print.template.sizeBusinessName')}
                  />
                  <span className="text-xs text-muted-foreground">{t('print.template.businessNameHint')}</span>
                </label>
                <label className="flex flex-col gap-1.5 text-sm text-foreground/80">
                  <span className="font-semibold text-foreground">{t('print.template.receiptLanguage')}</span>
                  <select
                    value={working.receiptLanguage ?? ""}
                    onChange={(e) => update({ receiptLanguage: e.target.value ? (e.target.value as ReceiptLanguage) : undefined })}
                    className={inputCls}
                  >
                    <option value="">{t('print.template.receiptLanguageApp')}</option>
                    <option value="en">English</option>
                    <option value="ur">اردو (Urdu)</option>
                    <option value="es">Español</option>
                    <option value="it">Italiano</option>
                  </select>
                  <span className="text-xs text-muted-foreground">{t('print.template.receiptLanguageHint')}</span>
                </label>
              </>
            )}
            <label className="flex flex-col gap-1.5 text-sm text-foreground/80">
              <span className="font-semibold text-foreground">{t('print.template.font')}</span>
              <select
                value={PRINT_FONTS.find((f) => f.family === working.fontFamily)?.id ?? ""}
                onChange={(e) => {
                  const font = PRINT_FONTS.find((f) => f.id === e.target.value);
                  if (font) update({ fontFamily: font.family });
                }}
                className={inputCls}
                style={{ fontFamily: working.fontFamily }}
              >
                {!PRINT_FONTS.some((f) => f.family === working.fontFamily) && (
                  <option value="">{working.fontFamily}</option>
                )}
                {PRINT_FONTS.map((f) => (
                  <option key={f.id} value={f.id} style={{ fontFamily: f.family }}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
          </section>

            {/* Business Settings Presets */}
            {orgBranding && (orgBranding.address || orgBranding.city || orgBranding.phone) && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-foreground">{t('print.template.businessSettings')}</h3>
                <div className="space-y-1.5 text-sm text-foreground/70">
                  <p><strong>{t('print.template.orgBusinessName')}</strong> {orgBranding.name || "—"}</p>
                  <p><strong>{t('print.template.orgAddress')}</strong> {orgBranding.address || "—"}</p>
                  <p><strong>{t('print.template.orgCity')}</strong> {orgBranding.city || "—"}</p>
                  <p><strong>{t('print.template.orgPhone')}</strong> {orgBranding.phone || "—"}</p>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  These values come from Settings → Organization. The template uses them automatically when printing.
                </p>
              </div>
            )}

            {/* Header Section Order (Drag & Drop) */}
            <div>
              <h3 className="mb-2 text-sm font-semibold text-foreground">{t('print.template.headerOrder')}</h3>
              <div className="space-y-1.5">
                {headerSectionItems.map((section, i) => (
                  <div
                    key={section.id}
                    ref={setHeaderRef(i)}
                    draggable
                    onDragStart={(e) => headerDragStart(e, i)}
                    onDragOver={(e) => headerDragOver(e, i)}
                    onDrop={(e) => headerDrop(e, i)}
                    onDragEnd={headerDragEnd}
                    className={`flex items-center gap-2 rounded border p-2 text-sm ${
                      headerDraggedIndex === i ? "opacity-50 ring-2 ring-primary" :
                      section.enabled ? "border-border bg-card" : "border-border/50 bg-muted/50 opacity-60"
                    }`}
                  >
                    <span className="cursor-grab text-muted-foreground">⋮⋮</span>
                    <input
                      type="checkbox"
                      checked={section.enabled}
                      onChange={() => {
                        const key = section.id === "orgName" ? "showOrgName" :
                          section.id === "contact" ? "showOrgAddress" :
                          section.id === "meta" ? "showSalesman" : "showOrgName"; // fallback
                        // Toggle both address and phone together for contact
                        if (section.id === "contact") {
                          update({ header: { ...working.header, showOrgAddress: !working.header.showOrgAddress, showOrgPhone: !working.header.showOrgPhone } });
                        } else if (section.id === "orgName") {
                          update({ header: { ...working.header, showOrgName: !working.header.showOrgName } });
                        }
                      }}
                      className="accent-primary"
                    />
                    <span className="flex-1">{section.label}</span>
                    {section.enabled ? (
                      <span className="text-[10px] text-green-600">{t('print.template.enabled')}</span>
                    ) : (
                      <span className="text-[10px] text-muted-foreground">{t('print.template.disabled')}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Header toggles (legacy checkboxes, kept for granular control) */}
            <div>
              <h3 className="mb-2 text-sm font-semibold text-foreground">{t('print.template.headerFields')}</h3>
              <div className="space-y-1.5">
                {SECTIONS.map((s) => (
                  <label key={s.key} className="flex items-center gap-2 text-sm text-foreground/80">
                    <input
                      type="checkbox"
                      checked={Boolean(working.header[s.key])}
                      onChange={(e) => setHeaderToggle(s.key, e.target.checked)}
                      className="accent-primary"
                    />
                    <span>{s.label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Business name position */}
            <div>
              <h3 className="mb-2 text-sm font-semibold text-foreground">{t('print.template.businessPosition')}</h3>
              <div className="flex gap-2">
                {(["top", "bottom"] as const).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => update({ header: { ...working.header, orgNamePosition: pos } })}
                    className={`rounded px-3 py-1.5 text-sm capitalize ${
                      working.header.orgNamePosition === pos
                        ? "bg-primary text-white"
                        : "border border-border text-foreground/80"
                    }`}
                  >
                    {pos}
                  </button>
                ))}
              </div>
            </div>

            {/* Sizes */}
            <div>
              <h3 className="mb-2 text-sm font-semibold text-foreground">{t('print.template.fontSizes')}</h3>
              <div className="space-y-3">
                {SIZE_FIELDS.map((f) => {
                  const [section, prop] = f.key.split(".") as [keyof PrintTemplate, string];
                  const sectionObj = working[section] as Record<string, unknown>;
                  const value = Number(sectionObj[prop]) || 10;
                  return (
                    <div key={f.key} className="flex items-center gap-2">
                      <span className="w-36 text-xs text-foreground/70">{f.label}</span>
                      <input
                        type="range"
                        min={6}
                        max={30}
                        value={value}
                        onChange={(e) => setSize(f.key, Number(e.target.value))}
                        className="flex-1 accent-primary"
                      />
                      <span className="w-8 text-right text-xs tabular-nums text-foreground/70">{value}px</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Bold body */}
            <label className="flex items-center gap-2 text-sm text-foreground/80">
              <input
                type="checkbox"
                checked={Boolean(working.boldBody)}
                onChange={(e) => update({ boldBody: e.target.checked })}
                className="accent-primary"
              />
              <span>{t('print.template.boldRows')}</span>
            </label>

            {/* Columns (Drag & Drop Reorder) */}
            <div>
              <h3 className="mb-2 text-sm font-semibold text-foreground">{t('print.template.columns')}</h3>
              <div className="space-y-2">
                {working.columns.labels.map((col, i) => (
                  <div
                    key={`${col.key}-${i}`}
                    ref={setColumnRef(i)}
                    draggable
                    onDragStart={(e) => columnDragStart(e, i)}
                    onDragOver={(e) => columnDragOver(e, i)}
                    onDrop={(e) => columnDrop(e, i)}
                    onDragEnd={columnDragEnd}
                    className={`flex items-center gap-1.5 rounded border p-1.5 ${
                      columnDraggedIndex === i ? "opacity-50 ring-2 ring-primary" : "border-border bg-card"
                    }`}
                  >
                    <span className="cursor-grab text-muted-foreground">⋮⋮</span>
                    <button
                      type="button"
                      onClick={() => moveColumn(i, -1)}
                      disabled={i === 0}
                      className="rounded border border-border px-1.5 text-xs disabled:opacity-30"
                      aria-label={t('print.template.moveLeft')}
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      onClick={() => moveColumn(i, 1)}
                      disabled={i === working.columns.labels.length - 1}
                      className="rounded border border-border px-1.5 text-xs disabled:opacity-30"
                      aria-label={t('print.template.moveRight')}
                    >
                      →
                    </button>
                    <input
                      value={col.label}
                      onChange={(e) => renameColumn(i, e.target.value)}
                      className="w-24 rounded border border-border bg-background px-1.5 py-1 text-xs"
                    />
                    <span className="text-[10px] text-muted-foreground">{col.key}</span>
                    <div className="flex flex-1 items-center gap-1">
                      <input
                        type="range"
                        min={5}
                        max={60}
                        value={col.widthPct}
                        onChange={(e) => setColumnWidth(i, Number(e.target.value))}
                        className="flex-1 accent-primary"
                      />
                      <span className="w-7 text-right text-[10px] tabular-nums text-muted-foreground">{col.widthPct}%</span>
                    </div>
                    {col.key !== "product" && (
                      <button
                        type="button"
                        onClick={() => removeColumn(i)}
                        aria-label={t('print.template.removeColumn')}
                        className="rounded border border-border px-1.5 text-xs text-muted-foreground hover:bg-muted disabled:opacity-30"
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {(() => {
                const present = new Set(working.columns.labels.map((c) => c.key));
                const available = COLUMN_PALETTE[docType].filter((c) => !present.has(c.key));
                if (available.length === 0) return null;
                return (
                  <div className="mt-2">
                    <p className="mb-1.5 text-xs font-medium text-muted-foreground">{t('print.template.addField')}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {available.map((c) => (
                        <button
                          key={c.key}
                          type="button"
                          onClick={() => addColumn(c)}
                          className="min-h-11 rounded border border-border px-3 text-xs font-medium hover:bg-muted"
                        >
                          + {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Footnote */}
            <label className="flex flex-col gap-1 text-sm text-foreground/80">
              <span className="font-medium">{t('print.template.footerNote')}</span>
              <textarea
                value={working.footer.footnoteText}
                onChange={(e) => update({ footer: { ...working.footer, footnoteText: e.target.value } })}
                rows={3}
                className={inputCls}
              />
            </label>
          </div>
        </div>

        {/* ------------------------------ Preview ------------------------------ */}
        <div className="bg-muted/30 p-4 print:bg-white print:p-0 lg:min-h-0 lg:overflow-y-auto">
          {/* Paper-size bar: the preview below renders at the true paper
              width, so what the user sees is what the printer prints.
              Receipts offer thermal rolls only; invoice and load-form
              templates offer the full list (A3, A4, thermal). Replaces
              the old small width dropdown in the controls panel. */}
          {(() => {
            const isReceipt = docType === "retail_receipt";
            const options: Array<{ value: "a3" | "a4" | 40 | 58 | 80; label: string }> = isReceipt
              ? [{ value: 40, label: "40 mm" }, { value: 58, label: "58 mm" }, { value: 80, label: "80 mm" }]
              : [{ value: "a3", label: t('print.template.paperA3') }, { value: "a4", label: t('print.template.paperA4') }, { value: 40, label: "40 mm" }, { value: 58, label: "58 mm" }, { value: 80, label: "80 mm" }];
            const selected = isReceipt ? normalizeReceiptWidthMm(working.receiptWidthMm) : getInvoicePaper(working);
            return (
              <div className="mx-auto mb-3 flex w-full max-w-[297mm] flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-foreground">{t('print.template.paperSize')}</span>
                <div role="group" aria-label={t('print.template.paperSize')} className="flex flex-wrap gap-1.5">
                  {options.map((option) => (
                    <button
                      key={String(option.value)}
                      type="button"
                      aria-pressed={selected === option.value}
                      onClick={() => update(isReceipt ? { receiptWidthMm: option.value as 40 | 58 | 80 } : { invoicePaper: option.value })}
                      className={`min-h-11 rounded-lg border px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        selected === option.value
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-foreground hover:bg-muted"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}
          <div
            className="mx-auto rounded-lg border border-border bg-white p-4 shadow-md print:border-0 print:shadow-none print:p-0 sm:p-6"
            style={(() => {
              const widthMm = docType === "retail_receipt"
                ? normalizeReceiptWidthMm(working.receiptWidthMm)
                : getInvoicePaper(working) === "a3" || getInvoicePaper(working) === "a4"
                  ? getInvoiceSheetWidthMm(working)
                  : getInvoicePaper(working) as 40 | 58 | 80;
              return widthMm !== null ? { width: `min(${widthMm}mm, 100%)` } : undefined;
            })()}
          >
            {previewRenderer(working)}
          </div>
        </div>
      </div>

      <style>{`
        @media print {
          body * { visibility: hidden; }
          .fixed, .fixed * { visibility: visible; }
          .fixed { position: absolute; inset: 0; overflow: visible; background: #fff; }
        }
      `}</style>
    </div>
  );
}
