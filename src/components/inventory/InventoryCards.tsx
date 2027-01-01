"use client";
import { useMemo, useState } from "react";
import type { Brand, Category, Product } from "@/lib/tradeos/types";
import { brandSummaries, categorySummaries, formatStockQty, stockState, type ProductDemand } from "@/lib/inventory/cards";
import type { FifoValuationProductBreakdown } from "@/lib/inventory/valuation";

/** One stock-ledger entry for a product. `date` is an ISO date/datetime string;
 *  `quantityDelta` is signed (+ in, − out); `batchNumber` is null when untracked. */
export type InventoryMovement = {
  id: string; productId: string; quantityDelta: number;
  reason: string | null; date: string; batchNumber: string | null;
};

/** Optional analytics mini-bars shown on the product profile. Two shapes:
 *  1. Per-product points: { title?: string, byProductId: { [productId]: { label, value, displayValue? }[] } }
 *     e.g. analytics={{ title: "Sales by month", byProductId: { [p.id]: [
 *       { label: "Nov", value: 42 }, { label: "Dec", value: 57, displayValue: "57 units" } ] } }}
 *  2. Summary (structurally matches inventoryAnalytics() in @/lib/inventory/analytics):
 *     { period?, trend?: {label,amount}[], products?: {id,name,amount,quantity?,sharePercent?}[] }
 *     Renders sales-trend bars (last 12 buckets) + top-5 products by amount,
 *     with the open product highlighted and its share/amount/qty called out.
 *  Bars scale to the largest absolute value in their list; negative values
 *  render in the destructive colour. Omit the prop to hide the section. */
export type InventoryAnalyticsPoint = { label: string; value: number; displayValue?: string };
export type InventoryCardAnalytics = { title?: string; byProductId: Record<string, InventoryAnalyticsPoint[]> };
export type InventoryAnalyticsSummary = {
  period?: string; from?: string; to?: string;
  totals?: { quantity: number; amount: number; lineCount: number; productCount: number; customerCount: number };
  categories?: { id: string; name: string; amount: number; quantity?: number; sharePercent?: number }[];
  brands?: { id: string; name: string; amount: number; quantity?: number; sharePercent?: number }[];
  trend?: { label: string; amount: number; quantity?: number }[];
  products?: { id: string; name: string; amount: number; quantity?: number; sharePercent?: number }[];
};

type Props = {
  categories: Category[]; brands: Brand[]; products: Product[];
  demand: Record<string, ProductDemand>; canManage: boolean; canAdjustInventory: boolean; formatMoney: (n:number)=>string;
  onAddCategory:(name:string)=>Promise<{ok:boolean;message:string}>|{ok:boolean;message:string}; onRenameCategory:(id:string,name:string)=>Promise<{ok:boolean;message:string}>|{ok:boolean;message:string}; onDeleteCategory:(id:string)=>void;
  onAddBrand:(name:string,categoryId?:string|null)=>Promise<{ok:boolean;message:string}>|{ok:boolean;message:string}; onRenameBrand:(id:string,name:string)=>Promise<{ok:boolean;message:string}>|{ok:boolean;message:string}; onDeleteBrand:(id:string)=>void;
  onAddProduct:(categoryId:string|null,brandId:string|null)=>void; onEditProduct:(p:Product)=>void;
  onCategoryPolicyChange?:(id:string,allow:boolean)=>void;
  onBrandPolicyChange?:(id:string,allow:boolean)=>void;
  onOpenSaleHistory?:(p:Product)=>void;
  /** Optional: "Add more stock" on the product profile. qty is always > 0. */
  onAddStock?:(product:Product,qty:number,reason:string)=>Promise<void>|void;
  /** Optional: stock adjustment on the product profile. delta is signed (+ in, − out). */
  onAdjustStock?:(product:Product,delta:number,reason:string)=>Promise<void>|void;
  /** Optional: stock ledger entries; filtered to the open product on its profile. */
  movements?: InventoryMovement[];
  /** Optional: analytics mini-bars, see InventoryCardAnalytics / InventoryAnalyticsSummary above. */
  analytics?: InventoryCardAnalytics | InventoryAnalyticsSummary;
  /** Shared FIFO landed-cost valuation; selling-price estimates stay separate from stock value. */
  stockValuation?: readonly ProductStockValuation[];
};
type ProductStockValuation = Pick<FifoValuationProductBreakdown, "productId" | "value" | "unknownCostUnits" | "sellingPriceEstimate">;
const btn="min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring";
const primary="min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-ring";
const card="aankh-card rounded-xl border border-border bg-card p-5 text-left shadow-sm";
/** Small side action (edit/delete): 44px touch target, small icon, sits top-right of a card. */
const smallBtn="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-card px-2 py-1 text-xs font-medium text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring";
const inputCls="min-h-11 w-full rounded-lg border border-input bg-card px-3 py-2 focus-visible:ring-2 focus-visible:ring-ring";
/** Red stock-alert badge (destructive tokens only). */
const alertBadge="inline-block rounded-full bg-destructive px-2 py-1 text-[11px] font-semibold text-destructive-foreground";

