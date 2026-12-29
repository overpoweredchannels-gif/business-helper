import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { DashboardLayout } from "../../src/components/dashboard/DashboardLayout";
import { DashboardView } from "../../src/components/dashboard/DashboardView";
import { AppFooter } from "../../src/components/branding/AppFooter";
import { HelpCenter } from "../../src/components/help/HelpCenter";
import AppearanceSetting from "../../src/components/settings/AppearanceSetting";
import { RegionalProvider, useRegional } from "../../src/components/regional/RegionalProvider";
import { RegionalSettingsPanel } from "../../src/components/regional/RegionalSettingsPanel";
import { navigationItems } from "../../src/lib/tradeos/constants";
import { navigationLabel } from "../../src/lib/regional/navigation";
import { completeNavigationOrder, moveGroupedNavigationItem, dropGroupedNavigationItem } from "../../src/lib/dashboard/navigation-groups";
import { applyDisplayZoom, readDisplayZoom } from "../../src/lib/preferences/display-zoom";
import { useDashboardOrder } from "../../src/lib/preferences/use-dashboard-order";
import { useDashboardWidgets } from "../../src/lib/preferences/use-dashboard-widgets";
import type { SectionId } from "../../src/lib/tradeos/types";
import type { DashboardWidgetId } from "../../src/lib/preferences/dashboard-widgets";

