/* eslint-disable @typescript-eslint/no-require-imports -- Standalone browser fixture. */
const fs=require("node:fs"),path=require("node:path"),http=require("node:http");
const {build}=require("esbuild"),postcss=require("postcss"),tailwind=require("@tailwindcss/postcss");
const {chromium,expect}=require("@playwright/test");
const {attachDiagnostics,waitForFixture}=require("./fixture-wait.cjs");
const root=path.resolve(__dirname,".."),out=path.join(__dirname,"test-results/business-settings");
const routes=["home","profile","regional","currency","payment-accounts","drawer","backup"];
const presets=(process.env.SETTINGS_PRESETS||"50,60,70,80,90,100,110,125,150,175,200").split(",").map(Number);
const sizes=process.env.SETTINGS_FAST?[[1366,768],[390,844]]:[[1366,768],[1440,900],[1144,557],[390,844],[360,800]];
async function main(){
  fs.mkdirSync(out,{recursive:true});
  const bundle=await build({entryPoints:[path.join(__dirname,"fixtures/business-settings.tsx")],bundle:true,outdir:"settings-fixture",loader:{".png":"dataurl"},write:false,platform:"browser",format:"iife",jsx:"automatic",banner:{js:"var process = {env:{}};"},define:{"process.env.NODE_ENV":'"development"',"process.env.NEXT_PUBLIC_SUPABASE_URL":'"https://example.invalid"',"process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY":'"fixture-only"'}});
  const css=await postcss([tailwind({base:root})]).process(fs.readFileSync(path.join(root,"src/app/globals.css"),"utf8"),{from:path.join(root,"src/app/globals.css")});
  const server=http.createServer((req,res)=>{
    if(req.url==="/bundle.js"){res.setHeader("Content-Type","text/javascript");res.end(bundle.outputFiles.find(x=>x.path.endsWith(".js")).text);}
    else if(req.url==="/styles.css"){res.setHeader("Content-Type","text/css");res.end(css.css+fs.readFileSync(path.join(root,"src/app/workspace.css"),"utf8")+bundle.outputFiles.find(x=>x.path.endsWith(".css")).text);}
    else if(req.url==="/aankh-app-eye.png"){res.setHeader("Content-Type","image/png");res.end(fs.readFileSync(path.join(root,"public/aankh-app-eye.png")));}
    else if(req.url.startsWith("/api/fx/rates")){res.setHeader("Content-Type","application/json");res.end(JSON.stringify({ok:true,rate:"312",rateDate:"2026-12-25"}));}
    else if(req.url.startsWith("/api/")){res.statusCode=404;res.end("{}");}
    else {res.setHeader("Content-Type","text/html");res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');}
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const url="http://127.0.0.1:"+server.address().port;
  const browser=await chromium.launch({headless:true,...(process.env.POS_CHROME_PATH?{executablePath:process.env.POS_CHROME_PATH}:{}),args:["--no-sandbox","--disable-dev-shm-usage"]});
  const failures=[];let tested=0,walkthrough=0;
  try{
    for(const [width,height] of sizes)for(const lang of ["en","ur"])for(const theme of ["light","dark"]){
      const page=await browser.newPage({viewport:{width,height},isMobile:width<1024,hasTouch:width<1024,reducedMotion:"reduce"});
      await page.route("**/*",r=>r.request().url().startsWith(url)?r.continue():r.abort());
      const errors=[];page.on("pageerror",e=>errors.push(e.message));attachDiagnostics(page);
      await page.goto(url+"/?lang="+lang+"&theme="+theme+"#settings");
      await waitForFixture(page,"[data-business-settings]","business settings");
      for(const route of routes){
        await page.evaluate(r=>{location.hash=r==="home"?"#settings":"#settings/"+r;},route);
        await expect(page.locator("[data-business-settings]")).toHaveAttribute("data-settings-page",route);
        if(route==="backup"){
          const title=await page.locator(".bs-detail-title").innerText();
          await expect(page.locator(".bs-detail").getByRole("heading",{name:title,exact:true})).toHaveCount(1);
        }
        if(route==="payment-accounts")await expect(page.locator(".bs-payment-panel")).toBeVisible();
        // Real loaded components have asynchronous in-memory request effects.
        if(route==="currency") await expect(page.locator("[data-currency-switch]")).toBeVisible();
        for(const zoom of presets){
          await page.evaluate(z=>{document.documentElement.style.setProperty("--app-scale",String(z/100));localStorage.setItem("tradeos_display_zoom",String(z/100));window.scrollTo(0,0);},zoom);
          await page.waitForFunction(z=>Math.abs(parseFloat(getComputedStyle(document.documentElement).fontSize)-16*z/100)<0.2,zoom);
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          const metrics=await page.evaluate(()=>{
            const root=document.documentElement,settings=document.querySelector("[data-business-settings]");
            const rect=settings.getBoundingClientRect(),main=settings.querySelector(".bs-main"),mainRect=main.getBoundingClientRect();
            const outside=[...main.querySelectorAll("button,input:not([type=hidden]),select,textarea")].filter(el=>{
              if(!el.getClientRects().length)return false;
              const r=el.getBoundingClientRect(); if(r.width<1||r.height<1)return false;
              // Deliberately horizontally scrollable tables keep their own bounds.
              if(el.closest(".overflow-x-auto"))return false;
              return r.left<mainRect.left-2||r.right>mainRect.right+2;
            }).map(el=>({text:(el.getAttribute("aria-label")||el.textContent||el.getAttribute("type")||"").slice(0,100),tag:el.tagName,rect:[el.getBoundingClientRect().left,el.getBoundingClientRect().right]}));
            return {width:root.scrollWidth,viewport:innerWidth,rootSize:parseFloat(getComputedStyle(root).fontSize),settings:[rect.left,rect.right,settings.scrollWidth,settings.clientWidth],main:[mainRect.left,mainRect.right,main.scrollWidth,main.clientWidth],outside};
          });
          tested++;
          if(Math.abs(metrics.rootSize-16*zoom/100)>0.2||metrics.width>width+1||metrics.settings[2]>metrics.settings[3]+2||metrics.main[2]>metrics.main[3]+2||metrics.outside.length)failures.push({width,height,lang,theme,route,zoom,metrics});
          if(zoom===100&&[1366,390].includes(width)&&(lang==="en"||["home","profile"].includes(route))){
            await page.screenshot({path:path.join(out,"settings-"+width+"-"+lang+"-"+theme+"-"+route+".png"),fullPage:true,animations:"disabled"});
          }
          if([125,200].includes(zoom)&&[1144,360].includes(width)&&["home","profile"].includes(route)) await page.screenshot({path:path.join(out,"settings-"+width+"-"+lang+"-"+theme+"-"+route+"-"+zoom+".png"),fullPage:true,animations:"disabled"});
        }
      }
      if(errors.length)failures.push({width,height,lang,theme,errors});
      await page.close();
    }
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await page.route("**/*",r=>r.request().url().startsWith(url)?r.continue():r.abort());
    await page.goto(url+"/?lang=en&theme=light#settings");await waitForFixture(page,"[data-business-settings]","settings walkthrough");
    await page.locator(".bs-identity-card").click();await expect(page.locator("[data-business-settings]")).toHaveAttribute("data-settings-page","profile");walkthrough++;
    const businessName=page.getByRole("textbox",{name:"Business name",exact:false});
    await expect(businessName).toBeVisible();await businessName.fill("Demo Trading QA");
    const bar=page.getByTestId("settings-save-bar");await expect(bar).toBeVisible();
    await bar.getByRole("button",{name:"Discard"}).click();await expect(businessName).toHaveValue("Demo Trading");await expect(bar).toHaveCount(0);walkthrough++;
    await businessName.fill("Demo Trading QA");await bar.getByRole("button",{name:"Save changes"}).click();await expect(bar).toHaveCount(0);
    await page.waitForFunction(()=>Boolean(document.body.dataset.savedPayload));
    const saved=await page.evaluate(()=>JSON.parse(document.body.dataset.savedPayload));if(saved.fields.name!=="Demo Trading QA"||saved.expected.name!=="Demo Trading")throw Error("Incorrect profile payload");walkthrough++;
    await businessName.fill("Demo Trading");await bar.getByRole("button",{name:"Save changes"}).click();await expect(bar).toHaveCount(0);walkthrough++;
    await page.locator(".bs-back").click();await expect(page.locator("[data-business-settings]")).toHaveAttribute("data-settings-page","home");walkthrough++;
    await page.close();
    const staff=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await staff.route("**/*",r=>r.request().url().startsWith(url)?r.continue():r.abort());
    await staff.goto(url+"/?employee=1#settings/profile");await waitForFixture(staff,"[data-business-settings]","employee settings");
    await expect(staff.getByRole("textbox",{name:"Business name",exact:false})).toBeDisabled();
    await expect(staff.getByTestId("settings-save-bar")).toHaveCount(0);walkthrough++;
    await staff.close();
  }catch(error){failures.push({error:String(error),stack:error.stack});}
  finally{await browser.close();await new Promise(resolve=>server.close(resolve));fs.writeFileSync(path.join(out,"results.json"),JSON.stringify({tested,walkthrough,failures},null,2));}
  console.log(JSON.stringify({tested,walkthrough,failures},null,2));if(failures.length)process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});
