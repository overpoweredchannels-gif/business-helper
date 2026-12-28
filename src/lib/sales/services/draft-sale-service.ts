import { createSupabaseService } from "@/lib/supabase/server";
import { getInvoiceNumberService, generateSalesInvoice } from "@/lib/invoices/invoice-number-service";
import { logAuditEvent } from "@/lib/identity/audit";
import { calculateSaleAmounts, roundMoney } from "@/lib/sales/sale-amounts";
import type { ActorContext } from "@/lib/identity/types";
import { loadSalesmanAssignmentScope } from "@/lib/sales/salesman-workspace-service";
import {
  extractPostingSelection,
  postingColumns,
  resolvePostingSelection,
} from "@/features/business-settings/posting-server";
import type { PostingSelection } from "@/features/business-settings/payment-posting";
import { can } from "@/lib/identity/action-authorization";
import { employeeActionCutoverEnabled } from "@/lib/identity/action-cutover";

export interface DraftSaleItemInput {
  productId: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  unitMode?: "main" | "subunit";
  bonus?: number;
}

export interface CreateDraftSaleInput {
  customerId: string;
  visitId?: string;
  routeId?: string;
  items: DraftSaleItemInput[];
  notes?: string;
  expectedDate?: string;
  saleDate?: string;
  paymentType?: "cash" | "card" | "credit";
  creditDays?: number;
  /** Invoice-level discount entered in POS: an amount when "flat", a percent when "percent". */
  invoiceDiscount?: number;
  invoiceDiscountType?: "flat" | "percent";
  /** Tax rate percent entered in POS. */
  taxRate?: number;
  /** Cash tendered in POS (cash sales only). Null/undefined = not tendered at POS. */
  cashReceived?: number | null;
  /** Slice 06E: account the cash/card tender was received into (null = Cash). */
  paymentAccountId?: string | null;
  accountCurrency?: string | null;
  accountAmount?: string | number | null;
  exchangeRate?: string | number | null;
}

export interface DraftSaleResult {
  ok: boolean;
  error?: string;
  draft?: any;
}

export interface DraftListResult {
  ok: boolean;
  error?: string;
  drafts?: any[];
  total?: number;
}

export interface ApproveResult {
  ok: boolean;
  error?: string;
  invoice?: any;
  invoiceNumber?: string;
}

export type ApprovalSaleDraftAmountsInput = {
  invoiceDiscount?: number | null;
  invoiceDiscountType?: "flat" | "percent" | null;
  taxRate?: number | null;
  cashReceived?: number | null;
  paymentType?: "cash" | "card" | "credit" | null;
  /** Raw draft-row (snake_case) aliases, so the helper also accepts a
   * sales_orders row straight from Supabase. */
  invoice_discount?: number | null;
  invoice_discount_type?: "flat" | "percent" | null;
  tax_rate?: number | null;
  cash_received?: number | null;
  payment_type?: "cash" | "card" | "credit" | null;
};

export type ApprovalSaleDraftAmounts = {
  lineSubtotal: number;
  invoiceDiscount: number;
  tax: number;
  total: number;
  cashReceived: number;
  changeDue: number;
};

/**
 * Approval-mode totals, computed with the same helper the POS form and the
 * normal save RPC mirror (calculateSaleAmounts): line subtotal minus the
 * invoice discount, plus tax on the remainder. Cash tender defaults to the
 * total when the draft carries no tender (a non-quick-sale cash sale); a
 * card sale is charged the total, so its tender defaults to the total too
 * — exactly like create_sales_invoice_atomic. Credit carries no tender.
 */
export function buildApprovalSaleAmounts(
  draft: ApprovalSaleDraftAmountsInput,
  items: Array<{ quantity_ordered: number | string; unit_price: number | string; discount?: number | string | null }>,
): ApprovalSaleDraftAmounts {
  const amounts = calculateSaleAmounts(
    items.map((item) => ({
      quantity: item.quantity_ordered,
      sellingPrice: item.unit_price,
      discount: item.discount ?? 0,
    })),
    {
      invoiceDiscount: draft.invoiceDiscount ?? draft.invoice_discount ?? 0,
      invoiceDiscountType: draft.invoiceDiscountType ?? draft.invoice_discount_type ?? "flat",
      taxRate: draft.taxRate ?? draft.tax_rate ?? 0,
    },
  );
  const rawPaymentType = draft.paymentType ?? draft.payment_type;
  const paymentType = rawPaymentType === "card" ? "card" : rawPaymentType === "cash" ? "cash" : "credit";
  const cashReceived = paymentType === "cash" || paymentType === "card" ? (draft.cashReceived ?? draft.cash_received ?? amounts.total) : 0;
  return {
    lineSubtotal: amounts.subtotal,
    invoiceDiscount: amounts.invoiceDiscount,
    tax: amounts.tax,
    total: amounts.total,
    cashReceived,
    changeDue: paymentType === "cash" ? roundMoney(cashReceived - amounts.total) : 0,
  };
}

