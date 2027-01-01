/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS browser runner. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { build } = require('esbuild');
const postcss = require('postcss');
const tailwind = require('@tailwindcss/postcss');
const { chromium, expect } = require('@playwright/test');

(async () => {
  const root = path.resolve(__dirname, '..');
  const bundle = await build({ entryPoints: [path.join(__dirname, 'fixtures/navigation.tsx')], bundle: true, outdir: 'navigation-fixture', loader: { '.png': 'dataurl' }, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', banner: { js: 'var process = { env: {} };' }, define: { 'process.env.NODE_ENV': '"development"', 'process.env.NEXT_PUBLIC_SUPABASE_URL': '"https://example.invalid"', 'process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY': '"local-navigation-fixture"' } });
  const css = await postcss([tailwind({ base: root })]).process(fs.readFileSync(path.join(root, 'src/app/globals.css'), 'utf8'), { from: path.join(root, 'src/app/globals.css') });
  const output = path.join(__dirname, 'test-results/navigation');
  fs.mkdirSync(output, { recursive: true });
  const server = http.createServer((req, res) => {
    if (req.url === '/bundle.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(bundle.outputFiles.find(file => file.path.endsWith('.js')).text); }
    else if (req.url === '/styles.css') { res.setHeader('Content-Type', 'text/css'); res.end(css.css + fs.readFileSync(path.join(root, 'src/app/workspace.css'), 'utf8') + bundle.outputFiles.find(file => file.path.endsWith('.css')).text); }
    else if (req.url === '/aankh-app-eye.png') { res.setHeader('Content-Type', 'image/png'); res.end(fs.readFileSync(path.join(root, 'public/aankh-app-eye.png'))); }
    else { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.POS_CHROME_PATH ? { executablePath: process.env.POS_CHROME_PATH } : {}) });
    for (const width of [1366, 375]) {
      const page = await browser.newPage({viewport:{width,height:width === 375 ? 812 : 768}});
      page.setDefaultTimeout(6000);
      await page.addInitScript(() => localStorage.setItem('tradeos-tutorial-opt-out:fixture','1'));
      await page.goto(`http://127.0.0.1:${server.address().port}/?layout=1#sales`);
      const shot = name => page.screenshot({path:path.join(output,width+'-'+name+'.png'),animations:'disabled'});
      const sidebar = page.locator('.aankh-sidebar:visible');
      if (width === 375) await page.getByRole('button',{name:'Open navigation menu'}).click();
      await sidebar.locator('.hybrid-help button').waitFor();
      await shot('sidebar');
      for (const selector of ['[data-shortcut-id="sales"] span','[data-shortcut-id="inventory"] span','.workspace-credit bdi','.hybrid-help button']) {
        const item = sidebar.locator(selector).first();
        await expect(item).toBeVisible();
        assert.ok(await item.evaluate(el=>{
          const rect=el.getBoundingClientRect(), parent=el.closest('button').getBoundingClientRect();
          return el.scrollWidth<=el.clientWidth+1 && rect.right<=parent.right+1 && rect.left>=parent.left-1 && rect.bottom<=innerHeight;
        }),width+' clipped '+selector);
      }
      if (width === 375) await page.keyboard.press('Escape');
      else {
        await sidebar.getByRole('button',{name:'Collapse sidebar'}).click();
        await page.waitForFunction(()=>document.querySelector('.aankh-sidebar').getBoundingClientRect().width===72);
        await shot('collapsed');
        await expect(sidebar.locator('.workspace-credit svg')).toBeVisible();
      }
      for (const label of ['Barcode','Find product','Customer']) {
        const input=page.locator('.sales-workspace label').filter({hasText:label}).locator('input');
        await input.evaluate(el=>el.scrollIntoView({block:'start'}));
        const top=(await page.locator('.sales-workspace').getByText(label,{exact:true}).boundingBox()).y;
        const header=await page.locator('.aankh-workspace-header').boundingBox();
        assert.ok(top>=0 && top>=header.y+header.height-1,width+' obscured '+label);
        if(label==='Barcode') await shot('sales-scroll');
      }
      console.log(width,'PASS favourites, footer, Sales label clearance');
      await page.close();
    }
    for (const width of [360, 390, 768, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 850 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}`);
      const nav = page.getByRole('navigation', { name: 'Main navigation' });
      await nav.waitFor();
      const expectedGroups = [];
      assert.equal(await nav.locator('.aankh-nav-group').count(), expectedGroups.length);
      assert.deepEqual(await nav.locator('.hybrid-group-toggle .hybrid-nav-label').allTextContents(), expectedGroups);
      const ids = new Set();
      for (const row of await nav.locator('.hybrid-standalone [data-nav-id], .hybrid-direct [data-nav-id]').all()) {
        ids.add(await row.getAttribute('data-nav-id'));
        const destination = row.locator('button.aankh-nav-item');
        await destination.click();
        assert.equal(await destination.getAttribute('aria-current'), 'page');
        assert.ok((await destination.boundingBox()).height >= (width >= 1024 ? 24 : 44));
      }
      for (const group of await nav.locator('.hybrid-group-toggle').all()) {
        if (await group.getAttribute('aria-expanded') !== 'true') await group.click();
        const rows = group.locator('..').locator('[data-nav-id]');
        for (const row of await rows.all()) {
          const id = await row.getAttribute('data-nav-id');
          ids.add(id);
          const destination = row.locator('button.aankh-nav-item');
          await destination.click();
          assert.equal(await destination.getAttribute('aria-current'), 'page');
          assert.ok((await destination.boundingBox()).height >= (width >= 1024 ? 24 : 44));
        }
      }
      for(const row of await nav.locator('[data-shortcut-id]').all())ids.add(await row.getAttribute('data-shortcut-id'));assert.equal(ids.size, 17, 'one hidden destination excluded; all others reachable');
      await nav.locator('[data-shortcut-id="inventory"] button').click();
      assert.equal(await nav.locator('[data-shortcut-id="inventory"] button').getAttribute('aria-current'), 'page');
      assert.equal(await nav.locator('[data-nav-id="brands"]').count(), 0);
      const search = page.getByRole('searchbox', { name: 'Find a page' });
      await search.fill('Settings');
      await nav.locator('[data-nav-id="business-settings"] button.aankh-nav-item, [data-shortcut-id="business-settings"] button.aankh-nav-item').click();
      await search.fill('');
      assert.ok(await nav.locator('[data-nav-id="business-settings"] button.aankh-nav-item, [data-shortcut-id="business-settings"] button.aankh-nav-item').isVisible(), 'selected group is open after clearing search');
      await search.fill('no-such-page');
      assert.ok(await nav.getByRole('status').isVisible());
      await search.fill('');
      await page.getByText('Customize your workspace', { exact: true }).click();
      const editor=page.locator('dialog[data-workspace-customize][open]');
      assert.ok(await editor.locator('[data-customize-id="inventory"]').isVisible(), 'hidden permitted pages remain customizable');
      assert.equal(await nav.locator('.aankh-nav-group').count(), expectedGroups.length, 'editing never flattens the sidebar');
      assert.deepEqual(await nav.locator('.hybrid-group-toggle .hybrid-nav-label').allTextContents(), expectedGroups);
      await page.getByRole('button', { name: 'Done customizing' }).click();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal page overflow');
      for (const summary of await nav.locator('summary').all()) assert.ok((await summary.boundingBox()).height >= 44);
      await page.screenshot({ path: path.join(output, `navigation-${width}.png`), fullPage: true });
      await page.goto(`http://127.0.0.1:${server.address().port}/?restricted=1`);
      await page.getByRole('searchbox', { name: 'Find a page' }).fill('settings');
      assert.equal(await page.locator('[data-nav-id="business-settings"]').count(), 0, 'search never adds an ungranted destination');
      assert.deepEqual(errors, []);
      await page.close();
      console.log(`Navigation ${width}px passed`);
    }

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const mobileErrors = [];
    mobile.on('pageerror', error => mobileErrors.push(error.message));
    await mobile.goto(`http://127.0.0.1:${server.address().port}/?layout=1`);
    const opener = mobile.getByRole('button', { name: 'Open navigation menu' });
    const dialog = mobile.getByRole('dialog', { name: 'Navigation menu' });

    await opener.click();
    await dialog.waitFor({ state: 'visible' });
    assert.equal(await opener.getAttribute('aria-expanded'), 'true');
    await mobile.screenshot({ path: path.join(output, 'owner-shell-drawer.png'), animations: 'disabled' });
    assert.equal((await dialog.locator('aside').boundingBox()).width, 390);
    assert.ok(await dialog.locator('aside').evaluate(el => el.scrollWidth <= el.clientWidth));
    const close = dialog.getByRole('button', { name: 'Close navigation menu' });
    assert.equal(await mobile.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Close navigation menu', 'opening places focus on the dialog close button');
    await mobile.keyboard.press('Shift+Tab');
    assert.ok(await dialog.evaluate(element => element.contains(document.activeElement)), 'Shift+Tab remains inside the modal dialog');
    await mobile.keyboard.press('Tab');
    assert.equal(await mobile.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Close navigation menu', 'Tab wraps to the first dialog control');
    await mobile.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await opener.getAttribute('aria-expanded'), 'false');
    assert.equal(await mobile.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Open navigation menu', 'Escape restores focus to the opener');

    const more = mobile.getByRole('button', { name: 'More', exact: true });
    await more.click();
    assert.equal(await more.getAttribute('aria-expanded'), 'true');
    await close.click();
    await dialog.waitFor({ state: 'hidden' });
    assert.ok(await more.evaluate(element => document.activeElement === element), 'close button restores focus to More');

    await opener.click();
    const nav = dialog.getByRole('navigation', { name: 'Main navigation' });
    await nav.locator('[data-shortcut-id="inventory"] button').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await opener.getAttribute('aria-expanded'), 'false', 'choosing a destination closes the mobile menu');
    assert.equal(await mobile.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Open navigation menu', 'destination selection restores focus to the opener');
    await opener.click();
    await dialog.getByRole('button', { name: 'Fixture Workspace' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await mobile.getByRole('button', { name: 'Sign out' }).waitFor();
    await mobile.keyboard.press('Control+k');
    const mobileSearch = mobile.getByRole('combobox', { name: 'Search sections and products' });
    await mobileSearch.waitFor();
    assert.ok(await mobileSearch.evaluate(element => document.activeElement === element));
    assert.deepEqual(mobileErrors, []);
    const compact = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await compact.goto(`http://127.0.0.1:${server.address().port}/?layout=1`);
    const desktopSidebar = compact.locator('.aankh-sidebar:visible');
    assert.equal(Math.round((await desktopSidebar.boundingBox()).width), 252);
    assert.deepEqual(await desktopSidebar.locator('[data-nav-id]').evaluateAll(rows => rows.map(row => row.dataset.navId)),
['dashboard','customers','employees','suppliers','purchases','supplier-payments','supplier-ledger','expenses','profit-loss','business-records','ai-assistant','setup-import','business-settings']);
    const analytics = desktopSidebar.getByRole('button', {name:'Analytics', exact:true});
    assert.ok(await desktopSidebar.getByRole('button', {name:'Export Business Records', exact:true}).isVisible());
    await analytics.click();
    assert.equal(await analytics.getAttribute('aria-current'), 'page');
    await compact.getByRole('banner').getByRole('button', { name: 'Notifications', exact: true }).click();
    await compact.getByRole('button', { name: 'Inventory notice' }).click();
    assert.equal(await desktopSidebar.locator('[data-shortcut-id="inventory"] button.aankh-nav-item').getAttribute('aria-current'), 'page');
    await desktopSidebar.getByRole('button', { name: 'About & support' }).click();
    await compact.locator('dialog[data-workspace-customize][open]').getByRole('link', { name: 'Website' }).waitFor();
    await compact.locator('dialog[data-workspace-customize][open]').locator('.workspace-customize-done').click();
    await compact.screenshot({ path: path.join(output, 'owner-shell-desktop.png') });
    await desktopSidebar.getByText('Customize your workspace', { exact: true }).click();
    const editor=compact.locator('dialog[data-workspace-customize][open]');
    await editor.getByRole('button', { name: 'Display',exact:true }).click();
    await editor.getByLabel('Suggested zoom ratio').selectOption('80');
    await editor.getByRole('button', { name: 'Okay', exact: true }).click();
    assert.equal(await compact.evaluate(() => document.documentElement.style.getPropertyValue('--app-scale')), '0.8');
    assert.ok((await desktopSidebar.locator('[data-shortcut-id="inventory"] button').boundingBox()).height >= 24, 'reducing workspace zoom preserves sidebar hit areas');
    await editor.getByLabel('Suggested zoom ratio').selectOption('100');
    await editor.getByRole('button', { name: 'Okay', exact: true }).click();
    await editor.locator('.workspace-customize-done').click();
    await desktopSidebar.getByRole('button', { name: 'Collapse sidebar' }).click();
    await compact.waitForFunction(() => document.querySelector('.aankh-sidebar').getBoundingClientRect().width === 72);
    assert.equal(await desktopSidebar.locator('[data-nav-id]').count(), 15);
    const employeeIcon=desktopSidebar.locator('[data-nav-id="employees"] button');
    await employeeIcon.hover();
    await expect(compact.getByRole('tooltip')).toHaveText('Employees');
    await employeeIcon.focus();
    await expect(compact.getByRole('tooltip')).toHaveText('Employees');
    await employeeIcon.click();
    await expect(employeeIcon).toHaveAttribute('aria-current','page');
    assert.ok(await desktopSidebar.locator('nav').evaluate(el => el.scrollWidth <= el.clientWidth));
    await desktopSidebar.getByRole('button', {name:'Customize your workspace'}).click();
    await editor.getByRole('button', { name: 'Display',exact:true }).click();
    assert.ok(await editor.getByLabel('Suggested zoom ratio').isVisible());
    await editor.locator('.workspace-customize-done').click();
    await desktopSidebar.getByRole('button', { name: 'Expand sidebar' }).click();
    await compact.waitForFunction(() => document.querySelector('.aankh-sidebar').getBoundingClientRect().width === 252);
    await compact.keyboard.press('Meta+k');
    const desktopSearch = compact.getByRole('combobox', { name: 'Search sections and products' });
    assert.ok(await desktopSearch.evaluate(element => document.activeElement === element));
    await desktopSearch.fill('fixture product');
    await compact.getByRole('option', { name: 'Fixture product' }).waitFor();
    await desktopSearch.press('Enter');
    assert.equal(await desktopSidebar.locator('[data-nav-id="products"]').count(), 0, 'products live inside Inventory, not sidebar');
    await compact.goto(`http://127.0.0.1:${server.address().port}/?layout=1&restricted=1`);
    await desktopSidebar.getByRole('button', { name: 'Collapse sidebar' }).click();
    assert.equal(await desktopSidebar.locator('[data-nav-id]').count(), 3);
    assert.equal(await desktopSidebar.locator('[data-nav-id="business-settings"]').count(), 0);
    await compact.setViewportSize({ width: 1366, height: 480 });
    assert.equal(await desktopSidebar.locator('nav').evaluate(el => getComputedStyle(el).overflowY), 'visible',
      'short screens scroll the whole sidebar instead of trapping the list');
    await compact.close();
    await mobile.screenshot({ path: path.join(output, 'navigation-mobile-menu-closed.png'), fullPage: true });
    await mobile.close();
    console.log('Mobile navigation dialog, focus, close paths, and destination selection passed');
  } finally { if (browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
