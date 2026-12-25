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
const account = { id: "123e4567-e89b-12d3-a456-426614174000", accountType: "jazzcash", displayName: "Shop JazzCash", currency: "PKR" };
const request = async () => Response.json({ accounts: [account] });
let posted = [];
function Fixture() {
  const [open,setOpen] = useState(false);
  const [printed,setPrinted] = useState(false);
  return <><label><input type="checkbox" checked={open} onChange={e => setOpen(e.target.checked)} />Multiple payment</label>
    {open && <InvoiceMultiplePayment request={request} currency="PKR" total="100" busy={false}
      onChange={(parts,error) => { if (!error) posted = parts; }}
      onSave={() => setPrinted(true)} onPrint={() => setPrinted(true)} />}
    {printed && <output><InvoicePaymentBreakdown value={posted}/></output>}</>;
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
    await page.locator("output").waitFor();
    assert.match(await page.locator("output").textContent(), /Cash 60.*Shop JazzCash 40/);
    console.log("Invoice keyboard flow passed: toggle, saved methods, exact total, Save and Print, and history breakdown.");
  } finally {
    await browser?.close();
    server.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