function addDaysToIsoDate(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().split("T")[0];
}

export class DraftSaleService {
  constructor(private readonly draftDependencies = { createSupabaseService, loadSalesmanAssignmentScope, getInvoiceNumberService, logAuditEvent }) {}
  /**
   * Salesman creates a draft sale (status: draft → pending_approval)
   */
  async createDraft(actor: ActorContext, input: CreateDraftSaleInput): Promise<DraftSaleResult> {
    if (!actor.organizationId || !actor.profileId) {
      return { ok: false, error: "Organization context required" };
    }

    if (!input.customerId || input.items.length === 0) {
      return { ok: false, error: "Customer and at least one item are required" };
    }

    if (input.saleDate && (!/^\d{4}-\d{2}-\d{2}$/.test(input.saleDate) || Number.isNaN(Date.parse(input.saleDate)) || new Date(input.saleDate).toISOString().slice(0, 10) !== input.saleDate)) {
      return { ok: false, error: "Enter a valid sale date." };
    }

    const supabase = this.draftDependencies.createSupabaseService();

    const grant = employeeActionCutoverEnabled() ? await can(actor, "sales.create", { customerRange: "assigned" }) : null;
    if (grant && !grant.allowed) return { ok: false, error: "Sales creation access required." };
    const canManageAllSales = actor.isOwner || (grant ? grant.settings?.customer_scope === "all"
      : actor.permissions?.includes("sales_manage") || actor.permissions?.includes("administration"));
    if (!canManageAllSales) {
      const scope = await this.draftDependencies.loadSalesmanAssignmentScope({
        organizationId: actor.organizationId,
        profileId: actor.profileId,
      });
      if (!scope || scope.employee.is_active === false) {
        return { ok: false, error: "An active employee profile is required to create a sale" };
      }
      if (input.routeId && String(scope.route?.id ?? "") !== input.routeId) {
        return { ok: false, error: "The selected route is not assigned to you" };
      }
      if (!scope.eligibleCustomerIds.includes(input.customerId)) {
        return { ok: false, error: "This customer is not assigned to you" };
      }
    }

    // Verify customer belongs to org
    const { data: customer } = await supabase
      .from("customers")
      .select("id, customer_name")
      .eq("id", input.customerId)
      .eq("organization_id", actor.organizationId)
      .eq("is_active", true)
      .maybeSingle();

    if (!customer) {
      return { ok: false, error: "Customer not found" };
    }

    // Generate sales order number
    let soNumber: string;
    try {
      soNumber = await this.draftDependencies.getInvoiceNumberService().generateSalesOrder(actor.organizationId);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Failed to generate order number" };
    }

    // Verify products and compute totals
    let totalAmount = 0;
    const verifiedItems: DraftSaleItemInput[] = [];
    for (const item of input.items) {
      if (!item.productId || !Number.isFinite(item.quantity) || item.quantity <= 0 || !Number.isFinite(item.unitPrice) || item.unitPrice < 0 || !Number.isFinite(item.bonus ?? 0) || (item.bonus ?? 0) < 0 || !Number.isFinite(item.discount ?? 0) || (item.discount ?? 0) < 0 || (item.discount ?? 0) > item.quantity * item.unitPrice || (item.unitMode !== undefined && !["main", "subunit"].includes(item.unitMode))) {
        return { ok: false, error: `Invalid item for product ${item.productId ?? "unknown"}` };
      }
      const { data: product } = await supabase
        .from("products")
        .select("id, name, current_stock, is_active")
        .eq("id", item.productId)
        .eq("organization_id", actor.organizationId)
        .maybeSingle();

      if (!product || product.is_active === false) {
        return { ok: false, error: `Product ${item.productId} not found` };
      }

      totalAmount += item.quantity * item.unitPrice - (item.discount ?? 0);
      verifiedItems.push(item);
    }

    // Invoice discount / tax / cash tender: same bounds as the normal save
    // RPC (create_sales_invoice_atomic) so a draft can never carry values
    // approval could not convert into an identical invoice.
    const invoiceDiscount = input.invoiceDiscount ?? 0;
    const invoiceDiscountType = input.invoiceDiscountType ?? "flat";
    const taxRate = input.taxRate ?? 0;
    const cashReceived = input.cashReceived ?? null;
    if (!Number.isFinite(invoiceDiscount) || invoiceDiscount < 0 || Math.round(invoiceDiscount * 100) !== invoiceDiscount * 100) {
      return { ok: false, error: "Invalid invoice discount." };
    }
    if (invoiceDiscountType !== "flat" && invoiceDiscountType !== "percent") {
      return { ok: false, error: "Invalid invoice discount type." };
    }
    if (invoiceDiscountType === "percent" && invoiceDiscount > 100) {
      return { ok: false, error: "Invoice discount percent cannot exceed 100." };
    }
    if (invoiceDiscountType === "flat" && invoiceDiscount > totalAmount) {
      return { ok: false, error: "Invoice discount cannot exceed the sale subtotal." };
    }
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 999.99 || Math.round(taxRate * 100) !== taxRate * 100) {
      return { ok: false, error: "Invalid tax rate." };
    }
    if (cashReceived !== null && (!Number.isFinite(cashReceived) || cashReceived < 0 || Math.round(cashReceived * 100) !== cashReceived * 100)) {
      return { ok: false, error: "Invalid cash received amount." };
    }
    const approvalAmounts = buildApprovalSaleAmounts(
      { invoiceDiscount, invoiceDiscountType, taxRate, cashReceived, paymentType: input.paymentType ?? "credit" },
      verifiedItems.map((item) => ({ quantity_ordered: item.quantity, unit_price: item.unitPrice, discount: item.discount ?? 0 })),
    );
    if ((input.paymentType ?? "credit") === "cash" && approvalAmounts.cashReceived < approvalAmounts.total) {
      return { ok: false, error: "Cash received is less than the sale total." };
    }
    totalAmount = approvalAmounts.total;

