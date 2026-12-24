/* eslint-disable @typescript-eslint/no-require-imports -- Standalone local browser regression runner. */
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs");
const { build } = require("esbuild");
const postcss = require("postcss");
const tailwind = require("@tailwindcss/postcss");
const { chromium, expect: playwrightExpect } = require("@playwright/test");
const expect = playwrightExpect.configure({ timeout: 15000 });

const root = path.resolve(__dirname, "..");
const proofDir = process.env.AANKH_THEME_PROOF_DIR;
const audit = process.env.AANKH_EMPLOYEE_AUDIT === "1";
const joined = { id: "field", profile_id: "identity", full_name: "Field employee", login_id: "FIELD27", designation: "salesman", status: "active", is_active: true, cnic: "98765-4321098-7", assigned_territory_id: "pk" };
const pending = { id: "new", full_name: "Pending hire", designation: "salesman", status: "inactive", invite_status: "pending", invite_expires_at: "2098-12-24T00:00:00Z", cnic: "•••• 1234" };
const calendar = { month: "2026-12", today: "2026-12-23", attendance: [], leave: [{ start_date: "2026-12-01", end_date: "2026-12-02" }] };
const point = { latitude: 32.5, longitude: 73.9, captured_at: "2026-12-02T05:00:00Z" };
const territory = { id: "pk", name: "Pakistan" };
const fixtureCustomer = { id: "c", customer_name: "Fixture shop", area: "KHARIAN CHOWK" };
const fieldRoute = { id: "route", name: "Lalmusa", territory_id: territory.id };

function builtStyles() {
  const html = fs.readFileSync(path.join(root, ".next/server/app/index.html"), "utf8");
  const links = [...new Set([...html.matchAll(/href="\/_next\/(static\/chunks\/[^"]+\.css)"/g)].map(match => match[1]))];
  assert.ok(links.length > 0, "Use npm run build to generate the production styles first");
  const css = links.map(link => fs.readFileSync(path.join(root, ".next", link), "utf8")).join("\n");
  assert.match(css, /\.aankh-workspace-sidebar\{[^}]*background-color:var\(--color-panel\)/);
  assert.match(css, /\.aankh-workspace-header\{[^}]*background-color:var\(--color-card\)/);
  assert.match(css, /-webkit-text-fill-color:var\(--color-foreground\)/);
  assert.doesNotMatch(css, /-webkit-text-fill-color:#172b4d/i);
  console.log(`Compiled CSS validated using ${links.join(", ")}`);
  return css;
}

function contrast(foreground, background) {
  const luminance = color => {
    const [r, g, b] = color.match(/\d+/g).slice(0, 3).map(Number).map(channel => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const values = [luminance(foreground), luminance(background)].sort((a, b) => a - b);
  return (values[1] + 0.05) / (values[0] + 0.05);
}

async function captureThemes(browser, base) {
  fs.mkdirSync(proofDir, { recursive: true });
  for (const view of ["owner-desktop", "employee-desktop", "employee-mobile"]) {
    const owner = view.startsWith("owner");
    const mobile = view.endsWith("mobile");
    const page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 },
      colorScheme: "light",
      reducedMotion: "reduce",
    });
    await page.route("**/*", route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.goto(`${base}${owner ? "/" : "/salesman"}?theme-proof`);
    const heading = page.getByRole("heading", { name: owner ? "Employees" : "FIELD27", exact: true });
    await expect(heading).toBeVisible();
    const field = page.getByRole("searchbox", { name: owner ? "Search employees" : "Search assigned customers", exact: owner });
    const card = owner ? page.getByRole("button", { name: /Field employee/ }) : page.locator("#customers");
    const header = page.locator(".aankh-workspace-header:visible");
    const sidebar = page.locator(".aankh-workspace-sidebar:visible");
    const readStyle = locator => locator.evaluate(element => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, text: style.color, placeholder: getComputedStyle(element, "::placeholder").color };
    });
    for (const theme of ["light", "dark"]) {
      const dark = theme === "dark";
      const panelColor = dark ? "rgb(14, 22, 38)" : "rgb(255, 255, 255)";
      const cardColor = dark ? "rgb(22, 35, 58)" : "rgb(255, 255, 255)";
      const titleColor = dark ? "rgb(232, 238, 246)" : "rgb(13, 16, 20)";
      await page.evaluate(value => window.dispatchEvent(new CustomEvent("fixture-appearance", { detail: value })), theme);
      await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
      await expect(heading).toHaveCSS("color", titleColor);
      await expect(card).toHaveCSS("background-color", cardColor);
      if (owner || mobile) await expect(header).toHaveCSS("background-color", cardColor);
      if (mobile) await page.getByRole("button", { name: "Open navigation menu" }).click();
      await expect(sidebar).toHaveCSS("background-color", panelColor);
      await expect(sidebar).toHaveCSS("color", titleColor);
      if (mobile) await page.keyboard.press("Escape");
      const fieldStyle = await readStyle(field);
      assert.ok(contrast(fieldStyle.text, fieldStyle.background) >= 4.5, `${view} ${theme} field text`);
      const placeholderContrast = contrast(fieldStyle.placeholder, fieldStyle.background);
      assert.ok(placeholderContrast >= 4.5, `${view} ${theme} placeholder`);
      assert.ok(contrast(titleColor, cardColor) >= 4.5);
      if (owner) {
        const headerSearch = header.locator(".aankh-header-search:visible");
        const sidebarSearch = sidebar.locator('input[type="search"]');
        const headerInput = await readStyle(headerSearch.locator("input"));
        const headerSurface = await readStyle(headerSearch);
        const sidebarInput = await readStyle(sidebarSearch);
        assert.ok(contrast(headerInput.placeholder, headerSurface.background) >= 4.5, `${theme} header search placeholder`);
        assert.ok(contrast(sidebarInput.placeholder, sidebarInput.background) >= 4.5, `${theme} sidebar placeholder`);
      }
      console.log(`${view} ${theme}: heading/card ${contrast(titleColor, cardColor).toFixed(2)}:1, sidebar ${contrast(titleColor, panelColor).toFixed(2)}:1, placeholder ${placeholderContrast.toFixed(2)}:1`);
      if (mobile) await field.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(proofDir, `${view}-${theme}.png`), fullPage: !mobile, animations: "disabled" });
    }
    await page.reload();
    await expect(heading).toHaveCSS("color", "rgb(232, 238, 246)");
    await page.close();
  }
}

