import { calculateSaleAmounts, calculateSaleLineTotal, roundMoney } from "@/lib/sales/sale-amounts";
import type { AtomicSaleInput } from "@/lib/sales/atomic-sale-client";
import { invoicePaymentText } from "@/lib/payments/invoice-payment-parts";
import { formatDate, formatBooksMoney } from "@/lib/tradeos/formatters";
import { calendarDateOf } from "@/lib/regional/dates";
import { translate } from "@/lib/regional/messages";
import { DEFAULT_PRINT_TEMPLATES } from "./default-templates";
import { invoiceFooterHtml } from "./invoice-footer";
import { THERMAL_PRINTABLE_WIDTH_MM, type PrintColumn, type PrintTemplate, type ReceiptLanguage } from "./print-template-types";

export type ReceiptLine = {
  name: string;
  quantity: string;
  unit: string;
  price: string;
  discount: string;
  bonus?: string;
};

/** Customer credit snapshot printed under the sale totals. `previousRemaining`
 * is what the named customer still owed before this sale,
 * `currentCreditAdded` is the unpaid part of this sale, and
 * `totalRemaining` is their sum. Walk-in receipts never carry one. */
export type ReceiptCreditBalance = {
  previousRemaining: number;
  currentCreditAdded: number;
  totalRemaining: number;
};

export type Receipt = {
  scope: string;
  business: string;
  number: string;
  date: string;
  customer: string;
  /** Customer contact for WhatsApp sharing; print rendering ignores these. */
  customerWhatsapp?: string | null;
  customerPhone?: string | null;
  lineSubtotal: number;
  lineDiscount: number;
  subtotal: number;
  invoiceDiscount: number;
  tax: number;
  taxRate: number;
  total: number;
  received?: number;
  change?: number;
  payment: string;
  /** Free-text sale note, printed on the receipt when present. */
  notes?: string | null;
  paymentBreakdown?: string;
  /** Credit snapshot for a named customer; null/absent hides the section
   * (walk-in, or no previous credit and nothing unpaid on this sale). */
  creditBalance?: ReceiptCreditBalance | null;
  /**
   * Slice S2 (desktop only): the "Pending sync" label for a provisional
   * receipt, printed under the invoice number. Set only when `number` is
   * a local provisional number (`L-000123`); server receipts never carry it.
   */
  provisionalNote?: string | null;
  lines: ReceiptLine[];
};

export type ReceiptSummaryRow = { key: string; label: string; amount: number };
export type ReceiptLineRow = ReceiptLine & { amount: number };

/** Display labels for the receipt summary rows. Callers pass strings resolved
 * in the active UI language; the defaults keep the historical English output
 * for any caller that does not supply labels. `tax` is a template containing
 * `{rate}`, e.g. "Tax ({rate}%)". */
export type ReceiptSummaryLabels = {
  itemsSubtotal: string;
  lineDiscounts: string;
  subtotal: string;
  invoiceDiscount: string;
  tax: string;
  total: string;
  tendered: string;
  changeDue: string;
  paidByCard: string;
  /** Credit-balance row labels. Optional so older callers keep compiling;
   * renderers fall back to the English defaults. */
  previousCredit?: string;
  currentCreditAdded?: string;
  totalCreditRemaining?: string;
};

export const defaultReceiptSummaryLabels: ReceiptSummaryLabels = {
  itemsSubtotal: "Items subtotal",
  lineDiscounts: "Line discounts",
  subtotal: "Subtotal",
  invoiceDiscount: "Invoice discount",
  tax: "Tax ({rate}%)",
  total: "Total",
  tendered: "Tendered",
  changeDue: "Change due",
  paidByCard: "Paid by card",
  previousCredit: "Previous credit remaining",
  currentCreditAdded: "Credit added this sale",
  totalCreditRemaining: "Total credit remaining",
};

type AtomicSaleReceiptResult = {
  transaction: Record<string, unknown>;
  customer_name: string;
  items: Array<Record<string, unknown>>;
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char] as string);

