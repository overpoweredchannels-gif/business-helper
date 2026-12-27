import assert from "node:assert";
import { readFileSync } from "node:fs";
import {
  parsePostingSelection,
  parseTransferInput,
  validateSplitLines,
  toMinorUnits,
  fromMinorUnits,
  PAYMENT_POSTING_MONETARY_CLASSIFICATION,
  distributeSplitAllocations,
} from "../src/features/business-settings/payment-posting";
import { extractPostingSelection, postingColumns } from "../src/features/business-settings/posting-server";
import { buildPaymentCardText, preTickedAccountIds, type PaymentCardAccount } from "../src/features/business-settings/payment-card";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkPendingSplitBeforeSinglePayment, prepareSplitPayment, savedPaymentSelection, submitSplitPayment } from "../src/lib/payments/submit-split-payment";

const ID = "123e4567-e89b-12d3-a456-426614174000";
const ID2 = "123e4567-e89b-12d3-a456-426614174001";

async function checkSplitSubmission() {
  const rows = [
    { amount: "0.10", accountId: ID, error: null, selection: {
      paymentAccountId: ID, accountCurrency: "PKR", accountAmount: "0.10", exchangeRate: "1",
    } },
    { amount: "0.20", accountId: ID2, error: null, selection: {
      paymentAccountId: ID2, accountCurrency: "EUR", accountAmount: "0.10", exchangeRate: "2",
    } },
  ] satisfies Parameters<typeof prepareSplitPayment>[1];
  const parts = prepareSplitPayment("0.30", rows, [{ invoice_id: ID, amount: 0.30 }], "PKR");
  const legacy = rows.map(({ amount, selection, error }) => ({ amount, selection, error }));
  assert.equal(prepareSplitPayment("0.30", legacy, [], "PKR")[0].payment_account_id, ID);
  assert.throws(() => prepareSplitPayment("0.30", [{ ...legacy[0], accountId: "" }, legacy[1]], [], "PKR"), /not been validated/);
  assert.deepStrictEqual(parts.map(part => part.payment_account_id), [ID, ID2]);
  assert.deepStrictEqual(parts.map(part => part.allocations[0].amount), [0.1, 0.2]);
  assert.deepStrictEqual(savedPaymentSelection(parts[1]), { id: ID2, currency: "EUR", nativeAmount: "0.10", rate: "2" });
  assert.throws(() => prepareSplitPayment("0.30", [rows[0], { ...rows[1], selection: null }], [], "PKR"), /line 2.*not been validated/);
  assert.throws(() => prepareSplitPayment("0.30", [rows[0], { ...rows[1], amount: "0.205" }], [], "PKR"), /positive exact amount/);
  assert.throws(() => prepareSplitPayment("0.30", rows, [{ invoice_id: ID, amount: 0.31 }], "PKR"), /exceed/);

  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } });
  const calls: Array<{ rpc: string; args: Record<string, unknown> }> = [];
  let response: { data: unknown; error: { code: string; message: string } | null } = { data: null, error: { code: "", message: "network error" } };
  const client = { rpc: (rpc: string, args: Record<string, unknown>) => {
    calls.push({ rpc, args });
    return Promise.resolve(response);
  } } as unknown as SupabaseClient;
  const payment = { kind: "customer" as const, partyId: ID, amount: 0.3, paymentDate: "2026-12-25",
    paymentMethod: "bank", notes: null, reference: null, allocations: [] };
  await assert.rejects(submitSplitPayment(client, "org:actor", payment, parts), /unconfirmed/);
  response = { data: false, error: null };
  await assert.rejects(submitSplitPayment(client, "org:actor", { ...payment, notes: "different" }, parts), /original lines/);
  assert.equal(calls[1].rpc, "get_payment_split_status");
  await assert.rejects(checkPendingSplitBeforeSinglePayment(client, "org:actor", "customer"), /original lines/);
  assert.equal(calls[2].rpc, "get_payment_split_status");
  response = { data: { parts: [{ payment_id: ID }, { payment_id: ID2 }] }, error: null };
  await submitSplitPayment(client, "org:actor", payment, parts);
  assert.deepStrictEqual(calls[3], calls[0], "A retry sends the same key and every original part");
  assert.equal(storage.size, 0);
  response = { data: null, error: { code: "22023", message: "Account unavailable on line 2" } };
  await assert.rejects(submitSplitPayment(client, "org:actor", payment, parts), /Account unavailable on line 2/);
  assert.equal(storage.size, 0, "A definitive rollback permits a corrected new attempt");
  console.log("Split payment transport passed: exact ordered parts, saved edit selection, and lost-response replay.");
}