const query = new URLSearchParams(location.search);
const restricted = query.has("restricted");
const format = (n: number) => "PKR " + new Intl.NumberFormat("en-PK").format(n);
const series = [30000, 34000, 26000, 43000, 33000, 50000, 45000].map((value, index) => ({ label: `12-${index + 19}`, value }));
const actionSections: Record<string, SectionId> = { "New Purchase": "purchases", "Record Payment": "customer-payments", "Add Product": "products", "Add Customer": "customers", "View Inventory": "inventory", "New Sale": "sales" };
// Exercise real loaded settings components against an in-memory, read-only
// response. Any mutation is recorded and rejected; there is no live backend.
const fixtureRegionalRequest = async (url: string, init?: RequestInit) => {
  if (url !== "/api/identity/organization/regional" || (init?.method ?? "GET") !== "GET") {
    document.body.dataset.regionalMutation = "true";
    throw new Error("Unexpected regional write");
  }
  return Response.json({preferences:{language:"en",locale:"en-PK",timeZone:"Asia/Karachi",accountingCurrency:"EUR"},revision:"fixture",currencyWriteEnabled:false});
};
function Fixture() {
  const { t, language } = useRegional();
  const [active, setActive] = useState<SectionId>("dashboard");
  const [navPrefs, setNavPrefs] = useState<{order:string[]|null;hidden:string[]|null}>(() => JSON.parse(localStorage.getItem("tradeos_nav_prefs_v3-fixture") ?? '{"order":null,"hidden":null}'));
  const saveNav = (next: typeof navPrefs) => { setNavPrefs(next); localStorage.setItem("tradeos_nav_prefs_v3-fixture",JSON.stringify(next)); };
  const home = useDashboardWidgets("v3-fixture");
  const order = useDashboardOrder("v3-fixture");
  // Match Home's visibleNavigationItems. Payments and Credit are tabs in Customers.
  const permitted = restricted ? navigationItems.filter(item => ["dashboard","sales","products"].includes(item.id))
    : navigationItems.filter(item => item.id !== "customer-payments" && item.id !== "customer-credit");
  const items = completeNavigationOrder(permitted,navPrefs.order).flatMap(id => permitted.filter(item => item.id === id));
  const open = (id: SectionId) => { setActive(id); };
  const labels = language === "ur" ? ["ادائیگی", "فروخت", "خریداری"] : ["Payment", "Sale", "Purchase"];
  const card = (label: string) => <section className="aankh-card rounded-xl border border-border bg-card p-4"><h3>{label}</h3><button className="workspace-button-secondary" onClick={() => open("business-records")}>{t("dashboard.viewAll")}</button></section>;
  return <><DashboardLayout navigationItems={items} activeSection={active} onSectionChange={open} organizationName="Demo Trading" userName={query.get("name") ?? "Sara Khan"}
    searchScopeKey="v3-fixture-owner:demo" canCustomize={!restricted} hiddenNavIds={navPrefs.hidden ?? []}
    onToggleNavHidden={id => saveNav({...navPrefs,hidden:(navPrefs.hidden??[]).includes(id) ? (navPrefs.hidden??[]).filter(value=>value!==id) : [...(navPrefs.hidden??[]),id]})}
    onMoveNavItem={(id,direction)=>saveNav({...navPrefs,order:moveGroupedNavigationItem(permitted,navPrefs.order,id,direction)})}
    onDropNavItem={(id,target)=>saveNav({...navPrefs,order:dropGroupedNavigationItem(permitted,navPrefs.order,id,target)})}
    onResetNavOrder={() => saveNav({order:null,hidden:null})}
    onLogout={() => { /* no auth in fixture */ }} onAiChat={() => open("ai-assistant")} onAiVoice={() => open("ai-voice-operator")}
    onSearchChange={text => items.filter(item => item.label.toLowerCase().includes(text.toLowerCase())).map(item => ({ id: item.id, label: item.label, section: item.id }))}
    onSearchSubmit={text => { const found = items.find(item => item.label.toLowerCase().includes(text.toLowerCase())); if(found) open(found.id); }}
    notificationCount={3}
    navigationBadges={restricted ? undefined : {Home:{count:2,label:t("task.pendingApprovals")},"Stock & products":{count:4,label:t("task.urgentReorders")},Money:{count:5,label:t("task.collectionTasks")}}}>
    {active === "dashboard" ? <DashboardView
      userName="Sara Khan" currencyCode="PKR" periodToday="2026-12-25" periodScope="v3-fixture-period"
      periodMetrics={() => ({sales:{value:format(45000)},profit:{value:format(12600)}})}
      todaySales={{value:format(45000)}} todayProfit={{value:format(12600)}} cashFlow={format(88000)}
      inventoryValue={{value:format(965000)}} outstandingReceivables={{value:format(136000)}} outstandingPayables={{value:format(48000)}}
      lowStockAlerts={{value:"4",count:4}} pendingApprovals={2} invoicesDue={5} lowStockItems={4} paymentsDue={1}
      revenueData={series} profitData={series.map(point => ({...point,value:point.value / 4}))} formatChartValue={format}
      healthScore={82} healthMetrics={[{label:t("dashboard.cashFlow"),value:format(88000),status:"good"},{label:t("dashboard.profitMargin"),value:"28%",status:"good"}]}
      recentActivities={[
        {id:"1",type:"payment",description:"City Mart",amount:format(12450),time:"10:36"},
        {id:"2",type:"sale",description:"Rana Store",amount:format(6000),time:"10:15"},
        {id:"3",type:"purchase",description:"Falcon Suppliers",amount:format(18400),time:"09:42"},
        {id:"4",type:"sale",description:labels[1],amount:format(2000),time:"09:30"},
        {id:"5",type:"payment",description:labels[0],amount:format(1000),time:"09:10"},
      ]}
      aiInsight={{insight:language === "ur" ? "چار مصنوعات کا اسٹاک کم ہے۔" : "Four products are low on stock.", action:t("dashboard.viewAll"),onLearnMore:()=>open("inventory")}}
      topProducts={[{name:"Premium Tea",value:format(18000),trend:"up"}]} topCustomers={[{name:"City Mart",value:format(25000),trend:"up"}]}
      setupContent={card(navigationLabel("setup-import","Setup & Data Import",language))}
      quickSaleContent={card(t("dashboard.quickSaleTitle"))} exportContent={card(navigationLabel("business-records","Export Business Records",language))}
      exportActivity={()=>document.body.dataset.exported="true"} onViewAllActivity={()=>open("business-records")}
      onQuickAction={label=>open(actionSections[label]??"dashboard")} onQuickSale={()=>open("sales")}
      onKPIClick={label=>{document.body.dataset.kpi=label;}}
      smartModules={[{id:"products",title:t("stock.products"),summary:"78",onOpen:()=>open("products")}]}
      hiddenWidgets={home.hidden} widgetOrder={order.order} customizingWidgets={home.customizing}
      onToggleCustomize={()=>home.setCustomizing(value=>!value)} onRemoveWidget={home.removeWidget} onMoveWidget={order.move}
      droppedCards={home.added.map(id=>({id:`section:${id}` as DashboardWidgetId,label:id,node:card(id)}))}
    /> : <div className="p-5"><h1 data-testid="destination">{active}</h1>{active === "business-settings" && <AppearanceSetting />}</div>}
  </DashboardLayout><AppFooter />{!query.has("signedOut") && <HelpCenter userId={query.get("user")??"v3-fixture"} />}</>;
}
const language = query.get("lang") === "ur" ? "ur" : "en";
document.documentElement.lang = language;
document.documentElement.dir = language === "ur" ? "rtl" : "ltr";
document.documentElement.classList.toggle("dark",(localStorage.getItem("tradeos_appearance") ?? query.get("theme"))==="dark");
document.cookie = `tradeos-ui-language=${language}; Path=/`;
if (!query.has("helpIcons")) localStorage.setItem("tradeos-help-icons:"+(query.get("user")??"v3-fixture"),"hidden");
if (!query.has("tutorial")) localStorage.setItem("tradeos-guide-v1:v3-fixture","seen");
applyDisplayZoom(query.has("zoom") ? Number(query.get("zoom"))/100 : readDisplayZoom());
createRoot(document.getElementById("root")!).render(<RegionalProvider initialLanguage={language}>{query.has("regionalPanel")
  ? <RegionalSettingsPanel variant={query.get("regionalPanel")==="currency"?"currency":"regional"} request={fixtureRegionalRequest} canEdit={query.has("owner")}/>
  : <Fixture />}</RegionalProvider>);
