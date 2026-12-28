import { createSupabaseUserClient } from "@/lib/supabase/server";
import type { CreateDraftSaleInput } from "./services/draft-sale-service";
import type { AtomicSaleResult } from "./atomic-sale-client";
import { employeePostingInput } from "@/lib/identity/employee-posting-input";

export async function submitEmployeeSale(request: Request, requestId: string, input: CreateDraftSaleInput) {
  let posting;
  try {
    posting = employeePostingInput(input, true);
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "Invalid payment.", status: 400 };
  }
  const token = (request.headers.get("authorization") ?? "").slice(7).trim();
  const { data, error } = await createSupabaseUserClient(token).rpc(posting.payment_parts
    ? "create_sales_invoice_with_parts" : "create_sales_invoice_atomic", {
    p_request_id: requestId,
    p_input: {
      customer_id: input.customerId, sale_date: input.saleDate ?? new Date().toISOString().slice(0, 10),
      payment_type: input.paymentType ?? "credit", notes: input.notes ?? null,
      expected_date: input.expectedDate ?? null,
      invoice_discount: input.invoiceDiscount ?? 0, invoice_discount_type: input.invoiceDiscountType ?? "flat",
      tax_rate: input.taxRate ?? 0, cash_received: input.cashReceived ?? null, credit_override_confirmed: false,
      ...posting,
      lines: input.items.map(item => ({
        product_id: item.productId, quantity: item.quantity, selling_price: item.unitPrice,
        discount: item.discount ?? 0, bonus: item.bonus ?? 0, unit_mode: item.unitMode ?? "main",
      })),
    },
  });
  if (error) return { ok: false as const, error: error.code === "42501" ? "Sales access required for this customer."
    : error.code === "22023" ? error.message : "Could not save the sale.", status: error.code === "42501" ? 403 : error.code?.startsWith("22") ? 400 : 503 };
  if (data?.status === "submitted_for_approval" && typeof data.orderId === "string" && typeof data.orderNumber === "string") {
    return { ok: true as const, draft: { id: data.orderId, so_number: data.orderNumber, status: "pending_approval" } };
  }
  if (data?.transaction) return { ok: true as const, invoice: (data as AtomicSaleResult).transaction };
  return { ok: false as const, error: "Could not confirm the sale.", status: 503 };
}
