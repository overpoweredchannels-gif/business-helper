/* eslint-disable @typescript-eslint/no-require-imports -- Standalone local browser regression runner. */
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs");
const { build } = require("esbuild");
const postcss = require("postcss");
const tailwind = require("@tailwindcss/postcss");
const { chromium, expect } = require("@playwright/test");

const root = path.resolve(__dirname, "..");
const joined = { id: "field", profile_id: "identity", full_name: "Field employee", login_id: "FIELD27", designation: "salesman", status: "active", is_active: true, cnic: "98765-4321098-7", assigned_territory_id: "pk" };
const pending = { id: "new", full_name: "Pending hire", designation: "salesman", status: "inactive", invite_status: "pending", invite_expires_at: "2098-12-24T00:00:00Z", cnic: "•••• 1234" };
const calendar = { month: "2026-12", today: "2026-12-23", attendance: [], leave: [{ start_date: "2026-12-01", end_date: "2026-12-02" }] };
const point = { latitude: 32.5, longitude: 73.9, captured_at: "2026-12-02T05:00:00Z" };
const territory = { id: "pk", name: "Pakistan" };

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
  const css = await postcss([tailwind({ base: root })]).process(fs.readFileSync(style, "utf8"), { from: style });
  const history = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const json = value => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(value)); };
    if (url.pathname === "/bundle.js") { res.setHeader("Content-Type", "text/javascript; charset=utf-8"); return res.end(bundle.outputFiles[0].contents); }
    if (url.pathname === "/styles.css") { res.setHeader("Content-Type", "text/css"); return res.end(css.css); }
    if (url.pathname === "/api/identity/employees") return json({ employees: [joined, pending], territories: [territory] });
    if (url.pathname === "/api/identity/employees/field") return json({ employee: joined });
    if (url.pathname === "/api/identity/employees/field/card") {
      switch (url.searchParams.get("view")) {
        case "attendance": return json(calendar);
        case "access": return json({ sections: ["customers"] });
        case "duty": return json({ override: null, defaults: { duty_start: "08:00", duty_end: "16:00" } });
        case "assignment": return json({ territories: [territory], routes: [], routeStops: [], customers: [] });
        case "sales": return json({ rows: [{ id: "invoice", invoice_number: "INV27", total_amount: 250, status: "completed", sale_date: null, created_at: "2026-12-02T05:00:00Z" }] });
      }
    }
    if (url.pathname === "/api/attendance") return json(url.searchParams.has("month") ? calendar : { ok: true, today: calendar.today, records: [] });
    if (url.pathname === "/api/location/live") return json({ employees: [{ profileId: joined.profile_id, employeeName: joined.full_name, hasLocation: true, latitude: point.latitude, longitude: point.longitude, capturedAt: point.captured_at, trackingStatus: "off_duty", trackingStatusLabel: "Off duty", isOnDuty: false }] });
    if (url.pathname === "/api/location/history") { history.push(url.searchParams); return json({ date: url.searchParams.get("date"), points: [point] }); }
    if (url.pathname === "/api/routes") return json({ routes: [], territory });
    if (url.pathname === "/api/identity/staff/overview") return json({ workspace: {
      employee: { ...joined, full_name: "hidden-fixture@example.test" }, territory, route: null,
      customers: [{ id: "c", customer_name: "Fixture shop", area: "KHARIAN CHOWK" }], stops: [],
      sales: { total: 0, today: 0, thisWeek: 0, thisMonth: 0, count: 0, byDate: [], byProduct: [], byCustomer: [], recent: [] },
    } });
    if (url.pathname.startsWith("/api/")) return json({ ok: true });
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body><div id="root"></div><script>window.process={env:{}}</script><script src="/bundle.js"></script></body></html>');
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.POS_CHROME_PATH || undefined, headless: true });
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
    for (const [feature, button] of [["Edit details", "Save"], ["Access", "Save access"], ["Duty hours", "Save duty hours"], ["Area & routes", "Save assignment"]]) {
      await page.getByRole("button", { name: feature, exact: true }).click();
      await expect(page.getByRole("button", { name: button, exact: true })).toBeDisabled();
      await page.getByRole("button", { name: "Profile", exact: true }).click();
    }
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
    await page.getByRole("link", { name: "My Customers" }).click();
    await expect(page).toHaveURL(/\/salesman#customers$/);
    await expect(page.getByRole("heading", { name: "FIELD27" })).toBeVisible();
    await expect(page.getByText("hidden-fixture@example.test")).toHaveCount(0);
    await expect(page.getByText("KHARIAN CHOWK")).toBeVisible();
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