export function getReceiptLineRows(receipt: Receipt): ReceiptLineRow[] {
  return receipt.lines.map(line => ({
    ...line,
    amount: calculateSaleLineTotal({
      quantity: Number(line.quantity),
      sellingPrice: Number(line.price),
      discount: Number(line.discount || 0),
    }),
  }));
}

export function getReceiptSummaryRows(receipt: Receipt, labels: ReceiptSummaryLabels = defaultReceiptSummaryLabels): ReceiptSummaryRow[] {
  const rows: ReceiptSummaryRow[] = [
    { key: "itemsSubtotal", label: labels.itemsSubtotal, amount: receipt.lineSubtotal },
    { key: "lineDiscounts", label: labels.lineDiscounts, amount: receipt.lineDiscount },
    { key: "subtotal", label: labels.subtotal, amount: receipt.subtotal },
    { key: "invoiceDiscount", label: labels.invoiceDiscount, amount: receipt.invoiceDiscount },
    { key: "tax", label: labels.tax.replace("{rate}", String(receipt.taxRate)), amount: receipt.tax },
    { key: "total", label: labels.total, amount: receipt.total },
  ];
  if (receipt.payment === "cash") {
    rows.push(
      { key: "tendered", label: labels.tendered, amount: receipt.received ?? receipt.total },
      { key: "changeDue", label: labels.changeDue, amount: receipt.change ?? 0 },
    );
  }
  if (receipt.payment === "card") {
    // A card sale is settled in full by the card payment: show the tender
    // line with the exact total, never the cash tendered/change rows.
    rows.push({ key: "paidByCard", label: labels.paidByCard, amount: receipt.total });
  }
  return rows;
}

/** Normalize a credit snapshot for printing: amounts are clamped to
 * non-negative money, the total is always previous + current (never a
 * caller-supplied figure that could disagree with its own rows), and the
 * section disappears entirely when nothing was owed before and nothing
 * is unpaid on this sale. The seeded walk-in customer never shows one. */
export function normalizeReceiptCreditBalance(
  input: ReceiptCreditBalance | null | undefined,
  customer?: string,
): ReceiptCreditBalance | null {
  if (!input || customer === SEEDED_WALK_IN_CUSTOMER_NAME) return null;
  const clean = (value: number) => (Number.isFinite(value) ? Math.max(0, roundMoney(value)) : 0);
  const previousRemaining = clean(input.previousRemaining);
  const currentCreditAdded = clean(input.currentCreditAdded);
  if (previousRemaining <= 0 && currentCreditAdded <= 0) return null;
  return {
    previousRemaining,
    currentCreditAdded,
    totalRemaining: roundMoney(previousRemaining + currentCreditAdded),
  };
}

/** The three credit rows, shared by preview and print so they cannot
 * disagree. Empty when the receipt has no credit to show. */
export function getReceiptCreditRows(
  receipt: Receipt,
  labels: ReceiptSummaryLabels = defaultReceiptSummaryLabels,
): ReceiptSummaryRow[] {
  const credit = normalizeReceiptCreditBalance(receipt.creditBalance, receipt.customer);
  if (!credit) return [];
  return [
    { key: "previousCredit", label: labels.previousCredit ?? defaultReceiptSummaryLabels.previousCredit!, amount: credit.previousRemaining },
    { key: "currentCreditAdded", label: labels.currentCreditAdded ?? defaultReceiptSummaryLabels.currentCreditAdded!, amount: credit.currentCreditAdded },
    { key: "totalCreditRemaining", label: labels.totalCreditRemaining ?? defaultReceiptSummaryLabels.totalCreditRemaining!, amount: credit.totalRemaining },
  ];
}

/** Normalize any stored paper-width value. A stored 40 stays 40 and a
 * stored 58 stays 58 (number or string form); anything missing/unknown
 * falls back to the historical 80mm default. */
export function normalizeReceiptWidthMm(value: unknown): 40 | 58 | 80 {
  if (value === 40 || value === "40") return 40;
  if (value === 58 || value === "58") return 58;
  return 80;
}

export function getReceiptWidthMm(template: PrintTemplate): 40 | 58 | 80 {
  return normalizeReceiptWidthMm(template.receiptWidthMm);
}

