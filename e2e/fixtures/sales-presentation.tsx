import { useState } from "react";
import { createRoot } from "react-dom/client";
import { RegionalProvider, useRegional } from "../../src/components/regional/RegionalProvider";
import { SalesWorkspaceNav } from "../../src/components/sales/SalesWorkspaceNav";
import { RecordHistoryPanel } from "../../src/components/sales/RecordHistoryPanel";
import SalesInvoiceGenerator from "../../src/components/sales/SalesInvoiceGenerator";
import LoadFormGenerator from "../../src/components/sales/LoadFormGenerator";
import { QuickAddCustomerDialog } from "../../src/components/sales/QuickAddCustomerDialog";
import { hasSalesTool, type SalesTool } from "../../src/lib/sales/access";
import { applyDisplayZoom } from "../../src/lib/preferences/display-zoom";
import { supabase } from "../../src/lib/supabase/client";

const query = new URLSearchParams(location.search);
const lang = query.get("lang") === "ur" ? "ur" : "en";
document.documentElement.lang = lang;
document.documentElement.dir = lang === "ur" ? "rtl" : "ltr";
document.documentElement.classList.toggle("dark", query.get("theme") === "dark");
applyDisplayZoom(Number(query.get("zoom") ?? "100") / 100);
supabase.auth.getSession = (async()=>({data:{session:{access_token:"fixture-only"}},error:null})) as unknown as typeof supabase.auth.getSession;
const options = {ok:true,customers:[{id:"a",label:"Demo customer"}],salesmen:[{id:"b",label:"Demo employee"}],brands:[{id:"c",label:"Demo brand"}],routes:[{id:"d",label:"Market route"}],areas:["Market"],cities:["Lahore"]};
window.fetch = async input => {
  const url = String(input);
  if(url.includes("/options")) return Response.json(options);
  if(url.includes("/branding")) return Response.json({ok:true,branding:{name:"Demo Trading"}});
  return Response.json({ok:true,templates:[]});
};
function Fixture() {
  const {t}=useRegional();
  const [active,setActive]=useState<SalesTool>((query.get("tool") ?? "history") as SalesTool);
  const [search,setSearch]=useState("");
  const [quick,setQuick]=useState(false);
  const employee=query.has("employee");
  const allowed=(tool:SalesTool)=>hasSalesTool({role:employee?"salesman":"owner",granted_sections:["sales"]},tool);
  return <main className="workspace-flow trading-screen sales-workspace" data-sales-tool={active}>
    <SalesWorkspaceNav active={active} allowed={allowed} onSelect={setActive}/>
    {active==="history"&&<RecordHistoryPanel title={t("sell.salesHistory")} count={search ? 0:12} defaultOpen filterKey={search} filters={<input aria-label={t("sell.searchHistory")} className="w-full rounded border border-input px-3" value={search} onChange={e=>setSearch(e.target.value)} />}>{(start,end)=><ul className="space-y-2">{Array.from({length:search?0:Math.min(end,12)-start},(_,i)=><li className="rounded-lg border border-border bg-card" key={i}><details className="invoice-record"><summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 p-4"><div className="min-w-0"><span className="font-semibold">S-TEST-{start+i+1}</span> <span className="rounded bg-success-light px-2 py-1 text-xs font-semibold text-success">{t("sell.statusPaid")}</span><span className="block truncate text-xs text-muted-foreground">Demo customer · 2026-12-27</span></div><span className="shrink-0 text-right font-semibold tabular-nums">PKR 12,345.00</span></summary><div className="border-t p-4"><p>{t("sell.invoiceLabel")}: S-TEST-{start+i+1}</p><button type="button" className="workspace-button-secondary">{t("sell.printInvoice")}</button></div></details></li>)}</ul>}</RecordHistoryPanel>}
    {active==="loadform"&&<section className="workspace-section"><h2>{t("sell.loadFormSummary")}</h2><LoadFormGenerator/></section>}
    {active==="invoices"&&<section className="workspace-section"><h2>{t("sell.invoiceGeneratorTitle")}</h2><SalesInvoiceGenerator/></section>}
    {active==="invoice"&&<section className="workspace-section"><button type="button" className="workspace-button-secondary" onClick={()=>setQuick(true)}>{t("pos.quickAddCustomerTitle")}</button><QuickAddCustomerDialog key={String(quick)} open={quick} busy={false} error={null} onClose={()=>setQuick(false)} onSubmit={()=>{}}/></section>}
  </main>;
}
createRoot(document.getElementById("root")!).render(<RegionalProvider initialLanguage={lang}><Fixture/></RegionalProvider>);