    // Slice 06E: account selection for a cash/card draft (Cash = null).
    // Validated server-side like every other posting; a credit draft has
    // received no money yet, so a selection there is rejected.
    const rawSelection = extractPostingSelection(input);
    if (rawSelection && (input.paymentType ?? "credit") === "credit") {
      return { ok: false, error: "Credit sales have no payment account until payment is received." };
    }
    const resolvedSelection = await resolvePostingSelection(supabase, actor.organizationId, rawSelection);
    if ("error" in resolvedSelection) return { ok: false, error: resolvedSelection.error };
    const selection = resolvedSelection.selection;

    // Insert draft order. Account columns are only sent when an account
    // was picked, so Cash drafts keep working before the 06E migration.
    const { data: draft, error: draftError } = await supabase
      .from("sales_orders")
      .insert({
        ...(selection ? postingColumns(selection) : {}),
        organization_id: actor.organizationId,
        so_number: soNumber,
        customer_id: input.customerId,
        order_date: input.saleDate ?? new Date().toISOString().split("T")[0],
        expected_date: input.expectedDate ?? null,
        notes: input.notes ?? null,
        status: "pending_approval",
        payment_type: input.paymentType ?? "credit",
        credit_days: input.creditDays ?? null,
        invoice_discount: invoiceDiscount,
        invoice_discount_type: invoiceDiscountType,
        tax_rate: taxRate,
        cash_received: cashReceived,
        created_by_profile_id: actor.profileId,
      })
      .select()
      .single();

    if (draftError) {
      return { ok: false, error: `Failed to create draft: ${draftError.message}` };
    }

    // Insert line items
    const itemsToInsert = verifiedItems.map((item) => ({
      sales_order_id: draft.id,
      product_id: item.productId,
      quantity_ordered: item.quantity,
      quantity_delivered: 0,
      unit_price: item.unitPrice,
      discount: item.discount ?? 0,
      unit_mode: item.unitMode === "subunit" ? "subunit" : "main",
      bonus: item.bonus ?? 0,
    }));

    const { error: itemsError } = await supabase
      .from("sales_order_items")
      .insert(itemsToInsert);

    if (itemsError) {
      // Rollback draft
      await supabase.from("sales_orders").delete().eq("id", draft.id);
      return { ok: false, error: `Failed to add draft items: ${itemsError.message}` };
    }

    // Create notification for owner (approval required)
    await this.notifyOwnerOfDraft(actor, draft.id, customer.customer_name, totalAmount);

    await this.draftDependencies.logAuditEvent({
      organizationId: actor.organizationId,
      actorProfileId: actor.profileId,
      actorEmail: actor.email,
      action: "draft_sale_created",
      entityType: "sales_order",
      entityId: draft.id,
      description: `Draft sale ${soNumber} created for ${customer.customer_name}`,
      success: true,
    });