void checkSplitSubmission().catch(error => { console.error(error); process.exitCode = 1; });

// Cash = controlled NULL, no native fields allowed
let r = parsePostingSelection({}, "PKR", "EUR");
assert.ok("value" in r && r.value.paymentAccountId === null && r.value.accountAmount === null);
assert.ok("error" in parsePostingSelection({ accountAmount: "10" }, null, "EUR"));
// Browser-supplied org/role rejected
assert.ok("error" in parsePostingSelection({ paymentAccountId: ID, organization_id: ID2 }, "PKR", "EUR"));

// Same-currency account: rate forced 1, exact decimal kept
r = parsePostingSelection({ paymentAccountId: ID, accountCurrency: "EUR", accountAmount: "1500.5" }, "EUR", "EUR");
assert.ok("value" in r && r.value.accountAmount === "1500.50" && r.value.exchangeRate === "1");
assert.ok("error" in parsePostingSelection(
  { paymentAccountId: ID, accountCurrency: "EUR", accountAmount: "10", exchangeRate: "2" }, "EUR", "EUR"));

// Foreign currency: actual amount + that day's rate required, never silent
assert.ok("error" in parsePostingSelection(
  { paymentAccountId: ID, accountCurrency: "PKR", accountAmount: "50000" }, "PKR", "EUR"));
r = parsePostingSelection(
  { paymentAccountId: ID, accountCurrency: "PKR", accountAmount: "50000", exchangeRate: "0.0033" }, "PKR", "EUR");
assert.ok("value" in r && r.value.accountAmount === "50000.00" && r.value.exchangeRate === "0.0033");
// Currency must match the account's denomination
assert.ok("error" in parsePostingSelection(
  { paymentAccountId: ID, accountCurrency: "USD", accountAmount: "10", exchangeRate: "0.9" }, "PKR", "EUR"));
// Excess precision / zero rejected (JPY 0dp)
assert.ok("error" in parsePostingSelection(
  { paymentAccountId: ID, accountCurrency: "JPY", accountAmount: "100.5", exchangeRate: "0.006" }, "JPY", "EUR"));
assert.ok("error" in parsePostingSelection(
  { paymentAccountId: ID, accountCurrency: "EUR", accountAmount: "0" }, "EUR", "EUR"));

// Minor-unit exactness (no float drift)
assert.equal(toMinorUnits("0.10", "EUR"), BigInt(10));
assert.equal(fromMinorUnits(BigInt(30), "EUR"), "0.30");
assert.equal(toMinorUnits("1.234", "KWD"), BigInt(1234));
assert.equal(toMinorUnits("1.2345", "KWD"), null);

// Split payments sum exactly or fail with both totals named
assert.ok("ok" in validateSplitLines("100.00", [{ booksAmount: "60" }, { booksAmount: "40" }], "EUR"));
assert.ok("ok" in validateSplitLines("0.30", [{ booksAmount: "0.10" }, { booksAmount: "0.20" }], "EUR"));
const bad = validateSplitLines("100", [{ booksAmount: "60" }, { booksAmount: "30" }], "EUR");
assert.ok("error" in bad && bad.error.includes("90.00") && bad.error.includes("100.00"));
assert.ok("error" in validateSplitLines("100", [], "EUR"));
assert.ok("error" in validateSplitLines("100", [{ booksAmount: "0" }, { booksAmount: "100" }], "EUR"));

// Transfers: Cash side null, both-null and same-account rejected
let t = parseTransferInput({ fromAccountId: null, toAccountId: ID, amount: "5000", currency: "PKR", transferDate: "2026-12-24" });
assert.ok("value" in t && t.value.fromAccountId === null && t.value.amount === "5000.00" && t.value.exchangeRate === "1");
t = parseTransferInput({ fromAccountId: ID, toAccountId: ID2, amount: "10.5", currency: "EUR", transferDate: "2026-12-24", notes: " top up " });
assert.ok("value" in t && t.value.notes === "top up");
assert.ok("error" in parseTransferInput({ amount: "10", currency: "EUR", transferDate: "2026-12-24" }));
assert.ok("error" in parseTransferInput({ fromAccountId: ID, toAccountId: ID, amount: "10", currency: "EUR", transferDate: "2026-12-24" }));
assert.ok("error" in parseTransferInput({ toAccountId: ID, amount: "-5", currency: "EUR", transferDate: "2026-12-24" }));

