/* eslint-disable @typescript-eslint/no-require-imports -- Standalone browser fixture. */
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { chromium } = require("@playwright/test");
const root = path.resolve(__dirname, ".."),
  out = path.join(__dirname, "test-results/ledger");
process.chdir(root);
const src = fs.readFileSync("src/app/page.tsx", "utf8");
function slice(a, b) {
  const i = src.indexOf(a),
    j = src.indexOf(b, i);
  assert.ok(i >= 0 && j > i, a);
  return src.slice(i, j);
}
// Exercise the directory and actual supplier section JSX with offline fixture rows.
const code = `
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {CustomerDirectory} from '@/components/customers/CustomerDirectory';
import {control as profileControl} from '@/components/employees/CardControls';
import {formatBooksMoney,setActiveBooksCurrency} from '@/lib/tradeos/formatters';
import {messages} from '@/lib/regional/messages';
const day='2026-12-29',booksCurrency='EUR',t=k=>messages.en[k]||k;
setActiveBooksCurrency(booksCurrency);
import { LedgerCard } from "@/components/LedgerCard";
import { totals } from "@/lib/sales/customer-accounts";
const noop=()=>{};
function Test(){
 const [activeSection, handleSectionChange]=useState("dashboard");
 const [selectedSupplierLedgerId,setSelectedSupplierLedgerId]=useState("");
 const [owingSuppliersOnly,setOwingSuppliersOnly]=useState(false);
 const [status,setDirectoryStatus]=useState("");
 const setShowArchived=noop,setCustomerSearch=noop,setSelectedCustomerId=noop,setViewCustomerHistoryId=noop,
 setCollectionId=noop,setAddingCustomer=noop,setCustomerEditingId=noop,editingPayment=null,
 supplierPaymentAmount="",supplierSplitRows=null,handleSupplierPaymentSupplierChange=noop;
 function navigate(title){
   ${slice('if (title === "Outstanding Payables")', 'else if (title === "Today')}
   ${slice('else if (title === "Outstanding Receivables")','else if (title === "Customers Today")')}
 }
 const customers=["Elm Stores","Market Square","River Foods","Park Stores"].map((customer_name,i)=>({id:String(i),customer_name,city:"Dublin",credit_policy:"restricted"}));
 const rows=[0,140,760,290].map((remaining,i)=>({customer_id:String(i),remaining,total_amount:remaining,paid:0,returned:0,adjustment:0,credit_due_date:i===1?"2026-01-01":null}));
 const book={data:{customers},rows,today:day,accounts:new Map(rows.map(r=>[r.customer_id,totals([r],day)]))};
 const suppliers=["City Supply","Harbour Wholesale","North Mill"].map((supplier_name,i)=>({supplier_name,id:String(i)}));
 const payablesStats=suppliers.map(({supplier_name:supplierName,id:supplierId},i)=>({
   supplierId,supplierName,totalPurchases:[200,900,450][i],paymentsMade:200,remainingPayable:[0,700,250][i],overduePayable:i===2?250:0
 }));
 ${slice("const supplierCards =", "const selectedSupplierLedgerPurchaseTransactions =")}
 const dashboardMetricReadStates={payables:"successful-populated"},activeSectionAllowed=true,handleExportSupplierBalancesCsv=noop,applySupplierLedgerAllTime=noop,
 canAccessSection=()=>true,handlePrintSupplierLedger=noop,supplierLedgerStartDate="",supplierLedgerEndDate="",
 supplierLedgerDateError="",supplierLedgerTotalPurchases=900,supplierLedgerTotalPayments=200,
 supplierLedgerTotalReturns=0,supplierLedgerCurrentBalance=700,supplierLedgerUnallocatedPayments=0,
 supplierLedgerEntries=[{id:"a",date:day,reference:"Purchase 101",debit:900,credit:0,runningBalance:900},
 {id:"b",date:day,reference:"Payment 22",debit:0,credit:200,runningBalance:700}];
 return <main className="responsive-content p-4">
 {activeSection==="customers" && <CustomerDirectory title="Customers" book={book} currency="EUR" customers={customers}
 status={status} setStatus={setDirectoryStatus} search={<input className="w-full border rounded-xl p-3" placeholder="Search customers"/>}
 open={noop} toggle={noop} add={noop}/>}
 ${slice('{activeSectionAllowed && activeSection === "supplier-ledger" && !selectedSupplierLedgerId', '{activeSectionAllowed && activeSection === "expenses"')}
 {activeSection==="dashboard" && <button onClick={()=>navigate("Outstanding Receivables")}>Outstanding Receivables</button>}
 <button hidden id="navigate" onClick={()=>navigate("Outstanding Payables")}/>
 {activeSection==="supplier-payments" && <p>Payment form route</p>}
 </main>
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
      p.setDefaultTimeout(15000);
      await p.route("**/*", (r) => r.abort());
      await p.setContent('<div id="root"></div>');
      await p.addStyleTag({ content: css.css + fs.readFileSync("src/app/workspace.css", "utf8") });
      await p.addScriptTag({ content: bundle.outputFiles[0].text });
      const shot = async name => {
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth > innerWidth),false);
        await p.screenshot({fullPage:true,path:path.join(out,width+"-"+name+".png")});
      };
      await p.getByText("Outstanding Receivables").click();
      await p.locator("[data-customer-id]").first().waitFor();
      assert.deepEqual(await p.locator("[data-customer-id]").evaluateAll(nodes=>nodes.map(n=>n.dataset.customerId)),["2","3","1"]);
      await shot("customers");
      await p.getByRole("combobox",{name:"Status",exact:true}).selectOption("");
      assert.equal(await p.locator("[data-customer-id]").count(),4);
      await p.locator("#navigate").evaluate(el=>el.click());
      await p.getByText("North Mill").waitFor();
      assert.equal(await p.locator("li").count(),2);
      await shot("suppliers");
      await p.getByText("All suppliers").click();
      assert.equal(await p.locator("li").count(),3);
      await p.getByText("Harbour Wholesale").click();
      await p.getByText("Payment 22").filter({visible:true}).waitFor();
      await shot("ledger");
      await p.getByText("← Suppliers").click();
      await p.getByText("City Supply").waitFor();
      await p.getByText("Harbour Wholesale").click();
      await p.getByText("Supplier payments",{exact:true}).click();
      await p.getByText("Payment form route").waitFor();
      assert.deepEqual(errors,[]);
      console.log(width,"passed");
    }
  } finally { await browser.close(); }
}
run().catch(error=>{console.error(error);process.exitCode=1});