    return { ok: true, draft: { ...draft, total_amount: totalAmount } };
  }

  /**
   * Owner lists drafts with filters
   */
  async listDrafts(
    actor: ActorContext,
    filters: {
      status?: string;
      customerId?: string;
      customerIds?: string[];
      dateFrom?: string;
      dateTo?: string;
      createdBy?: string;
      limit?: number;
    } = {}
  ): Promise<DraftListResult> {
    if (!actor.organizationId) {
      return { ok: false, error: "Organization context required" };
    }

    const supabase = createSupabaseService();
    const limit = Math.min(filters.limit ?? 50, 200);
    if (filters.customerIds?.length === 0) return { ok: true, drafts: [], total: 0 };

    let query = supabase
      .from("sales_orders")
      .select(`
        id, so_number, customer_id, order_date, expected_date, notes, status,
        created_by_profile_id, created_at, updated_at, invoice_discount,
        invoice_discount_type, tax_rate, cash_received, payment_type,
        customers!inner(customer_name, shop_name),
        sales_order_items(product_id, quantity_ordered, unit_price, discount),
        profiles!left(full_name)
      `, { count: "exact" })
      .eq("organization_id", actor.organizationId)
      .in("status", ["pending_approval", "approved", "rejected"])
      .order("created_at", { ascending: false })
      .limit(limit);

    if (filters.status) {
      query = query.eq("status", filters.status);
    }
    if (filters.customerId) {
      query = query.eq("customer_id", filters.customerId);
    }
    if (filters.customerIds) query = query.in("customer_id", filters.customerIds);
    if (filters.createdBy) {
      query = query.eq("created_by_profile_id", filters.createdBy);
    }
    if (filters.dateFrom) {
      query = query.gte("order_date", filters.dateFrom);
    }
    if (filters.dateTo) {
      query = query.lte("order_date", filters.dateTo);
    }

    const { data, error, count } = await query;

    if (error) {
      return { ok: false, error: `Failed to load drafts: ${error.message}` };
    }

    // Compute total per draft, with the invoice discount and tax applied —
    // the total the owner is approving.
    const drafts = (data ?? []).map((draft: any) => {
      const items = draft.sales_order_items ?? [];
      const amounts = buildApprovalSaleAmounts(draft, items);
      return { ...draft, total_amount: amounts.total };
    });

    return { ok: true, drafts, total: count ?? 0 };
  }

  /**
   * Owner approves a draft → auto-converts to sales invoice
   * Flow: draft → confirmed sales_transaction + sales_items (inventory auto-reduces via trigger)
   * + customer receivable updated + notification to salesman
   */
  async approveDraft(
    actor: ActorContext,
    draftId: string,
    opts?: { cashReceived?: number | null }
  ): Promise<ApproveResult> {
    if (!actor.organizationId) {
      return { ok: false, error: "Organization context required" };
    }
    if (!actor.isOwner && (!employeeActionCutoverEnabled() || !(await can(actor, "approvals.sales_review")).allowed)) {
      return { ok: false, error: "Only the owner can approve drafts" };
    }

    const supabase = createSupabaseService();

    // Load draft with items. Account columns (06E) are read when present;
    // before that migration the select falls back without them so draft
    // approval never breaks on a missing column.
    const draftColumns = (withAccount: boolean) => `
        id, organization_id, so_number, customer_id, order_date, expected_date, notes,
        status, payment_type, credit_days, invoice_discount, invoice_discount_type,
        tax_rate, cash_received, created_by_profile_id, created_at,
        ${withAccount ? "payment_account_id, account_currency, account_amount, exchange_rate," : ""}
        sales_order_items(product_id, quantity_ordered, unit_price, discount, unit_mode, bonus)
      `;
    let draftResult = await supabase
      .from("sales_orders")
      .select(draftColumns(true))
      .eq("id", draftId)
      .eq("organization_id", actor.organizationId)
      .maybeSingle();
    if (draftResult.error && (draftResult.error.code === "42703" || draftResult.error.code === "PGRST205")) {
      draftResult = await supabase
        .from("sales_orders")
        .select(draftColumns(false))
        .eq("id", draftId)
        .eq("organization_id", actor.organizationId)
        .maybeSingle();
    }
    const draft = draftResult.data as any;

    if (!draft) {
      return { ok: false, error: "Draft not found" };
    }
    if (!actor.isOwner && draft.created_by_profile_id === actor.profileId) {
      return { ok: false, error: "You cannot review your own draft." };
    }

    if (draft.status !== "pending_approval") {
      return { ok: false, error: `Draft is not pending approval (current: ${draft.status})` };
    }

    const items = draft.sales_order_items ?? [];
    if (items.length === 0) {
      return { ok: false, error: "Draft has no items" };
    }

    // Include free units and repeated product lines in stock validation.
    const requestedByProduct = new Map<string, number>();
    for (const item of items) {
      const { data: product } = await supabase
        .from("products")
        .select("id, current_stock, units_per_pack, is_active")
        .eq("id", item.product_id)
        .eq("organization_id", actor.organizationId)
        .maybeSingle();

      if (!product || product.is_active === false) {
        return { ok: false, error: `Product ${item.product_id} not found` };
      }

      // Normalize subunit quantities to main units before comparing to stock.
      const lineMain = item.unit_mode === "subunit" && Number(product.units_per_pack ?? 0) > 0
        ? (Number(item.quantity_ordered) + Number(item.bonus ?? 0)) / Number(product.units_per_pack)
        : Number(item.quantity_ordered) + Number(item.bonus ?? 0);
      const requestedMain = (requestedByProduct.get(String(item.product_id)) ?? 0) + lineMain;
      requestedByProduct.set(String(item.product_id), requestedMain);

      const { data: effectivePolicy, error: policyError } = await supabase.rpc(
        "resolve_overselling_policy",
        { p_organization_id: actor.organizationId, p_product_id: item.product_id }
      );
      if (policyError) return { ok: false, error: `Could not verify stock policy: ${policyError.message}` };
      const oversellingAllowed = String(effectivePolicy ?? "allow") !== "block";
      if (!oversellingAllowed && Number(product.current_stock ?? 0) < requestedMain) {
        return { ok: false, error: `Insufficient stock for product ${item.product_id}: ${product.current_stock} available, ${requestedMain} requested` };
      }
    }

    // Generate invoice number
    let invoiceNumber: string;
    try {
      invoiceNumber = await generateSalesInvoice(actor.organizationId);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Failed to generate invoice number" };
    }

    // Compute the total exactly like the normal save: line subtotal minus
    // the invoice discount, plus tax on the remainder. Cash tender defaults
    // to the total when the draft carries none (a non-quick-sale cash sale).
    // An owner-confirmed tender from the Review modal overrides the
    // staff-entered tender when provided.
    const overrideCash = opts?.cashReceived;
    if (overrideCash !== undefined && overrideCash !== null && (!Number.isFinite(overrideCash) || overrideCash < 0 || Math.round(overrideCash * 100) !== overrideCash * 100)) {
      return { ok: false, error: "Invalid cash received amount." };
    }
    const approvalAmounts = buildApprovalSaleAmounts(
      overrideCash !== undefined && overrideCash !== null ? { ...draft, cash_received: overrideCash } : draft,
      items,
    );
    const totalAmount = approvalAmounts.total;

    const now = new Date().toISOString();

    // Preserve the tender the draft was created with: cash and card are
    // both paid tenders; anything else stored on the order is credit.
    // (Mapping every non-cash value to credit would silently turn a card
    // sale into a receivable.)
    const paymentType = draft.payment_type === "card" ? "card" : draft.payment_type === "cash" ? "cash" : "credit";
    if (paymentType === "cash" && approvalAmounts.cashReceived < totalAmount) {
      return { ok: false, error: "Cash received is less than the sale total." };
    }
    const creditDueDate =
      paymentType === "credit" && Number(draft.credit_days ?? 0) > 0
        ? addDaysToIsoDate(draft.order_date ?? now.split("T")[0], Number(draft.credit_days))
        : null;

    // Claim the draft before creating financial records. The status predicate
    // makes approval idempotent when two approvers click at the same time.
    const { data: claimedDraft, error: claimError } = await supabase
      .from("sales_orders")
      .update({ status: "approved", updated_at: now })
      .eq("id", draftId)
      .eq("organization_id", actor.organizationId)
      .eq("status", "pending_approval")
      .select("id")
      .maybeSingle();
    if (claimError || !claimedDraft) {
      return { ok: false, error: claimError?.message ?? "Draft was already processed by another approver" };
    }

    let paymentId: string | null = null;
    let previousCustomerBalance: number | null = null;
    const restorePending = async () => {
      await supabase.from("sales_orders").update({ status: "pending_approval", updated_at: new Date().toISOString() })
        .eq("id", draftId).eq("organization_id", actor.organizationId).eq("status", "approved");
    };

    // Slice 06E: the draft's account selection copies onto the invoice
    // (choice at entry) and the tender payment below (settlement record
    // the ledger counts) — only for paid tenders, never credit.
    const draftSelection: PostingSelection | null =
      paymentType !== "credit" && draft.payment_account_id
        ? {
            paymentAccountId: String(draft.payment_account_id),
            accountCurrency: draft.account_currency ?? null,
            accountAmount: draft.account_amount != null ? String(draft.account_amount) : null,
            exchangeRate: draft.exchange_rate != null ? String(draft.exchange_rate) : null,
          }
        : null;

    if (draftSelection) {
      const { data: account } = await supabase.from("payment_accounts")
        .select("id,is_enabled,archived_at")
        .eq("id", draftSelection.paymentAccountId)
        .eq("organization_id", actor.organizationId)
        .maybeSingle();
      const accountRow = account as { is_enabled: boolean; archived_at: string | null } | null;
      if (!accountRow || accountRow.archived_at || !accountRow.is_enabled) {
        await restorePending();
        return { ok: false, error: "The payment account on this draft is archived or disabled. Reject the draft and re-enter the sale with a current account." };
      }
    }

    // Create sales_transaction (invoice)
    const { data: invoice, error: invoiceError } = await supabase
      .from("sales_transactions")
      .insert({
        ...(draftSelection ? postingColumns(draftSelection) : {}),
        organization_id: actor.organizationId,
        customer_id: draft.customer_id,
        invoice_number: invoiceNumber,
        sale_date: draft.order_date ?? now.split("T")[0],
        payment_type: paymentType,
        credit_due_date: creditDueDate,
        status: paymentType === "credit" ? "confirmed" : "paid",
        notes: `Converted from draft ${draft.so_number}. ${draft.notes ?? ""}`.trim(),
        total_amount: totalAmount,
        discount_amount: approvalAmounts.invoiceDiscount,
        tax_rate: draft.tax_rate ?? 0,
        tax_amount: approvalAmounts.tax,
        cash_received: approvalAmounts.cashReceived,
        change_due: approvalAmounts.changeDue,
        invoice_type: "sales",
        created_by_profile_id: draft.created_by_profile_id ?? actor.profileId,
        created_at: now,
      })
      .select("id, invoice_number, total_amount")
      .single();

    if (invoiceError) {
      await restorePending();
      return { ok: false, error: `Failed to create invoice: ${invoiceError.message}` };
    }

    // Insert sales_items (inventory auto-reduces via inventory_sync_sale_item trigger)
    const salesItems = items.map((item: any) => ({
      sales_transaction_id: invoice.id,
      product_id: item.product_id,
      quantity: Number(item.quantity_ordered),
      selling_price: Number(item.unit_price ?? 0),
      discount: Number(item.discount ?? 0),
      bonus: Number(item.bonus ?? 0),
      unit_mode: item.unit_mode ?? "main",
      organization_id: actor.organizationId,
      created_at: now,
    }));

    const { error: itemsError } = await supabase.from("sales_items").insert(salesItems);

    if (itemsError) {
      await supabase.from("sales_items").delete().eq("sales_transaction_id", invoice.id).eq("organization_id", actor.organizationId);
      await supabase.from("sales_transactions").delete().eq("id", invoice.id);
      await restorePending();
      return { ok: false, error: `Failed to create invoice items: ${itemsError.message}` };
    }

    if (paymentType === "cash" || paymentType === "card") {
      // Paid tenders are recorded with direct inserts (phase 13/16 pattern).
      // create_payment_atomic is a collections RPC: its allocation validation
      // only accepts unpaid receivables, so it always rejects an allocation
      // against this already-paid cash/card invoice. The draft claim
      // (pending_approval → approved) is the idempotency guard, and the
      // approval itself is audit-logged below (draft_sale_approved).
      if (totalAmount > 0) {
        const { data: payment, error: paymentError } = await supabase
          .from("customer_payments")
          .insert({
            ...(draftSelection ? postingColumns(draftSelection) : {}),
            organization_id: actor.organizationId,
            customer_id: draft.customer_id,
            amount: totalAmount,
            payment_date: draft.order_date ?? now.split("T")[0],
            payment_method: paymentType,
            notes: `Payment received against invoice ${invoiceNumber}`,
          })
          .select("id")
          .single();
        if (paymentError || !payment) {
          await supabase.from("sales_items").delete().eq("sales_transaction_id", invoice.id).eq("organization_id", actor.organizationId);
          await supabase.from("sales_transactions").delete().eq("id", invoice.id).eq("organization_id", actor.organizationId);
          await restorePending();
          return { ok: false, error: `Failed to record payment: ${paymentError?.message ?? "no payment was returned"}` };
        }
        const { error: allocationError } = await supabase
          .from("customer_payment_allocations")
          .insert({
            customer_payment_id: payment.id,
            sales_transaction_id: invoice.id,
            amount: totalAmount,
            organization_id: actor.organizationId,
          });
        if (allocationError) {
          await supabase.from("customer_payments").delete().eq("id", payment.id).eq("organization_id", actor.organizationId);
          await supabase.from("sales_items").delete().eq("sales_transaction_id", invoice.id).eq("organization_id", actor.organizationId);
          await supabase.from("sales_transactions").delete().eq("id", invoice.id).eq("organization_id", actor.organizationId);
          await restorePending();
          return { ok: false, error: `Failed to record payment allocation: ${allocationError.message}` };
        }
        paymentId = payment.id;
      }
      // Stamp last_sale_date, as the credit branch does below. The customer
      // outstanding_balance is untouched — correct for a cash sale (phase 13
      // does not change it either).
      const { error: lastSaleError } = await supabase.from("customers").update({
        last_sale_date: now,
        updated_at: now,
      }).eq("id", draft.customer_id).eq("organization_id", actor.organizationId);
      if (lastSaleError) {
        if (paymentId) {
          await supabase.from("customer_payment_allocations").delete().eq("customer_payment_id", paymentId).eq("organization_id", actor.organizationId);
          await supabase.from("customer_payments").delete().eq("id", paymentId).eq("organization_id", actor.organizationId);
        }
        await supabase.from("sales_items").delete().eq("sales_transaction_id", invoice.id).eq("organization_id", actor.organizationId);
        await supabase.from("sales_transactions").delete().eq("id", invoice.id).eq("organization_id", actor.organizationId);
        await restorePending();
        return { ok: false, error: `Failed to update customer last sale date: ${lastSaleError.message}` };
      }
    } else {
      const { data: customer, error: customerError } = await supabase
        .from("customers")
        .select("outstanding_balance")
        .eq("id", draft.customer_id)
        .eq("organization_id", actor.organizationId)
        .maybeSingle();
      if (customerError || !customer) {
        await supabase.from("sales_items").delete().eq("sales_transaction_id", invoice.id).eq("organization_id", actor.organizationId);
        await supabase.from("sales_transactions").delete().eq("id", invoice.id).eq("organization_id", actor.organizationId);
        await restorePending();
        return { ok: false, error: customerError?.message ?? "Customer not found" };
      }
      previousCustomerBalance = Number(customer.outstanding_balance ?? 0);
      const { error: balanceError } = await supabase.from("customers").update({
        outstanding_balance: previousCustomerBalance + totalAmount,
        last_sale_date: now,
        updated_at: now,
      }).eq("id", draft.customer_id).eq("organization_id", actor.organizationId);
      if (balanceError) {
        await supabase.from("sales_items").delete().eq("sales_transaction_id", invoice.id).eq("organization_id", actor.organizationId);
        await supabase.from("sales_transactions").delete().eq("id", invoice.id).eq("organization_id", actor.organizationId);
        await restorePending();
        return { ok: false, error: `Failed to update customer balance: ${balanceError.message}` };
      }
    }

    // Mark draft as converted
    const { error: updateDraftError } = await supabase
      .from("sales_orders")
      .update({
        status: "converted",
        notes: `${draft.notes ?? ""} [Converted to invoice ${invoiceNumber}]`.trim(),
        updated_at: now,
      })
      .eq("id", draftId)
      .eq("organization_id", actor.organizationId)
      .eq("status", "approved");

    if (updateDraftError) {
      if (previousCustomerBalance !== null) {
        await supabase.from("customers").update({ outstanding_balance: previousCustomerBalance, updated_at: new Date().toISOString() })
          .eq("id", draft.customer_id).eq("organization_id", actor.organizationId);
      }
      if (paymentId) {
        // The tender was recorded with direct inserts (no RPC, no balance
        // change), so delete the allocation + payment rows instead of
        // voiding — voiding would wrongly restore/increase the balance.
        await supabase.from("customer_payment_allocations").delete().eq("customer_payment_id", paymentId).eq("organization_id", actor.organizationId);
        await supabase.from("customer_payments").delete().eq("id", paymentId).eq("organization_id", actor.organizationId);
      }
      await supabase.from("sales_items").delete().eq("sales_transaction_id", invoice.id).eq("organization_id", actor.organizationId);
      await supabase.from("sales_transactions").delete().eq("id", invoice.id).eq("organization_id", actor.organizationId);
      await restorePending();
      return { ok: false, error: `Failed to finalize draft: ${updateDraftError.message}` };
    }

    // Notify the salesman who created the draft
    await this.notifySalesmanOfApproval(
      actor,
      draft.created_by_profile_id,
      draft.so_number,
      invoiceNumber,
      totalAmount
    );

    await logAuditEvent({
      organizationId: actor.organizationId,
      actorProfileId: actor.profileId,
      actorEmail: actor.email,
      action: "draft_sale_approved",
      entityType: "sales_order",
      entityId: draftId,
      description: `Draft ${draft.so_number} approved → invoice ${invoiceNumber} (${totalAmount})`,
      success: true,
    });

    return { ok: true, invoice, invoiceNumber };
  }

  /**
   * Owner rejects a draft → returns to salesman with reason
   */
  async rejectDraft(actor: ActorContext, draftId: string, reason: string): Promise<DraftSaleResult> {
    if (!actor.organizationId) {
      return { ok: false, error: "Organization context required" };
    }
    if (!actor.isOwner && (!employeeActionCutoverEnabled() || !(await can(actor, "approvals.sales_review")).allowed)) {
      return { ok: false, error: "Only the owner can reject drafts" };
    }

    if (!reason || !reason.trim()) {
      return { ok: false, error: "Rejection reason is required" };
    }

    const supabase = createSupabaseService();

    const { data: draft } = await supabase
      .from("sales_orders")
      .select("id, so_number, status, created_by_profile_id, notes")
      .eq("id", draftId)
      .eq("organization_id", actor.organizationId)
      .maybeSingle();

    if (!draft) {
      return { ok: false, error: "Draft not found" };
    }
    if (!actor.isOwner && draft.created_by_profile_id === actor.profileId) {
      return { ok: false, error: "You cannot review your own draft." };
    }

    if (draft.status !== "pending_approval") {
      return { ok: false, error: `Draft is not pending approval (current: ${draft.status})` };
    }

    const now = new Date().toISOString();
    const { data: updated, error } = await supabase
      .from("sales_orders")
      .update({
        status: "rejected",
        notes: `${draft.notes ?? ""} [Rejected: ${reason}]`.trim(),
        updated_at: now,
      })
      .eq("id", draftId)
      .eq("organization_id", actor.organizationId)
      .eq("status", "pending_approval")
      .select()
      .maybeSingle();

    if (error || !updated) {
      return { ok: false, error: error ? `Failed to reject draft: ${error.message}` : "Draft was already processed by another approver" };
    }

    // Notify salesman
    await this.notifySalesmanOfRejection(actor, draft.created_by_profile_id, draft.so_number, reason);

    await logAuditEvent({
      organizationId: actor.organizationId,
      actorProfileId: actor.profileId,
      actorEmail: actor.email,
      action: "draft_sale_rejected",
      entityType: "sales_order",
      entityId: draftId,
      description: `Draft ${draft.so_number} rejected: ${reason}`,
      success: true,
    });

    return { ok: true, draft: updated };
  }

  /**
   * Get drafts created by the current salesman
   */
  async getMyDrafts(actor: ActorContext, supabase = createSupabaseService(), allowMissingCustomer = false): Promise<DraftListResult> {
    if (!actor.organizationId || !actor.profileId) {
      return { ok: false, error: "Organization context required" };
    }

    const { data, error } = await supabase
      .from("sales_orders")
      .select(`
        id, so_number, customer_id, order_date, expected_date, notes, status,
        created_by_profile_id, created_at, updated_at, invoice_discount,
        invoice_discount_type, tax_rate, cash_received, payment_type,
        ${allowMissingCustomer ? "customers" : "customers!inner"}(customer_name, shop_name),
        sales_order_items(product_id, quantity_ordered, unit_price, discount)
      `)
      .eq("organization_id", actor.organizationId)
      .eq("created_by_profile_id", actor.profileId)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      return { ok: false, error: `Failed to load drafts: ${error.message}` };
    }

    const drafts = (data ?? []).map((draft: any) => {
      const items = draft.sales_order_items ?? [];
      const amounts = buildApprovalSaleAmounts(draft, items);
      return { ...draft, total_amount: amounts.total };
    });

    return { ok: true, drafts, total: drafts.length };
  }

  private async notifyOwnerOfDraft(actor: ActorContext, draftId: string, customerName: string, totalAmount: number) {
    const supabase = this.draftDependencies.createSupabaseService();

    // Find owner profile
    const { data: owner } = await supabase
      .from("profiles")
      .select("id")
      .eq("organization_id", actor.organizationId)
      .eq("role", "owner")
      .maybeSingle();

    if (!owner) return;

    const { error } = await supabase.from("notifications").insert({
      organization_id: actor.organizationId,
      recipient_profile_id: owner.id,
      category: "draft_sale",
      title: "New draft sale pending approval",
      body: `${customerName}: ${totalAmount} awaits your approval.`,
      entity_type: "sales_order",
      entity_id: draftId,
      channel: "in_app",
      is_read: false,
    });

    if (error) {
      console.error("Owner draft-sale notification failed:", error.message);
    }
  }

  private async notifySalesmanOfApproval(actor: ActorContext, salesmanProfileId: string | null, soNumber: string, invoiceNumber: string, totalAmount: number) {
    if (!salesmanProfileId) return;
    const supabase = createSupabaseService();

    await supabase.from("notifications").insert({
      organization_id: actor.organizationId,
      recipient_profile_id: salesmanProfileId,
      category: "approval",
      title: "Draft sale approved",
      body: `${soNumber} approved → invoice ${invoiceNumber} (${totalAmount}).`,
      entity_type: "sales_order",
      entity_id: invoiceNumber,
      channel: "in_app",
      is_read: false,
    });
  }

  private async notifySalesmanOfRejection(actor: ActorContext, salesmanProfileId: string | null, soNumber: string, reason: string) {
    if (!salesmanProfileId) return;
    const supabase = createSupabaseService();

    await supabase.from("notifications").insert({
      organization_id: actor.organizationId,
      recipient_profile_id: salesmanProfileId,
      category: "approval",
      title: "Draft sale rejected",
      body: `${soNumber} was rejected: ${reason}`,
      entity_type: "sales_order",
      entity_id: soNumber,
      channel: "in_app",
      is_read: false,
    });
  }
}

export function getDraftSaleService(): DraftSaleService {
  return new DraftSaleService();
}