/** Printable width per paper size (shared thermal margin rule). */
export const RECEIPT_PRINTABLE_WIDTH_MM: Record<40 | 58 | 80, number> = THERMAL_PRINTABLE_WIDTH_MM;

export function getReceiptPrintableWidthMm(template: PrintTemplate): number {
  return RECEIPT_PRINTABLE_WIDTH_MM[getReceiptWidthMm(template)];
}

/**
 * Stacked line detail for the 40mm profile, shared by the on-screen
 * preview and the printed sheet so the two can never disagree. A 32mm
 * printable width cannot hold the table columns, so each line stacks: the
 * name on its own row, then one detail row built only from the columns the
 * template actually shows (quantity × rate, minus discount only when it is
 * non-zero, equals amount). Amounts use a non-breaking space so a money
 * token can wrap only between segments, never mid-number.
 */
export function receiptStackedDetail(line: ReceiptLineRow, columns: PrintColumn[]): string {
  const keys = new Set(columns.map((column) => column.key));
  const nbsp = (value: string) => value.replace(/ /g, " ");
  const parts: string[] = [];
  if (keys.has("quantity")) parts.push(line.quantity);
  if (keys.has("price")) parts.push(nbsp(formatBooksMoney(Number(line.price))));
  let detail = parts.join(" × ");
  if (keys.has("discount") && Number(line.discount || 0) !== 0) {
    detail += ` − ${nbsp(formatBooksMoney(Number(line.discount || 0)))}`;
  }
  if (keys.has("bonus") && Number(line.bonus) > 0) {
    detail += ` + ${line.bonus} ${line.unit}`;
  }
  if (keys.has("total")) {
    detail += ` = ${nbsp(formatBooksMoney(line.amount))}`;
  }
  return detail;
}

/** The customer name seeded by POST /api/sales/walk-in. Receipts translate
 * it at print time only when the stored name is exactly this seeded default;
 * a renamed walk-in customer (or any real customer) prints as stored. */
export const SEEDED_WALK_IN_CUSTOMER_NAME = "Walk-in customer";

/** Localizable receipt "chrome": the template texts that ship as English
 * defaults (heading, date label, footnote, column labels) plus the seeded
 * walk-in customer name. Callers pass strings resolved in the active UI
 * language; template text the user customized is never overridden. */
export type ReceiptChromeLabels = {
  heading: string;
  dateLabel: string;
  footnote: string;
  walkInCustomer: string;
  /** Label for the sale-note line on the receipt ("Notes"). Optional so
   * older callers keep compiling; renderers fall back to "Notes". */
  notesLabel?: string;
  /** Heading over the credit-balance rows. Optional for older callers. */
  creditHeading?: string;
  /** Word after a bonus quantity ("+ 1 Pcs bonus"). Optional. */
  bonusLabel?: string;
  columns: Partial<Record<string, string>>;
};

export const defaultReceiptChromeLabels: ReceiptChromeLabels = {
  heading: "Sales Receipt",
  dateLabel: "Date",
  footnote: "Thank you for your business.",
  walkInCustomer: SEEDED_WALK_IN_CUSTOMER_NAME,
  notesLabel: "Notes",
  creditHeading: "Customer credit balance",
  bonusLabel: "bonus",
  columns: { product: "Item", quantity: "Qty", price: "Rate", discount: "Discount", bonus: "Bonus", total: "Amount" },
};

export type ResolvedReceiptChrome = {
  headingText: string;
  dateLabel: string;
  footnoteText: string;
  columns: PrintColumn[];
};

/** Resolve the template chrome for one render: any field still equal to the
 * shipped English default is replaced by the active-language label; any
 * field the user customized is kept verbatim. */
