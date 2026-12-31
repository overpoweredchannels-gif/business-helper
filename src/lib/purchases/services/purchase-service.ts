import { PurchaseRepository } from "../repositories/purchase-repository";
import { AuditRepository } from "@/lib/audit/audit-repository";
import { InvoiceNumberService } from "@/lib/invoices/invoice-number-service";
import {
  validatePurchaseTransactionInput,
  normalizeOptionalText,
  normalizeOptionalNumber,
  normalizeOptionalDate,
} from "../validation";
import type { ActorContext } from "../../identity/types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { extractPostingSelection, postingColumns, resolvePostingSelection } from "@/features/business-settings/posting-server";
import { employeePostingInput } from "@/lib/identity/employee-posting-input";
import { allocateLandedCost, resolveLandedPayee } from "../landed-cost";

export class PurchaseService {
  constructor(private readonly repository = new PurchaseRepository()) {}

  static withSupabase(supabase: SupabaseClient): PurchaseService {
    return new PurchaseService(new PurchaseRepository(supabase));
  }

  async listPurchases(actor: ActorContext) {
    if (!actor.organizationId) {
      throw new Error("Organization context required");
    }
    return this.repository.listTransactions(actor.organizationId);
  }

  async getPurchase(actor: ActorContext, purchaseId: string) {
    if (!actor.organizationId) {
      throw new Error("Organization context required");
    }

    const transaction = await this.repository.findTransactionById(actor.organizationId, purchaseId);
    if (!transaction) {
      throw new Error("Purchase not found");
    }

    const items = await this.repository.listItemsForTransaction(purchaseId);
    return { transaction, items };
  }

  async createPurchase(actor: ActorContext, input: Record<string, unknown>) {
    const prepared = await this.preparePurchase(actor, input);
    if (Object.hasOwn(input, "payment_parts")) {
      const posting = employeePostingInput(input, true);
      const result = await this.repository.createAtomic(actor.organizationId, actor.profileId, { ...prepared, ...posting });
      return this.applyPurchaseExpenses(actor, prepared, prepared, result);
    }
    const rawSelection = extractPostingSelection(input);
    if (rawSelection && prepared.payment_type === "credit") {
      throw new Error("Credit purchases have no payment account until payment is made.");
    }
    const resolvedSelection = await resolvePostingSelection(this.repository.supabaseClient, actor.organizationId, rawSelection);
    if ("error" in resolvedSelection) throw new Error(resolvedSelection.error);
    const selection = resolvedSelection.selection;
    const result = await this.repository.createAtomic(actor.organizationId, actor.profileId, prepared);
    const landed = await this.applyPurchaseExpenses(actor, input, prepared, result);
    if (!selection) return landed;
    // The purchase is committed. An attachment failure is a warning to avoid duplicate posting.
    const { error: attachError } = await this.repository.supabaseClient.from("purchase_transactions")
      .update(postingColumns(selection)).eq("id", result.transaction.id).eq("organization_id", actor.organizationId);
    return attachError
      ? { ...landed, accountWarning: "Purchase saved, but the payment account could not be attached to it." }
      : landed;
  }

