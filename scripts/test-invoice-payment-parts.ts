import assert from "node:assert/strict";
import { LocalStorageSaleQueueBackend } from "../src/lib/offline/local-store";
import { LocalStorageLocalPurchasesBackend, newLocalPurchaseRow } from "../src/lib/offline/local-purchases";
import { pendingSaleToTransaction } from "../src/lib/sales/pending-history";
import { pendingPurchaseToTransaction } from "../src/lib/purchases/pending-purchase-history";
import { invoicePaymentText, type InvoicePaymentPart } from "../src/lib/payments/invoice-payment-parts";
import type { AtomicSaleInput } from "../src/lib/sales/atomic-sale-client";

async function main() {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  } } });
  const parts: InvoicePaymentPart[] = [
    { amount: "60", label: "Cash", method: "cash", payment_account_id: null,
      account_currency: null, account_amount: null, exchange_rate: null },
    { amount: "40", label: "Shop JazzCash", method: "jazzcash", payment_account_id: crypto.randomUUID(),
      account_currency: "PKR", account_amount: "40", exchange_rate: "1" },
  ];
  const scope = "organization:cashier";
  const requestId = crypto.randomUUID();
  const sale: AtomicSaleInput = {
    customer_id: "buyer", sale_date: "2026-12-25", payment_type: "cash", cash_received: 100,
    invoice_discount: 0, invoice_discount_type: "flat", tax_rate: 0, credit_override_confirmed: false,
    payment_parts: parts, request_split_review: true,
    lines: [{ product_id: "item", quantity: 1, selling_price: 100, discount: 0, bonus: 0, unit_mode: "main" }],
  };
  await new LocalStorageSaleQueueBackend().replace(scope, [{ requestId, input: sale }]);
  const [reopenedSale] = await new LocalStorageSaleQueueBackend().list(scope);
  assert.equal(reopenedSale.requestId, requestId);
  assert.deepEqual(reopenedSale.input, sale);
  assert.equal(invoicePaymentText(pendingSaleToTransaction(reopenedSale)?.split_tender), "Cash 60 · Shop JazzCash 40");
  await new LocalStorageLocalPurchasesBackend().upsert(scope, newLocalPurchaseRow({
    supplier_id: "supplier", purchase_date: sale.sale_date, payment_type: "cash", payment_parts: parts,
    lines: [{ product_id: "item", quantity: 1, purchase_price: 100 }],
  }, requestId));
  const [reopenedPurchase] = await new LocalStorageLocalPurchasesBackend().list(scope);
  assert.equal(reopenedPurchase.id, requestId);
  assert.deepEqual(reopenedPurchase.input.payment_parts, parts);
  assert.equal(invoicePaymentText(pendingPurchaseToTransaction(reopenedPurchase)?.split_tender), "Cash 60 · Shop JazzCash 40");
  assert.deepEqual(await new LocalStorageSaleQueueBackend().list("organization:other"), []);
  assert.deepEqual(await new LocalStorageLocalPurchasesBackend().list("organization:other"), []);
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: () => null,
    setItem: () => { throw new Error("Storage full"); },
  } } });
  await assert.rejects(new LocalStorageSaleQueueBackend().replace(scope, [{ requestId, input: sale }]), /Storage full/);
  await assert.rejects(new LocalStorageLocalPurchasesBackend().upsert(scope, reopenedPurchase), /Storage full/);
  console.log("Invoice split offline payload, reload, identity scope, history and failed-storage checks passed.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
