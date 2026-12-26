import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { Sidebar } from "../src/components/dashboard/Sidebar";
import { groupNavigationItems, moveGroupedNavigationItem } from "../src/lib/dashboard/navigation-groups";
import { navigationLabel } from "../src/lib/regional/navigation";
import { navigationItems } from "../src/lib/tradeos/constants";

const groups = groupNavigationItems(navigationItems);
assert.deepEqual(groups.filter(group => group.standalone).map(group => [group.label, group.items.map(item => item.id)]), [["Home", ["dashboard"]], ["Employees", ["employees"]], ["Setup & Data Import", ["setup-import"]], ["Settings", ["business-settings"]]]);
for (const [language, label] of [["en", "Employees"], ["es", "Empleados"], ["it", "Dipendenti"], ["ur", "ملازمین"]] as const) {
  assert.equal(navigationLabel("employees", "Employee Settings", language), label);
}
for (const id of ["territories", "routes", "live-tracking", "staff-duty", "staff-permissions", "approvals", "collections", "notifications"]) {
  assert.ok(!navigationItems.some(item => item.id === id), `${id} is outside the sidebar`);
}
assert.deepEqual(groups.map(group => group.label), ["Home", "Sales & customers", "Employees", "Stock & products", "Purchasing", "Money", "Reports & insights", "AI tools", "Setup & Data Import", "Settings"]);
assert.deepEqual(groups.flatMap(group => group.items.map(item => item.id)).sort(), navigationItems.map(item => item.id).sort(), "every permitted destination occurs exactly once");
const restricted = navigationItems.filter(item => ["dashboard", "sales", "customer-payments"].includes(item.id));
assert.deepEqual(groupNavigationItems(restricted).map(group => group.label), ["Home", "Sales & customers", "Money"]);
const reversed = navigationItems.toReversed();
assert.deepEqual(groupNavigationItems(reversed).find(group => group.label === "Stock & products")?.items.map(item => item.id), ["inventory", "categories", "brands", "products"], "saved relative order is retained within groups");
const render = (customizeMode = false) => renderToStaticMarkup(<Sidebar items={restricted} activeSection="sales" onSectionChange={() => undefined} hiddenIds={["customer-payments"]} canCustomize customizeMode={customizeMode} />);
const html = render();
assert.match(html, /aankh-nav-group/, "permitted groups are rendered");
assert.match(html, /aria-current="page"/);
assert.doesNotMatch(html, /data-nav-id="customer-payments"|data-nav-id="business-settings"/, "hidden and ungranted pages stay out of navigation");
const editing = render(true);
assert.doesNotMatch(editing, /data-nav-id="customer-payments"|data-nav-id="business-settings"/, "customization never replaces grouped navigation");
assert.match(editing, /aankh-nav-group/, "grouped navigation stays stable");
const moved = moveGroupedNavigationItem(navigationItems, null, "sales", "up");
assert.ok(moved.indexOf("sales") < moved.indexOf("customers"));
assert.deepEqual(moved.filter(id=>id!=="sales"&&id!=="customers"),navigationItems.map(item=>item.id).filter(id=>id!=="sales"&&id!=="customers"));
const saved = ["brands","products","inventory"];
const restored = moveGroupedNavigationItem(navigationItems,saved,"products","up");
assert.equal(restored[0],"products");
assert.equal(restored.length,navigationItems.length);
assert.deepEqual(moveGroupedNavigationItem(navigationItems,saved,"employees","up"), moveGroupedNavigationItem(navigationItems,saved,"employees","down"), "direct destinations are not reordered into other groups");
console.log("Navigation groups passed: destination coverage, permissions boundary, saved ordering, hidden pages, active page and customization.");
