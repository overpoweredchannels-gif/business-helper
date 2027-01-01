import assert from "node:assert";
import { readFileSync } from "node:fs";
import { filterSortProducts, resolveOversellingPolicy, sellingPriceWarning } from "../src/lib/products/catalog-filters";

const products = [
  { id: "1", name: "B Milk", brand_id: "nestle", category_id: "dairy", unit_type: "pcs", current_stock: 2, default_selling_price: 50, is_active: true, created_at: "2026-12-01" },
  { id: "2", name: "A Yogurt", brand_id: "nestle", category_id: "dairy", unit_type: "pcs", current_stock: 20, default_selling_price: 30, is_active: false, created_at: "2026-12-03" },
  { id: "3", name: "Soap", brand_id: "other", category_id: "care", unit_type: "pcs", current_stock: 0, default_selling_price: 10, is_active: true, created_at: "2026-12-02" },
] as never[];
assert.deepEqual(filterSortProducts(products, { categoryId: "dairy" }).map(p => p.id), ["2", "1"]);
assert.deepEqual(filterSortProducts(products, { brandId: "nestle", status: "active" }).map(p => p.id), ["1"]);
assert.deepEqual(filterSortProducts(products, { status: "archived" }).map(p => p.id), ["2"]);
assert.deepEqual(filterSortProducts(products, { sort: "stock-desc" }).map(p => p.id), ["2", "1", "3"]);
assert.deepEqual(filterSortProducts(products, { sort: "price-asc" }).map(p => p.id), ["3", "2", "1"]);
assert.deepEqual(filterSortProducts(products, { sort: "newest" }).map(p => p.id), ["2", "3", "1"]);

assert.match(sellingPriceWarning("0", "100") ?? "", /selling price is 0/);
assert.match(sellingPriceWarning("80", "100") ?? "", /below purchase cost/);
assert.equal(sellingPriceWarning("100", "100"), null);
assert.equal(sellingPriceWarning("", "100"), null);

const brands = [{ id: "nestle", name: "Nestle", overselling_policy: "allow" as const }];
const cats = [{ id: "dairy", name: "Dairy", parent_category_id: null, overselling_policy: "block" as const }];
assert.equal(resolveOversellingPolicy({ overselling_policy: null, brand_id: "nestle", category_id: "dairy" }, brands, cats), "allow"); // brand tick
assert.equal(resolveOversellingPolicy({ overselling_policy: "block", brand_id: "nestle", category_id: "dairy" }, brands, cats), "block"); // product wins
assert.equal(resolveOversellingPolicy({ overselling_policy: null, brand_id: null, category_id: "dairy" }, brands, cats), "block"); // category
assert.equal(resolveOversellingPolicy({ overselling_policy: null, brand_id: null, category_id: null }, [], []), "block"); // no tick = limited

const page = readFileSync("src/app/page.tsx", "utf8");
assert.ok(!page.includes('"customer-credit", "customer-payments", "products", "brands"')); // Products back in sidebar/search
assert.ok(page.includes("filterSortProducts(ranked"));
assert.ok(page.includes("sellingPriceWarning(productSellingPrice"));
assert.ok(page.includes("window.confirm(`Archive ${productToArchive?.name"));
assert.ok(page.includes("onOpenSaleHistory={(product) =>"));
assert.ok(page.includes("initialProductId={saleHistoryProductId}"));
const cards = readFileSync("src/components/inventory/InventoryCards.tsx", "utf8");
assert.ok(cards.includes("View sale history"));
assert.ok(cards.includes("Allow overselling"));
const migration = readFileSync("src/lib/migrations/20270101_brand_overselling.sql", "utf8");
assert.ok(migration.includes("brands add column if not exists overselling_policy"));
assert.ok(migration.includes("return 'block'"));
console.log("stock-products PASS");