export function resolveReceiptChrome(template: PrintTemplate, chrome: ReceiptChromeLabels = defaultReceiptChromeLabels): ResolvedReceiptChrome {
  const shipped = DEFAULT_PRINT_TEMPLATES.retail_receipt;
  return {
    headingText: template.header.headingText === shipped.header.headingText ? chrome.heading : template.header.headingText,
    dateLabel: template.header.dateLabel === shipped.header.dateLabel ? chrome.dateLabel : template.header.dateLabel,
    footnoteText: template.footer.footnoteText === shipped.footer.footnoteText ? chrome.footnote : template.footer.footnoteText,
    columns: template.columns.labels.map(column => {
      // Shipped English defaults, including the palette-only Discount /
      // Bonus columns the default template does not carry. A label still
      // equal to its shipped default localizes; a renamed label is the
      // owner's own text and prints verbatim in every language.
      const shippedLabel = shipped.columns.labels.find(candidate => candidate.key === column.key)?.label
        ?? defaultReceiptChromeLabels.columns[column.key];
      const localized = chrome.columns[column.key];
      return shippedLabel && localized && column.label === shippedLabel ? { ...column, label: localized } : column;
    }),
  };
}

/** Owner sale footer (Business Settings) wins over the template
 * footnote when set; empty owner text falls back to the template
 * footnote, and empty both lets InvoiceFooter use its default. */
export function resolveReceiptFooterText(
  saleFooterText?: string | null,
  templateFootnoteText?: string | null,
): string | null {
  const owner = (saleFooterText ?? "").trim();
  if (owner) return owner;
  const template = (templateFootnoteText ?? "").trim();
  return template || null;
}

/** The customer name to print: the seeded walk-in default is localized; any
 * other stored name prints exactly as stored. */
export function resolveReceiptCustomerName(customer: string, chrome: ReceiptChromeLabels = defaultReceiptChromeLabels): string {
  return customer === SEEDED_WALK_IN_CUSTOMER_NAME ? chrome.walkInCustomer : customer;
}

const RECEIPT_LANGUAGES: ReceiptLanguage[] = ["en", "ur", "es", "it"];

/** The template's chosen receipt language, or undefined when the template
 * predates the field / holds an unknown value (follow the UI language). */
export function resolveReceiptLanguage(template: PrintTemplate): ReceiptLanguage | undefined {
  return RECEIPT_LANGUAGES.includes(template.receiptLanguage as ReceiptLanguage)
    ? template.receiptLanguage
    : undefined;
}

/** Every printed label in one receipt language, from the same message
 * catalogue the app UI uses — so an Urdu receipt reads exactly like the
 * Urdu app, in Urdu script, whatever language the cashier's screen is in. */
export function receiptLabelsForLanguage(language: ReceiptLanguage): {
  summary: ReceiptSummaryLabels;
  chrome: ReceiptChromeLabels;
} {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  return {
    summary: {
      itemsSubtotal: t("receipt.itemsSubtotal"),
      lineDiscounts: t("sell.lineDiscounts"),
      subtotal: t("common.subtotal"),
      invoiceDiscount: t("sell.invoiceDiscountRow"),
      tax: `${t("common.tax")} ({rate}%)`,
      total: t("common.total"),
      tendered: t("receipt.tendered"),
      changeDue: t("receipt.changeDue"),
      paidByCard: t("receipt.paidByCard"),
      previousCredit: t("receipt.previousCredit"),
      currentCreditAdded: t("receipt.currentCreditAdded"),
      totalCreditRemaining: t("receipt.totalCreditRemaining"),
    },
    chrome: {
      heading: t("receipt.heading"),
      dateLabel: t("receipt.dateLabel"),
      footnote: t("receipt.footnote"),
      walkInCustomer: t("receipt.walkInCustomer"),
      notesLabel: t("sell.notesLabel"),
      creditHeading: t("receipt.creditBalance"),
      bonusLabel: t("hist.bonusHeader"),
      columns: {
        product: t("receipt.columnItem"),
        quantity: t("receipt.columnQty"),
        price: t("receipt.columnRate"),
        discount: t("common.discount"),
        bonus: t("hist.bonusHeader"),
        total: t("receipt.columnAmount"),
      },
    },
  };
}

/** Labels for one render: a template with a chosen receipt language
 * prints in that language; otherwise the caller's UI-language labels
 * stand, exactly as receipts behaved before the field existed. */
