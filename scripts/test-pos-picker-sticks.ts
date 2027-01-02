import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// The component import chain reaches the Supabase browser client,
// which needs a URL/key at module load; the npm script supplies dummy
// values (no network call is made by this test).
import { patchSplitRow, restoreSplitRow, storeSplitRow, saleSplitParts, splitPaymentWarnings, newUnselectedSplitRow, UNSELECTED_SPLIT_ACCOUNT, type SplitRow } from "../src/components/settings/SplitPaymentRows";

// Regression (2026-12-27, after PR #66): the POS card/split account
// picker still reverted to Cash. Root-cause class: row updates were
// VALUES built from the rows prop captured at render time. Each row's
// picker emits its parsed selection from an effect, and the sale
// screen mounted two copies of the split rows (Retail POS slot + the
// hidden advanced-invoice block) sharing one state — an effect emit
// built from a snapshot taken before the user's pick overwrote the
// pick wholesale. Updates are functional now and compose against the
// latest rows; only one picker copy mounts at a time; choosing an
// account no longer advances focus to the next field.

const bank = "11111111-1111-4111-8111-111111111111";
const rows: SplitRow[] = [
  { id: "r1", amount: "1000", accountId: "", selection: null, error: null },
  { id: "r2", amount: "500", accountId: "", selection: null, error: null },
];

// Simulate the parent: functional updates applied to latest state.
let state = rows;
const apply = (update: (current: SplitRow[]) => SplitRow[]) => { state = update(state); };

// User picks the bank account on row 1.
apply((current) => patchSplitRow(current, "r1", { accountId: bank }));
// A picker effect emit that was queued from the pre-pick snapshot now
// lands for row 2 (selection null) and row 1 (parsed selection). With
// value snapshots these rewrote row 1 back to Cash; functionally they
// patch only their own row against current state.
apply((current) => patchSplitRow(current, "r2", { selection: null, error: null }));
apply((current) => patchSplitRow(current, "r1", {
  selection: { paymentAccountId: bank, accountCurrency: "EUR", accountAmount: "1000.00", exchangeRate: "1" },
  error: null,
}));
assert.equal(state[0].accountId, bank, "row 1 keeps the picked bank account");
assert.equal(state[0].selection?.paymentAccountId, bank);
assert.equal(state[1].accountId, "", "row 2 stays Cash");

const legacy = restoreSplitRow({ id: "old", amount: "1000", selection: state[0].selection });
assert.equal(legacy.accountId, bank);
assert.deepEqual(legacy.initialSelection, state[0].selection);
const pending = { ...legacy, selection: null };
assert.deepEqual(restoreSplitRow(JSON.parse(JSON.stringify(storeSplitRow(pending)))), legacy);
assert.ok(saleSplitParts([pending, rows[1]], "1500", "EUR").error);
assert.equal(restoreSplitRow({ ...legacy, accountId: "" }).selection, null);
const ready = [{ ...legacy, method: "bank", label: "Shop" }, rows[1]];
assert.ok(saleSplitParts(ready, "1499", "EUR").error);
const postedSplit = saleSplitParts(ready, "1500", "EUR");
assert.equal(postedSplit.error, null);
assert.deepEqual(postedSplit.parts.map(p => [p.payment_account_id, p.method, p.account_amount]),
  [[bank, "bank", "1000.00"], [null, "cash", null]]);

// Picking Cash again clears only that row.
apply((current) => patchSplitRow(current, "r1", { accountId: "", selection: null, error: null }));
assert.equal(state[0].accountId, "");
assert.equal(state[1].amount, "500", "other rows untouched");

// Wiring guards: functional onChange at every call site, one mounted
// sale picker, focus stays on the account picker after a choice.
const page = readFileSync("src/app/page.tsx", "utf8");
assert.doesNotMatch(page, /<SplitPaymentRows[^>]*onChange=\{set\w+SplitRows\}/,
  "no split call site passes a raw value setter");