async function auditPhoneSections(browser, base) {
  const phone = await browser.newPage({ viewport: { width: 320, height: 844 }, colorScheme: "light" });
  await phone.route("**/*", route => route.request().url().startsWith(base) || route.request().url().startsWith("blob:") ? route.continue() : route.abort());
  async function fits(label) {
    await expect.poll(() => phone.evaluate(() => document.documentElement.scrollWidth - innerWidth), { message: label }).toBeLessThanOrEqual(1);
  }
  for (const theme of ["light", "dark"]) {
    await phone.goto(`${base}/?theme-proof`);
    await expect(phone.getByRole("heading", { name: "Employees", exact: true })).toBeVisible();
    await phone.evaluate(value => window.dispatchEvent(new CustomEvent("fixture-appearance", { detail: value })), theme);
    await expect(phone.locator("html")).toHaveCSS("color-scheme", theme);
    await fits(`owner directory ${theme}`);
    await phone.getByRole("button", { name: /Field employee/ }).click();
    await expect(phone.getByText(joined.cnic)).toBeVisible();
    for (const feature of ["Pending approvals", "Sales", "Collections", "Live tracking", "Attendance", "Area & routes", "Assign customers", "Access", "Duty hours", "Edit details", "Reset password", "Manage record"]) {
      await phone.getByRole("button", { name: feature, exact: true }).click();
      await expect(phone.getByRole("heading", { name: feature, exact: true }).first()).toBeVisible();
      if (feature === "Pending approvals") {
        await expect(phone.getByText("No drafts pending approval.")).toBeVisible();
        await phone.getByRole("button", { name: "Leave", exact: true }).click();
        await expect(phone.getByText(/no.*leave requests/i)).toBeVisible();
        await phone.getByRole("button", { name: "Collections", exact: true }).click();
        await expect(phone.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
      }
      if (feature === "Manage record" && theme === "dark") {
        const download = phone.waitForEvent("download");
        await phone.getByRole("button", { name: "Download record PDF" }).click();
        const file = await download;
        assert.equal(file.suggestedFilename(), "employee-Field-employee.pdf");
        const bytes = fs.readFileSync(await file.path());
        assert.equal(bytes.subarray(0, 4).toString(), "%PDF");
      }
      await fits(`owner ${feature} ${theme}`);
      await phone.getByRole("button", { name: "Profile", exact: true }).click();
    }
    for (const [view, label] of [["", "FIELD27"], ["profile#my-sales", "My Profile"], ["attendance", "Attendance"], ["leave", "Leave"], ["routes", "Route"], ["notifications", "Notifications"], ["collections", "Collections"]]) {
      await phone.goto(`${base}/salesman${view ? `/${view}` : ""}`);
      await expect(phone.getByRole("heading", { level: 1, name: new RegExp(label, "i") })).toBeVisible();
      await expect(phone.locator("html")).toHaveCSS("color-scheme", theme);
      await fits(`employee ${view || "home"} ${theme}`);
      if (!view) {
        const menu = phone.getByRole("button", { name: "Open navigation menu" });
        const box = await menu.boundingBox();
        assert.ok(box.width >= 44 && box.height >= 44, "Employee phone navigation must be a 44px target");
        await menu.click();
        await expect(phone.getByRole("dialog")).toBeVisible();
        await expect(phone.getByRole("dialog").getByRole("link", { name: "Attendance", exact: true })).toBeVisible();
        await phone.keyboard.press("Escape");
      }
      if (view === "collections") {
        await expect(phone.getByText("Fixture shop")).toBeVisible();
        await phone.getByRole("button", { name: "Record collection" }).click();
        await fits(`employee collection form ${theme}`);
        await phone.getByRole("combobox").filter({ has: phone.getByRole("option", { name: "Fixture shop" }) }).selectOption("c");
        await phone.getByRole("spinbutton").fill("25");
        const request = phone.waitForRequest(req => new URL(req.url()).pathname === "/api/collections" && req.method() === "POST");
        await phone.getByRole("button", { name: "Record collection" }).click();
        assert.deepEqual((await request).postDataJSON(), { customerId: "c", amount: 25, method: "cash" });
      }
    }
  }
  await phone.close();
  console.log("Employees phone audit passed at 320px in light and dark, including twelve owner views, seven employee views, navigation target, and PDF download.");
}

async function main() {
  const fixtureModule = {
    name: "employees-local-http",
    setup(plugin) {
      plugin.onResolve({ filter: /^(next\/navigation|@\/lib\/desktop\/cloud-endpoint|@\/lib\/tradeos\/authorized-fetch|@\/lib\/supabase\/client)$/ }, ({ path }) => ({ path, namespace: "fixture" }));
      plugin.onLoad({ filter: /./, namespace: "fixture" }, ({ path }) => ({ contents: path === "next/navigation"
        ? `export const usePathname = () => location.pathname;
           export const useRouter = () => ({push: url => location.assign(url), replace: url => location.replace(url)});
           export const useSearchParams = () => new URLSearchParams(location.search);`
        : path === "@/lib/supabase/client"
          ? `const pause = () => new Promise(resolve => setTimeout(resolve, 400));
             const session = { access_token: "fixture", refresh_token: "fixture" };
             const account = () => sessionStorage.getItem("fixture-account");
             export const supabase = {
               auth: { signInWithPassword: async () => { await pause(); sessionStorage.setItem("fixture-account", "owner"); return {}; },
                 setSession: async () => { sessionStorage.setItem("fixture-account", "salesman"); return {}; },
                 getUser: async () => ({ data: { user: { id: "fixture" } } }),
                 getSession: async () => ({ data: { session: account() ? session : null } }) },
               from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: account() } }) }) }) })
             };`
        : `export const cloudFetch = (url, options) => fetch(url, options);
           export const authorizedFetch = cloudFetch;
           export const fetchStaffMe = () => fetch("/api/identity/staff/me");
           export const staffLoginViaCloud = async () => { await new Promise(resolve => setTimeout(resolve, 400)); return {ok: true, accessToken: "fixture", refreshToken: "fixture"}; };
           export const CLOUD_WRITE_TIMEOUT_MS = 45000;` }));
    },
  };
  const bundle = await build({ absWorkingDir: root, entryPoints: ["e2e/fixtures/employees-batch3.tsx"], bundle: true, write: false, jsx: "automatic", plugins: [fixtureModule], define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_SUPABASE_URL": '"http://127.0.0.1:1"', "process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY": '"fixture-only"' } });
  const style = path.join(root, "src/app/globals.css");
  const css = proofDir ? builtStyles() : (await postcss([tailwind({ base: root })]).process(fs.readFileSync(style, "utf8"), { from: style })).css;
  if (proofDir || audit) require("tsx/cjs");
  const bootstrap = proofDir || audit ? require("../src/lib/preferences/appearance.ts").APPEARANCE_BOOTSTRAP_SCRIPT : "";
  const history = [];
  let accessPayload;
  let visitsRequested = 0;
  let failDraftActivity = false;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const json = value => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(value)); };
    if (url.pathname === "/bundle.js") { res.setHeader("Content-Type", "text/javascript; charset=utf-8"); return res.end(bundle.outputFiles[0].contents); }
    if (url.pathname === "/styles.css") { res.setHeader("Content-Type", "text/css"); return res.end(css); }
    if (url.pathname === "/aankh-app-eye.png") { res.setHeader("Content-Type", "image/png"); return res.end(fs.readFileSync(path.join(root, "public/aankh-app-eye.png"))); }
    if (/^\/_next\/static\/media\/[\w.-]+\.woff2$/.test(url.pathname)) {
      const font = path.join(root, ".next", url.pathname.slice("/_next/".length));
      if (fs.existsSync(font)) { res.setHeader("Content-Type", "font/woff2"); return res.end(fs.readFileSync(font)); }
    }
    if (url.pathname === "/api/identity/employees") return json({ employees: [joined, pending], territories: [territory] });
    if (url.pathname === "/api/identity/employees/field") return json({ employee: joined });
    if (url.pathname === "/api/identity/employees/field/card") {
      if (req.method === "PATCH") {
        let body = "";
        req.on("data", chunk => { body += chunk; });
        return req.on("end", () => { accessPayload = JSON.parse(body); json({ ok: true, revision: 1 }); });
      }
      switch (url.searchParams.get("view")) {
        case "attendance": return json(calendar);
        case "access": return json({ sections: ["customers"] });
        case "action-access": return json({ available: true, revision: 0, grants: [] });
        case "duty": return json({ override: null, defaults: { duty_start: "08:00", duty_end: "16:00" } });
        case "assignment": return json({ territories: [territory], routes: [fieldRoute],
          routeStops: [], customers: [{ ...fixtureCustomer, assigned_territory_id: territory.id }],
          assignment: { territoryId: territory.id, routeId: "route", customerIds: ["c"] } });
        case "sales": return json({ rows: [{ id: "invoice", invoice_number: "INV27", total_amount: 250, status: "completed", sale_date: null, created_at: "2026-12-02T05:00:00Z" }] });
        case "collections": return json({ rows: [{ id: "collection", status: "pending", amount: 25, method: "cash", created_at: point.captured_at, customers: fixtureCustomer }] });
        case "record": return json({ employee: joined, sections: { Sales: [{ invoice_number: "INV27" }], Collections: [] } });
      }
    }
    if (url.pathname === "/api/sales/drafts") return json({ ok: true, drafts: [] });
    if (url.pathname === "/api/leave") return json({ ok: true, requests: [] });
    if (url.pathname === "/api/collections" && url.searchParams.get("view") === "options") return json({ ok: true, canCreate: true, canView: true, customers: [fixtureCustomer] });
    if (url.pathname === "/api/collections") return json({ ok: true, collections: [{ id: "collection", status: "pending", amount: 25, method: "cash", created_at: point.captured_at, customers: fixtureCustomer }] });
    if (url.pathname === "/api/visits/today") { visitsRequested++; res.statusCode = 403; return json({ error: "No field access" }); }
    if (url.pathname === "/api/sales/drafts/mine" && url.searchParams.get("view") === "activity" && failDraftActivity) {
      res.statusCode = 500;
      return json({ error: "Fixture draft activity failure" });
    }
    if (url.pathname === "/api/identity/staff/me") return json({ ok: true, me: { profile: { login_id: joined.login_id }, employee: joined, organization: { name: "Fixture business" } } });
    if (url.pathname === "/api/attendance") return json(url.searchParams.has("month") ? calendar : { ok: true, today: calendar.today, records: [] });
    if (url.pathname === "/api/location/live") return json({ employees: [{ profileId: joined.profile_id, employeeName: joined.full_name, hasLocation: true, latitude: point.latitude, longitude: point.longitude, capturedAt: point.captured_at, trackingStatus: "off_duty", trackingStatusLabel: "Off duty", isOnDuty: false }] });
    if (url.pathname === "/api/location/history") { history.push(url.searchParams); return json({ date: url.searchParams.get("date"), points: [point] }); }
    if (url.pathname === "/api/routes") return json({ routes: [fieldRoute], territory });
    if (url.pathname === "/api/identity/staff/overview" && url.searchParams.get("view") === "customers") return json({ customers: [fixtureCustomer] });
    if (url.pathname === "/api/identity/staff/overview") return json({ workspace: {
      employee: { ...joined, full_name: "hidden-fixture@example.test" }, territory, route: fieldRoute,
      customers: [fixtureCustomer], stops: [],
      sales: { total: 0, today: 0, thisWeek: 0, thisMonth: 0, count: 0, byDate: [], byProduct: [], byCustomer: [], recent: [] },
    } });
    if (url.pathname.startsWith("/api/")) return json({ ok: true });
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script>${bootstrap}</script><link rel="stylesheet" href="/styles.css"></head><body><div id="root"></div><script>window.process={env:{}}</script><script src="/bundle.js"></script></body></html>`);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.POS_CHROME_PATH || undefined, headless: true });
    if (audit) await auditPhoneSections(browser, base);
    if (proofDir) return await captureThemes(browser, base);
    if (audit) return;
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.route("**/*", route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.goto(`${base}/login`);
    await page.locator('input[type="email"]').fill("owner-fixture@example.test");
    await page.locator('input[type="password"]').fill("fixture-password");
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('button[type="submit"]')).toBeDisabled();
    await expect(page.getByRole("heading", { name: "Employees", exact: true })).toBeVisible();
    await expect(page.getByText("Logged in as", { exact: false })).toHaveCount(0);
    await page.getByRole("searchbox", { name: "Search employees" }).fill("FIELD27");
    await expect(page.getByText("Pending hire", { exact: true })).toHaveCount(0);
    await expect(page.getByText("•••• 0987")).toBeVisible();
    await expect(page.getByText(joined.cnic)).toHaveCount(0);
    await page.getByRole("button", { name: "1 invite awaiting acceptance" }).click();
    await expect(page.getByRole("combobox", { name: "Status" })).toHaveValue("Pending invite");
    await expect(page.getByText("•••• 1234")).toBeVisible();
    await expect(page.getByRole("button", { name: /Field employee/ })).toHaveCount(0);
    await page.getByRole("button", { name: "1 invite awaiting acceptance" }).click();

    const surface = page.getByRole("button", { name: /Field employee/ });
    const light = await surface.evaluate(element => getComputedStyle(element).backgroundColor);
    const navLight = await page.locator("aside").evaluate(element => getComputedStyle(element).backgroundColor);
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await expect.poll(() => surface.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(light);
    await expect.poll(() => page.locator("aside").evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(navLight);
    await expect(page.getByRole("heading", { name: "Employees", exact: true })).toHaveCSS("color", "rgb(232, 238, 246)");

    await surface.click();
    await expect(page.getByText(joined.cnic)).toBeVisible();
    await page.getByRole("button", { name: "Sales", exact: true }).click();
    await expect(page.getByText("Sales total")).toBeVisible();
    await expect(page.getByText(/(?:PKR|Rs)\s*250/).first()).toBeVisible();
    await expect(page.getByText(/^02[- ]Dec[- ]2026$/).first()).toBeVisible();
    await expect(page.getByText("2026-12-02T05:00:00Z")).toHaveCount(0);
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    for (const [feature, button] of [["Edit details", "Save"], ["Duty hours", "Save duty hours"], ["Area & routes", "Save assignment"]]) {
      await page.getByRole("button", { name: feature, exact: true }).click();
      await expect(page.getByRole("button", { name: button, exact: true })).toBeDisabled();
      await page.getByRole("button", { name: "Profile", exact: true }).click();
    }
    await page.getByRole("button", { name: "Access", exact: true }).click();
    await page.getByLabel("Feature", { exact: true }).selectOption("collections");
    await page.getByRole("checkbox", { name: "Create", exact: true }).check();
    await page.getByLabel("Recording scope").selectOption("all");
    await page.getByRole("checkbox", { name: "Auto-approve", exact: true }).check();
    await page.getByRole("button", { name: "Activate action access" }).click();
    await expect.poll(() => accessPayload).toEqual({ view: "action-access", revision: 0,
      grants: [{ action_id: "collections.create", settings: { collection_scope: "all", auto_approve: true } }] });
    await expect(page.getByRole("button", { name: "Save action access" })).toBeDisabled();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Area & routes", exact: true }).click();
    await expect(page.getByLabel("Route", { exact: true })).toHaveValue("route");
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Assign customers", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: "Fixture shop" })).toBeChecked();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Live tracking", exact: true }).click();
    await expect(page.getByText(/Last recorded/)).toBeVisible();
    await page.getByRole("button", { name: "View Moments" }).click();
    const modal = page.getByRole("dialog");
    await expect.poll(() => history.at(-1)?.get("minutes")).toBe("1440");
    await modal.getByLabel("History date").fill("2026-12-02");
    await expect.poll(() => history.at(-1)?.get("date")).toBe("2026-12-02");
    await expect(modal).toContainText(/1 points|1 recorded/i);
    await modal.getByRole("button", { name: "Close" }).click();

    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Attendance", exact: true }).click();
    await expect(page.getByRole("heading", { name: "December 2026" })).toBeVisible();
    const leaveSummary = page.locator("dt").filter({ hasText: /^Leave$/ }).locator("..");
    await expect(leaveSummary).toHaveText("Leave2");
    await page.locator("aside").getByRole("link", { name: "Attendance" }).click();
    await expect(page).toHaveURL(/\/salesman\/attendance$/);
    await expect(page.getByRole("heading", { name: "December 2026" })).toBeVisible();
    await expect(page.locator("dt").filter({ hasText: /^Leave$/ }).locator("..")).toHaveText("Leave2");
    await page.getByRole("link", { name: "My Route" }).click();
    await expect(page.getByText("Assigned territory · Pakistan")).toBeVisible();
    await expect(page.getByText("Lalmusa", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "My Customers" }).click();
    await expect(page).toHaveURL(/\/salesman#customers$/);
    await expect(page.getByRole("heading", { name: "FIELD27" })).toBeVisible();
    await expect(page.getByText("hidden-fixture@example.test")).toHaveCount(0);
    await expect(page.getByText("KHARIAN CHOWK")).toBeVisible();
    await expect(page.getByText(/could not.*refresh|some activity/i)).toHaveCount(0);
    assert.equal(visitsRequested, 0, "The dashboard must skip visits without field access");
    failDraftActivity = true;
    await page.reload();
    await expect(page.getByText("Could not refresh Draft sales.")).toBeVisible();
    failDraftActivity = false;
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(page.getByRole("heading", { name: "FIELD27" })).toBeVisible();
    await expect(page.getByText("Could not refresh Draft sales.")).toHaveCount(0);
    await expect(page.locator('nav [aria-current="page"]:visible')).toHaveCount(1);
    await expect(page.getByRole("button", { name: /Add customer|Edit|Archive/i })).toHaveCount(0);
    await page.goto(`${base}/login`);
    await page.getByRole("button", { name: /Employee|Staff/ }).click();
    await page.locator('input[placeholder="ALI01"]').fill("FIELD27");
    await page.locator('input[type="password"]').fill("fixture-password");
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('button[type="submit"]')).toBeDisabled();
    await expect(page.getByRole("heading", { name: "FIELD27" })).toBeVisible();
    await expect(page.getByText("hidden-fixture@example.test")).toHaveCount(0);
    console.log("Employees batch 3 browser passed directory, pending filter, privacy, dark surfaces, sales, dirty state, dated tracking, attendance navigation and parity, territory, and employee customer and identity views.");
  } finally {
    await browser?.close();
    server.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