  // Purchase-invoice expenses (transport/fuel/loading): recorded as
  // expenses linked to the purchase, allocated by line value into each
  // item's landed unit cost. Supplier total/payable is untouched.
  // Best-effort after commit: failure returns a warning, never a
  // duplicate purchase.
  async applyPurchaseExpenses(actor: ActorContext, input: Record<string, unknown>,
    prepared: { supplier_id: string; purchase_date: string },
    result: { transaction: { id: string }; items: Array<{ id: string; quantity: number; purchase_price: number }> }) {
    const raw = Array.isArray(input.expense_lines) ? input.expense_lines : [];
    const expenseLines = raw.filter((e): e is Record<string, unknown> =>
      !!e && typeof e === "object" && Number((e as Record<string, unknown>).amount) > 0);
    if (!expenseLines.length || !result.items?.length) return result;
    try {
      const supabase = this.repository.supabaseClient;
      // Idempotent retry: expenses already linked to this purchase with
      // allocations are not recreated; a retry after a partial failure
      // only adds the missing expense lines (matched by type+amount).
      let { data: existingExpenses, error: existingError }: { data: Array<Record<string, unknown>> | null; error: { code?: string } | null } = await supabase.from("expenses")
        .select("id, expense_type, amount, payee_type").eq("organization_id", actor.organizationId)
        .eq("purchase_transaction_id", result.transaction.id);
      if (existingError && (existingError as { code?: string }).code === "42703") {
        ({ data: existingExpenses } = await supabase.from("expenses")
          .select("id, expense_type, amount").eq("organization_id", actor.organizationId)
          .eq("purchase_transaction_id", result.transaction.id));
      }
      const existingKeys = new Set((existingExpenses ?? []).map((e) =>
        `${String(e.expense_type ?? "").toLowerCase()}|${Number(e.amount).toFixed(3)}|${String((e as {payee_type?:string}).payee_type ?? "transporter_paid")}`));
      const pendingLines = expenseLines.filter((line) =>
        !existingKeys.has(`${(normalizeOptionalText(line.expense_type) ?? "Purchase Transport").toLowerCase()}|${Number(line.amount).toFixed(3)}|${normalizeOptionalText(line.payee_type) ?? "transporter_paid"}`));
      const allocations = allocateLandedCost(result.items,
        expenseLines.reduce((sum, e) => sum + Number(e.amount), 0));
      for (const line of pendingLines) {
        const payee = resolveLandedPayee({
          payeeType: normalizeOptionalText(line.payee_type),
          supplierId: prepared.supplier_id,
          paymentAccountId: normalizeOptionalText(line.payment_account_id),
          actorProfileId: actor.profileId,
        });
        let accountCurrency: string | null = null;
        if (payee.paymentAccountId) {
          const { data: account } = await supabase.from("payment_accounts")
            .select("currency").eq("id", payee.paymentAccountId)
            .eq("organization_id", actor.organizationId).maybeSingle();
          accountCurrency = (account as { currency?: string } | null)?.currency ?? null;
        }
        const expenseRow = {
          organization_id: actor.organizationId,
          expense_type: normalizeOptionalText(line.expense_type) ?? "Purchase Transport",
          amount: Number(line.amount),
          notes: normalizeOptionalText(line.notes),
          expense_date: prepared.purchase_date,
          supplier_id: payee.supplierId,
          purchase_transaction_id: result.transaction.id,
          created_by_profile_id: actor.profileId,
          payee_type: payee.payeeType,
          payee_profile_id: payee.payeeProfileId,
          payee_name: normalizeOptionalText(line.payee_name),
          reimbursement_status: payee.reimbursementStatus,
          capitalised: true,
          payment_account_id: accountCurrency ? payee.paymentAccountId : null,
          account_currency: accountCurrency,
          account_amount: accountCurrency ? Number(line.amount) : null,
          exchange_rate: accountCurrency ? 1 : null,
        };
        let { data: expense, error } = await supabase.from("expenses")
          .insert(expenseRow).select("id").single();
        if (error && (error as { code?: string }).code === "42703") {
          // Payee columns migration pending: keep legacy shape.
          const { payee_type: _pt, payee_profile_id: _pp, payee_name: _pn,
            reimbursement_status: _rs, capitalised: _cap, ...legacyRow } = expenseRow;
          void _pt; void _pp; void _pn; void _rs; void _cap;
          ({ data: expense, error } = await supabase.from("expenses")
            .insert({ ...legacyRow, supplier_id: prepared.supplier_id }).select("id").single());
        }
        if (error || !expense) throw error ?? new Error("Expense insert failed");
        const perExpense = allocateLandedCost(result.items, Number(line.amount));
        const { error: allocError } = await supabase.from("purchase_expense_allocations").upsert(
          result.items.map((item, i) => ({
            organization_id: actor.organizationId, expense_id: expense.id,
            purchase_item_id: item.id, allocated_amount: perExpense[i].allocatedExpense,
            allocation_basis: perExpense[i].basis,
          })), { onConflict: "expense_id,purchase_item_id", ignoreDuplicates: true });
        if (allocError) throw allocError;
      }
      for (let i = 0; i < result.items.length; i++) {
        const { error } = await supabase.from("purchase_items").update({
          allocated_expense_amount: allocations[i].allocatedExpense,
          landed_unit_cost: allocations[i].landedUnitCost,
        }).eq("id", result.items[i].id);
        if (error) throw error;
      }
      return { ...result, landedCost: allocations };
    } catch {
      return { ...result, accountWarning: "Purchase saved, but purchase expenses/landed cost could not be recorded. Add them from Expenses linked to this purchase." };
    }
  }

