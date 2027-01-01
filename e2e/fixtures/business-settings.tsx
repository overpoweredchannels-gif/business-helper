import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { DashboardLayout } from "../../src/components/dashboard/DashboardLayout";
import { BusinessSettingsView, BusinessSettingsSaveBar } from "../../src/components/settings/BusinessSettingsView";
import { RegionalProvider } from "../../src/components/regional/RegionalProvider";
import { navigationItems } from "../../src/lib/tradeos/constants";
import { applyDisplayZoom } from "../../src/lib/preferences/display-zoom";
import { setActiveBooksCurrency } from "../../src/lib/tradeos/formatters";
import { supabase } from "../../src/lib/supabase/client";
import { buildProfilePayload, buildDrawerPayload, parseSettingsHash, settingsHash, type SettingsPage, type ProfileFields } from "../../src/features/business-settings/settings-route";
import { validateSettingsSave } from "../../src/features/business-settings/settings-safety";
import type { SaveFeedback } from "../../src/components/settings/SaveFeedbackToast";

const query = new URLSearchParams(location.search);
const owner = !query.has("employee");
const initial: ProfileFields = {name:"Demo Trading", phone:"+923001234567", address:"Market Road, Gulberg", city:"Lahore", logoUrl:"", whatsappNumber:"+923001234567", email:"shop@example.invalid", googleMapsUrl:"https://www.google.com/maps?q=31.5204,74.3587", latitude:"31.5204", longitude:"74.3587", ntn:"1234567-8", strn:"1234567890123",saleFooterText:"",purchaseFooterText:""};
let preferences = {language:"en",locale:"en-PK",timeZone:"Asia/Karachi",accountingCurrency:"PKR"};
const baseAccount = {accountTitle:"Demo Trading",providerName:"Demo Bank",accountNumber:"000123456",iban:null,walletNumber:null,currency:"PKR",openingBalance:20000,openingBalanceAsOf:"2026-12-01",isEnabled:true,archivedAt:null,includeInPaymentMessages:true,updatedAt:"2026-12-25"};
let accounts = [
  {...baseAccount,id:"bank",displayName:"Business bank",accountType:"bank",maskedIdentifier:"•••• 3456"},
  {...baseAccount,id:"wallet",displayName:"JazzCash wallet",accountType:"jazzcash",providerName:"JazzCash",accountNumber:null,walletNumber:"03001234567",maskedIdentifier:"•••• 4567"},
];
const request = async (url:string, init?:RequestInit) => {
  const method=init?.method??"GET";
  if(url.endsWith("/regional")) {
    if(method==="PATCH") preferences={...preferences,...JSON.parse(String(init?.body)).preferences};
    return Response.json({preferences,revision:"fixture",currencyWriteEnabled:false});
  }
  if(url.endsWith("/payment-accounts/ledger")) {
    if(!owner) return Response.json({}, {status:403});
    return Response.json({accounts:[{accountId:null,currency:"PKR",totalIn:42000,totalOut:12000,balance:30000,entries:[]},{accountId:"bank",currency:"PKR",totalIn:38000,totalOut:6000,balance:52000,entries:[{date:"2026-12-25",kind:"payment",direction:"in",amount:12000}]},{accountId:"wallet",currency:"PKR",totalIn:5000,totalOut:1000,balance:24000,entries:[]}]});
  }
  if(url.endsWith("/payment-accounts")) {
    if(method==="GET") return Response.json({accounts:owner?accounts:accounts.map(a=>({...a,accountNumber:null,walletNumber:null,openingBalance:0}))});
    if(!owner) return Response.json({}, {status:403});
    const form=JSON.parse(String(init?.body));
    const account={...baseAccount,...form,id:form.id??"new-fixture",updatedAt:new Date().toISOString()};
    accounts=[...accounts.filter(a=>a.id!==account.id),account];
    return Response.json({account});
  }
  throw new Error("Unexpected fixture request: "+method+" "+url);
};
// Only the isolated browser fixture has a synthetic session to render the
// real exchange-rate component. Network is intercepted by the fixture server.
supabase.auth.getSession = (async()=>({data:{session:{access_token:"fixture-only"}},error:null})) as unknown as typeof supabase.auth.getSession;
function Fixture() {
  const [page,setPage]=useState<SettingsPage>(()=>parseSettingsHash(location.hash)??"home");
  const [fields,setFields]=useState(initial);
  const [baseline,setBaseline]=useState(initial);
  const [drawer,setDrawer]=useState(false);
  const [savedDrawer,setSavedDrawer]=useState(false);
  const [errors,setErrors]=useState<Record<string,string>>({});
  const [error,setError]=useState<string|null>(null);
  const [toast,setToast]=useState<SaveFeedback|null>(null);
  const [backupBusy,setBackupBusy]=useState(false);
  const [backupHistory,setBackupHistory]=useState([{at:"2026-12-25T10:00:00Z",size:124000,verified:true}]);
  const [pending,setPending]=useState<{backup:unknown;exportedAt:string;totalRows:number}|null>(null);
  const [confirmed,setConfirmed]=useState(false);
  const [type,setType]=useState("");
  const [result,setResult]=useState("");
  const [savedPayload,setSavedPayload]=useState("");
  useEffect(()=>{document.body.dataset.savedPayload=savedPayload;},[savedPayload]);
  const showToast=(kind:SaveFeedback["kind"],message:string)=>setToast(previous=>({id:(previous?.id??0)+1,kind,message}));
  const dirty=(name:"profile"|"drawer")=>name==="profile"?JSON.stringify(fields)!==JSON.stringify(baseline):drawer!==savedDrawer;
  const navigate=(target:SettingsPage)=>{
    if((page==="profile"||page==="drawer")&&dirty(page)&&!confirm("Discard unsaved changes?"))return;
    setPage(target);location.hash=settingsHash(target);window.scrollTo(0,0);
  };
  useEffect(()=>{const change=()=>{setPage(parseSettingsHash(location.hash)??"home");window.scrollTo(0,0);};window.addEventListener("hashchange",change);return()=>window.removeEventListener("hashchange",change);},[]);
  const change=(key:keyof ProfileFields,value:string)=>setFields(f=>({...f,[key]:value}));
  const save=(name:"profile"|"drawer")=>{
    const payload={page:name,fields:name==="profile"?buildProfilePayload(fields):buildDrawerPayload(drawer),expected:name==="profile"?buildProfilePayload(baseline):buildDrawerPayload(savedDrawer)};
    const validation=validateSettingsSave(payload);
    if(!validation.ok){setErrors(validation.rejection.fieldErrors);setError(validation.rejection.error);return;}
    setSavedPayload(JSON.stringify(payload));
    setBaseline(fields);setSavedDrawer(drawer);setError(null);setErrors({});showToast("success","Saved (fixture)");
  };
  return <DashboardLayout navigationItems={navigationItems} activeSection="business-settings" onSectionChange={()=>navigate("home")} organizationName="Demo Trading" userName="Sara Khan" searchScopeKey="settings-fixture" canCustomize={owner}>
    <BusinessSettingsView
      businessSettingsName={fields.name} setBusinessSettingsName={v=>change("name",v)}
      businessSettingsPhone={fields.phone} setBusinessSettingsPhone={v=>change("phone",v)}
      businessSettingsAddress={fields.address} setBusinessSettingsAddress={v=>change("address",v)}
      businessSettingsCity={fields.city} setBusinessSettingsCity={v=>change("city",v)}
      businessSettingsLogoUrl={fields.logoUrl} setBusinessSettingsLogoUrl={v=>change("logoUrl",v)}
      businessSettingsWhatsapp={fields.whatsappNumber} setBusinessSettingsWhatsapp={v=>change("whatsappNumber",v)}
      businessSettingsEmail={fields.email} setBusinessSettingsEmail={v=>change("email",v)}
      businessSettingsMapsUrl={fields.googleMapsUrl} setBusinessSettingsMapsUrl={v=>change("googleMapsUrl",v)}
      businessSettingsLatitude={fields.latitude} setBusinessSettingsLatitude={v=>change("latitude",v)}
      businessSettingsLongitude={fields.longitude} setBusinessSettingsLongitude={v=>change("longitude",v)}
      businessSettingsNtn={fields.ntn} setBusinessSettingsNtn={v=>change("ntn",v)}
      businessSettingsStrn={fields.strn} setBusinessSettingsStrn={v=>change("strn",v)} businessSettingsSaleFooter={fields.saleFooterText} setBusinessSettingsSaleFooter={v=>change("saleFooterText",v)} businessSettingsPurchaseFooter={fields.purchaseFooterText} setBusinessSettingsPurchaseFooter={v=>change("purchaseFooterText",v)}
      owner={owner} activeOwner={owner} desktop={query.has("desktop")} settingsPage={page} navigateSettings={navigate}
      settingsLoadState="ready" settingsReady settingsToast={toast} setSettingsToast={setToast} showSettingsToast={showToast}
      businessSettingsError={error} setBusinessSettingsError={setError} settingsFieldErrors={errors}
      booksCurrency="PKR" searchScopeKey="fixture" authorizedFetch={request} cloudFetch={request}
      profileExtrasAvailable logoUploading={false} handleUploadBusinessLogo={async()=>{}} handleBusinessSettingsMapsUrlChange={v=>change("googleMapsUrl",v)} mapsPinStatus={null}
      renderSettingsSaveBar={name=>owner&&dirty(name)?<BusinessSettingsSaveBar saving={false} saveDisabled={false} onSave={()=>save(name)} onDiscard={()=>{setFields(baseline);setDrawer(savedDrawer);setError(null);setErrors({});}}/>:null}
      backupBusy={backupBusy} setBackupBusy={setBackupBusy} backupLegacyPending={false} handleExportBackup={async()=>{}} handleRestoreBackup={async()=>{}}
      backupHistory={backupHistory} setBackupHistory={setBackupHistory} webRestorePending={pending} setWebRestorePending={setPending} webRestoreConfirmed={confirmed} setWebRestoreConfirmed={setConfirmed}
      businessSettingsDrawerNoSaleStaffAllowed={drawer} setBusinessSettingsDrawerNoSaleStaffAllowed={setDrawer}
      drawerEvents={[]} drawerEventsLoading={false} fetchDrawerEvents={async()=>{}} drawerEventTypeFilter={type} setDrawerEventTypeFilter={setType} drawerEventResultFilter={result} setDrawerEventResultFilter={setResult}
    />
  </DashboardLayout>;
}
const lang=query.get("lang")==="ur"?"ur":"en";
document.documentElement.lang=lang;document.documentElement.dir=lang==="ur"?"rtl":"ltr";
document.cookie="tradeos-ui-language="+lang+"; Path=/";
document.documentElement.classList.toggle("dark",query.get("theme")==="dark");
localStorage.setItem("tradeos_appearance",query.get("theme")==="dark"?"dark":"light");
applyDisplayZoom(Number(query.get("zoom")??100)/100);setActiveBooksCurrency("PKR");
createRoot(document.getElementById("root")!).render(<RegionalProvider initialLanguage={lang}><Fixture/></RegionalProvider>);
