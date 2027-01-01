// TradeOS ERP — Load Form renderer.
//
// Pure presentational component: takes a LoadFormSummary (aggregated data) plus
// a LoadFormTemplate (visual configuration) and renders the printable document.
// No data is fetched here; the caller supplies everything.

import React from "react";
import type { LoadFormSummary, LoadFormLine, LoadFormCustomerGroup, LoadFormBrandGroup } from "./load-form-service";
import { getLoadFormTemplate } from "./load-form-template";
import { getInvoicePaper, getInvoicePaperWidthMm, type PrintTemplate } from "@/lib/print/print-template-types";
import { InvoiceFooter } from "@/lib/print/invoice-footer";

export interface LoadFormRenderProps {
  summary: LoadFormSummary;
  templateId?: string | null;
  /** Fully resolved template (custom or default). Takes precedence over templateId. */
  template?: PrintTemplate;
  customerLabels?: string;
  salesmanLabels?: string;
  rangeLabel?: string;
  /** Vehicle taking the load; blank prints a hand-fill line. */
  vehicleNumber?: string;
  /** Driver taking the load; blank prints a hand-fill line. */
  driverName?: string;
}

type Group = LoadFormCustomerGroup | LoadFormBrandGroup;

function groupName(g: Group): string {
  return "brand_name" in g ? g.brand_name : g.customer_name;
}

function groupKey(g: Group): string {
  return "brand_name" in g ? `b-${g.brand_id ?? "none"}` : `c-${g.customer_id ?? "none"}`;
}

function isBrand(g: Group): boolean {
  return "brand_name" in g;
}

function quantityLabel(line: LoadFormLine): string {
  const unitType = line.unit_type ?? "Units";
  const subunitType = line.subunit_type ?? "Pcs";
  const parts: string[] = [];
  if (line.main_qty > 0) parts.push(`${trim(line.main_qty)} ${unitType}`);
  if (line.subunit_qty > 0) parts.push(`${trim(line.subunit_qty)} ${subunitType}`);
  return parts.length > 0 ? parts.join(" + ") : "0";
}

function bonusLabel(line: LoadFormLine): string {
  const unitType = line.unit_type ?? "Units";
  const subunitType = line.subunit_type ?? "Pcs";
  const parts: string[] = [];
  if (line.bonus_main_qty > 0) parts.push(`${trim(line.bonus_main_qty)} ${unitType}`);
  if (line.bonus_subunit_qty > 0) parts.push(`${trim(line.bonus_subunit_qty)} ${subunitType}`);
  return parts.length > 0 ? parts.join(" + ") : "";
}

function columnValue(key: string, line: LoadFormLine): string {
  switch (key) {
    case "product":
      return line.product_name;
    case "quantity":
      return quantityLabel(line);
    case "bonus":
      return bonusLabel(line);
    case "main_qty":
      // Main units only, e.g. "5 Cotton" — the split half of quantityLabel,
      // for users who want main and subunit quantities as separate columns.
      return line.main_qty > 0 ? `${trim(line.main_qty)} ${line.unit_type ?? "Units"}` : "";
    case "subunit_qty":
      return line.subunit_qty > 0 ? `${trim(line.subunit_qty)} ${line.subunit_type ?? "Pcs"}` : "";
    default:
      return "";
  }
}

function trim(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function fmt(n: number): string {
  return new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0);
}

