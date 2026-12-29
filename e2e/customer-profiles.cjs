/* eslint-disable @typescript-eslint/no-require-imports -- Standalone browser fixture. */
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { chromium } = require("@playwright/test");
const root = path.resolve(__dirname, ".."),
  out = path.join(__dirname, "test-results/customer-profiles");
process.chdir(root);
const src = fs.readFileSync("src/app/page.tsx", "utf8");
function slice(a, b) {
  const i = src.indexOf(a),
    j = src.indexOf(b, i);
  assert.ok(i >= 0 && j > i, a);
  return src.slice(i, j);
}
// Exercise the page wiring and original payment fieldset. Only data reads are
// mocked. The write callbacks fail immediately if a test ever submits.
const code = `
import React,{useState,useMemo,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {CustomerDirectory} from '@/components/customers/CustomerDirectory';
import {control as profileControl} from '@/components/employees/CardControls';
import CustomerHistory,{useAccounts} from '@/components/sales/CustomerHistory';
import {CustomerCatalogState} from '@/components/customers/CustomerCatalogState';
import {SearchSuggestField} from '@/components/search/SearchSuggestField';
import {rankSearchResults} from '@/lib/products/search-rank';
import {buildCustomerSuggestionData,pinSelectedFirst} from '@/components/search/suggestion-items';
import {empty,collectionMethod,validCollection,customerScope} from '@/lib/sales/customer-accounts';
import {formatBooksMoney,setActiveBooksCurrency} from '@/lib/tradeos/formatters';
import {PaymentAccountSelect} from '@/components/settings/PaymentAccountSelect';
import ImportExportSection from '@/components/import-export/ImportExportSection';
import {messages} from '@/lib/regional/messages';
import {cloudFetch,WALK_IN_CUSTOMER_NAME} from '@/lib/desktop/cloud-endpoint';
const day='2026-12-29',booksCurrency='EUR',t=k=>messages.en[k]||k;
setActiveBooksCurrency(booksCurrency);
const customers=['Aster Market','Orchard Foods','Juniper Supply','Oak Corner','Saffron Grocery','Harbor Stores','Meadow Foods','Pine Retail','Cedar Supply','Willow Foods','Summit Market','Aster West',WALK_IN_CUSTOMER_NAME,'Archived Store'].map((customer_name,i)=>({id:String(i),customer_name,is_active:i!==13,customer_type:i%3?'Retailer':'Wholesale',credit_policy:i%2?'limit_only':'cash_only',address:"42 Market Street",preferred_payment_method:i===11?"card":null,credit_limit:900,phone:'000 000 00'+i}));
const tx={customer_id:'0',created_at:day,payment_type:'credit',total_amount:737.15,id:'invoice',invoice_number:'INV-100'};
window.fixture={ok:true,...empty,customers,transactions:[tx,{...tx,customer_id:'12',id:'walk',total_amount:20,invoice_number:'W-001',payment_type:'cash'},{...tx,id:'old',customer_id:'13',total_amount:999},{...tx,id:'second',customer_id:'11',total_amount:15,credit_due_date:'2026-12-20'}],payments:[{customer_id:'11',payment_method:'bank',id:'prior',amount:5,created_at:day},{customer_id:'0',amount:251.47,reference:'REF123',payment_method:'bank',id:'paid',created_at:day}],allocations:[{customer_payment_id:'paid',sales_transaction_id:'invoice',amount:251.47}]};
const write=()=>{throw Error('Writes disabled')},noop=()=>{};
function Test(){
const visibleCustomers=customers,activeSectionAllowed=true,activeSection="customers",currentOrganizationId="test",currentOrganization={id:"test"},currentProfile={},booksCurrencyKnown=true,todayDateValue=day,canAccessSection=()=>true,canImportExport=true,canManageCustomers=true,customerEditingId=null,customerMessage="",customerError="",customersReadStatus="ready",searchScopeKey="a",customersListHeadingRef=null,cn=(...args)=>args.join(' '),fillWhatsAppTemplate=()=>"",firstWhatsAppLink=()=>null,parseWhatsAppNumber=()=>true,toDateInputValue=()=>day,salesItems=[],salesTransactions=[],retryCustomersLoad=noop,statusLock={current:false},changingCustomer=null,archiveNotice=null,setArchiveNotice=noop,handleRestoreCustomer=write,changeCustomerStatus=write,handleStartCustomerEdit=noop,handleCancelCustomerEdit=noop,supabase={},createAuditLog=write;
const [customerSearch,setCustomerSearch]=useState(""),[selectedCustomerId,setSelectedCustomerId]=useState(null);
${slice("const [viewCustomerHistoryId", "const [customerPurchasePeriod")};
const [customerPurchasePeriod,setCustomerPurchasePeriod]=useState("today");
${slice("const [showArchived, setShowArchived]", "const selectedSalesCustomer =")}
const customerPaymentLoading=false,customerPaymentError='',customerPaymentMessage='',customerPaymentAccountError=null,customerPaymentSavingRef={current:false},handleCancelCustomerPaymentEdit=noop,handleSaveCustomerPayment=write,setCustomerPaymentAccount=noop,setCustomerPaymentAccountError=noop;
const [customerPaymentDate,setCustomerPaymentDate]=useState(day),[customerPaymentAmount,setCustomerPaymentAmount]=useState(""),[customerPaymentReference,setCustomerPaymentReference]=useState(""),[customerPaymentNotes,setCustomerPaymentNotes]=useState(""),[customerPaymentMethod,setCustomerPaymentMethod]=useState("cash"),[selectedCustomerPaymentId,setSelectedCustomerPaymentId]=useState(null),[,setCustomerPaymentAllocationsByInvoice]=useState({});
${slice("const handleViewCustomerHistory", "const handleCancelCustomerEdit")}
${slice("const book = useAccounts", "// Overselling warning")}
return <main className="responsive-content p-4">${slice('{activeSectionAllowed && activeSection === "customers" && (', '{activeSectionAllowed && activeSection === "suppliers" && (')}</main>
}
createRoot(document.getElementById("root")).render(<Test/>);
`;
async function run() {
  fs.mkdirSync(out, { recursive: true });
  const bundle = await require("esbuild").build({
    stdin: { contents: code, resolveDir: root, loader: "tsx" },
    write: false,
    bundle: true,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "local",
        setup(build) {
          build.onResolve(
            {
              filter:
                /RegionalProvider|HistoricalRecords|cloud-endpoint|authorized-fetch|walk-in-customer|ImportWizardV2|ExportWizard/,
            },
            ({ path }) => ({ path, namespace: "stub" }),
          );
          build.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
            resolveDir: root,
            contents: `import {messages} from '@/lib/regional/messages';export const useRegional=()=>({t:k=>messages.en[k]||k,language:'en'}),WALK_IN_CUSTOMER_NAME="Walk-in customer",authorizedFetch=()=>{throw Error("write")},cloudFetch=async (url,init)=>{if(init?.method&&init.method!=="GET")throw Error("write");return Response.json(url.endsWith('history')?window.fixture:{ok:true,accounts:[],employees:[],routes:[],territories:[],routeStops:[]})};export default function Hub(){return null}`,
          }));
        },
      },
    ],
  });
  const css = await require("postcss")([require("@tailwindcss/postcss")({ base: root })]).process(
    fs.readFileSync("src/app/globals.css", "utf8"),
    { from: path.resolve("src/app/globals.css") },
  );
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.POS_CHROME_PATH,
    args: ["--no-sandbox"],
  });
  try {
    for (const width of [1366, 375]) {
      const p = await browser.newPage({ viewport: { width, height: width === 375 ? 812 : 900 } }),
        errors = [];
      p.on("pageerror", (e) => {
        console.error(e);
        errors.push(e.message);
      });
      p.setDefaultTimeout(4000);
      await p.route("**/*", (r) => r.abort());
      await p.setContent('<div id="root"></div>');
      await p.addStyleTag({ content: css.css + fs.readFileSync("src/app/workspace.css", "utf8") });
      await p.addScriptTag({ content: bundle.outputFiles[0].text });
      const grid = p.locator("#customer-directory-results"),
        card = (id) => p.locator('[data-customer-id="' + id + '"]'),
        d = p.locator(".sales-customer-history"),
        back = () => d.getByRole("button",{name:/← Back to/}).click(),
        btn = (name) => p.getByRole("button", { name, exact: true }),
        section = (name) => d.getByRole("navigation").getByRole("button", { name, exact: true }),
        shot = (name) => p.screenshot({ fullPage:true, path: path.join(out, width + "-" + name + ".png") });
      const fits = async () =>
        assert.ok(
          await p.evaluate(() =>
            [document.documentElement, ...document.querySelectorAll("dialog[open]")].every(
              (el) => el.scrollWidth <= el.clientWidth + 1,
            ),
          ),
          width + " overflow",
        );
      await p.getByText("€495.68", { exact: true }).waitFor();
      await fits();
      assert.equal(await grid.locator("li").count(), 13);
      assert.equal(await card("13").count(), 0);
      assert.equal(
        await grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length),
        width === 375 ? 1 : 3,
      );
      assert.equal(await p.locator("nav").count(), 0);
      assert.doesNotMatch(
        await p.locator("body").innerText(),
        /unset settings|Review and bulk edit|Customer Management/,
      );
      assert.match(await card(0).innerText(), /485.68/);
      assert.match(await card(0).innerText(),/42 Market Street/);
      assert.match(await card(0).innerText(),/Alerts/);
      await shot("cards");
      await p.getByRole("combobox", {name:"Status",exact:true}).selectOption("flag");
      assert.equal(await grid.locator("li").count(),1);
      await p.getByRole("combobox", {name:"Status",exact:true}).selectOption("");
      await card(0).click();
      await d.waitFor();
      assert.equal(await d.locator("h1").first().innerText(), "Aster Market");
      assert.match(await d.innerText(), /Outstanding €485.68/);
      await fits();
      await shot("overview");
      assert.equal(await p.locator("dialog[open]").count(),0);
      assert.doesNotMatch(await d.innerText(), /Assignment/);
      for (const name of ["Purchases & history", "Credit"]) {
        await section(name).click();
        await fits();
        assert.match(await d.innerText(), name==="Credit" ? /Balance due/ : /INV-100/);
        await shot(name==="Credit" ? "credit" : "purchases");
        await back();
      }
      await section("Payments").click();
      await fits();
      assert.match(await d.innerText(),/REF123/);
      const method = d.locator("fieldset select").nth(1);
      assert.equal(await method.inputValue(),"bank");
      await method.selectOption("cash");
      assert.equal(await method.inputValue(),"cash");
      assert.equal(await d.locator("input[readonly]").inputValue(), "Aster Market");
      assert.equal(await d.locator("fieldset select").first().inputValue(), "invoice");
      const amount = d.locator("input[type=number]");
      assert.equal(await amount.inputValue(), "485.68");
      await shot("payment");
      await amount.fill("0");
      assert.ok(await d.getByRole("button",{name:"Save payment"}).isDisabled());
      await amount.fill("486");
      await d.getByRole("alert").waitFor();
      await amount.fill("10.01");
      assert.equal(await d.getByRole("alert").count(), 0);
      assert.ok(await d.getByRole("button",{name:"Save payment"}).isEnabled());
      await back();
      await back();
      await d.waitFor({ state: "hidden" });
      await card(12).evaluate(el=>el.scrollIntoView({block:"center"}));
      const previous=await p.evaluate(()=>window.scrollY);
      await card(12).click();
      assert.equal(await section("Assignment").count(), 0);
      await section("Payments").click();
      assert.equal(await method.inputValue(),"cash");
      await back();
      await section("Purchases & history").click();
      assert.match(await d.innerText(), /W-001/);
      await back();
      await back();
      await d.waitFor({state:"hidden"});
      await p.waitForFunction(y=>window.scrollY===y,previous);
      await btn("Archive").click();
      await card(13).click();
      await d.getByText(/Restore/).waitFor();
      assert.equal(await section("Record payment").count(), 0);
      await section("Payments").click();
      assert.equal(await d.locator("fieldset").count(),0);
      await back();
      await back();
      await btn("Active customers").click();
      await p.getByRole("combobox", {name: "Credit policy", exact: true }).selectOption("limit_only");
      await p.getByPlaceholder("Search by name, shop, or phone").fill("Aster");
      await p.keyboard.press("Escape");
      await card(11).click();
      await d.getByText(/Outstanding €10.00/).waitFor();
      await section("Payments").click();
      assert.equal(await method.inputValue(),"card");
      await back();
      await back();
      assert.equal(await grid.locator("li").count(), 1);
      assert.equal(await p.getByRole("combobox", {name: "Credit policy", exact: true }).inputValue(), "limit_only");
      assert.deepEqual(errors, []);
      console.log(
        width,
        "PASS grid, totals, sections, archived, walk-in, exact payment prefill, validation, return filters, no overflow",
      );
      await p.close();
    }
  } finally {
    await browser.close();
  }
}
run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
