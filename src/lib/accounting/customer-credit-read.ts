import type { SupabaseClient } from "@supabase/supabase-js";
import { deriveCustomerOutstanding } from "./customer-balance";
import { calendarDayOfRecord } from "@/lib/regional/dates";
import { readCustomerBatches } from "@/lib/sales/customer-read-scope";

export type CustomerCreditRow = {
  customerId: string;
  customerName: string;
  shopName: string | null;
  totalSales: number;
  paymentsReceived: number;
  returnsCredited: number;
  outstanding: number;
};

export async function readCustomerCredit(db: SupabaseClient, organizationId: string, ids: string[]): Promise<CustomerCreditRow[]> {
  const [customers, sales, payments, returns] = await Promise.all([
    readCustomerBatches(ids, (batch, from, to) => db.from("customers").select("id,customer_name,shop_name,is_active").eq("organization_id", organizationId).in("id", batch!).order("id").range(from, to)),
    readCustomerBatches(ids, (batch, from, to) => db.from("sales_transactions").select("id,customer_id,total_amount,payment_type,status,sale_date,created_at").eq("organization_id", organizationId).in("customer_id", batch!).order("id").range(from, to)),
    readCustomerBatches(ids, (batch, from, to) => db.from("customer_payments").select("id,customer_id,amount,voided_at").eq("organization_id", organizationId).in("customer_id", batch!).order("id").range(from, to)),
    readCustomerBatches(ids, (batch, from, to) => db.from("sales_returns").select("id,customer_id,sales_transaction_id,status,refund_method,refund_amount,refund_status").eq("organization_id", organizationId).in("customer_id", batch!).order("id").range(from, to)),
  ]);
  if (customers.error || sales.error || payments.error || returns.error) throw new Error("Could not load customer credit.");
  const [allocations, returnItems] = await Promise.all([
    readCustomerBatches(sales.data!.map(row => row.id), (batch, from, to) => db.from("customer_payment_allocations").select("sales_transaction_id,customer_payment_id,amount").eq("organization_id", organizationId).in("sales_transaction_id", batch!).order("id").range(from, to)),
    readCustomerBatches(returns.data!.map(row => row.id), (batch, from, to) => db.from("sales_return_items").select("sales_return_id,quantity,unit_price,discount").eq("organization_id", organizationId).in("sales_return_id", batch!).order("id").range(from, to)),
  ]);
  if (allocations.error || returnItems.error) throw new Error("Could not reconcile customer credit.");
  return customers.data!.filter(customer => customer.is_active !== false).map(customer => {
    const customerSales = sales.data!.filter(row => row.customer_id === customer.id);
    const saleIds = new Set(customerSales.map(row => row.id));
    const customerReturns = returns.data!.filter(row => saleIds.has(row.sales_transaction_id));
    const returnIds = new Set(customerReturns.map(row => row.id));
    const balance = deriveCustomerOutstanding({
      transactions: customerSales.map(row => ({ id: row.id, customerId: customer.id, invoiceTotal: Number(row.total_amount ?? 0), paymentType: row.payment_type, status: row.status, sortDate: calendarDayOfRecord([row.sale_date, row.created_at]) ?? "", createdAt: row.created_at })),
      payments: payments.data!.filter(row => row.customer_id === customer.id).map(row => ({ id: row.id, customerId: row.customer_id, amount: Number(row.amount), voidedAt: row.voided_at })),
      allocations: allocations.data!.filter(row => saleIds.has(row.sales_transaction_id)).map(row => ({ salesTransactionId: row.sales_transaction_id, customerPaymentId: row.customer_payment_id, amount: Number(row.amount) })),
      returns: customerReturns,
      returnItems: returnItems.data!.filter(row => returnIds.has(row.sales_return_id)),
    });
    return { customerId: customer.id, customerName: customer.customer_name, shopName: customer.shop_name, totalSales: balance.creditSales, paymentsReceived: balance.paymentsApplied, returnsCredited: balance.returnsCredited, outstanding: balance.outstanding };
  }).sort((left, right) => left.customerName.localeCompare(right.customerName) || left.customerId.localeCompare(right.customerId));
}
