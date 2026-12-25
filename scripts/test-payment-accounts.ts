import assert from "node:assert";
import { readFileSync } from "node:fs";
import {
  parsePaymentAccountInput,
  toSelectableAccount,
  toOwnerAccount,
  PAYMENT_ACCOUNT_MONETARY_CLASSIFICATION,
} from "../src/features/business-settings/payment-accounts";
import { parseSettingsHash, settingsHash } from "../src/features/business-settings/settings-route";

const TODAY = "2026-12-23";
assert.equal(parseSettingsHash("#settings/payment-accounts"), "payment-accounts");
assert.equal(settingsHash("payment-accounts"), "#settings/payment-accounts");

// Valid bank: display/title/provider split (R06), opening default 0 + date (R04)
let r = parsePaymentAccountInput(
  { accountType: "bank", displayName: " Meezan — Wholesale ", accountTitle: "OP TRADERS", providerName: "Meezan Bank", iban: "pk36 meez 0001 2345 6789 01" },
  "EUR", TODAY,
);
assert.ok("value" in r && r.value.displayName === "Meezan — Wholesale" && r.value.accountTitle === "OP TRADERS"
  && r.value.openingBalance === "0" && r.value.openingBalanceAsOf === TODAY && r.value.currency === "EUR");

// Wallet defaults PKR even when books are EUR; native kept actual (R07)
r = parsePaymentAccountInput(
  { accountType: "easypaisa", displayName: "EP", walletNumber: "03001234567", openingBalance: "50000" },
  "EUR", TODAY,
);
assert.ok("value" in r && r.value.currency === "PKR" && r.value.openingBalance === "50000.00");

// Leading zeros preserved in identifiers (R06)
r = parsePaymentAccountInput(
  { accountType: "bank", displayName: "B", accountNumber: "001234", currency: "PKR", openingBalance: "0010.5" },
  "PKR", TODAY,
);
assert.ok("value" in r && r.value.accountNumber === "001234" && r.value.openingBalance === "10.50");

// Exact decimal precision per currency: JPY 0dp, KWD 3dp, excess rejected (R07)
assert.ok("error" in parsePaymentAccountInput({ accountType: "other", displayName: "Y", currency: "JPY", openingBalance: "100.5" }, "PKR", TODAY));
r = parsePaymentAccountInput({ accountType: "other", displayName: "K", currency: "KWD", openingBalance: "1.234" }, "PKR", TODAY);
assert.ok("value" in r && r.value.openingBalance === "1.234");
assert.ok("error" in parsePaymentAccountInput({ accountType: "bank", displayName: "B", currency: "PKR", openingBalance: "1.234" }, "PKR", TODAY));

// Cash reserved, not creatable (R05); unknown currency rejected (R07)
assert.ok("error" in parsePaymentAccountInput({ accountType: "cash", displayName: "Cash" }, "EUR", TODAY));
assert.ok("error" in parsePaymentAccountInput({ accountType: "bank", displayName: "B", currency: "EURO" }, "PKR", TODAY));
assert.ok("error" in parsePaymentAccountInput({ accountType: "bank", displayName: "B", currency: "XXX" }, "PKR", TODAY));

// Allowlist: browser-supplied org/role/id-reassignment rejected (R01/R02)
for (const bad of [
  { accountType: "bank", displayName: "B", organization_id: "x" },
  { accountType: "bank", displayName: "B", organizationId: "x" },
  { accountType: "bank", displayName: "B", role: "owner" },
  { accountType: "bank", displayName: "B", currentBalance: 5 },
]) assert.ok("error" in parsePaymentAccountInput(bad, "PKR", TODAY), JSON.stringify(bad));

// Type-specific validation (R06): wallet needs mobile, no IBAN; bank no wallet no.
assert.ok("error" in parsePaymentAccountInput({ accountType: "jazzcash", displayName: "J" }, "PKR", TODAY));
assert.ok("error" in parsePaymentAccountInput({ accountType: "jazzcash", displayName: "J", walletNumber: "03001234567", iban: "PK36MEEZ00012345678901" }, "PKR", TODAY));
assert.ok("error" in parsePaymentAccountInput({ accountType: "bank", displayName: "B", walletNumber: "03001234567" }, "PKR", TODAY));
assert.ok("error" in parsePaymentAccountInput({ accountType: "bank", displayName: "B", iban: "not-an-iban" }, "PKR", TODAY));

// Opening date: future/invalid rejected (R04)
assert.ok("error" in parsePaymentAccountInput({ accountType: "bank", displayName: "B", openingBalanceAsOf: "2026-12-24" }, "PKR", TODAY));
assert.ok("error" in parsePaymentAccountInput({ accountType: "bank", displayName: "B", openingBalanceAsOf: "2026-02-30" }, "PKR", TODAY));

// Employee contract: masked only, no balance/full identifiers (R03)
const sel = toSelectableAccount({
  id: "1", account_type: "bank", display_name: "B", currency: "PKR",
  opening_balance: 999, account_number: "0012345678", iban: "PK36MEEZ00012345678901", wallet_number: null,
});
assert.deepEqual(Object.keys(sel).sort(), ["accountType", "currency", "displayName", "id", "maskedIdentifier"]);
assert.equal(sel.maskedIdentifier, "••••8901");
assert.ok(!JSON.stringify(sel).includes("999"));

// Owner contract: explicit fields, no org/audit internals leak (R03)
const own = toOwnerAccount({
  id: "1", organization_id: "org", account_type: "bank", display_name: "B",
  currency: "PKR", opening_balance: "10.00", opening_balance_as_of: TODAY,
  is_enabled: true, archived_at: null, display_order: 0,
  created_at: "t", updated_at: "t", created_by: "u",
});
assert.ok(!("organization_id" in own) && !("created_by" in own) && own.openingBalance === "10.00");

// R10: classification + conversion function never touches payment_accounts
// (a PKR 50,000 opening balance survives a books-currency switch unchanged).
assert.equal(PAYMENT_ACCOUNT_MONETARY_CLASSIFICATION["payment_accounts.opening_balance"], "preserve-native");
assert.equal(PAYMENT_ACCOUNT_MONETARY_CLASSIFICATION["payment_accounts.iban"], "exclude-identifier");
const conversion = readFileSync("src/lib/migrations/production_phase22_books_conversion_clamp.sql", "utf8");
assert.ok(!/payment_accounts/i.test(conversion), "conversion must not touch payment_accounts");

// R01/R08/R12 migration shape
const migration = readFileSync("src/lib/migrations/20261223_payment_accounts.sql", "utf8");
for (const needle of [
  "references public.organizations(id)",
  "unique (organization_id, id)",
  "archived_at",
  "opening_balance_as_of",
  "revoke all on public.payment_accounts from anon, authenticated",
]) assert.ok(migration.includes(needle), needle);

// Audit 25 Dec — include-in-payment-messages is editable, default on.
r = parsePaymentAccountInput({ accountType: "bank", displayName: "B" }, "PKR", TODAY);
assert.ok("value" in r && r.value.includeInPaymentMessages === true);
r = parsePaymentAccountInput({ accountType: "bank", displayName: "B", includeInPaymentMessages: false }, "PKR", TODAY);
assert.ok("value" in r && r.value.includeInPaymentMessages === false);

console.log("payment-accounts: all assertions passed");