export function resolveReceiptTemplateLabels(
  template: PrintTemplate,
  summary: ReceiptSummaryLabels,
  chrome: ReceiptChromeLabels,
): { language: ReceiptLanguage | undefined; summary: ReceiptSummaryLabels; chrome: ReceiptChromeLabels } {
  const language = resolveReceiptLanguage(template);
  if (!language) return { language, summary, chrome };
  const localized = receiptLabelsForLanguage(language);
  return { language, summary: localized.summary, chrome: localized.chrome };
}

/** Business name to print: the template's own name when the owner set
 * one in Customize receipt, else the organization name on the receipt. */
export function resolveReceiptBusinessName(receipt: Receipt, template: PrintTemplate): string {
  return template.receiptBusinessName?.trim() || receipt.business;
}

/** Font stack for one render. Urdu labels need an Arabic-script fallback
 * behind whichever Latin font the owner picked, or thermal printers and
 * some browsers render boxes instead of Urdu. */
export function resolveReceiptFontFamily(template: PrintTemplate): string {
  return resolveReceiptLanguage(template) === "ur"
    ? `${template.fontFamily}, 'Noto Nastaliq Urdu', 'Noto Naskh Arabic', Tahoma, sans-serif`
    : template.fontFamily;
}

export function buildAtomicSaleReceipt(
  result: AtomicSaleReceiptResult,
  details: { scope: string; business: string; fallbackDate: string; fallbackPayment: string; customerWhatsapp?: string | null; customerPhone?: string | null; creditBalance?: ReceiptCreditBalance | null },
): Receipt {
  const transaction = result.transaction;
  const lines: ReceiptLine[] = result.items.map(item => ({
    name: String(item.product_name ?? "Product"),
    quantity: String(item.quantity ?? "0"),
    unit: String(item.unit_mode === "subunit" ? item.subunit_type ?? "Pcs" : item.unit_type ?? "Units"),
    price: String(item.selling_price ?? "0"),
    discount: String(item.discount ?? "0"),
    bonus: String(item.bonus ?? "0"),
  }));
  const amounts = result.items.map(item => ({
    quantity: Number(item.quantity ?? 0),
    sellingPrice: Number(item.selling_price ?? 0),
    discount: Number(item.discount ?? 0),
  }));
  const calculated = calculateSaleAmounts(amounts);
  return {
    scope: details.scope,
    business: details.business,
    number: String(transaction.invoice_number ?? ""),
    // A sale date is a calendar day, not an instant. Reduce the stored
    // value to its calendar day first (calendarDateOf): date-only values
    // pass through untouched, and a timestamp-shaped value is reduced to
    // its literal leading date — the day as recorded in the value (for a
    // `Z` timestamp, the UTC day) — instead of being rendered as an
    // instant in the browser's timezone, which could print a neighbouring
    // day. formatDate then renders that day pinned via the shared
    // calendar formatter. Values with no extractable date keep the old
    // raw-format behaviour.
    date: formatDate(calendarDateOf(transaction.sale_date ?? details.fallbackDate) ?? String(transaction.sale_date ?? details.fallbackDate)),
    customer: result.customer_name || "Customer",
    customerWhatsapp: details.customerWhatsapp ?? null,
    customerPhone: details.customerPhone ?? null,
    lineSubtotal: calculated.lineSubtotal,
    lineDiscount: calculated.lineDiscount,
    subtotal: calculated.subtotal,
    invoiceDiscount: Number(transaction.discount_amount ?? 0),
    tax: Number(transaction.tax_amount ?? 0),
    taxRate: Number(transaction.tax_rate ?? 0),
    total: Number(transaction.total_amount ?? 0),
    received: Number(transaction.cash_received ?? 0),
    change: Number(transaction.change_due ?? 0),
    payment: String(transaction.payment_type ?? details.fallbackPayment),
    // sales_atomic_result returns the whole transaction row, so notes
    // arrives here with no extra select once the RPC stores it.
    notes: typeof transaction.notes === "string" ? transaction.notes.trim() : null,
    paymentBreakdown: invoicePaymentText(transaction.split_tender),
    creditBalance: normalizeReceiptCreditBalance(details.creditBalance, result.customer_name || "Customer"),
    lines,
  };
}

