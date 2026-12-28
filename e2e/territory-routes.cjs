/* eslint-disable @typescript-eslint/no-require-imports -- Standalone local browser regression runner. */
// Run with node e2e/territory-routes.cjs after installing the e2e dependencies.
const { chromium } = require("playwright");
const { build } = require("esbuild");
const assert = require("node:assert/strict");
const path = require("node:path");

function fixtures() {
  const customers = [{ id: "ali", customer_name: "Ali", assigned_territory_id: null }];
  const employees = ["hamza", "other"].map(id => ({ id, full_name: id, designation: "salesman" }));
  const territories = [], routes = [], stops = [];
  window.calls = [];
  window.labels = [];
  window.fake = async (url, options = {}) => {
    if (window.failRead === url) return Response.json({ error: "Directory unavailable" }, { status: 503 });
    const result = { ok: true, customers, employees, territories, routes, stops };
    if (options.body) {
      const body = JSON.parse(options.body);
      window.calls.push({ url, body });
      if (url === "/api/territories") territories.push(result.territory = { ...body, id: "kotla" });
      if (url === "/api/territories/kotla/customers" && body.add_customer_id === "ali") customers[0].assigned_territory_id = "kotla";
      if (url === "/api/customers") customers.push(result.customer = body);
      if (url === "/api/routes") routes.push(result.route = { ...body, id: "villages" });
      if (url.endsWith("/assignment")) {
        if (window.failSave) return Response.json({ error: "Assignment failed" }, { status: 503 });
        const employee = employees.find(person => url.endsWith("/" + person.id + "/assignment"));
        routes[0].assigned_salesman_id = employee.id;
        employee.customer_assignment_mode = body.assignment_scope;
        for (const customer of customers) {
          customer.assigned_salesman_id = body.customer_ids.includes(customer.id) ? employee.id : null;
        }
        result.customer_ids = body.customer_ids;
      }
      if (body.action === "add_stop") stops.push(result.stop = { ...body, id: String(stops.length), route_id: "villages" });
    }
    return Response.json(result);
  };
  class Layer {
    constructor(options) {
      this.options = options;
      this.listeners = {};
      if (options?.label) window.labels.push(options.label.text);
    }
    addListener(key, fn) { this.listeners[key] = fn; }
    getCenter() { return this.options.center; }
    setCenter(center) { this.options.center = center; this.listeners.center_changed?.(); }
    getRadius() { return this.options.radius; }
    setRadius(radius) { this.options.radius = radius; this.listeners.radius_changed?.(); }
    setPosition(position) { this.options.position = position; }
    setZoom() {}
    setMap() {}
    getBounds() {}
    fitBounds() {}
    extend() {}
    geocode(point, callback) { callback([], "ZERO_RESULTS"); }
  }
  window.google = { maps: {
    Map: class extends Layer {
      constructor(element, options) {
        super(options);
        window.tap = latitude => this.listeners.click({ latLng: { lat: () => latitude, lng: () => 74 } });
      }
    },
    Marker: Layer, Circle: Layer, Geocoder: Layer, Point: Layer, LatLng: Layer,
    LatLngBounds: Layer, Polyline: Layer, MapTypeId: {}, Animation: {}, SymbolPath: {},
  } };
}