// Monetary classification: native fields preserve, conversion never touches
for (const v of Object.values(PAYMENT_POSTING_MONETARY_CLASSIFICATION)) assert.equal(v, "preserve-native");

// Migration contract: additive, composite FKs, guards, no backfill
const sql = readFileSync("src/lib/migrations/20261224_payment_posting_foundation.sql", "utf8");
for (const needle of [
  "customer_payments_account_fk", "supplier_payments_account_fk", "expenses_account_fk",
  "validate_payment_account_posting", "payment_account_transfers",
  "revoke all on public.payment_account_transfers from anon, authenticated",
  "add column if not exists payment_account_id",
]) assert.ok(sql.includes(needle), `migration missing ${needle}`);
assert.ok(!/update\s+public\.(customer_payments|supplier_payments|expenses)\s+set/i.test(sql), "no backfill allowed");
assert.ok(!/drop table|delete from/i.test(sql), "additive only");

// Slice 06E split tender: allocations distribute across rows exactly,
// splitting one allocation when a row fills; no row is over-allocated.
let dist = distributeSplitAllocations(["60", "40"], [{ invoice_id: "a", amount: 100 }], "EUR");
assert.deepEqual(dist, [[{ invoice_id: "a", amount: 60 }], [{ invoice_id: "a", amount: 40 }]]);
dist = distributeSplitAllocations(["30", "70"], [
  { invoice_id: "a", amount: 50 }, { invoice_id: "b", amount: 20 },
], "EUR");
assert.deepEqual(dist, [
  [{ invoice_id: "a", amount: 30 }],
  [{ invoice_id: "a", amount: 20 }, { invoice_id: "b", amount: 20 }],
]);
dist = distributeSplitAllocations(["0.10", "0.20"], [{ invoice_id: "a", amount: 0.3 }], "EUR");
assert.deepEqual(dist, [[{ invoice_id: "a", amount: 0.1 }], [{ invoice_id: "a", amount: 0.2 }]]);
assert.deepEqual(distributeSplitAllocations(["10"], [], "EUR"), [[]]);

// Selection extraction: absent = Cash legacy, present fields pass through
assert.equal(extractPostingSelection({ amount: 5 }), null);
assert.equal(extractPostingSelection(null), null);
assert.deepEqual(
  extractPostingSelection({ paymentAccountId: ID, accountCurrency: "EUR", accountAmount: "10", exchangeRate: "1", evil: 1 }),
  { paymentAccountId: ID, accountCurrency: "EUR", accountAmount: "10", exchangeRate: "1" },
);
assert.deepEqual(postingColumns(null), {
  payment_account_id: null, account_currency: null, account_amount: null, exchange_rate: null,
});

// 06E classification: sale/purchase/collection/draft native fields preserve
for (const table of ["sales_transactions", "purchase_transactions", "collections", "sales_orders"]) {
  for (const col of ["account_amount", "account_currency", "exchange_rate"]) {
    assert.equal(
      PAYMENT_POSTING_MONETARY_CLASSIFICATION[`${table}.${col}` as keyof typeof PAYMENT_POSTING_MONETARY_CLASSIFICATION],
      "preserve-native", `${table}.${col} must be preserve-native`);
  }
}

// 06E migration contract: additive, composite FKs, guards, no backfill
const sql06e = readFileSync("src/lib/migrations/20261224_sale_purchase_collection_accounts.sql", "utf8");
for (const needle of [
  "sales_transactions_account_fk", "purchase_transactions_account_fk",
  "collections_account_fk", "sales_orders_account_fk",
  "sales_transactions_account_guard", "purchase_transactions_account_guard",
  "collections_account_guard", "sales_orders_account_guard",
  "validate_payment_account_posting",
  "add column if not exists payment_account_id",
]) assert.ok(sql06e.includes(needle), `06E migration missing ${needle}`);
assert.ok(!/update\s+public\.(sales_transactions|purchase_transactions|collections|sales_orders)\s+set/i.test(sql06e), "no backfill allowed");
assert.ok(!/drop table|delete from/i.test(sql06e), "additive only");
// Currency conversion guard whitelists the new native columns
const currencySql = readFileSync("src/lib/migrations/20261224_currency_foundation.sql", "utf8");
for (const table of ["sales_transactions", "purchase_transactions", "collections", "sales_orders"]) {
  assert.ok(currencySql.includes(`('${table}','account_amount')`), `currency guard missing ${table}.account_amount`);
  assert.ok(currencySql.includes(`('${table}','exchange_rate')`), `currency guard missing ${table}.exchange_rate`);
}

