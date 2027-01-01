import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { Sidebar } from "../src/components/dashboard/Sidebar";
import { groupNavigationItems, moveGroupedNavigationItem } from "../src/lib/dashboard/navigation-groups";
import { navigationLabel } from "../src/lib/regional/navigation";
import { navigationItems } from "../src/lib/tradeos/constants";

const groups = groupNavigationItems(navigationItems);
assert.deepEqual(groups.filter(group => group.standalone).map(group => [group.label, group.items.map(item => item.id)]), [["Home", ["dashboard"]], ["Sales", ["sales"]], ["Customers", ["customers", "customer-payments", "customer-credit"]], ["Employees", ["employees"]], ["Inventory", ["inventory"]], ["Suppliers", ["suppliers", "purchases", "supplier-payments", "supplier-ledger"]], ["Expenses", ["expenses"]], ["Analytics", ["profit-loss"]], ["Export Business Records", ["business-records"]], ["AANKH AI", ["ai-assistant"]], ["Setup & Data Import", ["setup-import"]], ["Settings", ["business-settings"]]]);
for (const [language, label] of [["en", "Employees"], ["es", "Empleados"], ["it", "Dipendenti"], ["ur", "ملازمین"]] as const) {
  assert.equal(navigationLabel("employees", "Employee Settings", language), label);
}
for (const id of ["territories", "routes", "live-tracking", "staff-duty", "staff-permissions", "approvals", "collections", "notifications"]) {
  assert.ok(!navigationItems.some(item => item.id === id), `${id} is outside the sidebar`);
}
assert.deepEqual(groups.map(group => group.label), ["Home", "Sales", "Customers", "Employees", "Inventory", "Suppliers", "Expenses", "Analytics", "Export Business Records", "AANKH AI", "Setup & Data Import", "Settings"]);
assert.deepEqual(groups.flatMap(group => group.items.map(item => item.id)).sort(), navigationItems.filter(item=>!["products","brands","categories"].includes(item.id)).map(item=>item.id).sort(), "products/brands/categories inside Inventory only");
const restricted = navigationItems.filter(item => ["dashboard", "sales", "purchases", "customer-payments"].includes(item.id));
assert.deepEqual(groupNavigationItems(restricted).map(group => group.label), ["Home", "Sales", "Customers", "Suppliers"]);
const reversed = navigationItems.toReversed();
assert.deepEqual(groupNavigationItems(reversed).find(group => group.label === "Inventory")?.items.map(item => item.id), ["inventory"]);
const render = (customizeMode = false) => renderToStaticMarkup(<Sidebar items={restricted} activeSection="sales" onSectionChange={() => undefined} hiddenIds={["customer-payments"]} canCustomize customizeMode={customizeMode} />);
const html = render();
assert.equal((html.match(/data-(?:nav|shortcut)-id="sales"/g) ?? []).length, 1, "pinned Sales replaces its Workspace entry instead of duplicating it");
assert.match(html, /data-standalone-group="Suppliers"/, "permitted groups are rendered");
assert.match(html, /hybrid-standalone/, "standalone groups are rendered");
assert.equal((html.match(/aria-current="page"/g)??[]).length,1,"the single rendered active Sales entry receives aria-current");
assert.doesNotMatch(html, /data-nav-id="customer-payments"|data-nav-id="business-settings"/, "hidden and ungranted pages stay out of navigation");
const fullNavigation = renderToStaticMarkup(<Sidebar items={navigationItems} activeSection="sales" onSectionChange={() => undefined} />);
const employeeRow = fullNavigation.match(/<div data-nav-id="employees"[\s\S]*?<\/div>/)?.[0] ?? "";
assert.ok(employeeRow, "Employees remains in the workspace navigation");
assert.doesNotMatch(employeeRow, /font-semibold|aria-current="page"/, "inactive Employees is neither bold nor current");
assert.equal((fullNavigation.match(/aria-current="page"/g) ?? []).length, 1, "full navigation keeps exactly one current destination");
assert.doesNotMatch(fullNavigation, /hybrid-group-toggle[^>]*font-semibold/, "inactive group headers such as Analytics are not rendered bold");
const editing = render(true);
assert.doesNotMatch(editing, /data-nav-id="customer-payments"|data-nav-id="business-settings"/, "customization never replaces grouped navigation");
assert.match(editing, /data-standalone-group="Suppliers"/, "grouped navigation stays stable");
assert.match(editing, /hybrid-standalone/, "standalone navigation stays stable");
const moved = moveGroupedNavigationItem(navigationItems, null, "suppliers", "up");
assert.ok(moved.indexOf("suppliers") < moved.indexOf("purchases"));
assert.deepEqual(moved.filter(id=>id!=="suppliers"&&id!=="purchases"),navigationItems.map(item=>item.id).filter(id=>id!=="suppliers"&&id!=="purchases"));
for(const id of ["sales"]) assert.deepEqual(moveGroupedNavigationItem(navigationItems,null,id,"down"),navigationItems.map(item=>item.id),"Direct destinations do not cross groups");
assert.deepEqual(moveGroupedNavigationItem(navigationItems, null, "sales", "up"), navigationItems.map(item=>item.id), "standalone Sales destination is not reordered into other groups");
const saved = ["suppliers","purchases","inventory"];
const restored = moveGroupedNavigationItem(navigationItems,saved,"purchases","up");
assert.equal(restored[0],"purchases");
assert.equal(restored.length,navigationItems.length);
assert.deepEqual(moveGroupedNavigationItem(navigationItems,saved,"employees","up"), moveGroupedNavigationItem(navigationItems,saved,"employees","down"), "direct destinations are not reordered into other groups");
console.log("Navigation groups passed: destination coverage, permissions boundary, saved ordering, hidden pages, active page and customization.");