/** Keep displayed quantities consistent with the shared stock formatter. */
const fmtQty=formatStockQty;
function summarize(products:Product[],demand:Record<string,ProductDemand>,valuationByProductId:ReadonlyMap<string,ProductStockValuation>){
  const priced=products.map(p=>Number(p.default_selling_price)).filter(v=>Number.isFinite(v)&&v>0);
  const top=[...products].sort((a,b)=>(demand[b.id]?.soldQty??0)-(demand[a.id]?.soldQty??0)
    ||(demand[b.id]?.recentSalesQuantity??0)-(demand[a.id]?.recentSalesQuantity??0))[0];
  return {
    stockValue:products.reduce((sum,p)=>sum+(valuationByProductId.get(String(p.id))?.value??0),0),
    unknownCostEstimate:products.reduce((sum,p)=>sum+(valuationByProductId.get(String(p.id))?.sellingPriceEstimate??0),0),
    unknownCostUnits:products.reduce((sum,p)=>sum+(valuationByProductId.get(String(p.id))?.unknownCostUnits??0),0),
    avgSellingPrice:priced.length?priced.reduce((sum,price)=>sum+price,0)/priced.length:null,
    healthy:products.filter(p=>stockState(p)==="healthy").length,
    low:products.filter(p=>["out","low"].includes(stockState(p))).length,
    missing:products.filter(p=>stockState(p)==="missing").length,
    top:top&&(demand[top.id]?.soldQty??0)>0?{product:top,soldQty:demand[top.id].soldQty}:null,
  };
}

/** Minor details that fill a category/brand card: value, average price,
 *  healthy vs low/out counts and the top product by demand. Spans only,
 *  because this renders inside the card's main button. */
function CardDetails({products,demand,formatMoney,valuationByProductId,valuationAvailable}:{products:Product[];demand:Record<string,ProductDemand>;formatMoney:(n:number)=>string;valuationByProductId:ReadonlyMap<string,ProductStockValuation>;valuationAvailable:boolean}){
  const s=summarize(products,demand,valuationByProductId);
  const cell=(label:string,value:string,red=false)=><span className="block">
    <span className="block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
    <span className={`block truncate text-sm font-semibold tabular-nums ${red?"text-destructive":""}`}>{value}</span></span>;
  return <span className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-border pt-3">
    {cell("Stock value (FIFO landed cost)",valuationAvailable?formatMoney(s.stockValue):"—")}
    {cell("Unknown-cost estimate (selling price)",valuationAvailable?formatMoney(s.unknownCostEstimate):"—")}
    {cell("Avg selling price",s.avgSellingPrice==null?"—":formatMoney(s.avgSellingPrice))}
    {cell("Healthy",fmtQty(s.healthy))}
    {cell("Low / out",fmtQty(s.low),s.low>0)}
    {s.unknownCostUnits>0&&<span className="col-span-2 text-[11px] text-muted-foreground">{fmtQty(s.unknownCostUnits)} units have unknown landed cost; estimate only.</span>}
    <span className="col-span-2 block">
      <span className="block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Top product by demand</span>
      <span className="block truncate text-sm font-semibold">{s.top?`${s.top.product.name} · ${fmtQty(s.top.soldQty)} sold`:"No sales yet"}</span>
    </span>
    {s.missing>0&&<span className="col-span-2 block text-[11px] text-muted-foreground">{fmtQty(s.missing)} with no reorder level set</span>}
  </span>;
}

