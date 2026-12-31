import assert from "node:assert";
import { readFileSync } from "node:fs";
import { formatBooksMoney } from "../src/lib/tradeos/formatters";
import { brandSummaries, categorySummaries, formatStockQty, stockState } from "../src/lib/inventory/cards";
const cats=[{id:"dairy",name:"Dairy",parent_category_id:null}];
const brands=[{id:"nestle",name:"Nestle"},{id:"other",name:"Other"}];
const products=[
 {id:"1",name:"Milk",brand_id:"nestle",category_id:"dairy",unit_type:"pcs",current_stock:2,reorder_level:5},
 {id:"2",name:"Yogurt",brand_id:"nestle",category_id:"dairy",unit_type:"pcs",current_stock:20,reorder_level:5},
 {id:"3",name:"Soap",brand_id:"other",category_id:null,unit_type:"pcs",current_stock:0,reorder_level:1},
] as never[];
assert.equal(stockState(products[0] as never),"low");
const c=categorySummaries(cats,brands,products as never);
assert.equal(c[0].brandCount,1); assert.equal(c[0].alerts,1); assert.equal(c[1].category.name,"No category");
const b=brandSummaries("dairy",brands,products as never);
assert.equal(b.length,1); assert.equal(b[0].brand.name,"Nestle"); assert.equal(b[0].products.length,2);
assert.equal(formatStockQty(228.44444444444446),"228.44");assert.equal(formatStockQty(0.555558),"0.56");assert.equal(formatStockQty(20),"20");
for (const [input, expected] of [
  [0.123456, "0.12"], ["1.500000", "1.5"], ["2.000000", "2"], [0, "0"], [-0, "0"],
  [0.004, "0.004"], [-0.004, "-0.004"], [0.000001, "0.000001"], [-0.123456, "-0.12"],
  [1.005, "1.01"], [-1.125, "-1.13"], [NaN, "—"], [Infinity, "—"], ["bad", "—"], ["", "—"],
] as const) assert.strictEqual(formatStockQty(input), expected, String(input));

for (const [current_stock, expected] of [[NaN, "invalid"], ["bad", "invalid"], [0.004, "low"], [-0.004, "out"]] as const) {
  assert.strictEqual(stockState({ current_stock, reorder_level: 1 } as never), expected);
}
const fractional = [0.123456, 0.004].map(current_stock => Object.freeze({
  current_stock, category_id: "dairy", brand_id: "nestle",
}));
const summary = categorySummaries(cats, brands, fractional as never)[0];
assert.strictEqual(summary.stock, 0.123456 + 0.004);
assert.strictEqual(formatStockQty(summary.stock), "0.13");
assert.match(formatBooksMoney(1.5, "USD"), /1\.50/);

// Guard the JSX bindings too. The dashboard classifier tests only check counts.
const source = (path: string) => readFileSync("src/" + path + ".tsx", "utf8");
const page = source("app/page");
assert.strictEqual(page.split("formatStockQty(item.currentStock)").length - 1, 3);
for (const field of ["topOutOfStock.currentStock", "recommendation.currentStock", "recommendation.reorderLevel",
  "product.currentStock", "product.reorderLevel", "product.suggestedReorderQuantity", "line.currentStock", "line.qty",
  "r.stock", "r.sold30", "item.quantity_ordered"]) {
  assert.ok(page.includes(`formatStockQty(${field})`), field);
}
const cards = source("components/inventory/InventoryCards");
assert.ok(cards.includes('aria-label={`${p.name} sold ${formatStockQty(d?.soldQty??0)}`}'));
assert.ok(cards.includes('state==="invalid"?"Stock unavailable"'));
const approvals = source("components/employees/EmployeeCardViews");
assert.ok(approvals.includes("formatStockQty(line.quantity)"));
assert.ok(approvals.includes("approvalPrice(line.purchase_price ?? line.unit_price, currency)"));
assert.ok(approvals.includes("formatBooksMoney(value, currency)"));
assert.ok(source("components/employees/DraftApprovalsView").includes("formatStockQty(item.quantity_ordered)"));
const profile = source("components/employees/EmployeeProfileView");
assert.ok(profile.includes("formatStockQty(row.quantity)"));
assert.ok(profile.includes("formatStockQty(row.total_hours)"));
console.log("inventory-cards PASS");
