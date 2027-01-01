import assert from "node:assert";
import { readFileSync } from "node:fs";
const page = readFileSync("src/app/page.tsx", "utf8");
const sidebar = readFileSync("src/components/dashboard/Sidebar.tsx", "utf8");
const dash = readFileSync("src/components/dashboard/DashboardView.tsx", "utf8");
const mig = readFileSync("src/lib/migrations/20270101_sales_return_cancel_fifo.sql", "utf8");
for (const needle of ["Return value", "Applied to invoice balance", "srHistorySearch", "srHistoryStatus", "srHistoryMethod", "srHistoryFrom", "fetchCustomers(), fetchCustomerPayments(), fetchSalesTransactions()", "fifoLineCogs", "todayReturnProfit", "Cancelled return:", "your return has been recorded", 'setSalesTab("returns")'])
  assert.ok(page.includes(needle), needle);
assert.ok(sidebar.includes('"sales returns"'));
assert.ok(dash.includes('period: "today"'));
assert.ok(mig.includes("unrestore_sale_batch_on_return_cancel"));
console.log("sales-returns-daily PASS");