const PencilIcon=()=><svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>;
const TrashIcon=()=><svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>;

function formatMovementDate(value:string){
  const d=new Date(value);
  if(Number.isNaN(d.getTime()))return value;
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    ?d.toLocaleDateString(undefined,{dateStyle:"medium"})
    :d.toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});
}

type BarPoint={label:string;value:number;display:string;highlight?:boolean};
/** Analytics mini-bars: label, bar scaled to the list's largest absolute value, value. */
function AnalyticsBars({title,points,note}:{title:string;points:BarPoint[];note?:string}){
  const max=Math.max(0,...points.map(pt=>Math.abs(pt.value)));
  return <section aria-label={title} className={card}>
    <h4 className="font-semibold">{title}</h4>
    {note&&<p className="mt-1 text-sm text-muted-foreground">{note}</p>}
    <div className="mt-3 space-y-2">{points.map((pt,i)=>
      <div key={`${pt.label}-${i}`} className="grid grid-cols-[7rem_1fr_auto] items-center gap-3 text-sm">
        <span className={`truncate ${pt.highlight?"font-semibold":"text-muted-foreground"}`}>{pt.label}</span>
        <div className="h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${pt.label}: ${pt.display}`}>
          <div className={`h-full rounded-full ${pt.value<0?"bg-destructive":pt.highlight===false?"bg-primary/40":"bg-primary"}`}
            style={{width:`${max>0?Math.round((Math.abs(pt.value)/max)*100):0}%`}}/></div>
        <span className="tabular-nums font-medium">{pt.display}</span></div>)}
    </div></section>;
}

