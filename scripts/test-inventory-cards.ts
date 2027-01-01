import assert from "node:assert";
import { readFileSync } from "node:fs";
import { formatBooksMoney } from "../src/lib/tradeos/formatters";
import { brandSummaries, brandsForCategory, categorySummaries, formatStockQty, stockState } from "../src/lib/inventory/cards";
import { inventoryAnalytics, inventoryAnalyticsLines, isInventorySaleIncluded, movementTrend } from "../src/lib/inventory/analytics";
import { allPages } from "../src/lib/supabase/all-pages";
const cats=[{id:"dairy",name:"Dairy",parent_category_id:null}];
const brands=[{id:"nestle",name:"Nestle",category_id:"dairy"},{id:"other",name:"Other",category_id:"soap-cat"},{id:"empty",name:"EmptyOil",category_id:"dairy"}];
const products=[
 {id:"1",name:"Milk",brand_id:"nestle",category_id:"dairy",unit_type:"pcs",current_stock:2,reorder_level:5},
 {id:"2",name:"Yogurt",brand_id:"nestle",category_id:"dairy",unit_type:"pcs",current_stock:20,reorder_level:5},
 {id:"3",name:"Soap",brand_id:"other",category_id:null,unit_type:"pcs",current_stock:0,reorder_level:1},
] as never[];
assert.equal(stockState(products[0] as never),"low");
const c=categorySummaries(cats,brands,products as never);
assert.equal(c[0].brandCount,2); // only dairy brands, incl. empty setup brand assert.equal(c[0].alerts,1); assert.equal(c[1].category.name,"No category");
const b=brandSummaries("dairy",brands,products as never);
assert.equal(b.length,2); assert.equal(b[0].brand.name,"Nestle"); assert.equal(b[0].products.length,2);
assert.equal(b[1].brand.name,"EmptyOil"); assert.equal(b[1].products.length,0); // empty category brand visible; other-category brand excluded
assert.deepEqual(brandsForCategory(null,brands,products as never),[]); // no category = no brands
assert.deepEqual(brandsForCategory("dairy",brands,products as never).map(x=>x.id),["nestle","empty"]);
const orphaned = { id: "4", name: "Orphaned", brand_id: "nestle", category_id: "deleted-category", current_stock: 2, reorder_level: 5 };
assert.equal(brandSummaries("__none",brands,[...products,orphaned] as never,cats).find(r=>r.brand.id==="nestle"),undefined); // dairy brand not in No-category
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
assert.ok(cards.includes('Stock value (FIFO landed cost)'));
assert.ok(cards.includes('Unknown-cost estimate (selling price)'));
assert.ok(cards.includes("canAdjustInventory&&<div"));
assert.ok(cards.includes("if(result.ok)setForm(null)")); // duplicate/error keeps form open
assert.ok(cards.includes("catalogMsg")); // visible success/error in Inventory
assert.ok(page.includes("return { ok: false, message }"));
assert.ok(page.includes("Select category first"));
assert.ok(page.indexOf("ref={productCategoryRef}") < page.indexOf("ref={productBrandRef}")); // Name -> Category -> Brand
assert.ok(!cards.includes("stock*priceOf"));
assert.ok(page.includes("stockValuation={inventoryValuation.products}"));
assert.ok(page.includes("canAdjustInventory={canManageInventory}"));
assert.ok(page.includes("{editingProductId && canManageInventory && ("));
assert.ok(page.includes("disabled={!canManageInventory}"));
assert.ok(page.includes("canManageInventory && productAddStock.trim() !== \"\" ? Number(productAddStock) : 0"));
const addStockSubmit = page.indexOf("const addQty = canManageInventory && productAddStock.trim()");
assert.ok(addStockSubmit > 0);
assert.ok(page.slice(addStockSubmit, page.indexOf("setInventoryProductEditor(null);", addStockSubmit)).includes("if (addQty > 0)"));
assert.ok(page.includes("if (!canManageInventory) {\n      setBulkStockError"));
assert.ok(page.includes("if (!canManageInventory) {\n      setAdjustmentError"));
assert.ok(page.includes("Product details saved, but stock could not be added:"));
assert.ok(page.includes("inventoryAnalyticsLines("));
assert.ok(page.includes(".filter((tx) => isInventorySaleIncluded(tx.status))"));
assert.ok(page.includes("quantityToMainUnits(safeNumber(item.quantity), item.unit_mode ?? \"main\", fifoProductsById.get(key)?.units_per_pack)"));
assert.ok(page.includes("- quantityToMainUnits(safeNumber(item.quantity), item.unit_mode ?? \"main\", fifoProductsById.get(key)?.units_per_pack)"));
assert.ok(page.includes("new Date(new Date(inventoryAnalyticsData.to).getTime() - 1)"));
assert.ok(page.includes("sellingPrice: item.selling_price"));
assert.ok(page.includes("discount: item.discount"));
assert.ok(page.includes("unitMode: item.unit_mode"));
assert.ok(page.includes("products,\n    );"));
assert.ok(page.includes("discountAmount: tx.discount_amount"));
assert.ok(page.includes("status: tx.status"));
assert.ok(page.includes("status: salesReturn.status"));
assert.ok(page.includes("const readAllSales = (splitColumn: string, includeRequestId = true) =>"));
assert.ok(page.includes("allPages((from, to) => readSales(splitColumn, includeRequestId).range(from, to))"));
assert.ok(page.includes("allPages((from, to) => query.range(from, to))"));
assert.ok(page.includes('allPages((from, to) => supabase\n        .from("sales_returns")'));
assert.ok(page.includes("const rows: SalesReturnItem[] = [];"));
assert.ok(page.includes(".in(\"sales_return_id\", ids.slice(index, index + 500))"));
assert.ok(page.includes("inventoryProductEditorError && ("));
assert.ok(page.includes("role=\"alert\" className=\"mb-4 rounded-lg border border-destructive"));
assert.ok(page.includes("if (inventoryProductEditorError) setInventoryProductEditorError(null);"));
assert.ok(!page.includes("item.line_total ?? item.total_amount"));
const partialSaveFailure = page.indexOf("Product details saved, but stock could not be added:");
assert.ok(page.slice(partialSaveFailure, page.indexOf("setInventoryProductEditor(null);", partialSaveFailure)).includes("return;"));
const approvals = source("components/employees/EmployeeCardViews");
assert.ok(approvals.includes("formatStockQty(line.quantity)"));
assert.ok(approvals.includes("approvalPrice(line.purchase_price ?? line.unit_price, currency)"));
assert.ok(approvals.includes("formatBooksMoney(value, currency)"));
assert.ok(source("components/employees/DraftApprovalsView").includes("formatStockQty(item.quantity_ordered)"));
const profile = source("components/employees/EmployeeProfileView");
assert.ok(profile.includes("formatStockQty(row.quantity)"));
assert.ok(profile.includes("formatStockQty(row.total_hours)"));
console.log("inventory-cards PASS");

