/* eslint-disable @typescript-eslint/no-require-imports -- Standalone fixture runner. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { build } = require("esbuild");
const postcss = require("postcss");
const tailwind = require("@tailwindcss/postcss");
const { chromium, expect } = require("@playwright/test");const { attachDiagnostics, waitForFixture } = require("./fixture-wait.cjs");

const groups = [
  ["Analytics", ["profit-loss", "business-intelligence", "business-records", "market-intelligence"]],
  ["AI", ["ai-assistant"]],
];

async function walkthrough(browser, url, output) {
  const page = await browser.newPage({viewport:{width:1366,height:768}});
  await page.route("**/*",route=>route.request().url().startsWith(url)?route.continue():route.abort());
  const errors=[];page.on("pageerror",error=>errors.push(error.message));attachDiagnostics(page);
  await page.goto(url);await waitForFixture(page,".dashboard-v3-compact","dashboard-v3");
  const sidebar=page.locator(".hybrid-sidebar:visible");
  const canonical=id=>sidebar.locator(`[data-nav-id="${id}"] .aankh-nav-item`);
  const shortcut=id=>sidebar.locator(`[data-shortcut-id="${id}"] .aankh-nav-item`);
  const select=async id=>{const pin=shortcut(id);const item=await pin.count()?pin:canonical(id);await item.click();await expect(page.getByTestId("destination")).toHaveText(id);await expect(sidebar.locator(`[data-nav-id="${id}"],[data-shortcut-id="${id}"]`)).toHaveCount(1);await expect(item).toHaveAttribute("aria-current","page");await expect(sidebar.locator('[aria-current="page"]')).toHaveCount(1);};
  const home=async()=>{await canonical("dashboard").click();await expect(page.locator(".dashboard-v3-compact")).toBeVisible();};
  for(const [label,ids] of groups){
    const toggle=sidebar.locator(".hybrid-group-toggle").filter({hasText:label});
    if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
    for(const id of ids)await select(id);
    console.log(`User walkthrough — ${label}: ${ids.length} destinations`);
  }
  for (const id of ["sales", "customers", "employees", "inventory", "suppliers", "purchases", "supplier-payments", "supplier-ledger", "expenses", "setup-import", "business-settings"]) await select(id);
  for (const id of ["customer-credit", "customer-payments"]) await expect(canonical(id)).toHaveCount(0);
  await home();
  await shortcut("sales").click();
  await expect(page.getByTestId("destination")).toHaveText("sales");
  await sidebar.locator(".hybrid-group-toggle").filter({hasText:"Analytics"}).click();
  await shortcut("sales").click();
  await expect(shortcut("sales")).toHaveAttribute("aria-current","page");
  await sidebar.getByRole("button",{name:"Edit favourites"}).click();
  const customize=page.locator("dialog[data-workspace-customize][open]");
  await customize.getByRole("checkbox",{name:"Inventory",exact:true}).uncheck();
  await customize.getByRole("checkbox",{name:"Expenses",exact:true}).check();
  await page.screenshot({path:path.join(output,"1366x768-en-light-favourites.png")});
  await customize.getByRole("button",{name:"Done customizing",exact:true}).click();
  await expect(shortcut("expenses")).toBeVisible();
  await expect(shortcut("inventory")).toHaveCount(0);
  await page.reload();
  await expect(shortcut("expenses")).toBeVisible();
  const search=sidebar.getByRole("searchbox");
  await search.focus();
  await expect(sidebar.locator("[data-recent-shortcuts]")).toBeVisible();
  await search.fill("Profit");
  await expect(sidebar.locator(".hybrid-search-heading")).toBeVisible();
  await expect(sidebar.locator(".hybrid-group-toggle")).toHaveCount(0);
  await page.screenshot({path:path.join(output,"1366x768-en-light-search.png")});
  await search.press("Enter");
  await expect(page.getByTestId("destination")).toHaveText("profit-loss");
  await search.fill("no matching page 123");
  await expect(sidebar.getByRole("status")).toContainText("No matching pages");
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await page.keyboard.press("Control+k");
  const global=page.locator('input[data-help-id="header-search"]:visible');
  await expect(global).toBeFocused();
  await global.fill("Suppliers");
  await page.getByRole("option",{name:/Suppliers/}).click();
  await expect(page.getByTestId("destination")).toHaveText("suppliers");
  await home();
  for(const [i,id] of ["purchases","customer-payments","products","customers","inventory","sales"].entries()){
    await page.locator('[data-dashboard-widget="quick-actions"] button.aankh-action').nth(i).click();
    await expect(page.getByTestId("destination")).toHaveText(id);
    await home();
  }
  await page.getByRole("button",{name:"Quick sale",exact:true}).first().click();
  await expect(page.getByTestId("destination")).toHaveText("sales");
  await home();
  const recent=page.locator('[data-dashboard-widget="recent-activity"]');
  await recent.getByRole("button",{name:"Export CSV"}).click();
  await expect(page.locator("body")).toHaveAttribute("data-exported","true");
  await recent.getByRole("button",{name:"View all"}).click();
  const detail=page.locator(".v3-detail-dialog[open]");
  await expect(detail).toBeVisible();
  await expect(detail.locator('[data-dashboard-widget="recent-activity"] tbody tr')).toHaveCount(5);
  for(const [panel,widget] of [["Overview","kpi-receivables"],["Insights","business-health"],["Tools","quick-actions"],["Activity","recent-activity"],["All widgets","chart-top-products"]]){
    const tab=detail.getByRole("button",{name:panel,exact:true}).first();
    await tab.click();
    await expect(tab).toBeFocused();
    await expect(tab).toHaveAttribute("aria-pressed","true");
    await expect(detail.locator(`[data-dashboard-widget="${widget}"]`)).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
  await expect(recent.getByRole("button",{name:"View all"})).toBeFocused();
  // Use the actual appearance setting and language selector, not just initial CSS.
  await select("business-settings");
  await page.locator("main select").selectOption("dark");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await home();
  await page.getByRole("button",{name:"Select language"}).click();
  await page.getByRole("button",{name:/Urdu/}).click();
  await expect(page.locator("html")).toHaveAttribute("dir","rtl");
  const sideBox=await sidebar.boundingBox();
  assert.ok(sideBox.x>1000,"RTL sidebar must be on the right");
  await sidebar.getByRole("searchbox").fill("inventory");
  await sidebar.getByRole("searchbox").press("Enter");
  await expect(page.getByTestId("destination")).toHaveText("inventory");
  await home();
  await page.screenshot({path:path.join(output,"1366x768-ur-dark-switched.png")});
  await page.goto(url+"/?restricted=1");
  await expect(shortcut("expenses")).toHaveCount(0);
  await sidebar.getByRole("searchbox").fill("expenses");
  await expect(sidebar.getByRole("status")).toBeVisible();
  assert.deepEqual(errors,[]);
  await page.close();
  console.log("User walkthrough — shortcuts, recents, both searches, quick actions, detail panels, appearance, Urdu switch and restricted search passed");
}