// Audit 25 Dec — WhatsApp card: business name on the card, disabled
// accounts never included, untick-all is NOT a silent "Cash" card.
const cardAccounts: PaymentCardAccount[] = [
  { id: "a1", accountType: "bank", displayName: "Meezan Main", accountTitle: "OP TRADERS", providerName: "Meezan Bank", accountNumber: "001234", iban: null, walletNumber: null, currency: "PKR", isEnabled: true, archivedAt: null, includeInPaymentMessages: true },
  { id: "a2", accountType: "easypaisa", displayName: "EP", accountTitle: null, providerName: null, accountNumber: null, iban: null, walletNumber: "03001234567", currency: "PKR", isEnabled: false, archivedAt: null, includeInPaymentMessages: true },
  { id: "a3", accountType: "jazzcash", displayName: "JC", accountTitle: null, providerName: null, accountNumber: null, iban: null, walletNumber: "03007654321", currency: "PKR", isEnabled: true, archivedAt: null, includeInPaymentMessages: false },
];
assert.deepEqual(preTickedAccountIds(cardAccounts), ["a1"], "pre-tick = enabled + opted in only");
const cardText = buildPaymentCardText("OP TRADERS", cardAccounts, ["a1", "a2"]);
assert.ok(cardText.startsWith("OP TRADERS"), "business name heads the card");
assert.ok(cardText.includes("Meezan Main") && !cardText.includes("03001234567"), "disabled account excluded even when selected");
const emptyCard = buildPaymentCardText("OP TRADERS", cardAccounts, []);
assert.ok(!/(^|\n)Cash(\n|$)/.test(emptyCard), "untick-all must not fall back to Cash");

// Audit 25 Dec — ledger aggregates every row (no silent 1,000 cap) and
// respects opening_balance_as_of; backup covers employees/allocations.
const ledgerRoute = readFileSync("src/app/api/identity/organization/payment-accounts/ledger/route.ts", "utf8");
assert.ok(!ledgerRoute.includes(".limit(1000)"), "ledger must not cap sources at 1000 rows");
assert.ok(ledgerRoute.includes("openingBalanceAsOf"), "ledger respects opening balance date");
// OP retest 25 Dec: only split-tender allocations replace the purchase
// header. Skipping for ANY allocation (PR #49) erased paid-at-entry
// Cash money-out entries whose purchase also had a normal/partial/
// voided supplier-payment allocation.
assert.ok(ledgerRoute.includes('r.notes === "Split purchase tender"'), "ledger dedupes split tender only");
assert.ok(!ledgerRoute.includes("allocatedPurchases"), "ledger must not skip header for any allocation");
assert.ok(ledgerRoute.includes("residual"), "uncovered header share still posts");
// Panel renders accounts without waiting for the full-history ledger,
// and populates the revisit cache from the accounts response alone.
const panel = readFileSync("src/components/settings/PaymentAccountsPanel.tsx", "utf8");
assert.ok(!panel.includes("Promise.all([\n        request('/api/identity/organization/payment-accounts')"), "panel must not await accounts+ledger together");
assert.ok(panel.includes("cachedPanel = { accounts: data.accounts"), "panel caches accounts on arrival");
const backupRoute = readFileSync("src/app/api/identity/organization/backup/route.ts", "utf8")
  + readFileSync("src/lib/backup/web-backup.ts", "utf8");
for (const table of ["employees", "collections", "customer_payment_allocations", "supplier_payment_allocations", "sales_transactions", "sales_items", "purchase_transactions", "purchase_items"]) {
  assert.ok(backupRoute.includes(`"${table}"`), `backup missing ${table}`);
}
assert.ok(backupRoute.includes("BACKUP_EXCLUDED_TABLES"), "backup names excluded tables honestly");

console.log("test-payment-posting: PASS");