  async preparePurchase(actor: ActorContext, input: Record<string, unknown>) {
    if (!actor.organizationId) {
      throw new Error("Organization context required");
    }

    const lines: Array<{
      product_id: string | number | null;
      quantity: string | number | null;
      purchase_price: string | number | null;
      selling_price?: string | number | null;
      batch_number?: string | null;
      expiry_date?: string | null;
      unit_mode?: "main" | "subunit";
      order_item_id?: string;
    }> = (Array.isArray(input.lines) ? input.lines : []).map((line) => {
      if (!line || typeof line !== "object" || Array.isArray(line)) {
        throw new Error("Each purchase line must be an object.");
      }
      const record = line as Record<string, unknown>;
      if (record.unit_mode != null && !["main", "subunit"].includes(String(record.unit_mode))) {
        throw new Error("Unit mode must be main or subunit.");
      }
      return {
        order_item_id: typeof record.order_item_id === "string" ? record.order_item_id : undefined,
        product_id: record.product_id as string | number | null,
        quantity: record.quantity as string | number | null,
        purchase_price: record.purchase_price as string | number | null,
        selling_price: record.selling_price as string | number | null | undefined,
        batch_number: record.batch_number as string | null | undefined,
        expiry_date: record.expiry_date as string | null | undefined,
        unit_mode: record.unit_mode === "subunit" ? "subunit" : "main",
      };
    });

    const validation = validatePurchaseTransactionInput({
      supplier_id: input.supplier_id as string | null,
      purchase_date: input.purchase_date as string | null,
      payment_type: input.payment_type as string | null,
      notes: input.notes as string | null,
      lines,
    });
    if (!validation.ok) {
      throw new Error(validation.errors.join("; "));
    }

    const creditDays = normalizeOptionalNumber(input.credit_days);
    if (input.credit_days !== undefined && input.credit_days !== null && input.credit_days !== "" &&
        (creditDays === null || !Number.isInteger(creditDays) || creditDays < 0 || creditDays > 36500)) {
      throw new Error("Credit days must be a whole number between 0 and 36500.");
    }

    const supplierId = String(input.supplier_id);
    const supplier = await this.repository.findSupplierById(actor.organizationId, supplierId);
    if (!supplier) {
      throw new Error("Supplier not found");
    }

    const productIds = lines.map((line) => line.product_id as string);
    for (const productId of productIds) {
      const product = await this.repository.findProductById(actor.organizationId, productId);
      if (!product) {
        throw new Error(`Product not found: ${productId}`);
      }
    }

    const paymentType = normalizeOptionalText(input.payment_type)?.toLowerCase() ?? "cash";
    const purchaseDate = normalizeOptionalDate(input.purchase_date) ?? new Date().toISOString().slice(0, 10);

    const totalAmount = lines.reduce(
      (sum, line) => sum + Number(line.quantity) * Number(line.purchase_price),
      0,
    );

    if (!Number.isFinite(totalAmount)) {
      throw new Error("Purchase total exceeds the supported numeric range.");
    }

    return {
      supplier_id: supplierId,
      purchase_date: purchaseDate,
      payment_type: paymentType,
      credit_days: creditDays,
      notes: normalizeOptionalText(input.notes),
      supplier_invoice_number: normalizeOptionalText(input.supplier_invoice_number),
      request_key: normalizeOptionalText(input.request_key),
      purchase_order_id: normalizeOptionalText(input.purchase_order_id),
      lines: lines.map((line, index) => ({ ...line,
        quantity: Number(line.quantity), purchase_price: Number(line.purchase_price),
        selling_price: normalizeOptionalNumber(line.selling_price),
        // Auto batch number when none entered, so every purchase line is
        // traceable in inventory (Umair, 31 Dec 2026).
        batch_number: normalizeOptionalText(line.batch_number)
          ?? `B-${purchaseDate.replace(/-/g, "")}-${index + 1}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        expiry_date: normalizeOptionalDate(line.expiry_date),
      })),
      // Landed-cost expense lines travel with the prepared purchase so
      // the employee-approval path cannot drop them.
      expense_lines: (Array.isArray(input.expense_lines) ? input.expense_lines : [])
        .filter((e): e is Record<string, unknown> =>
          !!e && typeof e === "object" && Number((e as Record<string, unknown>).amount) > 0)
        .map((e) => ({
          expense_type: normalizeOptionalText(e.expense_type) ?? "Purchase Transport",
          amount: Number(e.amount),
          notes: normalizeOptionalText(e.notes),
          payee_type: normalizeOptionalText(e.payee_type),
          payment_account_id: normalizeOptionalText(e.payment_account_id),
          payee_name: normalizeOptionalText(e.payee_name),
        })),
    };
  }

  async deletePurchase(actor: ActorContext, purchaseId: string) {
    if (!actor.organizationId) {
      throw new Error("Organization context required");
    }

    await this.repository.deleteAtomic(actor.organizationId, actor.profileId, purchaseId);
  }
}