(async () => {
  const root = path.resolve(__dirname, "..");
  const bundle = await build({ entryPoints:[path.join(__dirname,"fixtures/dashboard-v3.tsx")],bundle:true,outdir:"v3-fixture",loader:{".png":"dataurl"},write:false,platform:"browser",format:"iife",jsx:"automatic",banner:{js:"var process = {env:{}};"},define:{"process.env.NODE_ENV":'"development"',"process.env.NEXT_PUBLIC_SUPABASE_URL":'"https://example.invalid"',"process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY":'"local-v3-fixture"'}});
  const css = await postcss([tailwind({base:root})]).process(fs.readFileSync(path.join(root,"src/app/globals.css"),"utf8"),{from:path.join(root,"src/app/globals.css")});
  const output = path.join(__dirname,"test-results/dashboard-v3");
  fs.mkdirSync(output,{recursive:true});
  const server = http.createServer((req,res)=>{
    if(req.url==="/bundle.js"){res.setHeader("Content-Type","text/javascript");res.end(bundle.outputFiles.find(file=>file.path.endsWith(".js")).text);}
    else if(req.url==="/styles.css"){res.setHeader("Content-Type","text/css");res.end(css.css+fs.readFileSync(path.join(root,"src/app/workspace.css"),"utf8")+bundle.outputFiles.find(file=>file.path.endsWith(".css")).text);}
    else if(req.url==="/aankh-app-eye.png"){res.setHeader("Content-Type","image/png");res.end(fs.readFileSync(path.join(root,"public/aankh-app-eye.png")));}
    else {res.setHeader("Content-Type","text/html");res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');}
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try{
    browser=await chromium.launch({headless:true,...(process.env.POS_CHROME_PATH?{executablePath:process.env.POS_CHROME_PATH}:{}),args:["--no-sandbox","--disable-dev-shm-usage"]});
    const viewports=[[1366,768],[1440,900],[390,844],[360,800]];
    for(const [width,height] of viewports) for(const lang of ["en","ur"]) for(const theme of ["light","dark"]){
      const page=await browser.newPage({viewport:{width,height},isMobile:width<1024,hasTouch:width<1024});
      await page.route("**/*",route=>route.request().url().startsWith(url)?route.continue():route.abort());
      const errors=[];page.on("pageerror",error=>errors.push(error.message));attachDiagnostics(page);
      await page.goto(`${url}/?lang=${lang}&theme=${theme}`);
      await waitForFixture(page,".dashboard-v3-compact","dashboard-v3 matrix");
      await page.waitForTimeout(125);
      assert.equal(await page.locator("html").getAttribute("dir"),lang==="ur"?"rtl":"ltr");
      const metrics=await page.evaluate(()=>({w:document.documentElement.scrollWidth,h:document.documentElement.scrollHeight,innerW:innerWidth,innerH:innerHeight,aside:document.querySelector(".hybrid-sidebar")?.getBoundingClientRect().height,navScroll:document.querySelector(".hybrid-sidebar nav")?.scrollHeight,navClient:document.querySelector(".hybrid-sidebar nav")?.clientHeight,footerScroll:document.querySelector(".hybrid-sidebar .sidebar-footer")?.scrollHeight,footerClient:document.querySelector(".hybrid-sidebar .sidebar-footer")?.clientHeight}));
      console.log(`${width}x${height} ${lang}-${theme}`,metrics);
      await page.screenshot({path:path.join(output,`${width}x${height}-${lang}-${theme}.png`),animations:"disabled"});
      assert.ok(metrics.w<=width,`horizontal overflow at ${width} ${lang} ${theme}`);
      if(width>=1024){
        assert.ok(metrics.h<=height+1,`page overflow at ${width} ${lang} ${theme}`);
        const sidebar=page.locator(".hybrid-sidebar:visible");
        for (const group of await sidebar.locator(".hybrid-group-toggle").all()) {
          await group.click();
          const fit = await sidebar.evaluate(el=>({h:el.scrollHeight,client:el.clientHeight,navH:el.querySelector("nav").scrollHeight,navClient:el.querySelector("nav").clientHeight}));
          assert.ok(fit.h<=fit.client+1&&fit.navH<=fit.navClient+1,`group sidebar scroll ${width} ${lang} ${theme}: ${JSON.stringify(fit)}`);
        }
        const group=sidebar.locator(".hybrid-group-toggle").first();
        if(await group.getAttribute("aria-expanded")!=="true")await group.click();
        const fit=await sidebar.evaluate(el=>({h:el.scrollHeight,client:el.clientHeight,navH:el.querySelector("nav").scrollHeight,navClient:el.querySelector("nav").clientHeight}));
        assert.ok(fit.h<=fit.client+1&&fit.navH<=fit.navClient+1,`expanded sidebar scroll ${width} ${lang} ${theme}: ${JSON.stringify(fit)}`);
        await page.screenshot({path:path.join(output,`${width}x${height}-${lang}-${theme}-expanded.png`),animations:"disabled"});
        assert.ok(await sidebar.locator('[data-workspace-help-slot] button').isVisible(),"Help in sidebar");
        await page.locator(".v3-detail-nav button").last().click();
        const detail=page.locator(".v3-detail-dialog[open]");
        await detail.waitFor();
        assert.ok(await detail.locator('[data-dashboard-widget="business-health"]').isVisible());
        assert.ok(await detail.locator('[data-dashboard-widget="recent-activity"]').isVisible());
        if (width===1366) await page.screenshot({path:path.join(output,`${width}x${height}-${lang}-${theme}-detail.png`),animations:"disabled"});
        await page.keyboard.press("Escape");
        await detail.waitFor({state:"hidden"});
      } else {
        for(const button of await page.locator(".v3-mobile-tabs button").all()) assert.ok((await button.boundingBox()).height>=44);
        await page.locator(".v3-mobile-tabs button").nth(1).click();
        assert.ok(await page.locator('[data-dashboard-widget="recent-activity"]').isVisible());
        if(width===390) await page.screenshot({path:path.join(output,`${width}x${height}-${lang}-${theme}-activity.png`)});
        await page.locator(".v3-mobile-tabs button").nth(2).click();
        assert.ok(await page.locator('[data-dashboard-widget="business-health"]').isVisible());
        if(width===390) await page.screenshot({path:path.join(output,`${width}x${height}-${lang}-${theme}-insights.png`)});
        await page.evaluate(()=>window.scrollTo(0,500));
        const tabBounds=await page.locator(".v3-mobile-tabs").boundingBox();
        assert.ok(tabBounds.y>=54 && tabBounds.y<height-44,"mobile tabs stay reachable while scrolling");
        await page.locator(".v3-mobile-tabs button").nth(3).click();
        assert.ok(await page.locator('[data-dashboard-widget="quick-actions"]').isVisible());
        assert.equal(await page.evaluate(()=>window.scrollY),0,"changing mobile tabs returns to top");
        if(width===390) await page.screenshot({path:path.join(output,`${width}x${height}-${lang}-${theme}-tools.png`)});
        await page.locator(".v3-mobile-tabs button").first().click();
        await page.locator(".v3-detail-nav button").click();
        await expect(page.locator(".v3-mobile-tabs button").first()).toHaveAttribute("aria-pressed","true");
        await expect(page.locator('[data-dashboard-widget="business-health"]')).toBeVisible();
        if(width===390) await page.screenshot({path:path.join(output,`${width}x${height}-${lang}-${theme}-all-widgets.png`)});
        await page.getByRole("button",{name:lang==="ur"?"جائزے پر واپس جائیں":"Back to overview"}).click();
        await expect(page.locator(".v3-summary-grid")).toBeVisible();
        const dock=page.locator(".overview-dock:visible");
        const help=dock.locator(".v3-dock-help button");
        await expect(help).toBeVisible();
        const dockBox=await dock.boundingBox();
        assert.ok(dockBox.y>=height-86 && dockBox.width>=width-1,"Help and AI share a dedicated bottom bar");
        await help.click();
        const helpDialog=page.locator("dialog[data-app-help][open]");
        await expect(helpDialog).toBeVisible();
        await helpDialog.getByRole("button").first().click();
        await expect(helpDialog).toHaveCount(0);
        const ai=dock.locator('div:not(.v3-dock-help) > button[aria-expanded]').first();
        await ai.click();
        await expect(ai).toHaveAttribute("aria-expanded","true");
        const voice=dock.getByRole("button",{name:lang==="ur"?"صوتی حکم":"Voice Command"});
        await expect(voice).toBeVisible();
        await voice.click();
        await expect(page.getByTestId("destination")).toHaveText("ai-voice-operator");
        const returnHome=async()=>{
          await page.locator("header button[aria-expanded]").first().click();
          await page.locator('dialog.mobile-navigation[open] [data-nav-id="dashboard"] button').click();
          await expect(page.locator(".dashboard-v3-compact")).toBeVisible();
        };
        await returnHome();
        await ai.click();
        await dock.getByRole("button",{name:lang==="ur"?"اے آئی چیٹ":"AI Chat"}).click();
        await expect(page.getByTestId("destination")).toHaveText("ai-assistant");
        await returnHome();
        await page.locator("header button[aria-expanded]").first().click();
        const menu=page.locator("dialog.mobile-navigation[open]");
        await menu.waitFor();
        assert.ok((await menu.locator("aside").boundingBox()).width>=width-1,"full screen menu");
        await page.screenshot({path:path.join(output,`${width}x${height}-${lang}-${theme}-menu.png`),animations:"disabled"});
        for(const group of await menu.locator(".hybrid-group-toggle").all()){
          await group.click();
          await expect(menu.locator('.hybrid-group-toggle[aria-expanded="true"]')).toHaveCount(1);
          const children=group.locator("..").locator(".hybrid-children .aankh-nav-item");
          assert.ok(await children.count()>0);
          for(const child of await children.all()) assert.ok((await child.boundingBox()).height>=44);
        }
        const menuSearch=menu.getByRole("searchbox");
        await menuSearch.fill("expenses");
        await expect(menu.locator('[data-nav-id="expenses"]')).toBeVisible();
        await menuSearch.press("Escape");
        await expect(menuSearch).toHaveValue("");
        await expect(menu).toBeVisible();
        await page.keyboard.press("Escape");
        await menu.waitFor({state:"hidden"});
        await page.locator("header button[aria-expanded]").first().click();
        await menu.locator('[data-shortcut-id="inventory"] button').click();
        await menu.waitFor({state:"hidden"});
        await expect(page.getByTestId("destination")).toHaveText("inventory");
        await page.locator("header button[aria-expanded]").first().click();
        await menu.locator('[data-nav-id="dashboard"] button').click();
        await expect(page.locator(".dashboard-v3-compact")).toBeVisible();
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
    console.log("Dashboard v3 viewport/language/theme matrix passed");
    await walkthrough(browser,url,output);
  }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