async function main() {
  const bundle = await build({
    stdin: { resolveDir: path.resolve(__dirname, ".."), loader: "tsx", contents: `
      import { createRoot } from "react-dom/client";
      import Territories from "./src/components/fsm/TerritoriesManager";
      import Routes from "./src/components/fsm/RoutesManager";
      const root = createRoot(document.querySelector("main"));
      window.showRoutes = () => root.render(<Routes />);
      window.showTerritories = () => root.render(<Territories />);
      root.render(<Territories />);
    ` },
    define: { "process.env": "{}" }, jsx: "automatic", bundle: true, write: false,
    plugins: [{ name: "fixtures", setup(builder) {
      builder.onResolve({ filter: /RegionalProvider|client-loader|desktop\/cloud-endpoint/ },
        args => ({ path: args.path, namespace: "fixtures" }));
      builder.onLoad({ filter: /.*/, namespace: "fixtures" }, () => ({ contents: `
        const t = key => key;
        export const useRegional = () => ({ t }), getGoogleMaps = async () => window.google,
          cloudFetch = (...args) => window.fake(...args);
      ` }));
    } }],
  });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => route.fulfill({ contentType: "text/html", body: "<main></main>" }));
    await page.goto("http://localhost/");
    await page.evaluate(fixtures);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const click = key => page.getByText("fsm." + key, { exact: true }).first().click();
    await page.getByPlaceholder("e.g. Gulberg Zone").fill("Kotla Arab Ali Khan");
    await page.evaluate(() => window.tap(32.8));
    await page.locator("input[type=range]").press("ArrowRight");
    await click("territories.addTerritory");
    const area = await page.evaluate(() => window.calls[0].body);
    assert.equal(area.radius_km, 3.5);
    assert.equal(area.center_lat, 32.8);
    assert.equal(area.name, "Kotla Arab Ali Khan");
    await page.evaluate(() => window.showRoutes());
    await page.locator("select").first().selectOption("kotla");
    await page.getByPlaceholder("e.g. Gulberg Morning").fill("15 villages");
    for (const [choice, latitude] of [["ali", 32.8], ["new", 32.81]]) {
      await page.evaluate(lat => window.tap(lat), latitude);
      await page.locator("dialog select").selectOption(choice);
      if (choice === "new") await page.locator("dialog input").fill("Zain");
      await page.locator("dialog button").first().click();
      await page.locator("dialog").waitFor({ state: "hidden" });
    }
    await click("routes.addRoute");
    await click("routes.manageStops");
    const employee = page.locator("select:has(option[value=hamza])");
    const save = page.getByText("fsm.routes.saveAssignment", { exact: true });
    const checklist = page.getByRole("group", { name: "fsm.routes.customerAssignment" });
    const pins = checklist.locator("input");
    const checked = () => checklist.locator("input:checked").count();
    const reopen = async () => {
      await click("routes.closeStops");
      await click("routes.manageStops");
      await pins.first().waitFor();
      assert.equal(await employee.inputValue(), "hamza");
    };
    await employee.selectOption("hamza");
    await pins.first().waitFor();
    assert.equal(await checked(), 2);
    await pins.last().uncheck();
    await click("routes.saveAssignment");
    const { calls, labels } = await page.evaluate(() => ({ calls: window.calls, labels: window.labels }));
    assert.equal(calls.find(call => call.url === "/api/routes").body.name, "15 villages");
    assert.deepEqual(calls.filter(call => call.body.action === "add_stop").map(call => call.body.latitude), [32.8, 32.81]);
    assert.ok(labels.includes("1 · Ali") && labels.includes("2 · Zain"));
    assert.deepEqual(calls.at(-1), { url: "/api/identity/employees/hamza/assignment", body: {
      territory_id: "kotla", route_id: "villages", assignment_scope: "selected", customer_ids: ["ali"],
    } });
    await reopen();
    assert.equal(await checked(), 1);
    assert.ok(await pins.first().isChecked());
    const member = page.locator("fieldset > div input[type=checkbox]").first();
    await member.uncheck();
    assert.ok(await save.isDisabled());
    await member.check();
    assert.ok(await save.isEnabled());
    await employee.selectOption("other");
    assert.equal(await checked(), 2);
    await page.evaluate(() => { window.failSave = true; });
    await save.click();
    await page.getByText("Assignment failed").waitFor();
    assert.equal(await employee.inputValue(), "other");
    await page.evaluate(() => { window.failSave = false; });
    await reopen();
    assert.equal(await checked(), 1);
    await pins.first().uncheck();
    await save.click();
    await reopen();
    assert.equal(await checked(), 0);
    assert.equal(await pins.count(), 2);
    await page.evaluate(() => { window.failRead = "/api/customers"; });
    await click("routes.refresh");
    await page.getByText("Directory unavailable").waitFor();
    assert.ok(await save.isDisabled());
    await page.evaluate(() => { window.failRead = null; });
    await click("routes.refresh");
    await pins.first().waitFor();
    assert.equal(await checked(), 0);
    await pins.first().check();
    await pins.last().check();
    await save.click();
    await reopen();
    assert.equal(await checked(), 2);
    const payload = await page.evaluate(() => window.calls.at(-1).body);
    assert.equal(payload.assignment_scope, "selected");
    assert.equal(payload.customer_ids.length, 2);
    await page.evaluate(() => { window.google = undefined; window.showTerritories(); });
    await page.getByText("fsm.territories.mapApiKeyMissing").waitFor();
    await page.getByPlaceholder("e.g. Gulberg Zone").fill("Desktop fallback");
    await click("territories.addTerritory");
    const fallback = await page.evaluate(() => window.calls.at(-1).body);
    assert.equal(fallback.name, "Desktop fallback");
    assert.equal(fallback.center_lat, null);
    assert.equal(fallback.radius_km, null);
    assert.deepEqual(errors, []);
    console.log("Territory, route pins, quick creation and Hamza exclusion passed.");
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