/** Local receipt for a sale that is queued offline: same money maths as the
 * server receipt (calculateSaleAmounts), but the number is a "Pending sync"
 * label, never an invented server invoice number. After the sale syncs, its
 * real invoice number appears in the sales history; this copy is
 * provisional. Customer/product names come from on-hand state.
 *
 * Slice S2 (desktop only): when `details.provisionalNumber` is set, the
 * receipt number IS that local number (`L-000123`) and the "Pending sync"
 * label prints under it as `provisionalNote` — the paper copy a customer
 * walks away with must show the number AND that it is provisional. */
export function buildOfflineSaleReceipt(
  input: AtomicSaleInput,
  details: {
    scope: string;
    business: string;
    pendingLabel: string;
    /** Slice S2: the local provisional number (`L-000123`), desktop only. */
    provisionalNumber?: string | null;
    customerName: string;
    customerWhatsapp?: string | null;
    customerPhone?: string | null;
    creditBalance?: ReceiptCreditBalance | null;
    productById: (id: string) => { name: string; unit_type: string | null; subunit_type?: string | null } | undefined;
  },
): Receipt {
  const lines: ReceiptLine[] = input.lines.map(line => {
    const product = details.productById(line.product_id);
    return {
      name: product?.name ?? "Product",
      quantity: String(line.quantity),
      unit: line.unit_mode === "subunit" ? (product?.subunit_type ?? "Pcs") : (product?.unit_type ?? "Units"),
      price: String(line.selling_price),
      discount: String(line.discount),
      bonus: String(line.bonus),
    };
  });
  const calculated = calculateSaleAmounts(
    input.lines.map(line => ({ quantity: line.quantity, sellingPrice: line.selling_price, discount: line.discount })),
    { invoiceDiscount: input.invoice_discount, invoiceDiscountType: input.invoice_discount_type, taxRate: input.tax_rate },
  );
  return {
    scope: details.scope,
    business: details.business,
    number: details.provisionalNumber ?? details.pendingLabel,
    provisionalNote: details.provisionalNumber ? details.pendingLabel : null,
    date: formatDate(calendarDateOf(input.sale_date) ?? input.sale_date),
    customer: details.customerName,
    customerWhatsapp: details.customerWhatsapp ?? null,
    customerPhone: details.customerPhone ?? null,
    lineSubtotal: calculated.lineSubtotal,
    lineDiscount: calculated.lineDiscount,
    subtotal: calculated.subtotal,
    invoiceDiscount: calculated.invoiceDiscount,
    tax: calculated.tax,
    taxRate: input.tax_rate,
    total: calculated.total,
    received: input.cash_received ?? 0,
    change: input.payment_type === "cash" && input.cash_received != null
      ? Math.max(0, input.cash_received - calculated.total)
      : 0,
    payment: input.payment_type,
    notes: typeof input.notes === "string" ? input.notes.trim() : null,
    paymentBreakdown: invoicePaymentText(input.payment_parts),
    creditBalance: normalizeReceiptCreditBalance(details.creditBalance, details.customerName),
    lines,
  };
}

/** Column keys whose values are figures: they must never wrap or slice
 * mid-number, so their cells are marked `num` (white-space:nowrap). */
const NUMERIC_COLUMN_KEYS = new Set(["quantity", "price", "discount", "total"]);

