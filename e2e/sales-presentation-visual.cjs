/* eslint-disable @typescript-eslint/no-require-imports -- Standalone browser fixture. */
const fs=require("node:fs"),path=require("node:path"),http=require("node:http");
const {build}=require("esbuild"),postcss=require("postcss"),tailwind=require("@tailwindcss/postcss");
const {chromium,expect}=require("@playwright/test");
const root=path.resolve(__dirname,".."),out=path.join(__dirname,"test-results/sales-presentation");
async function main(){
  fs.mkdirSync(out,{recursive:true});
  const bundle=async(name)=>build({entryPoints:[path.join(__dirname,"fixtures",name+".tsx")],bundle:true,write:false,outdir:"sales-fixture",platform:"browser",format:"iife",jsx:"automatic",loader:{".png":"dataurl"},banner:{js:"var process = {env:{}};"},define:{"process.env.NODE_ENV":'"development"',"process.env.NEXT_PUBLIC_SUPABASE_URL":'"https://example.invalid"',"process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY":'"fixture-only"'}});
  const [pos,sales,css]=await Promise.all([bundle("retail-pos"),bundle("sales-presentation"),postcss([tailwind({base:root})]).process(fs.readFileSync(path.join(root,"src/app/globals.css"),"utf8"),{from:path.join(root,"src/app/globals.css")})]);
  const server=http.createServer((req,res)=>{
    if(req.url.startsWith("/bundle.js")){res.setHeader("Content-Type","text/javascript");res.end((req.url.includes("pos")?pos:sales).outputFiles.find(f=>f.path.endsWith(".js")).text);}
    else if(req.url==="/styles.css"){res.setHeader("Content-Type","text/css");res.end(css.css+fs.readFileSync(path.join(root,"src/app/workspace.css"),"utf8")+[...pos.outputFiles,...sales.outputFiles].filter(f=>f.path.endsWith(".css")).map(f=>f.text).join("\n"));}
    else if(req.url.startsWith("/api/")){res.setHeader("Content-Type","application/json");res.end("{}");}
    else{res.setHeader("Content-Type","text/html");res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body><div id="root"></div><script src="/bundle.js'+(req.url.startsWith("/pos")?'?pos':'')+'"></script></body></html>');}
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const url="http://127.0.0.1:"+server.address().port;
  const browser=await chromium.launch({headless:true,...(process.env.POS_CHROME_PATH?{executablePath:process.env.POS_CHROME_PATH}:{}),args:["--no-sandbox","--disable-dev-shm-usage"]});
  let tested=0;const failures=[];
  try{
    for(const [width,height] of [[1366,768],[1440,900],[1144,557],[390,844],[360,800]])for(const lang of ["en","ur"])for(const theme of ["light","dark"]){
      const page=await browser.newPage({viewport:{width,height},isMobile:width<640,hasTouch:width<640,reducedMotion:"reduce"});
      await page.route("**/*",r=>r.request().url().startsWith(url)?r.continue():r.abort());
      const errors=[];page.on("pageerror",e=>errors.push(e.message));
      for(const tool of ["history","loadform","invoices","pos"]){
        const q="lang="+lang+"&theme="+theme;
        await page.goto(url+(tool==="pos"?"/pos?sales-visual&long&":"/?tool="+tool+"&")+q);
        await expect(page.locator(".sales-tool-nav button")).toHaveCount(6);
        await expect(page.locator(".sales-tool-nav button[aria-pressed=true]")).toHaveCount(1);
        if(tool==="pos")await expect(page.locator("option[value=demo-bank]")).toHaveCount(1);
        for(const zoom of [100,125,200]){
          await page.evaluate(z=>document.documentElement.style.setProperty("--app-scale",String(z/100)),zoom);
          await page.waitForFunction(z=>Math.abs(parseFloat(getComputedStyle(document.documentElement).fontSize)-16*z/100)<.2,zoom);
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          const metrics=await page.evaluate(()=>{
            const root=document.documentElement,nav=document.querySelector(".sales-tool-nav"),bounds=nav.getBoundingClientRect();
            return {docWidth:root.scrollWidth,client:root.clientWidth,scale:parseFloat(getComputedStyle(root).fontSize),nav: [...nav.querySelectorAll("button")].map(b=>{const r=b.getBoundingClientRect();return {left:r.left,right:r.right,height:r.height,clipped:r.left<bounds.left-1||r.right>bounds.right+1};})};
          });
          tested++;
          if(metrics.docWidth>width+1||metrics.nav.some(r=>r.clipped||r.height<44))failures.push({width,height,lang,theme,tool,zoom,metrics});
          if(zoom===100&&[1366,390].includes(width))await page.screenshot({path:path.join(out,`sales-${width}-${lang}-${theme}-${tool}.png`),fullPage:true,animations:"disabled"});
        }
      }
      if(errors.length)failures.push({width,height,lang,theme,errors});
      await page.close();
    }
    const employee=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await employee.route("**/*",r=>r.request().url().startsWith(url)?r.continue():r.abort());
    await employee.goto(url+"/?employee&tool=history");
    await expect(employee.locator(".sales-tool-nav button")).toHaveCount(2);
    await employee.getByRole("button",{name:"Create Sales Invoice",exact:true}).click();
    await expect(employee.locator(".sales-tool-nav button[aria-pressed=true]")).toHaveText("Create Sales Invoice");
    await employee.close();
    const account=await browser.newPage({viewport:{width:360,height:800},isMobile:true,hasTouch:true});
    await account.route("**/*",r=>r.request().url().startsWith(url)?r.continue():r.abort());
    await account.goto(url+"/pos?sales-visual&long&lang=en&theme=dark");
    const picker=account.locator("select").filter({has:account.locator("option[value=demo-bank]")});
    await expect(picker).toHaveCount(1);await expect(picker.locator("option[value=demo-eur]")).toHaveCount(0);await picker.selectOption("demo-bank");
    await expect(account.locator("[data-pos-payment-bar] input[type=number]")).toHaveCount(0);
    await expect(picker).toHaveValue('demo-bank'); await expect(account.locator('[data-pos-cash-received]')).toHaveCount(0);
    await picker.selectOption(''); await expect(picker).toHaveValue(''); await expect(account.locator('[data-pos-cash-received]')).toHaveCount(1);
    await account.close();console.log("POS payment-account picker and books-only controls passed");
  }catch(error){failures.push({error:String(error),stack:error.stack});}
  finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
  console.log(JSON.stringify({tested,failures},null,2));
  fs.writeFileSync(path.join(out,"results.json"),JSON.stringify({tested,failures},null,2));if(failures.length)process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});