// --- analytics ---
const now = new Date(2026, 11, 31, 12); // Thu 31 Dec 2026, local noon
const netLines = inventoryAnalyticsLines(
  [
    { id: "sale", status: "confirmed", customerId: "c1", customerName: "Ali", saleDate: "2026-12-31", discountAmount: 10 },
    { id: "void-sale", status: "void", saleDate: "2026-12-31", discountAmount: 0 },
  ],
  [
    { salesTransactionId: "sale", productId: "1", quantity: 2, sellingPrice: 100, discount: 10 },
    { salesTransactionId: "sale", productId: "2", quantity: 1, sellingPrice: 50, discount: 0 },
    { salesTransactionId: "void-sale", productId: "1", quantity: 1, sellingPrice: 500, discount: 0 },
  ],
  [
    { id: "return", salesTransactionId: "sale", status: "confirmed", returnDate: "2026-12-31" },
    { id: "cancelled-return", salesTransactionId: "sale", status: "cancelled", returnDate: "2026-12-31" },
    { id: "void-sale-return", salesTransactionId: "void-sale", status: "confirmed", returnDate: "2026-12-31" },
  ],
  [
    { salesReturnId: "return", productId: "1", quantity: 1, unitPrice: 100, discount: 5 },
    { salesReturnId: "cancelled-return", productId: "2", quantity: 1, unitPrice: 50, discount: 0 },
    { salesReturnId: "void-sale-return", productId: "1", quantity: 1, unitPrice: 500, discount: 0 },
  ],
);
assert.deepEqual(netLines.map(line => [line.productId, line.quantity, line.amount]), [
  ["1", 2, 182.08], ["2", 1, 47.92], ["1", -1, -91.04],
]);
assert.equal(inventoryAnalytics(netLines, products as never, cats, brands, "day", now).totals.amount, 138.96);