export function buildPrintableReceiptHtml(receipt: Receipt, template: PrintTemplate, uiLabels: ReceiptSummaryLabels = defaultReceiptSummaryLabels, uiChrome: ReceiptChromeLabels = defaultReceiptChromeLabels, saleFooterText?: string | null): string {
  const width = getReceiptWidthMm(template);
  const contentWidth = getReceiptPrintableWidthMm(template);
  // A chosen receipt language wins over the cashier's UI language.
  const { language, summary: labels, chrome } = resolveReceiptTemplateLabels(template, uiLabels, uiChrome);
  const resolved = resolveReceiptChrome(template, chrome);
  const businessName = resolveReceiptBusinessName(receipt, template);
  // Narrow profiles are tight: shave the items-table type so the columns
  // keep air at printable width (58mm one step, 40mm a step further).
  const shrink = width === 40 ? 0.85 : width === 58 ? 0.9 : 1;
  const rowSizePx = Math.max(8, Math.round(template.columns.rowSizePx * shrink));
  const headerSizePx = Math.max(8, Math.round(template.columns.headerSizePx * shrink));
  const lineRows = getReceiptLineRows(receipt);
  const summaryRows = getReceiptSummaryRows(receipt, labels);
  const columns = resolved.columns.map(column =>
    `<th${NUMERIC_COLUMN_KEYS.has(column.key) ? ` class="num"` : ""} style="width:${column.widthPct}%;font-size:${headerSizePx}px">${escapeHtml(column.label)}</th>`,
  ).join("");
  // The 40mm profile cannot hold the table: each line stacks (name row,
  // then the shared stacked detail row) instead of squeezing columns.
  const stackedRows = width === 40 ? lineRows.map(line =>
    `<div data-receipt-line="" style="border-top:1px solid ${template.page.rule};padding:1mm 0.5mm;font-size:${rowSizePx}px"><div>${escapeHtml(line.name)}${line.unit ? `<span class="line-unit">${escapeHtml(line.unit)}</span>` : ""}</div><div>${escapeHtml(receiptStackedDetail(line, resolved.columns))}</div></div>`,
  ).join("") : "";
  const rows = lineRows.map(line => {
    const values: Record<string, string> = {
      quantity: line.quantity,
      price: formatBooksMoney(Number(line.price)),
      discount: formatBooksMoney(Number(line.discount || 0)),
      bonus: line.bonus ? `${line.bonus} ${line.unit}` : "",
      total: formatBooksMoney(line.amount),
    };
    return `<tr data-receipt-line="">${resolved.columns.map(column => {
      // The Qty cell carries the numeral only; the unit rides as a small
      // second line under the product name, so a long unit word can never
      // wrap mid-word beneath the numeral in the narrow Qty column.
      const content = column.key === "product"
        ? `${escapeHtml(line.name)}${line.unit ? `<span class="line-unit">${escapeHtml(line.unit)}</span>` : ""}${Number(line.bonus) > 0 && !resolved.columns.some(c => c.key === "bonus") ? `<span class="line-unit">+ ${escapeHtml(String(line.bonus))} ${escapeHtml(line.unit)} ${escapeHtml(chrome.bonusLabel ?? "bonus")}</span>` : ""}`
        : escapeHtml(values[column.key] ?? "");
      return `<td${NUMERIC_COLUMN_KEYS.has(column.key) ? ` class="num"` : ""} style="font-size:${rowSizePx}px">${content}</td>`;
    }).join("")}</tr>`;
  }).join("");
  const meta = [
    template.header.showInvoiceNo ? receipt.number : "",
    template.header.showDate ? `${resolved.dateLabel}: ${receipt.date}` : "",
    template.header.showCustomer ? resolveReceiptCustomerName(receipt.customer, chrome) : "",
  ].filter(Boolean).map(escapeHtml).join(" · ");
  // Sale note (Phase A): printed under the header meta when the sale
  // carried one, so the packer/cashier sees it on the paper copy.
  const paymentLine = receipt.paymentBreakdown ? `<p>${escapeHtml(receipt.paymentBreakdown)}</p>` : "";
  const notesLine = receipt.notes
    ? `<p>${escapeHtml(chrome.notesLabel ?? "Notes")}: ${escapeHtml(receipt.notes)}</p>`
    : "";
  // Slice S2: a provisional receipt prints its "Pending sync" label under
  // the number, so the paper copy is visibly provisional.
  const provisionalLine = receipt.provisionalNote
    ? `<p>${escapeHtml(receipt.provisionalNote)}</p>`
    : "";
  const summary = summaryRows.map(row =>
    `<div class="summary-row${row.key === "total" ? " grand-total" : ""}"><span>${escapeHtml(row.label)}</span><strong>${formatBooksMoney(roundMoney(row.amount))}</strong></div>`,
  ).join("");
  // Customer credit (TezPOS/Hike style): previous remaining + credit added
  // on this sale + total remaining, only for a named customer who owes.
  const creditRows = getReceiptCreditRows(receipt, labels);
  const creditSection = creditRows.length
    ? `<div class="credit"><div class="credit-heading">${escapeHtml(chrome.creditHeading ?? "Customer credit balance")}</div>${creditRows.map(row =>
        `<div class="summary-row${row.key === "totalCreditRemaining" ? " credit-total" : ""}"><span>${escapeHtml(row.label)}</span><strong>${formatBooksMoney(roundMoney(row.amount))}</strong></div>`,
      ).join("")}</div>`
    : "";
  const orgName = template.header.showOrgName
    ? `<h1>${escapeHtml(businessName)}</h1>`
    : "";
  return `<!doctype html><html${language ? ` lang="${language}" dir="${language === "ur" ? "rtl" : "ltr"}"` : ""}><head><meta charset="utf-8"><title>${escapeHtml(`${businessName} - ${receipt.number}`)}</title><style>
    @page{size:${width}mm auto;margin:0}
    *,*::before,*::after{box-sizing:border-box}
    html{margin:0;padding:0;width:${width}mm;max-width:${width}mm}
    body{width:${contentWidth}mm;max-width:${contentWidth}mm;margin:0 auto;padding:2mm;font-family:${resolveReceiptFontFamily(template)};font-size:${rowSizePx}px;color:${template.page.ink};background:${template.page.background};overflow-wrap:anywhere;word-break:normal}
    h1{font-size:${template.header.orgNameSizePx}px;margin:0 0 2mm;overflow-wrap:anywhere}
    h2{font-size:${template.header.headingSizePx}px;margin:1mm 0;overflow-wrap:anywhere}
    p{font-size:${template.header.metaSizePx}px;margin:1mm 0;overflow-wrap:anywhere}
    table{width:100%;table-layout:fixed;border-collapse:collapse;margin-top:2mm}
    th,td{border-top:1px solid ${template.page.rule};padding:1mm 0.5mm;text-align:start;vertical-align:top;overflow-wrap:anywhere;word-break:normal}
    th.num,td.num{white-space:nowrap;overflow-wrap:normal}
    .line-unit{display:block;font-size:${Math.max(8, rowSizePx - 1)}px;opacity:0.75}
    .summary{border-top:1px solid ${template.page.rule};margin-top:2mm;padding-top:1mm;font-size:${template.footer.labelSizePx}px}
    .summary-row{display:flex;flex-wrap:wrap;justify-content:space-between;gap:1mm;margin:0.5mm 0}
    .summary-row span{overflow-wrap:anywhere}.summary-row strong{text-align:end;font-variant-numeric:tabular-nums;white-space:nowrap;overflow-wrap:normal}
    .grand-total{border-top:1px solid ${template.page.rule};padding-top:1mm;font-size:${template.footer.valueSizePx}px}
    .credit{border-top:1px dashed ${template.page.rule};margin-top:2mm;padding-top:1mm;font-size:${template.footer.labelSizePx}px}
    .credit-heading{font-weight:700;margin:0.5mm 0}
    .credit-total{border-top:1px solid ${template.page.rule};padding-top:1mm;font-size:${template.footer.valueSizePx}px}
    .footer{border-top:1px solid ${template.page.rule};margin-top:2mm;padding-top:1mm;font-size:${template.footer.footnoteSizePx}px}
    @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
  </style></head><body data-receipt-paper-width="${width}mm" data-receipt-content-width="${contentWidth}mm">${template.header.showOrgName && template.header.orgNamePosition === "top" ? orgName : ""}<h2>${escapeHtml(resolved.headingText)}</h2><p>${meta}</p>${provisionalLine}${paymentLine}${notesLine}${width === 40 ? stackedRows : `<table><thead><tr>${columns}</tr></thead><tbody>${rows}</tbody></table>`}<div class="summary">${summary}</div>${creditSection}${invoiceFooterHtml("sale", resolveReceiptFooterText(saleFooterText, resolved.footnoteText), template.footer.showFootnote)}${template.header.showOrgName && template.header.orgNamePosition === "bottom" ? orgName : ""}</body></html>`;
}
