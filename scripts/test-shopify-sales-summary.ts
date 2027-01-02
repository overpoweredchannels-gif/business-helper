import assert from "node:assert";
import { matchesPaymentMethod, paymentMethodOptions, shopifySalesSummary } from "../src/lib/sales/shopify-sales-summary";
const names = { "acc-1": "Meezan Bank", "acc-2": "HBL" };
const options = paymentMethodOptions([
  { payment_method: "bank_transfer", payment_account_id: "acc-2" },
  { payment_method: "cash" },
  { payment_method: "bank_transfer", payment_account_id: "acc-1" },
], names);
assert.deepEqual(options.map((o) => o.label), ["Cash", "HBL", "Meezan Bank"]);
const split = [{ payment_method: "cash" }, { payment_method: "bank_transfer", payment_account_id: "acc-1" }];
assert.equal(matchesPaymentMethod(split, "method:cash"), true);
assert.equal(matchesPaymentMethod(split, "account:acc-1"), true);
assert.equal(matchesPaymentMethod(split, "account:acc-2"), false);
assert.equal(matchesPaymentMethod([], "none"), true);
const s = shopifySalesSummary([
  { subtotal: 1000, discount_amount: 100, tax_amount: 50, total_amount: 950, status: "confirmed" },
  { subtotal: 500, total_amount: 500, status: "confirmed" },
  { subtotal: 999, total_amount: 999, status: "cancelled" },
], [{ total_amount: 200, status: "confirmed" }, { total_amount: 300, status: "cancelled" }]);
assert.deepEqual(s, { grossSales: 1500, discounts: 100, returns: 200, netSales: 1200, taxes: 50, totalSales: 1250, orders: 2, averageOrderValue: 625 });
console.log("shopify-sales-summary ok");
