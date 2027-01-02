// TradeOS ERP — Sales Invoice aggregation service.
//
// Reads confirmed sales transactions + line items + products + customers and
// assembles per-invoice documents that the SalesInvoiceDocument renderer
// prints. Supports filtering by customer, salesman (created_by_profile_id),
// date range, area (customers.area), route (sales_route_stops), and city.
//
// Read-only: never mutates data.

import { SupabaseClient } from "@supabase/supabase-js";
import { calculateSaleLineTotal, centsToMoney, moneyToCents } from "./sale-amounts";
import {
  deliveryStatusMatches,
  isMissingDeliveryColumnError,
  normalizeDeliveryStatus,
  type DeliveryStatus,
  type DeliveryStatusFilter,
} from "./delivery-status";

export interface SalesInvoiceFilters {
  organizationId: string;
  /** Restrict by customer ids (OR). */
  customerIds?: string[];
  /** Restrict by salesman profile ids - created_by_profile_id (OR). */
  salesmanIds?: string[];
  /** Restrict by sales route ids (customers on those routes). */
  routeIds?: string[];
  /** Restrict by customer area names (OR). */
  areas?: string[];
  /** Restrict by customer city names (OR). */
  cities?: string[];
  /** Inclusive lower bound on sale_date (YYYY-MM-DD). */
  dateFrom?: string | null;
  /** Inclusive upper bound on sale_date (YYYY-MM-DD). */
  dateTo?: string | null;
  /** Organization branding (name/address/city/phone) for the printed header. */
  org?: { name?: string; address?: string; city?: string; phone?: string } | null;
  /** Load-form delivery flag filter. Defaults to "all" here; the load-form
   * caller passes "undelivered" so already-loaded goods are not re-loaded. */
  deliveryStatus?: DeliveryStatusFilter;
}

export interface SalesInvoiceLine {
  product_id: string | number;
  product_name: string;
  unit_type: string | null;
  subunit_type: string | null;
  /** Main unit label, e.g. "Cotton". */
  main_unit_label: string;
  /** Subunit label, e.g. "Boxes". */
  subunit_unit_label: string;
  unit_mode: "main" | "subunit" | null;
  quantity: number;
  /** Free/bonus quantity in the same unit mode; the load summary needs it. */
  bonus?: number;
  /** Quantity with the unit label it was sold in, e.g. "5 Cotton" or "10 Boxes". */
  quantity_text: string;
  selling_price: number;
  discount: number;
  line_total: number;
}

export interface SalesInvoiceDoc {
  transaction_id: string;
  invoice_number: string;
  sale_date: string | null;
  payment_type: string | null;
  total_amount: number;
  discount_amount: number;
  tax_rate: number;
  tax_amount: number;
  credit_due_date: string | null;
  customer_id: string | null;
  customer_name: string;
  shop_name: string | null;
  customer_city: string | null;
  customer_area: string | null;
  customer_phone: string | null;
  salesman_id: string | null;
  salesman_name: string;
  /** undelivered (incl. pre-migration NULL) -> loaded -> delivered. */
  delivery_status: DeliveryStatus;
  loaded_at: string | null;
  delivered_at: string | null;
  load_vehicle_number: string | null;
  load_driver_name: string | null;
  /** Organization branding for the printed header. */
  org_name: string;
  org_address: string;
  org_phone: string;
  lines: SalesInvoiceLine[];
  /** Already-printed mark (20270101_invoice_printed_mark.sql). Null/0 when
   * never printed, or when that migration has not been applied yet — the
   * client then falls back to device-local marks. */
  printed_at?: string | null;
  print_count?: number;
  /** Grand total (after invoice-level discount + tax). */
  grand_total: number;
  /** Discount amount (used by the renderer's secondary footer total). */
  discount_total: number;
  /** Tax amount (used by the renderer's tertiary footer total). */
  tax_total: number;
}

export interface SalesInvoiceResult {
  ok: boolean;
  error?: string;
  docs?: SalesInvoiceDoc[];
  /** false when the printed-mark columns do not exist yet (migration not
   * applied): docs carry no persisted mark and the client keeps marks on
   * the device instead. */
  printed_marks_persisted?: boolean;
}