assert.match(page, /\{!quickSaleMode && salesPaymentType !== "credit" && \(saleSplitRows/,
  "advanced block does not mount a second picker while POS is live");
const picker = readFileSync("src/components/settings/PaymentAccountSelect.tsx", "utf8");
assert.match(picker, /data-entry-no-advance/, "account picker keeps focus after choosing");
assert.match(picker, /lastEmitted/, "identical selection emits are deduped");
const nav = readFileSync("src/components/invoices/entry-navigation.ts", "utf8");
assert.match(nav, /data-entry-no-advance/, "entry navigation honours no-advance pickers");

console.log("POS picker sticks checks passed: functional row updates compose, picked account survives queued effect emits, single mounted sale picker, focus stays on picker.");

// Keyboard payment buttons (Umair review 2026-12-27): POS payment
// options are buttons (Cash/Card/accounts/Split), never a dropdown;
// split lines carry account buttons + amount; F2/F3 switch invoice tabs.
const buttons = readFileSync("src/components/settings/PaymentAccountButtons.tsx", "utf8");
assert.match(buttons, /data-pay-option/, "payment options render as buttons");
assert.doesNotMatch(buttons, /<select/, "no payment dropdown in POS buttons");
assert.match(buttons, /ArrowRight/, "arrow keys move between payment buttons");
assert.match(page, /<PaymentAccountButtons includeCard splitLabel=/, "POS slot uses payment buttons with Card + Split options");
assert.match(page, /<SplitPaymentRows buttons /, "POS split lines use account buttons");
const split = readFileSync("src/components/settings/SplitPaymentRows.tsx", "utf8");
assert.match(split, /data-split-amount/, "split amount Enter reaches account buttons");
assert.match(split, /pos-invoice-discount-type/, "last split line Enter reaches total discount");
const tabBar = readFileSync("src/components/sales/MiniTabBar.tsx", "utf8");
assert.match(tabBar, /"F2"/, "F2 previous tab");
assert.match(tabBar, /"F3"/, "F3 next tab");
assert.match(tabBar, /pos\.tabKeysHint/, "tab keys mentioned in the corner");
console.log("POS keyboard payment buttons + F2/F3 tab keys checks passed.");

// Enter-focus fixes: payment Enter selects/advances only, never saves;
// split open/add/remove keep focus; last split Enter lands Pay & Save.
assert.match(buttons, /markPosPaymentEnter/, "payment Enter stamps same-press guard");
assert.match(buttons, /onKeyUp=\{handleKeyUp\}/, "payment Enter keyup cannot activate Pay & Save");
assert.match(buttons, /onConfirm\?\.\(option\.kind/, "split Enter also confirms to focus amount 1");
assert.match(split, /focusAmount\(row\.id\)/, "add line focuses new amount");
assert.match(split, /focusAmount\(neighbour\.id\)/, "remove line focuses neighbour amount");
assert.match(split, /data-split-cancel/, "split arrows reach Cancel");
const retail = readFileSync("src/components/sales/RetailPOS.tsx", "utf8");
assert.match(retail, /isSamePosPaymentEnter/, "Pay & Save ignores same-press payment Enter");
assert.match(retail, /handleCashReceivedKeyDown[\s\S]*?onSave\(\);/, "Cash Received Enter saves");
assert.match(retail, /data-pos-customer/, "first product asks customer");
assert.match(retail, /data-pos-add-line/, "Add Product Line beside Remove");
assert.ok(retail.indexOf('data-pos-discount-type={index}') < retail.indexOf('data-pos-discount-value={field'), "discount type before value");
assert.match(retail, /handleTotalBillDiscountKeyDown[\s\S]*?pos-cash-received/, "cash discount Enter asks cash received");
console.log("POS Enter focus checks passed.");

// Walk-in first + arrow-cycle customer + repeat scan qty (Umair 2026-12-28).
const select = readFileSync("src/components/invoices/ProductSearchSelect.tsx", "utf8");
assert.match(select, /arrowCycle/, "customer list highlight moves with arrows, Enter selects");
assert.match(retail, /walk\[- \]\?in/, "walk-in customer sorted first in POS");
assert.match(retail, /arrowCycle onArrowBack=[\s\S]*?label=\{t\("pos\.customer"\)\}/, "POS customer uses arrow cycle, Enter proceeds");
assert.match(page, /onAdd=\{id => \{[\s\S]*?addScannedLine\(current, product/, "repeat add/scan merges quantity on same product");
assert.match(retail, /data-pos-barcode-box\] input"\)\} className="min-h-11 whitespace-nowrap/, "add line returns to barcode box, no customer re-ask");
assert.match(page, /data-entry-arrows \{\.\.\.entryNavigationHandlers\}/, "arrow forward/back entry flow");
console.log("POS walk-in arrow-cycle + repeat-scan checks passed.");

// Exact/Remove/unit flow (Umair 2026-12-28): back arrow from Add
// Product Line reaches Remove; ArrowDown from Cash Received reaches
// Exact/Round presets; preset Enter saves with override + auto-print;
// no Add-1 unit control under Find product (unit decided in line).
assert.ok(retail.indexOf("data-pos-add-line={index}") < retail.indexOf("data-pos-remove={index}"), "Add Product Line before Remove in DOM/tab order");
assert.match(retail, /handleCashReceivedKeyDown[\s\S]*?ArrowDown[\s\S]*?data-pos-cash-preset/, "ArrowDown cash received to presets");
assert.match(retail, /completeCashPreset[\s\S]*?onSave\(String\(value\), true\)/, "preset Enter auto Pay & Save with amount override");
assert.match(retail, /handleCashReceivedKeyDown[\s\S]*?event\.key === "e"[\s\S]*?completeCashPreset\(total\)/, "E key in Cash Received completes Exact");
assert.match(retail, /onKeyDownCapture=\{handleCashReceivedKeyDown\}/, "cash ArrowDown/E handled in capture phase after typing");
assert.match(retail, /data-pos-cash-preset="0"/, "ArrowDown lands on first preset (Exact)");
assert.match(page, /autoPrint=\{posReceiptAutoPrint\}/, "preset sale receipt auto-prints");
assert.doesNotMatch(retail, /pos\.addOne/, "no Add 1 piece/box control under Find product");
assert.match(retail, /data-pos-unit=\{index\}/, "unit decided in product line");
console.log("POS exact/remove/unit checks passed.");

// Wholesale mode toggle (Umair 2026-12-28)
assert.match(retail, /data-pos-wholesale-toggle/, "wholesale toggle on POS screen");
assert.match(retail, /data-pay-option="credit"/, "credit payment button in wholesale mode");
assert.match(retail, /data-pos-bonus/, "bonus input in wholesale mode");
assert.match(retail, /pos-invoice-tax-type/, "Total Bill Tax amount/% in arrow flow");
assert.match(split, /includeCredit/, "split rows can select Credit");
assert.match(page, /splitCreditAmount/, "split cash+credit partial to customer record");
assert.match(page, /reference: invoiceNumber/, "partial payment carries invoice reference");
console.log("POS wholesale mode checks passed.");

// POS review 2026-12-29
assert.doesNotMatch(page, /[Ss]aleMultiplePayment/, "no Multiple payment option in sales POS");
assert.match(tabBar, /data-pos-tab-close/, "tab cross present and not disabled by multiple payment");
assert.match(retail, /role="switch" aria-checked=\{wholesaleMode\}/, "wholesale slide switch");
assert.match(retail, /onWholesaleMode\(!wholesaleMode\); else onAdvanced\(\); requestAnimationFrame\(\(\) => focusVisible\("\[data-pos-barcode-box\] input"\)\)/, "wholesale toggle focuses barcode");
assert.doesNotMatch(retail, /pos-amount-received-now/, "credit does not ask amount received now");
assert.match(retail, /handleTotalBillDiscountKeyDown[\s\S]*?ArrowLeft[\s\S]*?pos-invoice-discount-type/, "back arrow discount value to discount type");
assert.match(retail, /invoiceNumberPreview \? `#\$\{invoiceNumberPreview\}`/, "invoice number preview in POS always");
assert.match(page, /drained\.rejectedMessages\.length/, "sync shows real rejection reason");
console.log("POS review 2026-12-29 checks passed.");

// POS keyboard/customer/sync/compact (Umair review 2026-12-29):
// ArrowRight/Enter next + ArrowLeft back through the whole line chain
// incl. unit/discount-type dropdowns (Up/Down change the value in
// place, no auto-open popup swallowing Left/Right); Add before Remove,
// Add ArrowRight -> Remove, Remove ArrowRight -> payment options.
assert.match(retail, /lineChain[\s\S]*?data-pos-unit[\s\S]*?data-pos-quantity[\s\S]*?data-pos-price[\s\S]*?data-pos-discount-type[\s\S]*?data-pos-discount-value[\s\S]*?data-pos-add-line[\s\S]*?data-pos-remove/, "line chain unit..Add..Remove");
assert.match(retail, /handleLineFieldKeyDown[\s\S]*?"ArrowRight"[\s\S]*?moveInLine\(index, selector, 1\)[\s\S]*?"ArrowLeft"[\s\S]*?moveInLine\(index, selector, -1\)/, "ArrowRight next, ArrowLeft back in line fields");
assert.match(retail, /moveInLine[\s\S]*?delta > 0[\s\S]*?focusPaymentOption/, "Remove ArrowRight reaches payment options, not barcode");
assert.match(retail, /handlePosSelectKeyDown[\s\S]*?"ArrowUp" \|\| event\.key === "ArrowDown"[\s\S]*?apply\(value\)/, "dropdown Up/Down change value in place");
assert.doesNotMatch(retail, /openSelectPicker|showPicker/, "no auto-open select popup swallowing ArrowRight/Left");
assert.match(retail, /customerStepPending\.current = true/, "first product asks customer");
// Customer dropdown: typing filters by that keyword, ArrowDown only
// highlights (never auto-selects/closes), Enter selects highlighted.
assert.doesNotMatch(select, /arrowCycle && !typing && products\.length/, "ArrowDown does not auto-select/close customer list");
assert.match(select, /text\.startsWith\(selected\.label\)/, "typing over selected label searches by typed keyword only");
assert.match(select, /Highlight only: the list stays open/, "customer arrows highlight only");
const atomic = readFileSync("src/lib/sales/atomic-sale-client.ts", "utf8");
assert.match(atomic, /failureReason/, "drain reports real failure reason");
assert.doesNotMatch(atomic, /if \(status\.error\) break;/, "status-check failure does not stop the drain");
assert.match(page, /pendingSalesRefreshSeq/, "stale waiting-count refresh cannot overwrite synced count");
assert.match(page, /pendingSalesCount > 0 && !salesInvoiceLoading/, "no waiting box while own save is in flight");
const css = readFileSync("src/app/workspace.css", "utf8");
assert.match(css, /One-screen POS on desktop/, "compact desktop POS fit");
assert.match(retail, /lg:grid-cols-3/, "entry barcode/find/customer in one desktop row");
console.log("POS keyboard chain + customer dropdown + sync reason + compact checks passed.");

// Sale History rename + Returns arrows/Remove + Report charts (Umair
// review 2026-12-29 night): ledger tab is Sale History in every locale;
// number inputs advance on ArrowRight (no caret selection to test);
// Returns Remove sits at the end of the line in the arrow chain; report
// has daily columns, product/customer ranked bars and payment mix.
const messages = readFileSync("src/lib/regional/messages.ts", "utf8");
assert.match(messages, /'sell\.tabLedger': 'Sale History'/, "tab renamed Sale History");
assert.doesNotMatch(messages, /Sales Invoice Ledger/, "old ledger name gone");
const lineNav = readFileSync("src/components/invoices/InvoiceLineNavigation.tsx", "utf8");
assert.match(lineNav, /target\.type !== "number"/, "number quantity/price ArrowRight advances");
assert.match(lineNav, /data-line-end/, "line-end Remove in arrow chain");
const entryNav = readFileSync("src/components/invoices/entry-navigation.ts", "utf8");
assert.match(entryNav, /target\.type === "number"/, "entry number ArrowRight advances");
assert.match(page, /data-sr-remove-line/, "returns Remove at end of line");
assert.match(page, /DailyColumns/, "report daily chart");
assert.match(page, /RankedBars/, "report product/customer charts");
assert.match(page, /MixBar/, "report payment mix chart");
assert.match(page, /vsPrevPercent/, "report previous-period comparison");
console.log("Sale History + returns arrows + report charts checks passed.");

// Split defaults/warnings (2027-01-02): a fresh extra line starts with
// no account chosen (never a second silent Cash), duplicate accounts
// warn, and the lines-vs-total difference is exact in minor units.
const fresh = newUnselectedSplitRow();
assert.equal(fresh.accountId, UNSELECTED_SPLIT_ACCOUNT);
assert.match(saleSplitParts([{ id: "a", amount: "600", accountId: "", selection: null, error: null }, { ...fresh, amount: "400" }], "1000", "EUR").error ?? "", /Choose an account/);
const dupCash: SplitRow[] = [
  { id: "a", amount: "600", accountId: "", selection: null, error: null },
  { id: "b", amount: "300", accountId: "", selection: null, error: null },
];
assert.deepEqual(splitPaymentWarnings(dupCash, "1000"), { duplicateAccount: true, difference: 10000 }, "two Cash lines warn; 100.00 still left");
assert.deepEqual(splitPaymentWarnings([dupCash[0], { ...dupCash[1], accountId: bank, amount: "400" }], "1000"), { duplicateAccount: false, difference: 0 });
assert.equal(splitPaymentWarnings([{ ...dupCash[0], amount: "1100" }, { ...dupCash[1], accountId: bank, amount: "0.10" }], "1000").difference, -10010, "over-total is negative");
assert.equal(splitPaymentWarnings(dupCash).difference, null, "no total, no total warning");
assert.match(page, /newUnselectedSplitRow\(\)/, "POS split opens second line unselected");
assert.match(split, /data-split-duplicate-warning/, "duplicate account warning renders");
assert.match(split, /data-split-total-status/, "remaining/over warning renders");
console.log("Split defaults/warnings checks passed.");
