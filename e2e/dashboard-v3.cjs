/* eslint-disable @typescript-eslint/no-require-imports -- Standalone fixture runner. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { build } = require("esbuild");
const postcss = require("postcss");
const tailwind = require("@tailwindcss/postcss");
const { chromium } = require("@playwright/test");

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
      const errors=[]; page.on("pageerror",error=>errors.push(error.message));
      await page.goto(`${url}/?lang=${lang}&theme=${theme}`);
      await page.locator(".dashboard-v3-compact").waitFor();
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
        await sidebar.locator(".hybrid-group-toggle").nth(1).click();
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
        await page.locator(".v3-mobile-tabs button").nth(3).click();
        assert.ok(await page.locator('[data-dashboard-widget="quick-actions"]').isVisible());
        if(width===390) await page.screenshot({path:path.join(output,`${width}x${height}-${lang}-${theme}-tools.png`)});
        await page.locator(".v3-mobile-tabs button").first().click();
        await page.locator("header button[aria-expanded]").first().click();
        const menu=page.locator("dialog.mobile-navigation[open]");
        await menu.waitFor();
        assert.ok((await menu.locator("aside").boundingBox()).width>=width-1,"full screen menu");
        await page.screenshot({path:path.join(output,`${width}x${height}-${lang}-${theme}-menu.png`),animations:"disabled"});
        await page.keyboard.press("Escape");
        await menu.waitFor({state:"hidden"});
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
    console.log("Dashboard v3 viewport/language/theme matrix passed");
  }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