for (const status of ["confirmed", "paid", "partially_paid"]) assert.equal(isInventorySaleIncluded(status), true);
for (const status of ["draft", "pending_approval", "cancelled", "void", "unknown", null]) {
  assert.equal(isInventorySaleIncluded(status), false, String(status));
}
const subunitLines = inventoryAnalyticsLines(
  [
    { id: "subunit-sale", status: "paid", saleDate: "2026-12-31" },
    { id: "draft-sale", status: "draft", saleDate: "2026-12-31" },
    { id: "pending-sale", status: "pending_approval", saleDate: "2026-12-31" },
  ],
  [
    { salesTransactionId: "subunit-sale", productId: "1", quantity: 20, sellingPrice: 5, unitMode: "subunit" },
    { salesTransactionId: "draft-sale", productId: "1", quantity: 10, sellingPrice: 5, unitMode: "subunit" },
    { salesTransactionId: "pending-sale", productId: "1", quantity: 10, sellingPrice: 5, unitMode: "subunit" },
  ],
  [
    { id: "subunit-return", salesTransactionId: "subunit-sale", status: "confirmed", returnDate: "2026-12-31" },
    { id: "draft-sale-return", salesTransactionId: "draft-sale", status: "confirmed", returnDate: "2026-12-31" },
  ],
  [
    { salesReturnId: "subunit-return", productId: "1", quantity: 5, unitPrice: 5, unitMode: "subunit" },
    { salesReturnId: "draft-sale-return", productId: "1", quantity: 10, unitPrice: 5, unitMode: "subunit" },
  ],
  [{ id: "1", units_per_pack: 10 }],
);
assert.deepEqual(subunitLines.map(line => [line.quantity, line.amount]), [[2, 100], [-0.5, -25]]);

const lines = [
  { productId: "1", quantity: 2, amount: 200, date: "2026-12-31", customerId: "c1", customerName: "Ali" },
  { productId: "1", quantity: 1, amount: 100, date: "2026-12-30", customerId: "c1", customerName: "Ali" },
  { productId: "2", quantity: 5, amount: 250, date: "2026-12-31", customerId: null, customerName: null },
  { productId: "3", quantity: 3, amount: 90, date: "2026-12-15", customerId: "c2", customerName: "Sara" },
  { productId: "1", quantity: 99, amount: 9900, date: "2026-11-01", customerId: "c1", customerName: "Ali" },
  { productId: "99", quantity: 1, amount: 10, date: "2026-12-31", customerId: null, customerName: null },
  { productId: "2", quantity: -1, amount: -50, date: "2026-12-31", customerId: "c2", customerName: "Sara" },
];
const day = inventoryAnalytics(lines, products as never, cats, brands, "day", now);
assert.deepEqual(day.totals, { quantity: 11, amount: 600, lineCount: 6, productCount: 4, customerCount: 3 });
assert.equal(day.categories[0].name, "Dairy");
assert.equal(day.categories[0].amount, 500);
assert.equal(day.categories[0].sharePercent, 83.3);
assert.equal(day.categories[1].name, "No category");
assert.equal(day.categories[1].amount, 100); // Soap 90 + unknown product 10
assert.deepEqual(day.brands.map((b) => [b.name, b.amount]), [["Nestle", 500], ["Other", 90], ["No brand", 10]]);
assert.deepEqual(day.products.map((p) => [p.name, p.quantity, p.amount]),
  [["Milk", 3, 300], ["Yogurt", 4, 200], ["Soap", 3, 90], ["Unknown product", 1, 10]]);
