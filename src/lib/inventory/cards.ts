import type { Brand, Category, Product } from "@/lib/tradeos/types";
export type ProductDemand = { soldQty: number; recentSalesQuantity: number; estimatedDaysLeft: number | null; status: string };
export { formatStockQty } from "../tradeos/formatters";
export const stockState = (p: Product) => {
  const stock = Number(p.current_stock ?? 0), level = Number(p.reorder_level ?? p.minimum_stock_level ?? 0);
  if (!Number.isFinite(stock)) return "invalid";
  return stock <= 0 ? "out" : level > 0 && stock <= level ? "low" : level <= 0 ? "missing" : "healthy";
};
/** Brands belonging to a category: explicitly linked at creation, or
 *  legacy brands already used by a product in that category. */
export function brandsForCategory(categoryId: string | null, brands: Brand[], products: Product[]): Brand[] {
  if (!categoryId) return [];
  if (categoryId === "__none") {
    const used = new Set(products.filter(p => !p.category_id && p.brand_id).map(p => p.brand_id));
    return brands.filter(b => !b.category_id && used.has(b.id));
  }
  const used = new Set(products.filter(p => p.category_id === categoryId && p.brand_id).map(p => p.brand_id));
  return brands.filter(b => b.category_id === categoryId || used.has(b.id));
}
export function categorySummaries(categories: Category[], brands: Brand[], products: Product[]) {
  const active = products.filter(p => p.is_active !== false);
  const rows = categories.map(c => {
    const items = active.filter(p => p.category_id === c.id);
    return { category: c, products: items, brandCount: brandsForCategory(c.id, brands, active).length,
      stock: items.reduce((s,p)=>s+Number(p.current_stock??0),0),
      alerts: items.filter(p=>["out","low"].includes(stockState(p))).length };
  });
  const uncategorised = active.filter(p => !p.category_id || !categories.some(c=>c.id===p.category_id));
  if (uncategorised.length) rows.push({ category:{id:"__none",name:"No category",parent_category_id:null}, products:uncategorised,
    brandCount:brandsForCategory("__none",brands,active).length,
    stock:uncategorised.reduce((s,p)=>s+Number(p.current_stock??0),0),
    alerts:uncategorised.filter(p=>["out","low"].includes(stockState(p))).length });
  return rows;
}
export function brandSummaries(categoryId: string, brands: Brand[], products: Product[], categories?: Category[]) {
  const inCategory = products.filter(p=>p.is_active!==false && (categoryId==="__none"
    ? !p.category_id || Boolean(categories && !categories.some(c=>c.id===p.category_id))
    : p.category_id===categoryId));
  // Only this category's brands; empty ones included so a brand saved
  // during store setup is visible before its first product exists.
  const rows = brandsForCategory(categoryId, brands, products).map(b=>{
    const items=inCategory.filter(p=>p.brand_id===b.id);
    return { brand:b, products:items, stock:items.reduce((s,p)=>s+Number(p.current_stock??0),0),
      alerts:items.filter(p=>["out","low"].includes(stockState(p))).length };
  });
  rows.sort((a,b)=>b.products.length-a.products.length || a.brand.name.localeCompare(b.brand.name));
  const none=inCategory.filter(p=>!p.brand_id);
  if(none.length) rows.push({brand:{id:"__none",name:"No brand"},products:none,stock:none.reduce((s,p)=>s+Number(p.current_stock??0),0),alerts:none.filter(p=>["out","low"].includes(stockState(p))).length});
  return rows;
}
