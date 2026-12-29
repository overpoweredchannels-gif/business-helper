(async () => {
  const { default: fs } = await import('node:fs');
  const { default: path } = await import('node:path');
  const { default: http } = await import('node:http');
  const { build } = await import('esbuild');
  const { default: postcss } = await import('postcss');
  const { default: tailwind } = await import('@tailwindcss/postcss');
  const { chromium } = await import('@playwright/test');
  const { default: assert } = await import('node:assert/strict');
  const root = path.resolve(__dirname, '..');
  const mode = process.argv[2] === 'before' ? 'before' : 'after';
  const output = path.join(__dirname, 'test-results', 'retail-pos-draft-validation');
  fs.mkdirSync(output, { recursive: true });
  const bundle = await build({
    entryPoints: [path.join(__dirname, 'fixtures/retail-pos.tsx')], bundle: true, write: false,
    platform: 'browser', format: 'iife', jsx: 'automatic',
    banner: { js: 'var process = { env: {} };' },
    define: {
      'process.env.NODE_ENV': '"development"',
      'process.env.NEXT_PUBLIC_SUPABASE_URL': '"https://example.invalid"',
      'process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY': '"fixture"',
    },
    plugins: [{ name: 'fixture-boundaries', setup(builder) {
      builder.onResolve({ filter: /^next\/(link|navigation)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      builder.onResolve({ filter: /lib\/supabase\/client$/ }, () => ({ path: 'supabase', namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({
        loader: 'js',
        contents: args.path === 'next/navigation'
          ? 'export const usePathname=()=>"/sales";export const useRouter=()=>({push:(url)=>location.assign(url)});'
          : args.path === 'supabase'
            ? 'export const supabase={auth:{signOut:async()=>{}}};'
            : 'import React from "react";export default function Link({href,children,...props}){return React.createElement("a",{href,...props},children);}',
        resolveDir: root,
      }));
    }}],
  });
  const css = await postcss([tailwind({ base: root })]).process(
    fs.readFileSync(path.join(root, 'src/app/globals.css'), 'utf8'),
    { from: path.join(root, 'src/app/globals.css') },
  );
  const server = http.createServer((request, response) => {
    if (request.url.startsWith('/bundle.js')) {
      response.setHeader('Content-Type', 'text/javascript'); response.end(bundle.outputFiles[0].text);
    } else if (request.url.startsWith('/styles.css')) {
      response.setHeader('Content-Type', 'text/css'); response.end(css.css + fs.readFileSync(path.join(root, 'src/app/workspace.css'), 'utf8'));
    } else {
      response.setHeader('Content-Type', 'text/html');
      response.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.POS_CHROME_PATH ? { executablePath: process.env.POS_CHROME_PATH } : {}) });
    for (const width of [360, 390, 768, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 850 }, isMobile: width < 640, hasTouch: width < 640 });
      const errors = [];
      let mobileRow;
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}/?long=1`);
      await page.waitForLoadState('networkidle');
      await page.getByRole('heading', { name: 'Retail POS test' }).waitFor();
      const helpClose = page.getByRole('button', { name: 'Close help' });
      if (await helpClose.isVisible().catch(() => false)) await helpClose.click();
      const viewport = await page.evaluate(() => ({ width: innerWidth, documentWidth: document.documentElement.scrollWidth }));
      if (mode === 'after') {
        assert.ok(viewport.documentWidth <= viewport.width + 1, `page overflows at ${width}px`);
        if (width < 640) {
          assert.equal(await page.locator('[data-pos-mobile-row]:visible').count(), 12, 'mobile basket rows are visible');
          assert.equal(await page.locator('[data-pos-desktop-table]:visible').count(), 0, 'desktop table is hidden on phones');
          mobileRow = page.locator('[data-pos-mobile-row]').first();
          const rowOverflow = await mobileRow.evaluate(element => element.scrollWidth > element.clientWidth + 1);
          assert.equal(rowOverflow, false, 'mobile basket row has no horizontal scroll');
        } else {
          assert.equal(await page.locator('[data-pos-desktop-table]:visible').count(), 1, 'desktop table remains visible');
          assert.equal(await page.locator('[data-pos-mobile-row]:visible').count(), 0, 'mobile rows are hidden');
        }
      }
      const screenshot = path.join(output, `pos-${mode}-${width}.png`);
      await page.screenshot({ path: screenshot, fullPage: true });
      console.log(`${mode} ${width}px: ${JSON.stringify(viewport)} screenshot=${screenshot}`);
      assert.deepEqual(errors, [], `${width}px browser errors`);

      if (mode === 'after' && mobileRow) {
          await mobileRow.locator('details').locator('summary').click();
          const row = mobileRow;
          for (const label of ['Unit for Test Box 1', 'Price for Test Box 1', 'Discount for Test Box 1']) {
            assert.ok(await row.getByRole(label.startsWith('Unit') ? 'combobox' : 'textbox', { name: label }).isVisible(), `${label} is available`);
          }
          assert.ok(await row.getByRole('button', { name: 'Remove Test Box 1' }).isVisible(), 'remove action is available');
          const productSearch = page.getByRole('combobox', { name: 'Product' });
          await productSearch.fill('SKU-12');
          const option = page.getByRole('option', { name: /Test Box 12/ });
          assert.ok(await option.evaluate(element => element.getBoundingClientRect().height >= 44), 'search suggestion meets the phone target');
          await productSearch.press('ArrowDown');
          await productSearch.press('Enter');
          await page.waitForFunction(() => ['data-pos-unit', 'data-pos-quantity'].some(key => document.activeElement?.getAttribute(key) === '12'), undefined, { timeout: 5000 });
          assert.equal(await page.locator('[data-pos-mobile-row]:visible').count(), 13, 'keyboard selection adds the product to the phone basket');
      }

      if (width <= 768) {
        const quantity = page.getByRole('textbox', { name: 'Quantity for Test Box 12' }).last();
        await quantity.focus();
        await page.setViewportSize({ width, height: 420 });
        await quantity.scrollIntoViewIfNeeded();
        const focusMetrics = await page.evaluate(() => {
          const focused = document.activeElement.getBoundingClientRect();
          const bar = (document.querySelector('[data-pos-payment-bar]') ?? document.querySelector('.sticky.bottom-2'))?.getBoundingClientRect();
          const overlap = bar ? Math.max(0, Math.min(focused.bottom, bar.bottom) - Math.max(focused.top, bar.top)) : 0;
          return { focusedTop: focused.top, focusedBottom: focused.bottom, viewportHeight: innerHeight, barTop: bar?.top ?? null, overlap };
        });
        console.log(`${mode} focused ${width}x420 keyboard-height simulation: ${JSON.stringify(focusMetrics)}`);
        if (mode === 'after') {
          assert.ok(focusMetrics.focusedTop >= 0 && focusMetrics.focusedBottom <= focusMetrics.viewportHeight, `${width}px focused quantity stays in the reduced viewport`);
          assert.equal(focusMetrics.overlap, 0, `${width}px payment bar does not cover the focused quantity`);
        }
        if (mode === 'after' && width === 360) await page.screenshot({ path: path.join(output, 'pos-after-360-keyboard-height.png') });
      }
      await page.close();
    }

    if (mode === 'after') {
      const page = await browser.newPage({ viewport: { width: 390, height: 850 }, isMobile: true, hasTouch: true });
      await page.goto(`http://127.0.0.1:${server.address().port}/?receipt-tax=1`);
      await page.waitForLoadState('networkidle');
      const helpClose = page.getByRole('button', { name: 'Close help' });
      if (await helpClose.isVisible().catch(() => false)) await helpClose.click();
      const barcode = page.getByRole('textbox', { name: 'Barcode' });
      await barcode.fill('001201');
      await barcode.press('Enter');
      const phoneRow = page.locator('[data-pos-mobile-row]').first();
      await phoneRow.locator('details > summary').click();
      await phoneRow.getByRole('textbox', { name: 'Discount for Test Box 1' }).fill('1.00');
      const payment = page.getByRole('textbox', { name: 'Cash received' });
      const save = page.getByRole('button', { name: 'Pay & Save' });
      const paymentTotal = page.locator('[data-pos-payment-bar] .retail-pos-total > div');
      const baseTotalText = await paymentTotal.innerText();
      const baseTotal = Number(baseTotalText.replace(/[^\d.]/g, ''));
      const formatMoney = value => new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
      const assertReceiptAmounts = async (receipt, expected) => {
        for (const [label, amount] of Object.entries(expected)) {
          const value = await receipt.getByText(label, { exact: true }).locator('xpath=..').locator('strong').innerText();
          assert.equal(Number(value.replace(/[^\d.]/g, '')), amount, `${label} matches the validated sale amounts`);
        }
      };
      assert.equal(baseTotal, 9.45, 'phone line discount and 5% tax are included before invoice discount');
      const phoneDiscountType = page.locator('[data-pos-invoice-discount-type]');
      await phoneDiscountType.selectOption('percent');
      const phonePercentDiscount = page.getByRole('textbox', { name: 'Total Bill Discount percentage' });
      await phonePercentDiscount.fill('100.01');
      assert.match(await paymentTotal.innerText(), /Unavailable/, 'phone rejects a percentage above 100 without showing a payable amount');
      assert.equal(await save.isDisabled(), true, 'phone invalid percentage cannot be saved');
      assert.ok(await page.getByRole('alert').filter({ hasText: /percentage cannot exceed 100/ }).isVisible(), 'phone explains why the percentage is invalid');
      await phonePercentDiscount.fill('10');
      const percentAmount = 0.90;
      const percentTotal = 8.51;
      const percentTotalText = await paymentTotal.innerText();
      assert.equal(Number(percentTotalText.replace(/[^\d.]/g, '')), percentTotal, 'phone percentage discount yields the expected payable total');
      assert.ok((await page.getByText(/Discount before tax:/).innerText()).includes(formatMoney(percentAmount)), 'phone shows the calculated percentage discount');
      await phoneDiscountType.selectOption('flat');
      const amountDiscount = page.getByRole('textbox', { name: 'Total Bill Discount amount' });
      await amountDiscount.fill('0.50');
      assert.equal(Number((await paymentTotal.innerText()).replace(/[^\d.]/g, '')), 8.93, 'phone amount discount recalculates tax and payable total');
      await phoneDiscountType.selectOption('percent');
      await page.getByRole('textbox', { name: 'Total Bill Discount percentage' }).fill('10');
      const totalText = await paymentTotal.innerText();
      const total = Number(totalText.replace(/[^\d.]/g, ''));
      assert.ok(Number.isFinite(total) && total > 0, `displayed total is usable: ${totalText}`);
      assert.ok(await page.getByText(/Leave blank to use the exact sale total/).isVisible(), 'blank cash clearly defaults to exact payment');
      assert.equal(await save.isDisabled(), false, 'blank cash can save at the exact total');
      await payment.fill('0');
      assert.equal(await save.isDisabled(), true, 'zero cash is insufficient');
      assert.ok(await page.getByText(/Cash short by/).isVisible(), 'zero cash shows a shortfall');
      assert.equal(await page.getByText(/Return to customer/).count(), 0, 'shortfall is never labeled as customer change');
      const insufficientCash = Math.max(0.01, Math.floor(total * 50) / 100);
      await payment.fill(String(insufficientCash));
      assert.equal(await save.isDisabled(), true, 'insufficient cash cannot save');
      const shortfallText = await page.getByText(/Cash short by/).innerText();
      assert.ok(shortfallText.includes(formatMoney(total - insufficientCash)), `insufficient cash displays the matching shortfall (total=${total}, cash=${insufficientCash}, rendered=${shortfallText})`);
      await payment.fill(String(total + 1));
      assert.equal(await save.isDisabled(), false, 'cash above the discounted total can save');
      assert.ok(await page.getByText(`Change due: ${formatMoney(1)}`).isVisible(), 'phone excess cash displays the matching change');
      await save.click();
      const receiptButton = page.getByRole('button', { name: 'Receipt for S-TEST-1', exact: true });
      await receiptButton.waitFor();
      await receiptButton.click();
      const dialog = page.getByRole('dialog', { name: /Receipt S-TEST-1/ });
      await dialog.waitFor();
      const receivedRow = dialog.getByText('Tendered', { exact: true }).locator('xpath=..');
      const changeRow = dialog.getByText('Change due', { exact: true }).locator('xpath=..');
      assert.ok((await receivedRow.innerText()).includes(formatMoney(total + 1)), 'phone receipt tender matches the cash input');
      assert.ok((await dialog.getByText('Total', { exact: true }).locator('xpath=..').innerText()).includes(totalText), 'receipt total matches the POS total');
      assert.ok((await changeRow.innerText()).includes(formatMoney(1)), 'phone receipt change matches the POS summary');
      await assertReceiptAmounts(dialog, {
        'Items subtotal': 10,
        'Line Discounts': 1,
        Subtotal: 9,
        'Invoice Discount': 0.9,
        'Tax (5%)': 0.41,
        Total: 8.51,
        Tendered: 9.51,
        'Change due': 1,
      });
      for (const button of await dialog.getByRole('button').all()) {
        const box = await button.boundingBox();
        assert.ok(box && box.height >= 44 && box.width >= 44, 'receipt dialog controls meet the mobile target');
      }
      await page.screenshot({ path: path.join(output, 'pos-after-390-receipt.png') });
      await dialog.getByRole('button', { name: 'Close' }).click();
      await barcode.fill('001202');
      await barcode.press('Enter');
      const excessBaseText = await page.locator('[data-pos-payment-bar] .retail-pos-total > div').innerText();
      const excessBase = Number(excessBaseText.replace(/[^\d.]/g, ''));
      await page.getByRole('textbox', { name: 'Total Bill Discount amount' }).fill('2.50');
      const excessTotal = Math.round((excessBase - 2.5) * 100) / 100;
      const excessTotalText = await page.locator('[data-pos-payment-bar] .retail-pos-total > div').innerText();
      assert.equal(Number(excessTotalText.replace(/[^\d.]/g, '')), excessTotal, 'phone amount discount yields the expected payable total');
      const excessCash = excessTotal + 2.5;
      const excessSave = page.getByRole('button', { name: 'Pay & Save' });
      await page.getByRole('textbox', { name: 'Cash received' }).fill(String(excessCash));
      assert.ok(await page.getByText(`Change due: ${formatMoney(2.5)}`).isVisible(), 'phone amount-discount cash summary displays change');
      await excessSave.click();
      const excessReceiptButton = page.getByRole('button', { name: 'Receipt for S-TEST-2', exact: true });
      await excessReceiptButton.waitFor();
      await excessReceiptButton.click();
      const excessDialog = page.getByRole('dialog', { name: /Receipt S-TEST-2/ });
      await excessDialog.waitFor();
      assert.ok((await excessDialog.getByText('Total', { exact: true }).locator('xpath=..').innerText()).includes(excessTotalText), 'excess receipt total matches the POS total');
      assert.ok((await excessDialog.getByText('Tendered', { exact: true }).locator('xpath=..').innerText()).includes(formatMoney(excessCash)), 'excess receipt amount matches the input');
      assert.ok((await excessDialog.getByText('Change due', { exact: true }).locator('xpath=..').innerText()).includes(formatMoney(2.5)), 'phone amount-discount receipt change matches cash input');
      await assertReceiptAmounts(excessDialog, {
        'Items subtotal': 10,
        'Line Discounts': 0,
        Subtotal: 10,
        'Invoice Discount': 2.5,
        'Tax (0%)': 0,
        Total: excessTotal,
        Tendered: excessCash,
        'Change due': 2.5,
      });
      await page.close();
      console.log('after phone UI: percentage/amount discounts, invalid percentage, cash shortfall/change, and discounted receipt total/tender/change passed');

      const draftPage = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const draftErrors = [];
      draftPage.on('pageerror', error => draftErrors.push(error.message));
      await draftPage.goto(`http://127.0.0.1:${server.address().port}/?draft=1`);
      await draftPage.waitForLoadState('networkidle');
      const draftHelpClose = draftPage.getByRole('button', { name: 'Close help' });
      if (await draftHelpClose.isVisible().catch(() => false)) await draftHelpClose.click();
      const draftQuantity = draftPage.locator('[data-pos-desktop-table] input[aria-label="Quantity for Test Box 1"]');
      const draftPrice = draftPage.locator('[data-pos-desktop-table] input[aria-label="Price for Test Box 1"]');
      const draftLineDiscount = draftPage.locator('[data-pos-desktop-table] input[aria-label="Discount for Test Box 1"]');
      const draftTotal = draftPage.locator('[data-pos-payment-bar] .retail-pos-total > div');
      const draftSave = draftPage.getByRole('button', { name: 'Pay & Save' });
      const basket = draftPage.locator('[data-pos-desktop-table]');
      await draftQuantity.fill('');
      await draftPage.waitForTimeout(100);
      assert.equal(await basket.count(), 1, 'clearing quantity keeps the basket mounted');
      assert.equal(await draftQuantity.inputValue(), '', 'empty quantity remains exactly as entered');
      assert.match(await draftTotal.innerText(), /Unavailable/, 'incomplete quantity does not display a zero total');
      assert.equal(await draftSave.isDisabled(), true, 'an incomplete quantity disables saving');
      await draftQuantity.fill('0.1251');
      assert.equal(await draftQuantity.inputValue(), '0.1251', 'unsupported precision remains visible while correcting it');
      assert.match(await draftTotal.innerText(), /Unavailable/);
      await draftQuantity.fill('0.125');
      assert.match(await draftTotal.innerText(), /10\.08/, '0.125 × 80.60 renders with SQL-compatible rounding');
      assert.equal(await draftSave.isDisabled(), false, 'correcting quantity restores save eligibility');
      await draftPrice.fill('');
      assert.match(await draftTotal.innerText(), /Unavailable/, 'cleared price makes the total unavailable');
      assert.equal(await draftSave.isDisabled(), true);
      await draftPrice.fill('80.60');
      const draftCash = draftPage.getByRole('textbox', { name: 'Cash received' });
      await draftCash.fill('10.001');
      assert.equal(await draftSave.isDisabled(), true, 'unsupported cash precision blocks saving');
      assert.ok(await draftPage.getByText(/Cash received must be non-negative and use up to two decimal places/).isVisible());
      await draftCash.fill('');
      assert.equal(await draftSave.isDisabled(), false, 'cleared cash keeps the explicit exact-total default');
      await draftLineDiscount.fill('10.09');
      assert.match(await draftTotal.innerText(), /Unavailable/, 'excess line discount never appears as a valid total');
      assert.equal(await draftSave.isDisabled(), true);
      await draftLineDiscount.fill('0');
      const invoiceDiscount = draftPage.locator('#pos-invoice-discount');
      await invoiceDiscount.fill('10.09');
      assert.match(await draftTotal.innerText(), /Unavailable/, 'invoice discount above subtotal is unavailable');
      assert.equal(await draftSave.isDisabled(), true);
      await invoiceDiscount.fill('0');
      assert.equal(await draftSave.isDisabled(), false, 'correcting both discounts restores saving');
      const discountType = draftPage.locator('[data-pos-invoice-discount-type]');
      await discountType.selectOption('percent');
      const percentDiscount = draftPage.getByRole('textbox', { name: 'Total Bill Discount percentage' });
      await percentDiscount.fill('10');
      assert.match(await draftTotal.innerText(), /9\.07/, '10% of 10.08 rounds to 1.01 and reduces the payable total');
      assert.match(await draftPage.getByText(/Discount before tax:/).innerText(), /1\.01/, 'the calculated discount is visible');
      await percentDiscount.fill('100.01');
      assert.match(await draftTotal.innerText(), /Unavailable/, 'discount over 100% never displays a payable total');
      assert.equal(await draftSave.isDisabled(), true, 'discount over 100% cannot be saved');
      await percentDiscount.fill('100');
      assert.match(await draftTotal.innerText(), /0\.00/, 'a 100% discount is valid');
      await discountType.selectOption('flat');
      await draftPage.getByRole('textbox', { name: 'Total Bill Discount amount' }).fill('1.00');
      assert.match(await draftTotal.innerText(), /9\.08/, 'flat discount uses the existing amount calculation');
      await draftPage.getByRole('textbox', { name: 'Total Bill Discount amount' }).fill('');
      await draftPage.locator('[data-pos-invoice-discount-type]').selectOption('percent');
      await draftPage.getByRole('textbox', { name: 'Total Bill Discount percentage' }).fill('10');
      assert.match(await draftTotal.innerText(), /9\.07/, 'desktop percentage discount preserves the rounded 0.125 × 80.60 line total');
      assert.match(await draftPage.getByText(/Discount before tax:/).innerText(), /1\.01/, 'desktop shows the calculated percentage discount');
      await draftLineDiscount.fill('0.08');
      assert.match(await draftTotal.innerText(), /9\.00/, 'desktop line discount is applied before the invoice discount');
      const desktopCash = draftPage.getByRole('textbox', { name: 'Cash received' });
      await desktopCash.fill('10.00');
      assert.ok(await draftPage.getByText(/Change due:.*1\.00/).isVisible(), 'desktop cash summary shows the matching change');
      await draftSave.click();
      const desktopReceiptButton = draftPage.getByRole('button', { name: 'Receipt for S-TEST-1', exact: true });
      await desktopReceiptButton.waitFor();
      await desktopReceiptButton.click();
      const desktopReceipt = draftPage.getByRole('dialog', { name: /Receipt S-TEST-1/ });
      await desktopReceipt.waitFor();
      await assertReceiptAmounts(desktopReceipt, {
        'Items subtotal': 10.08,
        'Line Discounts': 0.08,
        Subtotal: 10,
        'Invoice Discount': 1,
        'Tax (0%)': 0,
        Total: 9,
        Tendered: 10,
        'Change due': 1,
      });
      await draftPage.screenshot({ path: path.join(output, 'pos-after-1280-receipt.png') });
      await desktopReceipt.getByRole('button', { name: 'Close' }).click();
      const desktopBarcode = draftPage.getByRole('textbox', { name: 'Barcode' });
      await desktopBarcode.fill('001202');
      await desktopBarcode.press('Enter');
      const desktopBase = Number((await draftTotal.innerText()).replace(/[^\d.]/g, ''));
      await draftPage.getByRole('textbox', { name: 'Total Bill Discount amount' }).fill('2.50');
      const desktopAmountTotal = Math.round((desktopBase - 2.5) * 100) / 100;
      assert.equal(Number((await draftTotal.innerText()).replace(/[^\d.]/g, '')), desktopAmountTotal, 'desktop amount discount yields the expected payable total');
      await draftPage.getByRole('textbox', { name: 'Cash received' }).fill(String(desktopAmountTotal + 2.5));
      assert.ok(await draftPage.getByText(/Change due:.*2\.50/).isVisible(), 'desktop amount-discount cash summary shows matching change');
      await draftSave.click();
      const secondDesktopReceiptButton = draftPage.getByRole('button', { name: 'Receipt for S-TEST-2', exact: true });
      await secondDesktopReceiptButton.waitFor();
      await secondDesktopReceiptButton.click();
      const secondDesktopReceipt = draftPage.getByRole('dialog', { name: /Receipt S-TEST-2/ });
      await secondDesktopReceipt.waitFor();
      await assertReceiptAmounts(secondDesktopReceipt, {
        'Items subtotal': 10,
        'Line Discounts': 0,
        Subtotal: 10,
        'Invoice Discount': 2.5,
        'Tax (0%)': 0,
        Total: desktopAmountTotal,
        Tendered: desktopAmountTotal + 2.5,
        'Change due': 2.5,
      });
      await secondDesktopReceipt.getByRole('button', { name: 'Close' }).click();
      assert.deepEqual(draftErrors, [], 'draft editing produces no browser exceptions');
      await draftPage.close();

      const removePage = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const removeErrors = [];
      removePage.on('pageerror', error => removeErrors.push(error.message));
      await removePage.goto(`http://127.0.0.1:${server.address().port}/?remove=1`);
      await removePage.waitForLoadState('networkidle');
      const removeHelpClose = removePage.getByRole('button', { name: 'Close help' });
      if (await removeHelpClose.isVisible().catch(() => false)) await removeHelpClose.click();
      const preservedInvoiceDiscount = removePage.getByRole('textbox', { name: 'Invoice discount' });
      assert.match(await removePage.locator('[data-pos-payment-bar] .retail-pos-total > div').innerText(), /10\.00/);
      await removePage.getByRole('button', { name: 'Remove Test Box 2' }).click();
      assert.equal(await removePage.locator('[data-pos-desktop-table]').count(), 1, 'removing an item keeps the basket mounted');
      assert.equal(await removePage.locator('[data-pos-desktop-table] tbody tr').count(), 1, 'only the selected item is removed');
      assert.equal(await preservedInvoiceDiscount.inputValue(), '90.00', 'removal preserves the invoice discount text');
      assert.equal(await removePage.getByRole('textbox', { name: 'Price for Test Box 1' }).inputValue(), '40.00', 'removal preserves the remaining line price');
      assert.match(await removePage.locator('[data-pos-payment-bar] .retail-pos-total > div').innerText(), /Unavailable/);
      assert.equal(await removePage.getByRole('button', { name: 'Pay & Save' }).isDisabled(), true);
      await preservedInvoiceDiscount.fill('40.00');
      assert.match(await removePage.locator('[data-pos-payment-bar] .retail-pos-total > div').innerText(), /0\.00/);
      assert.deepEqual(removeErrors, [], 'item removal and invoice discount revalidation produce no browser exceptions');
      await removePage.close();

      const employeePage = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const heldEmployeeSale = {
        id: 'held-discounted-sale', savedAt: '2026-09-29T00:00:00.000Z', sale: {
          lines: [{ product_id: 'product-1', quantity: '1', selling_price: '80.60', discount: '', unit_mode: 'main' }],
          customerId: 'walk-in', date: '2026-09-29', paymentType: 'cash', discount: '10', discountType: 'percent', tax: '',
        },
      };
      await employeePage.addInitScript(({ key, held }) => localStorage.setItem(key, JSON.stringify([held])), {
        key: 'tradeos-pos-held-v1:synthetic-pos-test', held: heldEmployeeSale,
      });
      await employeePage.goto(`http://127.0.0.1:${server.address().port}/?employee=1`);
      await employeePage.waitForLoadState('networkidle');
      const employeeHelpClose = employeePage.getByRole('button', { name: 'Close help' });
      if (await employeeHelpClose.isVisible().catch(() => false)) await employeeHelpClose.click();
      await employeePage.getByText('Held sales (1)', { exact: true }).click();
      await employeePage.getByRole('button', { name: 'Resume' }).click();
      assert.equal(await employeePage.locator('[data-pos-invoice-discount-type]').count(), 0, 'employee cannot edit an owner-only invoice discount');
      assert.ok(await employeePage.getByRole('alert').filter({ hasText: /not available for this approval flow/ }).isVisible(), 'employee sees why the restored discounted draft is blocked');
      assert.match(await employeePage.locator('[data-pos-payment-bar] .retail-pos-total > div').innerText(), /Unavailable/, 'blocked restored draft does not show a misleading total');
      assert.equal(await employeePage.getByRole('button', { name: 'Send for approval' }).isDisabled(), true, 'employee cannot submit the restored discounted draft');
      await employeePage.close();
      console.log('after desktop UI: complete receipt summaries, tax, restored employee discount error, draft validation, and discount workflows passed');
    }
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
