/* eslint-disable @typescript-eslint/no-require-imports -- standalone fixture runner */
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { build } = require("esbuild");
const { chromium } = require("playwright");

const source = `
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { InvoiceMultiplePayment, InvoicePaymentBreakdown } from "./src/components/settings/InvoiceMultiplePayment";
import { LocalStorageLocalPurchasesBackend, newLocalPurchaseRow } from "./src/lib/offline/local-purchases";
const scope = "fixture-org:fixture-owner";
const request = () => fetch("/accounts");
let posted = [];
function Fixture() {
  const [open,setOpen] = useState(false);
  const [printed,setPrinted] = useState(false);
  const [pending,setPending] = useState(null);
  const store = new LocalStorageLocalPurchasesBackend();
  return <><label><input type="checkbox" checked={open} onChange={e => setOpen(e.target.checked)} />Multiple payment</label>
    {open && <InvoiceMultiplePayment request={request} scope={scope} currency="PKR" total="100" busy={false}
      onChange={(parts,error) => { if (!error) posted = parts; }}
      onSave={async () => {
        const row = await store.upsert(scope, newLocalPurchaseRow({ payment_parts: posted }, "test-purchase"));
        setPending(row.input.payment_parts);
      }} onPrint={() => setPrinted(true)} />}
    <button onClick={async () => setPending((await store.list(scope))[0]?.input.payment_parts)}>Load pending history</button>
    {printed && <output aria-label="Printed invoice"><InvoicePaymentBreakdown value={posted}/></output>}
    {pending && <output aria-label="Pending purchase"><InvoicePaymentBreakdown value={pending}/></output>}</>;
}
createRoot(document.getElementById("root")).render(<Fixture/>);
`;

async function main() {
  const bundle = await build({
    stdin: { contents: source, loader: "tsx", resolveDir: path.resolve(__dirname, "..") },
    write: false, bundle: true, jsx: "automatic", platform: "browser",
    banner: { js: "var process={env:{}};" },
    define: { "process.env.NEXT_PUBLIC_SUPABASE_URL": '"http://127.0.0.1:1"',
      "process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY": '"fixture-only"', "process.env.NODE_ENV": '"production"' },
  });
  const server = http.createServer((req, res) => {
    if (req.url === "/bundle.js") {
      res.setHeader("Content-Type", "text/javascript");
      res.end(bundle.outputFiles[0].text);
    } else if (req.url === "/accounts") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ accounts: [{ id: "123e4567-e89b-12d3-a456-426614174000", accountType: "jazzcash", displayName: "Shop JazzCash", currency: "PKR", openingBalance: "12345", accountNumber: "3241543351" }] }));
    } else res.end('<div id="root"></div><script src="/bundle.js"></script>');
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Space");
    await page.getByRole("button", { name: "Shop JazzCash" }).waitFor();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await page.keyboard.type("60");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.keyboard.type("50");
    assert.match(await page.getByRole("status").textContent(), /Overpaid 10/);
    await page.keyboard.press("Control+a");
    await page.keyboard.type("40");
    assert.match(await page.getByRole("status").textContent(), /Remaining 0/);
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Save and print invoice");
    await page.keyboard.press("Enter");
    const receipt = page.getByLabel("Printed invoice");
    assert.match(await receipt.textContent(), /Cash 60.*Shop JazzCash 40/);
    const cached = await page.evaluate(() => localStorage.getItem("aankh:invoice-payment-options:v1:fixture-org:fixture-owner"));
    assert.doesNotMatch(cached, /12345|3241543351/);
    await page.getByRole("checkbox").uncheck();
    await page.context().setOffline(true);
    await page.getByRole("checkbox").check();
    await page.getByText(/Using saved payment methods/).waitFor();
    await page.getByRole("textbox", { name: "Cash amount (PKR)", exact: true }).fill("30");
    const savedMethod = page.getByRole("textbox", { name: "Shop JazzCash amount (PKR)", exact: true });
    await savedMethod.fill("69.99");
    assert.match(await page.getByRole("status").first().textContent(), /Remaining 0.01/);
    await savedMethod.fill("70");
    await savedMethod.press("Enter");
    await page.keyboard.press("Enter");
    const purchase = page.getByLabel("Pending purchase");
    assert.match(await purchase.textContent(), /Cash 30.*Shop JazzCash 70/);
    await page.context().setOffline(false);
    await page.reload();
    await page.getByRole("button", { name: "Load pending history" }).click();
    assert.match(await purchase.textContent(), /Cash 30.*Shop JazzCash 70/);
    console.log("Chromium invoice fixture passed: keyboard Save and Print, exact totals, masked account cache, offline purchase save and history after reload.");
  } finally {
    await browser?.close();
    server.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
