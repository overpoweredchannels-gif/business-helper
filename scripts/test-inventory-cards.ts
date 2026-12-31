import assert from "node:assert";
import { brandSummaries, categorySummaries, stockState } from "../src/lib/inventory/cards";
import { inventoryAnalytics, movementTrend } from "../src/lib/inventory/analytics";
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
console.log("inventory-cards PASS");

// --- analytics ---
const now = new Date(2026, 11, 31, 12); // Thu 31 Dec 2026, local noon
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