// customer_id must be selected: without it every doc carried
// customer_id=null, so the load form merged different customers who share
// a name into one group (the duplicate/merged customer bug).
const SALES_TRANSACTION_SELECT = `
  id, invoice_number, sale_date, created_at, payment_type, credit_due_date,
  total_amount, discount_amount, tax_rate, tax_amount,
  customer_id, created_by_profile_id,
  delivery_status, loaded_at, delivered_at, load_vehicle_number, load_driver_name,
  customers(customer_name, shop_name, city, area, phone)
`;
// Pre-migration floor: same list minus the delivery columns.
const SALES_TRANSACTION_SELECT_FLOOR = `
  id, invoice_number, sale_date, created_at, payment_type, credit_due_date,
  total_amount, discount_amount, tax_rate, tax_amount,
  customer_id, created_by_profile_id,
  customers(customer_name, shop_name, city, area, phone)
`;

// Same selects plus the already-printed columns. The full select (delivery +
// printed) is tried first; each additive migration may lag independently, so
// buildSalesInvoices cascades to whichever subset the database actually has
// and generating invoices never breaks waiting on a migration.
const SALES_TRANSACTION_SELECT_PRINTED = `
  id, invoice_number, sale_date, created_at, payment_type, credit_due_date,
  total_amount, discount_amount, tax_rate, tax_amount,
  customer_id, created_by_profile_id, invoice_printed_at, invoice_print_count,
  customers(customer_name, shop_name, city, area, phone)
`;
const SALES_TRANSACTION_SELECT_FULL = `
  id, invoice_number, sale_date, created_at, payment_type, credit_due_date,
  total_amount, discount_amount, tax_rate, tax_amount,
  customer_id, created_by_profile_id,
  delivery_status, loaded_at, delivered_at, load_vehicle_number, load_driver_name,
  invoice_printed_at, invoice_print_count,
  customers(customer_name, shop_name, city, area, phone)
`;

export function isMissingPrintedMarkColumn(message: string): boolean {
  return /invoice_print(ed_at|_count|_last_printed)/.test(message);
}

/**
 * Historical invoice lines are read-only documents, not new sale entry.
 * A legacy/imported zero-quantity line must not make the whole Invoice
 * Generator fail with the sale-entry validation error; it prints with a
 * zero line total while every valid invoice in the period still loads.
 */
export function historicalSalesInvoiceLineTotal(input: {
  quantity: number;
  sellingPrice: number;
  discount: number;
}): number {
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) return 0;
  const sellingPrice = Number.isFinite(input.sellingPrice) && input.sellingPrice > 0
    ? input.sellingPrice
    : 0;
  const discount = Number.isFinite(input.discount) && input.discount > 0
    ? Math.min(input.discount, input.quantity * sellingPrice)
    : 0;
  return calculateSaleLineTotal({
    quantity: input.quantity,
    sellingPrice,
    discount,
  });
}

