import type { Brand, Category, Product } from "@/lib/tradeos/types";
export type ProductDemand = { soldQty: number; recentSalesQuantity: number; estimatedDaysLeft: number | null; status: string };
export { formatStockQty } from "../tradeos/formatters";
export const stockState = (p: Product) => {
  const stock = Number(p.current_stock ?? 0), level = Number(p.reorder_level ?? p.minimum_stock_level ?? 0);
  if (!Number.isFinite(stock)) return "invalid";
  return stock <= 0 ? "out" : level > 0 && stock <= level ? "low" : level <= 0 ? "missing" : "healthy";
};
export function categorySummaries(categories: Category[], brands: Brand[], products: Product[]) {
  const active = products.filter(p => p.is_active !== false);
  const rows = categories.map(c => {
    const items = active.filter(p => p.category_id === c.id);
    return { category: c, products: items, brandCount: brands.length,
      stock: items.reduce((s,p)=>s+Number(p.current_stock??0),0),
      alerts: items.filter(p=>["out","low"].includes(stockState(p))).length };
  });
  const uncategorised = active.filter(p => !p.category_id || !categories.some(c=>c.id===p.category_id));
  if (uncategorised.length) rows.push({ category:{id:"__none",name:"No category",parent_category_id:null}, products:uncategorised,
    brandCount:brands.length,
    stock:uncategorised.reduce((s,p)=>s+Number(p.current_stock??0),0),
    alerts:uncategorised.filter(p=>["out","low"].includes(stockState(p))).length });
  return rows;
}
export function brandSummaries(categoryId: string, brands: Brand[], products: Product[], categories?: Category[]) {
  const inCategory = products.filter(p=>p.is_active!==false && (categoryId==="__none"
    ? !p.category_id || Boolean(categories && !categories.some(c=>c.id===p.category_id))
    : p.category_id===categoryId));
  // Include empty brands too: a brand saved during store setup must be
  // visible immediately, before its first product exists in this category.
  const rows = brands.map(b=>{
    const items=inCategory.filter(p=>p.brand_id===b.id);
    return { brand:b, products:items, stock:items.reduce((s,p)=>s+Number(p.current_stock??0),0),
      alerts:items.filter(p=>["out","low"].includes(stockState(p))).length };
  });
  rows.sort((a,b)=>b.products.length-a.products.length || a.brand.name.localeCompare(b.brand.name));
  const none=inCategory.filter(p=>!p.brand_id);
  if(none.length) rows.push({brand:{id:"__none",name:"No brand"},products:none,stock:none.reduce((s,p)=>s+Number(p.current_stock??0),0),alerts:none.filter(p=>["out","low"].includes(stockState(p))).length});
  return rows;
}
