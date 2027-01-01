/* eslint-disable @typescript-eslint/no-require-imports -- Standalone fixture runner. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { build } = require("esbuild");
const postcss = require("postcss");
const tailwind = require("@tailwindcss/postcss");
const { chromium, expect } = require("@playwright/test");
const { attachDiagnostics, waitForFixture } = require("./fixture-wait.cjs");
const presets = (process.env.ALIGNMENT_PRESETS || "50,60,70,80,90,100,110,125,150,175,200").split(",").map(Number);
const root = path.resolve(__dirname,"..");
const out = path.join(__dirname,"test-results/workspace-alignment");
const metrics = page => page.evaluate(() => {
  const root=document.documentElement;
  const sidebar=[...document.querySelectorAll(".hybrid-sidebar")].find(x=>x.getClientRects().length);
  const nav=sidebar?.querySelector("nav");
  const footer=sidebar?.querySelector("footer");
  const dlg=document.querySelector("dialog[data-workspace-customize][open]");
  const b=el=>{if(!el)return null;const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom,scrollW:el.scrollWidth,clientW:el.clientWidth,scrollH:el.scrollHeight,clientH:el.clientHeight};};
  return {w:root.scrollWidth,h:root.scrollHeight,innerW:innerWidth,innerH:innerHeight,sidebar:b(sidebar),nav:b(nav),footer:b(footer),dialog:b(dlg),dialogBody:b(dlg?.querySelector(".workspace-customize-body")),global:document.querySelector(".aankh-global-footer")?.getClientRects().length,header:b(document.querySelector(".aankh-workspace-header")),rootSize:getComputedStyle(root).fontSize};
});
async function main(){
  fs.mkdirSync(out,{recursive:true});
  const bundle=await build({entryPoints:[path.join(__dirname,"fixtures/dashboard-v3.tsx")],bundle:true,outdir:"workspace-fixture",loader:{".png":"dataurl"},write:false,platform:"browser",format:"iife",jsx:"automatic",banner:{js:"var process = {env:{}};"},define:{"process.env.NODE_ENV":'"development"',"process.env.NEXT_PUBLIC_SUPABASE_URL":'"https://example.invalid"',"process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY":'"fixture-only"'}});
  const css=await postcss([tailwind({base:root})]).process(fs.readFileSync(path.join(root,"src/app/globals.css"),"utf8"),{from:path.join(root,"src/app/globals.css")});
  const server=http.createServer((req,res)=>{
    if(req.url==="/bundle.js"){res.setHeader("Content-Type","text/javascript");res.end(bundle.outputFiles.find(x=>x.path.endsWith(".js")).text);}
    else if(req.url==="/styles.css"){res.setHeader("Content-Type","text/css");res.end(css.css+fs.readFileSync(path.join(root,"src/app/workspace.css"),"utf8")+bundle.outputFiles.find(x=>x.path.endsWith(".css")).text);}
    else if(req.url==="/aankh-app-eye.png"){res.setHeader("Content-Type","image/png");res.end(fs.readFileSync(path.join(root,"public/aankh-app-eye.png")));}
    else {res.setHeader("Content-Type","text/html");res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');}
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const url="http://127.0.0.1:"+server.address().port;
  const browser=await chromium.launch({headless:true,...(process.env.POS_CHROME_PATH?{executablePath:process.env.POS_CHROME_PATH}:{}),args:["--no-sandbox","--disable-dev-shm-usage"]});
  const failures=[];
  try{
    for(const [width,height] of [[1366,768],[1440,900],[1144,557],[390,844],[360,800]]) for(const lang of ["en","ur"]) for(const theme of ["light","dark"]){
      const page=await browser.newPage({viewport:{width,height},isMobile:width<1024,hasTouch:width<1024,reducedMotion:"reduce"});
      await page.route("**/*",r=>r.request().url().startsWith(url)?r.continue():r.abort());
      const errors=[];page.on("pageerror",e=>errors.push(e.message));attachDiagnostics(page);
      await page.goto(url+"/?lang="+lang+"&theme="+theme+"&helpIcons=1&name=UMAIR%20ABID");
      await waitForFixture(page,".dashboard-v3-compact","workspace-alignment");
      const name=width+"-"+lang+"-"+theme;
      const sidebar=page.locator(".hybrid-sidebar:visible");
      const mobile=width<1024;
      for(const zoom of presets){
        await page.evaluate(z=>{document.documentElement.style.setProperty("--app-scale",String(z/100));localStorage.setItem("tradeos_display_zoom",String(z/100));},zoom);
        await page.waitForTimeout(40);
        const m=await metrics(page);
        if(m.w>width+1 || m.header.scrollW>m.header.clientW+1 || m.global!==0) failures.push({name,zoom,stage:"home",m});
        if(await page.locator('.aankh-dashboard [data-context-help-target], .aankh-workspace-header [data-context-help-target], .hybrid-footer [data-context-help-target]').count()) failures.push({name,zoom,stage:"redundant help marks"});
        if(zoom===100||zoom===125) await page.screenshot({path:path.join(out,name+"-"+zoom+"-home.png"),animations:"disabled"});
        if(mobile) {
          await page.evaluate(()=>window.scrollTo(0,500));
          const sticky=await page.evaluate(()=>({header:document.querySelector(".aankh-workspace-header").getBoundingClientRect().bottom,tabs:document.querySelector(".v3-mobile-tabs").getBoundingClientRect().top}));
          if(sticky.tabs<sticky.header-1) failures.push({name,zoom,stage:"sticky tabs",sticky});
          if(zoom===200) {
            // Force a synchronous intrinsic-height change while scrolled. The
            // previous measured-offset implementation overlapped here before
            // ResizeObserver could deliver its new measurement.
            const reflow=await page.evaluate(()=>{
              const header=document.querySelector(".aankh-workspace-header");
              const tabs=document.querySelector(".v3-mobile-tabs");
              const sample=()=>({header:header.getBoundingClientRect().bottom,tabs:tabs.getBoundingClientRect().top,scroll:window.scrollY});
              const before=sample();
              header.style.setProperty("min-height",(header.offsetHeight+32)+"px","important");
              const after=sample();
              header.style.removeProperty("min-height");
              return {before,after};
            });
            if(reflow.after.header<reflow.before.header+31 || reflow.after.tabs<reflow.after.header-1 || reflow.after.scroll<1) failures.push({name,zoom,stage:"synchronous header reflow",sticky:reflow});
            // Also exercise both directions of the extreme-scale transition
            // synchronously, without allowing any resize observer or extra frame.
            const transition=await page.evaluate(()=>{
              const root=document.documentElement;
              const sample=()=>({
                header:document.querySelector(".aankh-workspace-header").getBoundingClientRect().bottom,
                headerTop:document.querySelector(".aankh-workspace-header").getBoundingClientRect().top,
                tabs:document.querySelector(".v3-mobile-tabs").getBoundingClientRect().top,
                scroll:window.scrollY,
              });
              return [1.75,2].map(scale=>{
                root.style.setProperty("--app-scale",String(scale));
                window.scrollTo(0,500);
                return {scale,...sample()};
              });
            });
            if(transition.some(s=>s.tabs<s.header-1 || Math.abs(s.headerTop)>1 || s.scroll<1)) failures.push({name,zoom,stage:"synchronous sticky scale transition",transition});
          }
          await page.evaluate(()=>window.scrollTo(0,0));
          await page.locator("header button[aria-expanded]").first().click();
        }
        await expect(sidebar).toBeVisible();
        const n=await metrics(page);
        if(n.sidebar.right>width+1||n.footer.right>width+1||n.footer.x<-1||n.nav.right>width+1||n.footer.y<n.nav.bottom-1 || n.sidebar.scrollW>n.sidebar.clientW+1) failures.push({name,zoom,stage:"sidebar",m:n});
        if(!mobile && (zoom===100||zoom===125)) {
          const oneScreen=await sidebar.evaluate(el=>{const nav=el.querySelector('.hybrid-nav'),footer=el.querySelector('.hybrid-footer');const b=nav.getBoundingClientRect();return {overflow:nav.scrollHeight-nav.clientHeight,asideOverflow:el.scrollHeight-el.clientHeight,footerBottom:footer.getBoundingClientRect().bottom,groups:[...nav.querySelectorAll('.hybrid-group-toggle,.hybrid-standalone .aankh-nav-item')].map(btn=>({label:btn.textContent,visible:btn.getBoundingClientRect().top>=b.top-1&&btn.getBoundingClientRect().bottom<=b.bottom+1,wrapped:btn.querySelector('.hybrid-nav-label').getClientRects().length>1})),truncated:[...el.querySelectorAll('.hybrid-group-toggle .hybrid-nav-label,.hybrid-standalone .hybrid-nav-label,.workspace-customize-trigger .hybrid-nav-label')].filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>x.textContent)};});
          if(oneScreen.overflow>1||oneScreen.asideOverflow>1||oneScreen.footerBottom>height+1||oneScreen.groups.some(g=>!g.visible||g.wrapped)||oneScreen.truncated.length) failures.push({name,zoom,stage:"one-screen desktop sidebar",oneScreen});
          // All groups stay within the viewport even when a group is open.
          for(const [index,group] of (await sidebar.locator('.hybrid-group-toggle').all()).entries()) {
            await group.click();
            const fit=await sidebar.evaluate(el=>{const nav=el.querySelector('.hybrid-nav'),b=nav.getBoundingClientRect(),children=nav.querySelector('.hybrid-children');const invisible=[...nav.querySelectorAll('.hybrid-group-toggle,.hybrid-standalone .aankh-nav-item')].filter(btn=>btn.getBoundingClientRect().top<b.top-1||btn.getBoundingClientRect().bottom>b.bottom+1).map(btn=>btn.textContent);const overflow=nav.scrollHeight-nav.clientHeight;const last=children?.lastElementChild;let lastReachable=false;if(children&&last){children.scrollTop=children.scrollHeight;lastReachable=last.getBoundingClientRect().bottom<=children.getBoundingClientRect().bottom+1;children.scrollTop=0;}return {invisible,overflow,lastReachable,navHeight:nav.clientHeight,childHeight:children?.clientHeight,childScroll:children?.scrollHeight,top:nav.scrollTop};});
            if(fit.invisible.length||fit.overflow>1||!fit.lastReachable) failures.push({name,zoom,stage:"expanded group fit",group:await group.textContent(),fit});
            if(width===1144 && index===0) await page.screenshot({path:path.join(out,name+"-"+zoom+"-expanded-sidebar.png"),animations:"disabled"});
            await group.click();
          }
        }
        if(mobile && (zoom===100 || zoom===125)) {
          const direct=await sidebar.locator('.hybrid-standalone .aankh-nav-item').all();
          const destinations=await sidebar.locator('.hybrid-nav [data-nav-id],.hybrid-nav [data-shortcut-id]').evaluateAll(rows=>rows.map(row=>row.dataset.navId??row.dataset.shortcutId));
          assert.equal(new Set(destinations).size,destinations.length,"each sidebar destination appears once");
          assert.deepEqual(await sidebar.locator('.hybrid-standalone [data-nav-id]').evaluateAll(rows=>rows.map(row=>row.dataset.navId)),["customers","employees"]);
          assert.equal(await sidebar.locator('.hybrid-pins [data-shortcut-id="sales"]').count(),1,"pinned Sales is the sole Sales entry");
          assert.equal(await sidebar.locator('.hybrid-nav [aria-current="page"]').count(),1,"only the current destination is active");
          const boxes=await Promise.all(direct.map(row=>row.boundingBox()));
          if(boxes.length!==2 || boxes.some(box=>!box || box.y+box.height>n.nav.bottom+1 || box.y<n.nav.y-1) || n.nav.scrollH>n.nav.clientH+1 || n.footer.bottom>height+1 || n.sidebar.scrollH>n.sidebar.clientH+1) failures.push({name,zoom,stage:"one-screen mobile menu",m:n});
        }
        if(zoom===100||zoom===125) await page.screenshot({path:path.join(out,name+"-"+zoom+"-sidebar.png"),animations:"disabled"});
        if(!mobile && width===1366 && zoom===100) {
          await sidebar.locator('.hybrid-workspace button[aria-expanded]').click();
          await expect(sidebar).toHaveAttribute('data-compact','true');
          await page.waitForFunction(()=>document.querySelector('.hybrid-sidebar').getBoundingClientRect().width===72);
          const employees=sidebar.locator('[data-nav-id="employees"] button');
          await employees.hover();
          await expect(page.getByRole('tooltip')).toHaveText(lang==="ur"?"ملازمین":"Employees");
          await page.screenshot({path:path.join(out,name+"-100-collapsed.png"),animations:"disabled"});
          const setup=sidebar.locator('[data-nav-id="setup-import"] button');
          await setup.scrollIntoViewIfNeeded();
          await setup.hover();
          await expect(page.getByRole('tooltip')).toHaveText(await setup.getAttribute('aria-label'));
          await page.screenshot({path:path.join(out,name+"-100-collapsed-setup.png"),animations:"disabled"});
          await sidebar.locator('.hybrid-workspace button[aria-expanded]').click();
          await expect(sidebar).toHaveAttribute('data-compact','false');
          await page.waitForFunction(()=>document.querySelector('.hybrid-sidebar').getBoundingClientRect().width===252);
        }
        await sidebar.locator('[data-help-id="sidebar-customize"]').click();
        const dialog=page.locator("dialog[data-workspace-customize][open]");
        await expect(dialog).toBeVisible();
        const d=await metrics(page);
        if(d.dialog.x<-1||d.dialog.right>width+1||d.dialog.y<-1||d.dialog.bottom>height+1||d.dialog.scrollW>d.dialog.clientW+1||d.dialogBody.scrollW>d.dialogBody.clientW+1) failures.push({name,zoom,stage:"dialog",m:d});
        await expect(dialog.locator(".workspace-customize-done")).toBeVisible();
        const done=await dialog.locator(".workspace-customize-done").boundingBox();
        if(done.y+done.height>height+1||done.x<0||done.x+done.width>width+1) failures.push({name,zoom,stage:"done",done});
        if(zoom===100||zoom===125) await page.screenshot({path:path.join(out,name+"-"+zoom+"-navigation.png"),animations:"disabled"});
        await dialog.locator('.workspace-customize-body').evaluate(el=>el.scrollTop=el.scrollHeight);
        await dialog.locator(".workspace-customize-tab").nth(2).click();
        await expect(dialog.locator('[data-workspace-appearance] button[aria-pressed=true]')).toHaveCount(1);
        const scrollCheck=await dialog.evaluate(el=>{const body=el.querySelector('.workspace-customize-body'),tabs=el.querySelector('.workspace-customize-tabs'),head=el.querySelector('[data-workspace-appearance] h3');const top=body.getBoundingClientRect().top,tabBottom=tabs.getBoundingClientRect().bottom;return {scroll:body.scrollTop,top,tabBottom,heading:head.getBoundingClientRect().top};});
        if(scrollCheck.scroll>1||scrollCheck.top<scrollCheck.tabBottom-1||scrollCheck.heading<scrollCheck.top-1) failures.push({name,zoom,stage:"display tab reset/sticky",scrollCheck});
        const heading=dialog.locator('.workspace-customize-body h3').nth(1);
        await heading.evaluate(el=>el.scrollIntoView({block:"start"}));
        const headingCheck=await heading.evaluate(el=>{const b=el.getBoundingClientRect(),body=el.closest('.workspace-customize-body').getBoundingClientRect(),tabs=el.closest('dialog').querySelector('.workspace-customize-tabs').getBoundingClientRect();return {top:b.top,bottom:b.bottom,bodyTop:body.top,bodyBottom:body.bottom,tabsBottom:tabs.bottom};});
        if(headingCheck.top<Math.max(headingCheck.bodyTop,headingCheck.tabsBottom)-1||headingCheck.bottom>headingCheck.bodyBottom+1) failures.push({name,zoom,stage:"scroll heading into view",headingCheck});
        if(zoom===125) await page.screenshot({path:path.join(out,name+"-125-scrolled-display.png"),animations:"disabled"});
        await dialog.locator('.workspace-customize-body').evaluate(el=>el.scrollTop=0);
        if(zoom===100||zoom===125) {
          const buttons=dialog.locator('[data-workspace-appearance] button');
          const next=theme==="light"?1:0;
          await buttons.nth(next).click();
          await expect(buttons.nth(next)).toHaveAttribute('aria-pressed','true');
          assert.equal(await page.evaluate(()=>localStorage.getItem('tradeos_appearance')),theme==="light"?"dark":"light");
          assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('dark')),theme==="light");
          await buttons.nth(1-next).click();
          await expect(buttons.nth(1-next)).toHaveAttribute('aria-pressed','true');
        }
        const display=await metrics(page);
        if(display.dialog.scrollW>display.dialog.clientW+1||display.dialogBody.scrollW>display.dialogBody.clientW+1) failures.push({name,zoom,stage:"display",m:display});
        if(zoom===100||zoom===125) await page.screenshot({path:path.join(out,name+"-"+zoom+"-display.png"),animations:"disabled"});
        await dialog.locator(".workspace-customize-done").click();
        if(mobile) await page.locator("dialog.mobile-navigation[open] .mobile-navigation-close").click();
        // Display panel re-applies the stored size on mount. The next loop
        // explicitly selects the next value; no browser or server state is written.
      }
      console.log(name,"finished", "failures so far",failures.length,JSON.stringify(failures.filter(f=>f.name===name).map(f=>({zoom:f.zoom,stage:f.stage,m:f.m,sticky:f.sticky}))));
      assert.deepEqual(errors,[]);
      await page.close();
    }
    fs.writeFileSync(path.join(out,"overflow.json"),JSON.stringify(failures,null,2));
    console.log("Overflow failures:",JSON.stringify(failures.map(x=>({name:x.name,zoom:x.zoom,stage:x.stage}))));
    assert.equal(failures.length,0,"every offered scale fits");
    // Appearance uses the same persisted value from Display and the account
    // menu. Verify real theme surface changes, not just a pressed indicator.
    for(const [width,height] of [[1366,768],[390,844]]) {
      const appearance=await browser.newPage({viewport:{width,height},isMobile:width<1024,hasTouch:width<1024,reducedMotion:"reduce"});
      await appearance.goto(url+"/?helpIcons=1&name=UMAIR%20ABID");
      const mobile=width<1024;
      if(mobile) await appearance.locator('header button[aria-expanded]').first().click();
      const side=appearance.locator('.hybrid-sidebar:visible');
      const sidebarColour=await side.evaluate(el=>getComputedStyle(el).backgroundColor);
      assert.equal(await side.locator('.workspace-account-trigger').getAttribute('aria-label'),'UMAIR ABID');
      await side.locator('[data-help-id="sidebar-customize"]').click();
      const editor=appearance.locator('dialog[data-workspace-customize][open]');
      await editor.locator('.workspace-customize-tab').nth(2).click();
      const dialogColour=await editor.evaluate(el=>getComputedStyle(el).backgroundColor);
      const dashboardColour=await appearance.locator('.aankh-owner-frame').evaluate(el=>getComputedStyle(el).backgroundColor);
      await editor.getByRole('button',{name:'Dark',exact:true}).click();
      await expect(editor.getByRole('button',{name:'Dark',exact:true})).toHaveAttribute('aria-pressed','true');
      assert.notEqual(await side.evaluate(el=>getComputedStyle(el).backgroundColor),sidebarColour);
      assert.notEqual(await editor.evaluate(el=>getComputedStyle(el).backgroundColor),dialogColour);
      assert.notEqual(await appearance.locator('.aankh-owner-frame').evaluate(el=>getComputedStyle(el).backgroundColor),dashboardColour);
      await editor.locator('.workspace-customize-done').click();
      await side.locator('.workspace-account-trigger').click();
      const menu=appearance.locator('.aankh-workspace-header [data-workspace-appearance]:visible');
      await expect(menu.getByRole('button',{name:'Dark',exact:true})).toHaveAttribute('aria-pressed','true');
      await menu.getByRole('button',{name:'Light',exact:true}).click();
      await expect(menu.getByRole('button',{name:'Light',exact:true})).toHaveAttribute('aria-pressed','true');
      await menu.getByRole('button',{name:'Dark',exact:true}).click();
      await appearance.reload();
      await expect(appearance.locator('html')).toHaveClass(/dark/);
      await expect(appearance.locator('.aankh-dashboard [data-context-help-target]')).toHaveCount(0);
      await appearance.getByRole('button',{name:'Help & tutorial',exact:true}).filter({visible:true}).first().click();
      const help=appearance.locator('dialog[data-app-help][open]');
      await help.getByText('Help on this screen',{exact:true}).click();
      await expect(help.locator('dt').filter({hasText:'UMAIR ABID'})).toHaveText('UMAIR ABID');
      await expect(help.getByText('UUMAIR ABID',{exact:true})).toHaveCount(0);
      await appearance.close();
    }
    console.log('Appearance selection, theme surfaces, account menu, reload persistence and consolidated help passed on desktop and mobile');
    // A real user operates the controls; seeds simulate already-saved v3
    // preferences, not new defaults.
    const page=await browser.newPage({viewport:{width:1366,height:768},reducedMotion:"reduce"});
    await page.goto(url);
    await page.evaluate(()=>{
      localStorage.setItem("tradeos_nav_prefs_v3-fixture",JSON.stringify({order:["profit-loss","business-records"],hidden:["business-records"]}));
      localStorage.setItem("aankh_sidebar_shortcuts_v3:v3-fixture-owner:demo",JSON.stringify({favourites:["business-records","sales","profit-loss"],recent:[]}));
      localStorage.setItem("tradeos_display_zoom","1.1");
    });
    await page.reload();
    const side=page.locator(".hybrid-sidebar:visible");
    const dialog=page.locator("dialog[data-workspace-customize][open]");
    const trigger=side.locator('[data-help-id="sidebar-customize"]');
    await trigger.click();
    const stock=dialog.locator('[data-customize-group="Analytics"]');
    await expect(stock.locator("[data-customize-id]").first()).toHaveAttribute("data-customize-id","profit-loss");
    const records=dialog.locator('[data-customize-group="Export Business Records"]');
    await expect(records.locator('[data-customize-id="business-records"]')).toContainText("Hidden");
    await records.getByRole("button",{name:"Unhide section: Export Business Records"}).click();
    await expect(records.locator('[data-customize-id="business-records"]')).not.toContainText("Hidden");
    await records.getByRole("button",{name:"Move up: Export Business Records"}).click();
    await expect(dialog.locator('[data-customize-id="business-records"], [data-customize-id="profit-loss"]').first()).toHaveAttribute("data-customize-id","business-records");
    await dialog.getByRole("button",{name:"Favourites",exact:true}).click();
    await expect(dialog.getByRole("checkbox",{name:"Export Business Records",exact:true})).toBeChecked();
    await dialog.getByRole("checkbox",{name:"Analytics",exact:true}).uncheck();
    await dialog.getByRole("checkbox",{name:"Inventory",exact:true}).check();
    await page.screenshot({path:path.join(out,"1366-en-light-favourites-saved.png")});
    await dialog.getByRole("button",{name:"Display",exact:true}).click();
    await expect(dialog.getByLabel("Suggested zoom ratio")).toHaveValue("110");
    await dialog.getByLabel("Suggested zoom ratio").selectOption("125");
    await dialog.getByRole("button",{name:"Okay",exact:true}).click();
    await expect(dialog.locator("bdi").first()).toHaveText("125%");
    await page.screenshot({path:path.join(out,"1366-en-light-125-display-applied.png")});
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    assert.ok(await trigger.evaluate(el=>el===document.activeElement),"focus returns to Customize");
    await page.reload();
    await expect(side.locator('[data-shortcut-id="business-records"]')).toBeVisible();
    await expect(side.locator('[data-shortcut-id="inventory"]')).toBeVisible();
    await expect(side.locator('[data-shortcut-id="profit-loss"]')).toHaveCount(0);
    await side.getByRole("button",{name:"Analytics"}).click();
    // Both destinations remain independently accessible after saving favourites.
    await expect(side.locator('[data-nav-id="profit-loss"] button.aankh-nav-item')).toHaveAttribute("aria-current","page");
    await trigger.click();
    await expect(dialog.locator('[data-customize-group="Export Business Records"] [data-customize-id="business-records"]')).toBeVisible();
    await dialog.getByRole("button",{name:"Done customizing"}).click();
    assert.equal(await page.evaluate(()=>localStorage.getItem("tradeos_display_zoom")),"1.25");
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).fontSize),"20px");
    await trigger.click();
    await dialog.getByRole("button",{name:"Reset to default order"}).click();
    await dialog.getByRole("button",{name:"Reset to default order"}).click();
    await dialog.getByRole("button",{name:"Done customizing"}).click();
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem("tradeos_nav_prefs_v3-fixture"))),{order:null,hidden:null});
    await expect(side.locator('[data-shortcut-id="business-records"]')).toBeVisible();
    console.log("Saved legacy ordering, hidden pages, favourites, zoom, reset and focus restoration passed");
    await page.close();
    // Real Chromium touch input, not a synthetic HTML drag event. Verify the
    // grip works on touch, the keyboard fallback and eye states still work,
    // and hidden favourite/order preferences survive a reload.
    for(const theme of ["light","dark"]) {
      const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
      await mobile.goto(url+"/?theme="+theme);
      const openMenu=()=>mobile.locator("header button[aria-expanded]").first().tap();
      await openMenu();
      const side=mobile.locator(".hybrid-sidebar:visible");
      await side.locator('[data-help-id="sidebar-customize"]').tap();
      const editor=mobile.locator("dialog[data-workspace-customize][open]");
      const stockGroup=editor.locator('[data-customize-group="Suppliers"]');
      const sales=editor.locator('[data-customize-group="Sales"]');
      const first=stockGroup.locator("[data-customize-id]").first();
      const source=stockGroup.locator('[data-customize-id="purchases"] .workspace-reorder-handle');
      await expect(first).toHaveAttribute("data-customize-id","suppliers");
      assert.equal(await editor.locator(".workspace-reorder-arrow:visible").count(),0,"mobile arrows not visible");
      await stockGroup.scrollIntoViewIfNeeded();
      const a=await source.boundingBox(), b=await first.boundingBox();
      assert.ok(a.width>=44 && a.height>=44,"grip has a touch-sized target");
      const x=a.x+a.width/2, y=a.y+a.height/2, toY=b.y+b.height/2;
      const cdp=await mobile.context().newCDPSession(mobile);
      await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});
      for(let i=1;i<=8;i++) await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x,y:y+(toY-y)*i/8}]});
      await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
      await expect(first).toHaveAttribute("data-customize-id","purchases");
      await source.focus();
      await mobile.keyboard.press("ArrowDown");
      await expect(first).toHaveAttribute("data-customize-id","suppliers");
      await mobile.keyboard.press("ArrowUp");
      await expect(first).toHaveAttribute("data-customize-id","purchases");
      const eye=sales.locator('[data-customize-id="sales"] .workspace-visibility-toggle');
      await expect(eye).toHaveAttribute("aria-pressed","true");
      await eye.tap();
      await expect(eye).toHaveAttribute("aria-pressed","false");
      await expect(eye.locator(".lucide-eye-off")).toHaveCount(1);
      await editor.screenshot({path:path.join(out,"390-en-"+theme+"-mobile-customize.png"),animations:"disabled"});
      await editor.locator(".workspace-customize-done").tap();
      await expect(side.locator('[data-shortcut-id="sales"]')).toHaveCount(0);
      await mobile.locator("dialog.mobile-navigation[open] .mobile-navigation-close").tap();
      await mobile.reload();
      await openMenu();
      await expect(side.locator('[data-shortcut-id="sales"]')).toHaveCount(0);
      await side.locator('[data-help-id="sidebar-customize"]').tap();
      await expect(first).toHaveAttribute("data-customize-id","purchases");
      await eye.tap();
      await expect(eye).toHaveAttribute("aria-pressed","true");
      await expect(eye.locator(".lucide-eye")).toHaveCount(1);
      await editor.locator(".workspace-customize-done").tap();
      await expect(side.locator('[data-shortcut-id="sales"]')).toBeVisible();
      await mobile.close();
    }
    console.log("Mobile touch drag, keyboard reordering, eye toggle, favourite consistency and reload persistence passed in light and dark");
    // Tutorial regression: opt-out, reload, same account remount, other
    // account, manual help, and storage-error fallback.
    const helpPage=await browser.newPage({viewport:{width:1366,height:768}});
    const tutorial=helpPage.locator("dialog[data-app-help][open]");
    await helpPage.goto(url+"/?tutorial=1&user=tutorial-owner");
    await expect(tutorial).toBeVisible();
    await tutorial.getByRole("button",{name:"Do not show automatically again"}).click();
    await expect(tutorial).toHaveCount(0);
    await helpPage.reload();
    await expect(helpPage.locator(".dashboard-v3-compact")).toBeVisible();
    await helpPage.waitForTimeout(250);
    await expect(tutorial).toHaveCount(0);
    await helpPage.goto(url+"/?tutorial=1&user=tutorial-owner&signedOut=1");
    await helpPage.goto(url+"/?tutorial=1&user=tutorial-owner");
    await expect(helpPage.locator(".dashboard-v3-compact")).toBeVisible();
    await helpPage.waitForTimeout(250);
    await expect(tutorial).toHaveCount(0);
    await helpPage.getByRole("button",{name:"Help & tutorial",exact:true}).click();
    await expect(tutorial).toBeVisible();
    await tutorial.getByRole("button",{name:"Close help"}).click();
    await helpPage.goto(url+"/?tutorial=1&user=other-owner");
    await expect(tutorial).toBeVisible();
    await tutorial.getByRole("button",{name:"Do not show automatically again"}).click();
    await helpPage.evaluate(()=>localStorage.removeItem("tradeos-tutorial-opt-out:other-owner"));
    await helpPage.reload();
    await expect(helpPage.locator(".dashboard-v3-compact")).toBeVisible();
    await helpPage.waitForTimeout(250);
    await expect(tutorial).toHaveCount(0);
    await helpPage.evaluate(()=>localStorage.setItem("tradeos-guide-v1:legacy-owner","1"));
    await helpPage.goto(url+"/?tutorial=1&user=legacy-owner");
    await expect(helpPage.locator(".dashboard-v3-compact")).toBeVisible();
    await helpPage.waitForTimeout(250);
    await expect(tutorial).toHaveCount(0);
    assert.equal(await helpPage.evaluate(()=>localStorage.getItem("tradeos-tutorial-opt-out:legacy-owner")),"1");
    await helpPage.close();
    const blocked=await browser.newPage({viewport:{width:1366,height:768}});
    await blocked.addInitScript(()=>{
      const set=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){if(key.startsWith("tradeos-tutorial-opt-out:")||key.startsWith("tradeos-guide-v1:"))throw new Error("simulated quota failure");return set.call(this,key,value);};
    });
    await blocked.goto(url+"/?tutorial=1&user=blocked-owner");
    await expect(blocked.locator("dialog[data-app-help][open]")).toBeVisible();
    await blocked.getByRole("button",{name:"Do not show automatically again"}).click();
    await blocked.reload();
    await expect(blocked.locator(".dashboard-v3-compact")).toBeVisible();
    await blocked.waitForTimeout(250);
    await expect(blocked.locator("dialog[data-app-help][open]")).toHaveCount(0);
    await blocked.close();
    console.log("Tutorial account separation, opt-out, reload, sign-out/remount, manual access, legacy migration, secondary persistence and simulated storage-write failure passed");
    // Verify the loaded split-page contract, not just its SSR loading markup.
    // Both owners and employees see the authoritative accounting currency;
    // changing the preview never persists or relabels the business currency.
    for(const lang of ["en","ur"]) for(const owner of [false,true]){
      const page=await browser.newPage({viewport:{width:390,height:844}});
      await page.route("**/*",r=>r.request().url().startsWith(url)?r.continue():r.abort());
      const suffix="&lang="+lang+(owner?"&owner=1":"");
      await page.goto(url+"/?regionalPanel=currency"+suffix);
      await expect(page.locator('input[aria-describedby="regional-currency-note"]')).toHaveCount(0);
      await expect(page.locator("select")).toHaveValue("PKR");
      await expect(page.locator("output")).toBeVisible();
      await expect(page.locator("select")).toHaveCount(1);
      const preview=page.locator("select");
      assert.deepEqual(await preview.locator("option").evaluateAll(options=>options.map(o=>o.value)),["PKR","EUR","USD","GBP","AED","SAR","JPY","KWD"]);
      const before=await page.locator("output bdi").innerText();
      await preview.selectOption("JPY");
      await expect(page.locator("output bdi")).not.toHaveText(before);
      await expect(page.locator("select")).toHaveValue("JPY");
      await expect(page.locator("form")).toHaveCount(0);
      assert.equal(await page.locator("body").getAttribute("data-regional-mutation"),null);
      await page.goto(url+"/?regionalPanel=regional"+suffix);
      const defaults=page.locator('[data-testid="business-default-language"]');
      await expect(defaults).toHaveValue("en");
      if(owner) await expect(defaults).toBeEnabled(); else await expect(defaults).toBeDisabled();
      await expect(page.locator('select option[value="EUR"]')).toHaveCount(0);
      await expect(page.locator('input[aria-describedby="regional-currency-note"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="personal-language"]')).toBeEnabled();
      assert.equal(await page.locator("body").getAttribute("data-regional-mutation"),null);
      await page.close();
    }
    console.log("Loaded accounting currency is read-only; independent preview and regional permissions passed for owner/employee in English/Urdu");
  } finally {await browser.close();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
