import type { Brand, Category, Product } from "@/lib/tradeos/types";

export type ProductStatusFilter = "all" | "active" | "archived";
export type ProductSort = "name" | "stock-asc" | "stock-desc" | "price-asc" | "price-desc" | "newest";
export type OversellingPolicy = "allow" | "block";

export function filterSortProducts(
  products: readonly Product[],
  opts: { categoryId?: string | null; brandId?: string | null; status?: ProductStatusFilter; sort?: ProductSort },
): Product[] {
  const rows = products.filter((p) =>
    (!opts.categoryId || String(p.category_id ?? "") === opts.categoryId) &&
    (!opts.brandId || String(p.brand_id ?? "") === opts.brandId) &&
    (opts.status !== "active" || p.is_active !== false) &&
    (opts.status !== "archived" || p.is_active === false));
  const num = (v: unknown) => Number.isFinite(Number(v)) ? Number(v) : 0;
  return [...rows].sort((a, b) => {
    switch (opts.sort) {
      case "stock-asc": return num(a.current_stock) - num(b.current_stock) || a.name.localeCompare(b.name);
      case "stock-desc": return num(b.current_stock) - num(a.current_stock) || a.name.localeCompare(b.name);
      case "price-asc": return num(a.default_selling_price) - num(b.default_selling_price) || a.name.localeCompare(b.name);
      case "price-desc": return num(b.default_selling_price) - num(a.default_selling_price) || a.name.localeCompare(b.name);
      case "newest": return String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")) || a.name.localeCompare(b.name);
      default: return a.name.localeCompare(b.name);
    }
  });
}

/** Warning only (Umair: warn, do not block) for zero / below-cost selling price. */
export function sellingPriceWarning(sellingRaw: string, purchaseRaw: string, defaultPurchaseRaw = ""): string | null {
  if (sellingRaw.trim() === "") return null;
  const selling = Number(sellingRaw);
  if (!Number.isFinite(selling)) return null;
  if (selling === 0) return "Warning: selling price is 0. Save anyway?";
  const cost = [purchaseRaw, defaultPurchaseRaw].map(Number).find((v) => Number.isFinite(v) && v > 0);
  if (cost && selling < cost) return `Warning: selling price ${selling} is below purchase cost ${cost}. Save anyway?`;
  return null;
}

/**
 * Umair 28 Dec: overselling allow-tick at product, brand and category.
 * Most specific explicit tick wins; no tick anywhere = sale limited to stock.
 */
export function resolveOversellingPolicy(
  product: Pick<Product, "overselling_policy" | "brand_id" | "category_id">,
  brands: readonly Brand[],
  categories: readonly Category[],
): OversellingPolicy {
  if (product.overselling_policy === "allow" || product.overselling_policy === "block") return product.overselling_policy;
  const brand = brands.find((b) => String(b.id) === String(product.brand_id));
  if (brand?.overselling_policy === "allow" || brand?.overselling_policy === "block") return brand.overselling_policy;
  let categoryId: string | null | undefined = product.category_id;
  for (let hops = 0; categoryId && hops < 20; hops += 1) {
    const category = categories.find((c) => String(c.id) === String(categoryId));
    if (!category) break;
    if (category.overselling_policy === "allow" || category.overselling_policy === "block") return category.overselling_policy;
    categoryId = category.parent_category_id;
  }
  return "block";
}
