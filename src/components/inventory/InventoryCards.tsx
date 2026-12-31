"use client";
import { useMemo, useState } from "react";
import type { Brand, Category, Product } from "@/lib/tradeos/types";
import { brandSummaries, categorySummaries, formatStockQty, stockState, type ProductDemand } from "@/lib/inventory/cards";

type Props = {
  categories: Category[]; brands: Brand[]; products: Product[];
  demand: Record<string, ProductDemand>; canManage: boolean; formatMoney: (n:number)=>string;
  onAddCategory:(name:string)=>Promise<void>|void; onRenameCategory:(id:string,name:string)=>Promise<void>|void; onDeleteCategory:(id:string)=>void;
  onAddBrand:(name:string)=>Promise<void>|void; onRenameBrand:(id:string,name:string)=>Promise<void>|void; onDeleteBrand:(id:string)=>void;
  onAddProduct:(categoryId:string|null,brandId:string|null)=>void; onEditProduct:(p:Product)=>void;
};
const btn="min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring";
const primary="min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-ring";
const card="aankh-card rounded-xl border border-border bg-card p-5 text-left shadow-sm";

export default function InventoryCards(props:Props){
  const [categoryId,setCategoryId]=useState<string|null>(null);
  const [brandId,setBrandId]=useState<string|null>(null);
  const [form,setForm]=useState<null|{kind:"category"|"brand";id?:string;name:string}>(null);
  const cats=useMemo(()=>categorySummaries(props.categories,props.brands,props.products),[props.categories,props.brands,props.products]);
  const category=cats.find(c=>c.category.id===categoryId);
  const brandRows=useMemo(()=>categoryId?brandSummaries(categoryId,props.brands,props.products):[],[categoryId,props.brands,props.products]);
  const brand=brandRows.find(b=>b.brand.id===brandId);
  const alerts=props.products.filter(p=>p.is_active!==false&&["out","low"].includes(stockState(p)));
  const submit=async()=>{ if(!form?.name.trim())return;
    if(form.kind==="category"){ if(form.id) await props.onRenameCategory(form.id,form.name.trim()); else await props.onAddCategory(form.name.trim()); }
    else if(form.id) await props.onRenameBrand(form.id,form.name.trim()); else await props.onAddBrand(form.name.trim());
    setForm(null); };
  return <div className="space-y-5">
    {alerts.length>0&&<div role="alert" className="rounded-xl border border-border bg-warning-light p-4 text-sm text-foreground">
      <strong>{alerts.length} low-stock alert{alerts.length===1?"":"s"}:</strong>{" "}
      {alerts.slice(0,6).map(p=>`${p.name} (${formatStockQty(Number(p.current_stock??0))} left)`).join(" · ")}
      {alerts.length>6?` · +${alerts.length-6} more`:""}</div>}
    <nav aria-label="Inventory breadcrumb" className="flex flex-wrap items-center gap-2 text-sm">
      <button className={btn} onClick={()=>{setCategoryId(null);setBrandId(null);}}>Inventory</button>
      {category&&<><span aria-hidden>›</span><button className={btn} onClick={()=>setBrandId(null)}>{category.category.name}</button></>}
      {brand&&<><span aria-hidden>›</span><span className="font-semibold">{brand.brand.name}</span></>}
    </nav>
    {form&&<div className="workspace-form grid gap-3 rounded-xl border border-border bg-card p-5 sm:grid-cols-[1fr_auto_auto] sm:items-end">
      <label className="flex flex-col gap-2 text-sm"><span>{form.id?"Edit":"New"} {form.kind} name</span>
      <input autoFocus value={form.name} onChange={e=>setForm({...form,name:e.target.value})}
        onKeyDown={e=>{if(e.key==="Enter")void submit();}}
        className="min-h-11 rounded-lg border border-input bg-card px-3 py-2 focus-visible:ring-2 focus-visible:ring-ring"/></label>
      <button className={primary} onClick={()=>void submit()}>Save {form.kind}</button>
      <button className={btn} onClick={()=>setForm(null)}>Cancel</button></div>}
    {!category&&<>
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-semibold">Categories</h3>
      {props.canManage&&<button className={primary} onClick={()=>setForm({kind:"category",name:""})}>+ New category</button>}</div>
      {cats.length===0?<p className="text-sm text-muted-foreground">No categories yet. Add your first category.</p>:
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{cats.map(row=>
        <div key={row.category.id} className={card}>
          <button className="w-full text-left focus-visible:ring-2 focus-visible:ring-ring" onClick={()=>setCategoryId(row.category.id)}>
            <span className="text-lg font-semibold">{row.category.name}</span>
            <span className="mt-2 block text-sm text-muted-foreground">{row.brandCount} {row.brandCount === 1 ? 'brand' : 'brands'} · {row.products.length} {row.products.length === 1 ? 'product' : 'products'} · {formatStockQty(row.stock)} in stock</span>
            {row.alerts>0&&<span className="mt-2 inline-block rounded-full bg-warning-light px-2 py-1 text-[11px] font-semibold text-warning-text">{row.alerts} low-stock</span>}
          </button>
          {props.canManage&&row.category.id!=="__none"&&<div className="mt-4 flex gap-2">
            <button className={btn} onClick={()=>setForm({kind:"category",id:row.category.id,name:row.category.name})}>Edit</button>
            <button className={`${btn} text-destructive`} onClick={()=>{if(confirm(`Delete category ${row.category.name}?`))props.onDeleteCategory(row.category.id);}}>Delete</button></div>}
        </div>)}</div>}</>}
    {category&&!brand&&<>
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-semibold">{category.category.name} — Brands</h3>
      {props.canManage&&<button className={primary} onClick={()=>setForm({kind:"brand",name:""})}>+ New brand</button>}</div>
      <p className="text-sm text-muted-foreground">A new brand appears here once a product in {category.category.name} uses it — add the brand, then add its first product.</p>
      {brandRows.length===0?<p className="text-sm text-muted-foreground">No brands in this category yet.</p>:
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{brandRows.map(row=>
        <div key={row.brand.id} className={card}>
          <button className="w-full text-left focus-visible:ring-2 focus-visible:ring-ring" onClick={()=>setBrandId(row.brand.id)}>
            <span className="text-lg font-semibold">{row.brand.name}</span>
            <span className="mt-2 block text-sm text-muted-foreground">{row.products.length} {row.products.length === 1 ? 'product' : 'products'} · {formatStockQty(row.stock)} in stock</span>
            {row.alerts>0&&<span className="mt-2 inline-block rounded-full bg-warning-light px-2 py-1 text-[11px] font-semibold text-warning-text">{row.alerts} low-stock</span>}
          </button>
          {props.canManage&&row.brand.id!=="__none"&&<div className="mt-4 flex gap-2">
            <button className={btn} onClick={()=>setForm({kind:"brand",id:row.brand.id,name:row.brand.name})}>Edit</button>
            <button className={`${btn} text-destructive`} onClick={()=>{if(confirm(`Delete brand ${row.brand.name}?`))props.onDeleteBrand(row.brand.id);}}>Delete</button></div>}
        </div>)}</div>}</>}
    {category&&brand&&<>
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-semibold">{brand.brand.name} — Products</h3>
      {props.canManage&&<button className={primary} onClick={()=>props.onAddProduct(category.category.id==="__none"?null:category.category.id,brand.brand.id==="__none"?null:brand.brand.id)}>+ New product</button>}</div>
      {(()=>{const max=Math.max(1,...brand.products.map(p=>props.demand[p.id]?.soldQty??0));
      return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{brand.products.map(p=>{
        const d=props.demand[p.id], state=stockState(p), stock=Number(p.current_stock??0);
        return <div key={p.id} className={card}>
          <div className="flex items-start justify-between gap-2"><h4 className="font-semibold">{p.name}</h4>
          <span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${state==="healthy"?"bg-success-light text-success":state==="missing"?"bg-muted text-muted-foreground":"bg-warning-light text-warning-text"}`}>
            {state==="out"?"Out of stock":state==="low"?"Low stock":state==="invalid"?"Stock unavailable":state==="missing"?"No reorder level":"Healthy"}</span></div>
          <p className="mt-2 text-sm text-muted-foreground">{p.sku?`SKU ${p.sku} · `:""}{p.unit_type??"units"}{p.default_selling_price!=null?` · ${props.formatMoney(Number(p.default_selling_price))}`:""}</p>
          <p className="mt-3 text-2xl font-semibold tabular-nums">{formatStockQty(stock)} <span className="text-sm font-normal text-muted-foreground">in stock{Number(p.reorder_level??p.minimum_stock_level??0)>0?` · reorder at ${formatStockQty(Number(p.reorder_level??p.minimum_stock_level))}`:""}</span></p>
          <div className="mt-4"><div className="flex justify-between text-[11px] text-muted-foreground"><span>Demand (sold)</span><span className="tabular-nums">{formatStockQty(d?.soldQty??0)} total · {formatStockQty(d?.recentSalesQuantity??0)} last 30 days{d?.estimatedDaysLeft!=null?` · ~${Math.round(d.estimatedDaysLeft)} days left`:""}</span></div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${p.name} sold ${formatStockQty(d?.soldQty??0)}`}>
            <div className="h-full rounded-full bg-primary" style={{width:`${Math.round(((d?.soldQty??0)/max)*100)}%`}}/></div></div>
          {props.canManage&&<button className={`${btn} mt-4`} onClick={()=>props.onEditProduct(p)}>Edit product</button>}
        </div>;})}</div>;})()}</>}
  </div>;
}