export function LoadFormDocument({
  summary,
  templateId,
  template: resolvedTemplate,
  customerLabels = "",
  salesmanLabels = "",
  rangeLabel = "",
  vehicleNumber = "",
  driverName = "",
}: LoadFormRenderProps) {
  const t = resolvedTemplate ?? getLoadFormTemplate(templateId);
  const page = t.page;
  const header = t.header;
  const cols = t.columns;
  const groups = t.groups;
  const salesman = t.salesman;
  const footer = t.footer;

  // Thermal paper (40/58/80mm) renders the compact stacked layout at the
  // true paper width; A3/A4 keep the classic full-width tables. Old saved
  // templates have no invoicePaper and stay on A4.
  const thermalWidthMm = getInvoicePaperWidthMm(t);
  const thermal = thermalWidthMm !== null;

  const rule = `1px solid ${page.rule}`;
  const metaLine = [
    header.showSalesman &&
      salesmanLabels && {
        label: "Salesman",
        value: salesmanLabels,
      },
    header.showCustomer &&
      customerLabels && {
        label: "Customer",
        value: customerLabels,
      },
    header.showDate && {
      label: header.dateLabel,
      value: rangeLabel || "—",
    },
    { label: "Vehicle No", value: vehicleNumber.trim() || "________________" },
    { label: "Driver", value: driverName.trim() || "________________" },
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <div
      className="load-form-doc"
      data-invoice-paper={thermal ? `${thermalWidthMm}mm` : getInvoicePaper(t)}
      style={{
        fontFamily: t.fontFamily,
        background: page.background,
        color: page.ink,
        width: thermal ? `${thermalWidthMm}mm` : "100%",
        maxWidth: "100%",
        margin: thermal ? "0 auto" : undefined,
        padding: thermal ? "2mm" : undefined,
        boxSizing: "border-box",
      }}
    >
      {/* ------------------------------ Header ------------------------------ */}
      <div style={{ textAlign: "center" }}>
        {header.showOrgName && summary.org_name && (
          <div style={{ fontSize: header.orgNameSizePx, fontWeight: 700, lineHeight: 1.15 }}>{summary.org_name}</div>
        )}
        <div style={{ fontSize: header.contactSizePx, lineHeight: 1.3 }}>
          {header.showOrgAddress && summary.org_address && <div>{summary.org_address}</div>}
          {header.showOrgPhone && summary.org_phone && <div>{summary.org_phone}</div>}
        </div>
        <div style={{ fontSize: header.headingSizePx, fontWeight: 700, marginTop: 4 }}>{header.headingText}</div>

        {metaLine.length > 0 && (
          <div style={{ display: "flex", flexDirection: thermal ? "column" : "row", justifyContent: "space-between", gap: 2, fontSize: header.metaSizePx, marginTop: 6 }}>
            {metaLine.map((m) => (
              <div key={m.label}>
                <span style={{ fontWeight: 700 }}>{m.label}: </span>
                <span>{m.value}</span>
              </div>
            ))}
          </div>
        )}

        <div style={{ borderBottom: rule, marginTop: 6 }} />
      </div>

      {/* ---------------------------- Product body --------------------------- */}
      {summary.salesmen.map((sm, si) => (
        <div
          key={sm.salesman_id}
          style={{ marginTop: si === 0 ? 0 : t.spacing.salesmanGapPx }}
        >
          {summary.groupBySalesman && salesman.showSalesmanSection && (
            <div style={{ fontSize: salesman.sizePx, fontWeight: 700 }}>
              {salesman.label}: {sm.salesman_name}
            </div>
          )}

          {(summary.groupBy === "brand" ? sm.brands : sm.customers).map((grp) => (
            <div key={groupKey(grp)} style={{ marginTop: t.spacing.groupGapPx }}>
              <div style={{ fontSize: groups.groupSizePx, fontWeight: 700 }}>
                {groups.showPrefix ? (isBrand(grp) ? "Brand: " : "Customer: ") : ""}
                {groupName(grp)}
              </div>
              {!isBrand(grp) && (grp as LoadFormCustomerGroup).invoice_numbers?.length ? (
                <div style={{ fontSize: Math.max(10, groups.groupSizePx - 2) }}>
                  Invoice{(grp as LoadFormCustomerGroup).invoice_numbers!.length > 1 ? "s" : ""}:{" "}
                  {(grp as LoadFormCustomerGroup).invoice_numbers!.join(", ")}
                </div>
              ) : null}
              <div style={{ borderBottom: rule, marginTop: 1 }} />

              {thermal ? (
                grp.lines.map((line, i) => {
                  const keys = new Set(cols.labels.map((c) => c.key));
                  const detail = [
                    keys.has("quantity") ? quantityLabel(line) : "",
                    keys.has("bonus") && bonusLabel(line) ? bonusLabel(line) : "",
                  ].filter(Boolean).join(" · ");
                  return (
                    <div
                      key={`${line.product_id}-${i}`}
                      data-thermal-line=""
                      style={{
                        fontSize: cols.rowSizePx,
                        paddingTop: t.spacing.rowPadYPx,
                        paddingBottom: t.spacing.rowPadYPx,
                        lineHeight: 1.25,
                        fontWeight: t.boldBody ? 700 : undefined,
                      }}
                    >
                      <span style={{ display: "block" }}>{line.product_name}</span>
                      {detail && <span style={{ display: "block" }}>{detail}</span>}
                    </div>
                  );
                })
              ) : (
              <>
              <div style={{ display: "flex", fontSize: cols.headerSizePx, fontWeight: 700, marginTop: 2 }}>
                {cols.labels.map((c) => (
                  <span
                    key={c.key}
                    style={{
                      width: `${c.widthPct}%`,
                      textAlign: c.key === "product" ? "left" : "right",
                    }}
                  >
                    {cols.uppercaseHeaders ? c.label.toUpperCase() : c.label}
                  </span>
                ))}
              </div>

              {grp.lines.map((line, i) => (
                <div
                  key={`${line.product_id}-${i}`}
                  style={{
                    display: "flex",
                    fontSize: cols.rowSizePx,
                    paddingTop: t.spacing.rowPadYPx,
                    paddingBottom: t.spacing.rowPadYPx,
                    lineHeight: 1.25,
                    fontWeight: t.boldBody ? 700 : undefined,
                  }}
                >
                  {cols.labels.map((c) => (
                    <span
                      key={c.key}
                      style={{
                        width: `${c.widthPct}%`,
                        textAlign: c.key === "product" ? "left" : "right",
                      }}
                    >
                      {columnValue(c.key, line)}
                    </span>
                  ))}
                </div>
              ))}
              </>
              )}

              {groups.showGroupTotal && (
                thermal ? (
                  <div style={{ fontSize: cols.rowSizePx, fontWeight: 700, borderTop: rule, marginTop: 2, paddingTop: 2 }}>
                    <div>{groups.groupTotalLabel}</div>
                    <div style={{ textAlign: "right" }}>{fmt(grp.total_value)}</div>
                  </div>
                ) : (
                <div
                  style={{
                    display: "flex",
                    fontSize: cols.rowSizePx,
                    fontWeight: 700,
                    borderTop: rule,
                    marginTop: 2,
                    paddingTop: 2,
                  }}
                >
                  <span style={{ width: `${cols.labels[0]!.widthPct}%` }}>{groups.groupTotalLabel}</span>
                  <span style={{ width: `${100 - cols.labels[0]!.widthPct}%`, textAlign: "right" }}>
                    {fmt(grp.total_value)}
                  </span>
                </div>
                )
              )}
            </div>
          ))}

          {summary.groupBySalesman && salesman.showSalesmanTotal && (
            thermal ? (
              <div style={{ fontSize: salesman.sizePx, fontWeight: 700, marginTop: 4 }}>
                <div>{salesman.salesmanTotalLabel}</div>
                <div style={{ textAlign: "right" }}>{fmt(sm.total_value)}</div>
              </div>
            ) : (
            <div style={{ display: "flex", fontSize: salesman.sizePx, fontWeight: 700, marginTop: 4 }}>
              <span style={{ width: `${cols.labels[0]!.widthPct}%` }}>{salesman.salesmanTotalLabel}</span>
              <span style={{ width: `${100 - cols.labels[0]!.widthPct}%`, textAlign: "right" }}>
                {fmt(sm.total_value)}
              </span>
            </div>
            )
          )}
        </div>
      ))}

      {/* ----------------------------- Totals footer ------------------------- */}
      {footer.showTotals && (
        <div style={{ border: `1px solid ${page.rule}`, marginTop: 12, padding: "6px 8px" }}>
          <div style={{ display: "flex", flexDirection: thermal ? "column" : "row", justifyContent: "space-between", fontSize: footer.labelSizePx, fontWeight: 700 }}>
            <span>
              {footer.totalLabel}
              {footer.valueSuffix}
            </span>
            <span style={thermal ? { textAlign: "right" } : undefined}>{fmt(summary.grand_total)}</span>
          </div>
          <div style={{ display: "flex", flexDirection: thermal ? "column" : "row", justifyContent: "space-between", fontSize: footer.labelSizePx, fontWeight: 700 }}>
            <span>
              {footer.bonusLabel}
              {footer.valueSuffix}
            </span>
            <span style={thermal ? { textAlign: "right" } : undefined}>{fmt(summary.grand_bonus)}</span>
          </div>
          <div style={{ borderTop: rule, marginTop: 2, paddingTop: 2 }}>
            <div
              style={{
                display: "flex",
                flexDirection: thermal ? "column" : "row",
                justifyContent: "space-between",
                fontSize: footer.valueSizePx,
                fontWeight: 700,
              }}
            >
              <span>
                {footer.netLabel}
                {footer.valueSuffix}
              </span>
              <span style={thermal ? { textAlign: "right" } : undefined}>{fmt(summary.grand_net)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Driver / loader / receiver sign-off. Always printed, blank lines
          for hand signing when vehicle/driver were not typed. */}
      <div
        data-load-form-signatures=""
        style={{
          display: "flex",
          flexDirection: thermal ? "column" : "row",
          justifyContent: "space-between",
          gap: thermal ? 18 : 24,
          marginTop: 28,
          fontSize: footer.labelSizePx,
        }}
      >
        {[
          { label: "Driver Signature", value: driverName.trim() },
          { label: "Loaded By (Signature)", value: "" },
          { label: "Received By (Signature)", value: "" },
        ].map((sig) => (
          <div key={sig.label} style={{ flex: 1 }}>
            <div style={{ borderBottom: rule, minHeight: 22 }}>{sig.value}</div>
            <div style={{ marginTop: 3 }}>{sig.label}</div>
          </div>
        ))}
      </div>

      {footer.showFootnote && footer.footnoteText && footer.footnoteText !== "Generated by Aankh" && (
        <div style={{ textAlign: "center", fontSize: footer.footnoteSizePx, marginTop: 6 }}>{footer.footnoteText}</div>
      )}
      <InvoiceFooter kind="sale" showThankYou={false} fontSizePx={footer.footnoteSizePx + 1} />
    </div>
  );
}