export async function buildSalesInvoices(
  supabase: SupabaseClient,
  filters: SalesInvoiceFilters,
): Promise<SalesInvoiceResult> {
  if (!filters.organizationId) {
    return { ok: false, error: "Organization context required" };
  }

  try {
    // Resolve route -> customers so we can filter by route membership.
    let routeCustomerIds: string[] | null = null;
    if (filters.routeIds && filters.routeIds.length > 0) {
      const { data: stops } = await supabase
        .from("sales_route_stops")
        .select("customer_id")
        .eq("organization_id", filters.organizationId)
        .in("route_id", filters.routeIds);
      routeCustomerIds = [
        ...new Set((stops ?? []).map((s) => s.customer_id).filter((id): id is string => Boolean(id))),
      ];
    }

    const runQuery = (select: string) => {
      let query = supabase
        .from("sales_transactions")
        .select(select)
        .eq("organization_id", filters.organizationId)
        .in("status", ["confirmed", "paid", "partially_paid"]);
      if (filters.customerIds && filters.customerIds.length > 0) {
        query = query.in("customer_id", filters.customerIds);
      }
      if (routeCustomerIds && routeCustomerIds.length > 0) {
        query = query.in("customer_id", routeCustomerIds);
      }
      if (filters.salesmanIds && filters.salesmanIds.length > 0) {
        query = query.in("created_by_profile_id", filters.salesmanIds);
      }
      if (filters.areas && filters.areas.length > 0) {
        query = query.in("customers.area", filters.areas);
      }
      if (filters.cities && filters.cities.length > 0) {
        query = query.in("customers.city", filters.cities);
      }
      if (filters.dateFrom) {
        query = query.gte("sale_date", filters.dateFrom);
      }
      if (filters.dateTo) {
        query = query.lte("sale_date", filters.dateTo);
      }
      return query;
    };

    let printedMarksPersisted = true;
    let deliveryColumnsPresent = true;
    let { data: transactions, error } = await runQuery(SALES_TRANSACTION_SELECT_FULL);
    if (error && isMissingPrintedMarkColumn(error.message) && isMissingDeliveryColumnError(error)) {
      printedMarksPersisted = false;
      deliveryColumnsPresent = false;
      ({ data: transactions, error } = await runQuery(SALES_TRANSACTION_SELECT_FLOOR));
    } else if (error && isMissingPrintedMarkColumn(error.message)) {
      printedMarksPersisted = false;
      ({ data: transactions, error } = await runQuery(SALES_TRANSACTION_SELECT));
      if (error && isMissingDeliveryColumnError(error)) {
        deliveryColumnsPresent = false;
        ({ data: transactions, error } = await runQuery(SALES_TRANSACTION_SELECT_FLOOR));
      }
    } else if (error && isMissingDeliveryColumnError(error)) {
      deliveryColumnsPresent = false;
      ({ data: transactions, error } = await runQuery(SALES_TRANSACTION_SELECT_PRINTED));
      if (error && isMissingPrintedMarkColumn(error.message)) {
        printedMarksPersisted = false;
        ({ data: transactions, error } = await runQuery(SALES_TRANSACTION_SELECT_FLOOR));
      }
    }
    if (!deliveryColumnsPresent) {
      // Pre-migration database: every sale is undelivered by definition.
      // Loaded/delivered filters honestly return nothing.
      const wanted = filters.deliveryStatus ?? "all";
      if (wanted === "loaded" || wanted === "delivered") {
        return { ok: true, docs: [], printed_marks_persisted: printedMarksPersisted };
      }
    }
    if (error) {
      throw new Error(error.message);
    }

    const deliveryFilter = filters.deliveryStatus ?? "all";
    const txs = ((transactions ?? []) as unknown as Array<Record<string, unknown>>).filter((t) =>
      deliveryStatusMatches(t.delivery_status, deliveryFilter),
    );

    if (txs.length === 0) {
      return { ok: true, docs: [], printed_marks_persisted: printedMarksPersisted };
    }

    const txIds = txs.map((t) => t.id as string);

    const [itemsRes, employeesRes] = await Promise.all([
      supabase
        .from("sales_items")
        .select(
          `sales_transaction_id, quantity, bonus, selling_price, discount, unit_mode, product_id,
           products!inner(name, unit_type, subunit_type)`,
        )
        .in("sales_transaction_id", txIds),
      supabase
        .from("employees")
        .select("profile_id, full_name")
        .eq("organization_id", filters.organizationId)
        .in(
          "profile_id",
          txs.map((t) => t.created_by_profile_id).filter((id): id is string => Boolean(id)),
        ),
    ]);

    const salesmanName = new Map<string, string>();
    for (const e of employeesRes.data ?? []) {
      if (e.profile_id) salesmanName.set(e.profile_id, e.full_name);
    }

    const itemsByTx = new Map<string, SalesInvoiceLine[]>();
    for (const item of itemsRes.data ?? []) {
      const txId = item.sales_transaction_id as string;
      const products = item.products as
        | Array<{ name: string; unit_type: string | null; subunit_type: string | null }>
        | { name: string; unit_type: string | null; subunit_type: string | null }
        | null;
      const product = Array.isArray(products) ? products[0] ?? null : products;
      const mainLabel = product?.unit_type ?? "Units";
      const subLabel = product?.subunit_type ?? "Pcs";
      const unitMode: "main" | "subunit" | null =
        item.unit_mode === "subunit" ? "subunit" : item.unit_mode === "main" ? "main" : null;
      const quantity = Number(item.quantity) || 0;
      const price = Number(item.selling_price) || 0;
      const discount = Number(item.discount) || 0;
      const line: SalesInvoiceLine = {
        product_id: item.product_id,
        product_name: product?.name ?? "Unknown Product",
        unit_type: product?.unit_type ?? null,
        subunit_type: product?.subunit_type ?? null,
        main_unit_label: mainLabel,
        subunit_unit_label: subLabel,
        unit_mode: unitMode,
        quantity,
        bonus: Number(item.bonus) || 0,
        quantity_text: `${formatSalesInvoiceQuantity(quantity)} ${unitMode === "subunit" ? subLabel : mainLabel}`,
        selling_price: price,
        discount,
        line_total: historicalSalesInvoiceLineTotal({ quantity, sellingPrice: price, discount }),
      };
      const list = itemsByTx.get(txId);
      if (list) list.push(line);
      else itemsByTx.set(txId, [line]);
    }

    const docs: SalesInvoiceDoc[] = txs.map((t) => {
      const customer = (t.customers ?? null) as
        | { customer_name: string; shop_name?: string | null; city?: string | null; area?: string | null; phone?: string | null }
        | null;
      const lines = (itemsByTx.get(t.id as string) ?? []).sort((a, b) =>
        a.product_name.localeCompare(b.product_name),
      );
      const totalAmount = Number(t.total_amount);
      const invoiceTotal = Number.isFinite(totalAmount) && totalAmount > 0
        ? totalAmount
        : centsToMoney(lines.reduce((sum, line) => sum + moneyToCents(line.line_total), BigInt(0)));
      const discountAmount = Number(t.discount_amount) || 0;
      const taxRate = Number(t.tax_rate) || 0;
      const taxAmount = Number(t.tax_amount) || 0;
      const netTotal = centsToMoney(moneyToCents(invoiceTotal) - moneyToCents(discountAmount) + moneyToCents(taxAmount));
      const salesmanId = (t.created_by_profile_id as string) ?? null;

      return {
        transaction_id: t.id as string,
        invoice_number: (t.invoice_number as string) ?? "-",
        // Blank sale_date rows fall back to the day the sale was recorded,
        // so invoice lists/prints never show a blank date.
        sale_date: (t.sale_date as string) || String(t.created_at ?? "").slice(0, 10) || null,
        payment_type: (t.payment_type as string) ?? "cash",
        total_amount: invoiceTotal,
        discount_amount: discountAmount,
        tax_rate: taxRate,
        tax_amount: taxAmount,
        credit_due_date: (t.credit_due_date as string) ?? null,
        customer_id: (t.customer_id as string) ?? null,
        customer_name: customer?.customer_name ?? "Unknown Customer",
        shop_name: customer?.shop_name ?? null,
        customer_city: customer?.city ?? null,
        customer_area: customer?.area ?? null,
        customer_phone: customer?.phone ?? null,
        salesman_id: salesmanId,
        salesman_name: salesmanId ? (salesmanName.get(salesmanId) ?? "Salesman") : "Salesman",
        delivery_status: normalizeDeliveryStatus(t.delivery_status),
        loaded_at: (t.loaded_at as string) ?? null,
        delivered_at: (t.delivered_at as string) ?? null,
        load_vehicle_number: (t.load_vehicle_number as string) ?? null,
        load_driver_name: (t.load_driver_name as string) ?? null,
        org_name: filters.org?.name?.trim() ?? "",
        org_address: [filters.org?.address?.trim(), filters.org?.city?.trim()].filter(Boolean).join(", ") || "",
        org_phone: filters.org?.phone?.trim() ?? "",
        lines,
        printed_at: (t.invoice_printed_at as string) ?? null,
        print_count: Number(t.invoice_print_count) || 0,
        // Stored total_amount is the payable (after discount, incl.
        // tax); only the line-sum fallback still needs discount/tax
        // applied once to reach the same payable basis.
        grand_total: Number.isFinite(totalAmount) && totalAmount > 0 ? invoiceTotal : netTotal,
        discount_total: discountAmount,
        tax_total: taxAmount,
      } satisfies SalesInvoiceDoc;
    });

    docs.sort((a, b) => {
      const d = String(a.sale_date ?? "").localeCompare(String(b.sale_date ?? ""));
      return d !== 0 ? d : String(a.invoice_number).localeCompare(String(b.invoice_number));
    });

    return { ok: true, docs, printed_marks_persisted: printedMarksPersisted };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed to load sales invoices" };
  }
}

export function formatSalesInvoiceQuantity(quantity: number): string {
  if (!Number.isFinite(quantity)) return "0";
  return Number.isInteger(quantity) ? String(quantity) : quantity.toFixed(3).replace(/\.?0+$/, "");
}