export default function InventoryCards(props:Props){
  const [categoryId,setCategoryId]=useState<string|null>(null);
  const [brandId,setBrandId]=useState<string|null>(null);
  const [productId,setProductId]=useState<string|null>(null);
  const [form,setForm]=useState<null|{kind:"category"|"brand";id?:string;name:string}>(null);
  const [addQty,setAddQty]=useState(""); const [addReason,setAddReason]=useState("");
  const [adjDirection,setAdjDirection]=useState<"in"|"out">("in");
  const [adjQty,setAdjQty]=useState(""); const [adjReason,setAdjReason]=useState("");
  const [busy,setBusy]=useState<null|"add"|"adjust">(null);
  const [formMsg,setFormMsg]=useState<null|{kind:"add"|"adjust";ok:boolean;text:string}>(null);
  const [catalogBusy,setCatalogBusy]=useState(false);
  const [catalogMsg,setCatalogMsg]=useState<null|{ok:boolean;text:string}>(null);
  const cats=useMemo(()=>categorySummaries(props.categories,props.brands,props.products),[props.categories,props.brands,props.products]);
  const valuationByProductId=useMemo(()=>new Map((props.stockValuation??[]).map(row=>[String(row.productId),row])),[props.stockValuation]);
  const category=cats.find(c=>c.category.id===categoryId);
  const brandRows=useMemo(()=>categoryId?brandSummaries(categoryId,props.brands,props.products,props.categories):[],[categoryId,props.brands,props.products,props.categories]);
  const brand=brandRows.find(b=>b.brand.id===brandId);
  const product=productId?props.products.find(p=>p.id===productId):undefined;
  const alerts=props.products.filter(p=>p.is_active!==false&&["out","low"].includes(stockState(p)));
  const submit=async()=>{ if(!form?.name.trim()||catalogBusy)return;
    setCatalogBusy(true); setCatalogMsg(null);
    try{
      const result=form.kind==="category"
        ?(form.id?await props.onRenameCategory(form.id,form.name.trim()):await props.onAddCategory(form.name.trim()))
        :(form.id?await props.onRenameBrand(form.id,form.name.trim()):await props.onAddBrand(form.name.trim(),categoryId==="__none"?null:categoryId));
      setCatalogMsg({ok:result.ok,text:result.message});
      if(result.ok)setForm(null); // keep form + typed name open on duplicate/error
    }catch(e){ setCatalogMsg({ok:false,text:e instanceof Error?e.message:`Could not save ${form.kind}. Please try again.`}); }
    finally{ setCatalogBusy(false); } };
  const openProduct=(p:Product)=>{ setProductId(p.id); setAddQty(""); setAddReason("");
    setAdjDirection("in"); setAdjQty(""); setAdjReason(""); setFormMsg(null); };
  const submitStock=async(kind:"add"|"adjust")=>{
    if(!product)return;
    const qty=Number(kind==="add"?addQty:adjQty);
    if(!Number.isFinite(qty)||qty<=0){ setFormMsg({kind,ok:false,text:"Enter a quantity above 0."}); return; }
    setBusy(kind); setFormMsg(null);
    try{
      if(kind==="add"){ await props.onAddStock?.(product,qty,addReason.trim()); setAddQty(""); setAddReason(""); }
      else{ await props.onAdjustStock?.(product,adjDirection==="in"?qty:-qty,adjReason.trim()); setAdjQty(""); setAdjReason(""); }
      setFormMsg({kind,ok:true,text:kind==="add"?"Stock added.":"Stock adjusted."});
    }catch(e){ setFormMsg({kind,ok:false,text:e instanceof Error?e.message:"Could not save. Please try again."}); }
    finally{ setBusy(null); } };
  const stateBadge=(p:Product)=>{ const state=stockState(p);
    return <span className={state==="healthy"?"inline-block rounded-full bg-success-light px-2 py-1 text-[11px] font-semibold text-success"
      :state==="missing"?"inline-block rounded-full bg-muted px-2 py-1 text-[11px] font-semibold text-muted-foreground":alertBadge}>
      {state==="out"?"Out of stock":state==="low"?"Low stock":state==="invalid"?"Stock unavailable":state==="missing"?"No reorder level":"Healthy"}</span>; };
  const sideActions=(kind:"category"|"brand",id:string,name:string,onDelete:(id:string)=>void)=>
    props.canManage&&id!=="__none"&&<div className="flex shrink-0 gap-1">
      <button type="button" className={smallBtn} aria-label={`Edit ${kind} ${name}`} title={`Edit ${kind}`}
        onClick={()=>setForm({kind,id,name})}><PencilIcon/></button>
      <button type="button" className={`${smallBtn} text-destructive hover:bg-destructive-bg`} aria-label={`Delete ${kind} ${name}`} title={`Delete ${kind}`}
        onClick={()=>{if(confirm(`Delete ${kind} ${name}?`))onDelete(id);}}><TrashIcon/></button></div>;

  return <div className="space-y-5">
    {alerts.length>0&&<div role="alert" className="rounded-xl border border-destructive bg-destructive-bg p-4 text-sm font-medium text-destructive">
      <strong>{alerts.length} low-stock alert{alerts.length===1?"":"s"}:</strong>{" "}
      {alerts.slice(0,6).map(p=>`${p.name} (${formatStockQty(Number(p.current_stock??0))} left)`).join(" · ")}
      {alerts.length>6?` · +${alerts.length-6} more`:""}</div>}
    <nav aria-label="Inventory breadcrumb" className="flex flex-wrap items-center gap-2 text-sm">
      <button className={btn} onClick={()=>{setCategoryId(null);setBrandId(null);setProductId(null);}}>Inventory</button>
      {category&&<><span aria-hidden>›</span><button className={btn} onClick={()=>{setBrandId(null);setProductId(null);}}>{category.category.name}</button></>}
      {brand&&(product
        ?<><span aria-hidden>›</span><button className={btn} onClick={()=>setProductId(null)}>{brand.brand.name}</button></>
        :<><span aria-hidden>›</span><span className="font-semibold">{brand.brand.name}</span></>)}
      {product&&<><span aria-hidden>›</span><span className="font-semibold">{product.name}</span></>}
    </nav>
    {form&&<div className="workspace-form grid gap-3 rounded-xl border border-border bg-card p-5 sm:grid-cols-[1fr_auto_auto] sm:items-end">
      <label className="flex flex-col gap-2 text-sm"><span>{form.id?"Edit":"New"} {form.kind} name</span>
      <input autoFocus value={form.name} onChange={e=>setForm({...form,name:e.target.value})}
        onKeyDown={e=>{if(e.key==="Enter")void submit();}}
        className="min-h-11 rounded-lg border border-input bg-card px-3 py-2 focus-visible:ring-2 focus-visible:ring-ring"/></label>
      <button className={primary} disabled={catalogBusy} onClick={()=>void submit()}>{catalogBusy?"Saving…":`Save ${form.kind}`}</button>
      <button className={btn} disabled={catalogBusy} onClick={()=>setForm(null)}>Cancel</button>
      {catalogMsg&&<p role={catalogMsg.ok?"status":"alert"} className={`text-sm font-medium sm:col-span-3 ${catalogMsg.ok?"text-success":"text-destructive"}`}>{catalogMsg.text}</p>}</div>}
    {!form&&catalogMsg&&<p role={catalogMsg.ok?"status":"alert"} className={`rounded-xl border p-4 text-sm font-medium ${catalogMsg.ok?"border-success bg-success-light text-success":"border-destructive bg-destructive-bg text-destructive"}`}>{catalogMsg.text}</p>}

    {product?(()=>{
      const d=props.demand[product.id], state=stockState(product), stock=Number(product.current_stock??0);
      const reorder=Number(product.reorder_level??product.minimum_stock_level??0);
      const valuation=valuationByProductId.get(String(product.id));
      const ledger=(props.movements??[]).filter(m=>m.productId===product.id)
        .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
      const analyticsSections:{title:string;points:BarPoint[];note?:string}[]=[];
      if(props.analytics&&"byProductId" in props.analytics){
        const points=props.analytics.byProductId?.[product.id]??[];
        if(points.length)analyticsSections.push({title:props.analytics.title??"Analytics",
          points:points.map(pt=>({label:pt.label,value:Number(pt.value)||0,display:pt.displayValue??fmtQty(Number(pt.value)||0)}))});
      }else if(props.analytics){
        const summary=props.analytics, mine=summary.products?.find(r=>r.id===product.id);
        const trend=(summary.trend??[]).slice(-12);
        if(trend.length)analyticsSections.push({title:`Sales trend${summary.period?` (${summary.period})`:""}`,
          note:mine?`This product: ${props.formatMoney(mine.amount)}${mine.quantity!=null?` · ${fmtQty(mine.quantity)} sold`:""}${mine.sharePercent!=null?` · ${fmtQty(mine.sharePercent)}% of sales`:""}`:undefined,
          points:trend.map(b=>({label:b.label,value:Number(b.amount)||0,display:props.formatMoney(Number(b.amount)||0)}))});
        const top=[...(summary.products??[])].sort((a,b)=>b.amount-a.amount).slice(0,5);
        if(top.length)analyticsSections.push({title:"Top products by sales",
          points:top.map(r=>({label:r.name,value:Number(r.amount)||0,display:props.formatMoney(Number(r.amount)||0),highlight:r.id===product.id}))});
      }
      const stat=(label:string,value:string,red=false)=><div className="rounded-xl border border-border bg-card p-4">
        <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
        <dd className={`mt-1 text-lg font-semibold tabular-nums ${red?"text-destructive":""}`}>{value}</dd></div>;
      const msg=(kind:"add"|"adjust")=>formMsg?.kind===kind&&<p role={formMsg.ok?"status":"alert"}
        className={`text-sm font-medium ${formMsg.ok?"text-success":"text-destructive"}`}>{formMsg.text}</p>;
      return <div className="space-y-5">
        <button className={btn} onClick={()=>setProductId(null)}>← Back{brand?` to ${brand.brand.name} products`:""}</button>
        <div className={card}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-xl font-semibold">{product.name}</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {[product.sku?`SKU ${product.sku}`:null,product.barcode?`Barcode ${product.barcode}`:null,product.unit_type??"units",
                  category?.category.name,brand?.brand.name].filter(Boolean).join(" · ")}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {product.default_selling_price!=null?`Selling ${props.formatMoney(Number(product.default_selling_price))}`:"No selling price"}
                {(product.default_purchase_price??product.last_purchase_price)!=null&&product.default_selling_price!=null
                  ?` · Purchase ${props.formatMoney(Number(product.default_purchase_price??product.last_purchase_price))}`:""}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">{stateBadge(product)}
              {props.onOpenSaleHistory&&<button className={btn} onClick={()=>props.onOpenSaleHistory?.(product)}>View sale history</button>}
              {props.canManage&&<button className={btn} onClick={()=>props.onEditProduct(product)}>Edit product</button>}</div>
          </div>
          {(state==="out"||state==="low")&&<div role="alert" className="mt-4 rounded-xl border border-destructive bg-destructive-bg p-4 text-sm font-medium text-destructive">
            {state==="out"?"Out of stock — add stock to start selling again.":`Low stock — ${fmtQty(stock)} left, reorder level is ${fmtQty(reorder)}.`}</div>}
          <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
            {stat("In stock",`${fmtQty(stock)} ${product.unit_type??"units"}`,state==="out"||state==="low")}
            {stat("Stock value (FIFO landed cost)",valuation?props.formatMoney(valuation.value):"—")}
            {valuation?.unknownCostUnits?stat("Unknown-cost estimate (selling price)",props.formatMoney(valuation.sellingPriceEstimate)):null}
            {stat("Reorder at",reorder>0?fmtQty(reorder):"Not set")}
            {stat("Demand — sold total",fmtQty(d?.soldQty??0))}
            {stat("Sold last 30 days",fmtQty(d?.recentSalesQuantity??0))}
            {stat("Estimated days left",d?.estimatedDaysLeft!=null?`~${fmtQty(Math.round(d.estimatedDaysLeft))}`:"—")}
          </dl>
          {d?.status&&<p className="mt-3 text-sm text-muted-foreground">Demand status: {d.status}</p>}
        </div>

        {props.canAdjustInventory&&<div className="grid gap-3 lg:grid-cols-2">
          <section aria-label="Add more stock" className={card}>
            <h4 className="font-semibold">Add more stock</h4>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-sm"><span>Quantity</span>
                <input type="number" min="0" step="any" inputMode="decimal" value={addQty} disabled={!props.onAddStock||busy!==null}
                  onChange={e=>setAddQty(e.target.value)} placeholder="0" className={inputCls}/></label>
              <label className="flex flex-col gap-2 text-sm"><span>Reason</span>
                <input value={addReason} disabled={!props.onAddStock||busy!==null}
                  onChange={e=>setAddReason(e.target.value)} placeholder="e.g. New purchase" className={inputCls}/></label>
            </div>
            {!props.onAddStock&&<p className="mt-3 text-sm text-muted-foreground">Stock entry isn&apos;t connected yet.</p>}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button className={primary} disabled={!props.onAddStock||busy!==null} onClick={()=>void submitStock("add")}>
                {busy==="add"?"Adding…":"Add stock"}</button>{msg("add")}</div>
          </section>
          <section aria-label="Adjust stock" className={card}>
            <h4 className="font-semibold">Adjust stock</h4>
            <div className="mt-3 flex gap-2" role="group" aria-label="Adjustment direction">
              {(["in","out"] as const).map(dir=><button key={dir} type="button" aria-pressed={adjDirection===dir}
                disabled={!props.onAdjustStock||busy!==null} onClick={()=>setAdjDirection(dir)}
                className={adjDirection===dir?primary:btn}>{dir==="in"?"Stock in (+)":"Stock out (−)"}</button>)}
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-sm"><span>Quantity</span>
                <input type="number" min="0" step="any" inputMode="decimal" value={adjQty} disabled={!props.onAdjustStock||busy!==null}
                  onChange={e=>setAdjQty(e.target.value)} placeholder="0" className={inputCls}/></label>
              <label className="flex flex-col gap-2 text-sm"><span>Reason</span>
                <input value={adjReason} disabled={!props.onAdjustStock||busy!==null}
                  onChange={e=>setAdjReason(e.target.value)} placeholder="e.g. Damaged, recount" className={inputCls}/></label>
            </div>
            {!props.onAdjustStock&&<p className="mt-3 text-sm text-muted-foreground">Stock adjustment isn&apos;t connected yet.</p>}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button className={primary} disabled={!props.onAdjustStock||busy!==null} onClick={()=>void submitStock("adjust")}>
                {busy==="adjust"?"Saving…":"Save adjustment"}</button>{msg("adjust")}</div>
          </section>
        </div>}

        {analyticsSections.map(sec=><AnalyticsBars key={sec.title} {...sec}/>)}

        <section aria-label="Stock ledger" className={card}>
          <h4 className="font-semibold">Stock ledger</h4>
          {props.movements===undefined
            ?<p className="mt-2 text-sm text-muted-foreground">Ledger isn&apos;t connected yet.</p>
            :ledger.length===0
            ?<p className="mt-2 text-sm text-muted-foreground">No stock movements for this product yet.</p>
            :<ul className="mt-3 divide-y divide-border">{ledger.map(m=>
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block font-medium">{m.reason?.trim()||"Stock movement"}</span>
                  <span className="block text-muted-foreground">{formatMovementDate(m.date)}{m.batchNumber?` · Batch ${m.batchNumber}`:""}</span>
                </span>
                <span className={`tabular-nums font-semibold ${Number(m.quantityDelta)<0?"text-destructive":"text-success"}`}>
                  {Number(m.quantityDelta)>0?"+":""}{fmtQty(Number(m.quantityDelta))}</span>
              </li>)}</ul>}
        </section>
      </div>;})():null}

    {!product&&!category&&<>
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-semibold">Categories</h3>
      {props.canManage&&<button className={primary} onClick={()=>setForm({kind:"category",name:""})}>+ New category</button>}</div>
      {cats.length===0?<div className="space-y-3"><p className="text-sm text-muted-foreground">No categories yet. Add your first category.</p>{props.canManage&&<button className={primary} onClick={()=>setForm({kind:"category",name:""})}>+ New category</button>}</div>:
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{cats.map(row=>
        <div key={row.category.id} className={`${card} flex items-start gap-2`}>
          <button className="min-w-0 flex-1 text-left focus-visible:ring-2 focus-visible:ring-ring" onClick={()=>{setCategoryId(row.category.id);setBrandId(null);setProductId(null);}}>
            <span className="block truncate text-lg font-semibold">{row.category.name} ›</span><span className="mt-1 block text-xs font-medium text-primary">View brands ›</span>
            <span className="mt-2 block text-sm text-muted-foreground">{row.brandCount} {row.brandCount === 1 ? 'brand' : 'brands'} · {row.products.length} {row.products.length === 1 ? 'product' : 'products'} · {formatStockQty(row.stock)} in stock</span>
            {row.alerts>0&&<span className={`${alertBadge} mt-2`}>{row.alerts} low-stock</span>}
            <CardDetails products={row.products} demand={props.demand} formatMoney={props.formatMoney} valuationByProductId={valuationByProductId} valuationAvailable={props.stockValuation!==undefined}/>
          </button>
          <div className="flex shrink-0 flex-col items-end gap-1">{sideActions("category",row.category.id,row.category.name,props.onDeleteCategory)}
          {props.canManage&&props.onCategoryPolicyChange&&row.category.id!=="__none"&&<label className="flex min-h-11 items-center gap-2 text-xs">
            <input type="checkbox" className="size-5" checked={row.category.overselling_policy==="allow"}
              aria-label={`Allow overselling for category ${row.category.name}`}
              onChange={e=>props.onCategoryPolicyChange?.(row.category.id,e.target.checked)}/>Allow overselling</label>}</div>
        </div>)}</div>}</>}
    {!product&&category&&!brand&&<>
      <div className="flex flex-wrap items-center justify-between gap-3"><button type="button" className="min-h-11 rounded-lg border px-4 py-2 text-sm font-medium" onClick={()=>{setCategoryId(null);setBrandId(null);setProductId(null);}}>← Back to categories</button><h3 className="text-lg font-semibold">{category.category.name} — Brands</h3>
      {props.canManage&&<button className={primary} onClick={()=>setForm({kind:"brand",name:""})}>+ New brand</button>}</div>
      <p className="text-sm text-muted-foreground">Brands with no products yet are shown too — open a brand to add its first product in {category.category.name}.</p>
      {brandRows.length===0?<div className="space-y-3"><p className="text-sm text-muted-foreground">No brands in this category yet.</p>{props.canManage&&<button className={primary} onClick={()=>setForm({kind:"brand",name:""})}>+ New brand</button>}</div>:
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{brandRows.map(row=>
        <div key={row.brand.id} className={`${card} flex items-start gap-2`}>
          <button className="min-w-0 flex-1 text-left focus-visible:ring-2 focus-visible:ring-ring" onClick={()=>{setBrandId(row.brand.id);setProductId(null);}}>
            <span className="block truncate text-lg font-semibold">{row.brand.name} ›</span><span className="mt-1 block text-xs font-medium text-primary">View products ›</span>
            <span className="mt-2 block text-sm text-muted-foreground">{row.products.length} {row.products.length === 1 ? 'product' : 'products'} · {formatStockQty(row.stock)} in stock</span>
            {row.alerts>0&&<span className={`${alertBadge} mt-2`}>{row.alerts} low-stock</span>}
            <CardDetails products={row.products} demand={props.demand} formatMoney={props.formatMoney} valuationByProductId={valuationByProductId} valuationAvailable={props.stockValuation!==undefined}/>
          </button>
          <div className="flex shrink-0 flex-col items-end gap-1">{sideActions("brand",row.brand.id,row.brand.name,props.onDeleteBrand)}
          {props.canManage&&props.onBrandPolicyChange&&row.brand.id!=="__none"&&<label className="flex min-h-11 items-center gap-2 text-xs">
            <input type="checkbox" className="size-5" checked={row.brand.overselling_policy==="allow"}
              aria-label={`Allow overselling for brand ${row.brand.name}`}
              onChange={e=>props.onBrandPolicyChange?.(row.brand.id,e.target.checked)}/>Allow overselling</label>}</div>
        </div>)}</div>}</>}
    {!product&&category&&brand&&<>
      <div className="flex flex-wrap items-center justify-between gap-3"><button type="button" className="min-h-11 rounded-lg border px-4 py-2 text-sm font-medium" onClick={()=>{setBrandId(null);setProductId(null);}}>← Back to brands</button><h3 className="text-lg font-semibold">{brand.brand.name} — Products</h3>
      {props.canManage&&<button className={primary} onClick={()=>props.onAddProduct(category.category.id==="__none"?null:category.category.id,brand.brand.id==="__none"?null:brand.brand.id)}>+ New product</button>}</div>
      {brand.products.length===0?<div className="space-y-3"><p className="text-sm text-muted-foreground">No products in this brand yet.</p>{props.canManage&&props.onAddProduct&&<button className={primary} onClick={()=>props.onAddProduct(category.category.id==="__none"?null:category.category.id,brand.brand.id==="__none"?null:brand.brand.id)}>+ New product</button>}</div>:
      (()=>{const max=Math.max(1,...brand.products.map(p=>props.demand[p.id]?.soldQty??0));
      return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{brand.products.map(p=>{
        const d=props.demand[p.id], stock=Number(p.current_stock??0);
        const reorder=Number(p.reorder_level??p.minimum_stock_level??0);
        return <div key={p.id} className={`${card} flex items-start gap-2`}>
          <button className="min-w-0 flex-1 text-left focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`Open ${p.name} profile`} onClick={()=>openProduct(p)}>
            <span className="flex items-start justify-between gap-2">
              <span className="min-w-0 truncate font-semibold">{p.name}</span>{stateBadge(p)}</span>
            <span className="mt-2 block text-sm text-muted-foreground">{p.sku?`SKU ${p.sku} · `:""}{p.unit_type??"units"}{p.default_selling_price!=null?` · ${props.formatMoney(Number(p.default_selling_price))}`:""}</span>
            <span className={`mt-3 block text-2xl font-semibold tabular-nums ${stockState(p)==="out"||stockState(p)==="low"?"text-destructive":""}`}>{formatStockQty(stock)} <span className="text-sm font-normal text-muted-foreground">in stock{reorder>0?` · reorder at ${formatStockQty(reorder)}`:""}</span></span>
            <span className="mt-4 block"><span className="flex justify-between gap-2 text-[11px] text-muted-foreground"><span>Demand (sold)</span><span className="tabular-nums">{formatStockQty(d?.soldQty??0)} total · {formatStockQty(d?.recentSalesQuantity??0)} last 30 days{d?.estimatedDaysLeft!=null?` · ~${formatStockQty(Math.round(d.estimatedDaysLeft))} days left`:""}</span></span>
            <span className="mt-1 block h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${p.name} sold ${formatStockQty(d?.soldQty??0)}`}>
              <span className="block h-full rounded-full bg-primary" style={{width:`${Math.round(((d?.soldQty??0)/max)*100)}%`}}/></span></span>
          </button>
          {props.canManage&&<button type="button" className={smallBtn} aria-label={`Edit product ${p.name}`} title="Edit product"
            onClick={()=>props.onEditProduct(p)}><PencilIcon/></button>}
        </div>;})}</div>;})()}</>}
  </div>;
}