assert.equal(day.products[0].categoryName, "Dairy");
assert.equal(day.products[0].brandName, "Nestle");
assert.deepEqual(day.customerProducts.map((r) => [r.customerName, r.productName, r.amount]),
  [["Ali", "Milk", 300], ["Walk-in", "Yogurt", 250], ["Sara", "Soap", 90],
   ["Walk-in", "Unknown product", 10], ["Sara", "Yogurt", -50]]);
assert.equal(day.customerProducts[0].lastDate, new Date(2026, 11, 31).toISOString());
assert.equal(day.trend.length, 30);
assert.equal(day.trend[0].key, "2026-12-02");
assert.equal(day.trend[0].amount, 0); // zero-filled
assert.equal(day.trend[29].key, "2026-12-31");
assert.equal(day.trend[29].amount, 410);
assert.equal(day.trend[28].amount, 100);
assert.equal(day.trend.find((b) => b.key === "2026-12-15")?.amount, 90);

const month = inventoryAnalytics(lines, products as never, cats, brands, "month", now);
assert.equal(month.trend.length, 12);
assert.equal(month.trend[0].key, "2026-01");
assert.equal(month.trend[11].key, "2026-12");
assert.equal(month.totals.amount, 10500); // November line inside the 12-month window
assert.equal(month.trend.find((b) => b.key === "2026-11")?.amount, 9900);
assert.equal(month.trend[11].amount, 600);

const week = inventoryAnalytics(lines, products as never, cats, brands, "week", now);
assert.equal(week.trend.length, 12);
assert.equal(week.trend[11].key, "2026-12-28"); // Monday of the current week
assert.equal(week.trend[11].amount, 510);
assert.equal(week.totals.amount, 10500);

const movements = [
  { productId: "1", quantityDelta: 10, date: "2026-12-30", movementType: "purchase_in" },
  { productId: "1", quantityDelta: -3, date: "2026-12-31", movementType: "sale_out" },
  { productId: "1", quantityDelta: -1, date: "2026-12-31", movementType: "adjustment_out" },
  { productId: "2", quantityDelta: 5, date: "2026-12-15", movementType: "purchase_in" },
];
const moveDay = movementTrend(movements, "day"); // no now: earliest..latest, zero-filled
assert.equal(moveDay.length, 17);
assert.equal(moveDay[0].key, "2026-12-15");
assert.deepEqual([moveDay[0].inQuantity, moveDay[0].outQuantity, moveDay[0].netQuantity], [5, 0, 5]);
assert.equal(moveDay[1].movementCount, 0);
assert.deepEqual([moveDay[16].inQuantity, moveDay[16].outQuantity, moveDay[16].netQuantity], [0, 4, -4]);
assert.equal(moveDay[16].byType.sale_out, -3);
const boundedMoveDay = movementTrend([
  ...movements,
  { productId: "1", quantityDelta: 100, date: "2025-01-01", movementType: "purchase_in" },
], "day", now);
assert.equal(boundedMoveDay.length, 30);
assert.equal(boundedMoveDay[0].key, "2026-12-02");
assert.equal(boundedMoveDay.reduce((sum, bucket) => sum + bucket.inQuantity, 0), 15);
const moveMonth = movementTrend(movements, "month");
assert.equal(moveMonth.length, 1);
assert.deepEqual([moveMonth[0].inQuantity, moveMonth[0].outQuantity, moveMonth[0].netQuantity, moveMonth[0].movementCount], [15, 4, 11, 4]);
const moveWeek = movementTrend(movements, "week", now); // windowed like inventoryAnalytics
assert.equal(moveWeek.length, 12);
assert.equal(moveWeek[11].key, "2026-12-28");
assert.deepEqual([moveWeek[11].inQuantity, moveWeek[11].outQuantity, moveWeek[11].netQuantity], [10, 4, 6]);
assert.deepEqual(movementTrend([], "day"), []);
assert.equal(movementTrend([], "day", now).length, 30);
console.log("inventory-analytics PASS");

void (async () => {
  const expected = Array.from({ length: 1_205 }, (_, index) => `row-${index}`);
  let pageCount = 0;
  const result = await allPages(async (from, to) => {
    pageCount += 1;
    return { data: expected.slice(from, to + 1), error: null };
  });
  assert.deepEqual(result, { data: expected, error: null });
  assert.equal(pageCount, 3);
  console.log("inventory-pagination PASS");
})().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
