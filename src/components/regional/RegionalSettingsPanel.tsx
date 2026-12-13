'use client';
import {useEffect,useState} from 'react';
import {useRegional} from './RegionalProvider';
import {currencies,locales,sanitizeRegionalSettings,type RegionalSettings,type Currency,type Language} from '@/lib/regional/settings';
import {formatDocumentMoney} from '@/lib/regional/money';
import {setActiveTimeZone} from '@/lib/tradeos/formatters';
import {messages,type MessageKey} from '@/lib/regional/messages';
import {regionalUi} from '@/lib/regional/ui-messages';
import {SaveFeedbackToast,type SaveFeedback} from '@/components/settings/SaveFeedbackToast';

const control='min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
type Props={request:(url:string,init?:RequestInit)=>Promise<Response>;canEdit:boolean;variant?:'regional'|'currency'};
/** Pure error-code → localized message mapping, exported for unit testing.
 * Every failure path must resolve to an explicit message; never a blank alert
 * and never a false success. */
export function resolveRegionalErrorText(error:string|null,language:Language):string|null{
  if(!error)return null;
  if(Object.hasOwn(messages[language],error))return messages[language][error as MessageKey];
  if(error==='regional.conflict')return regionalUi[language].conflict;
  if(error==='persistenceUnavailable'||error==='regional.persistenceUnavailable')return regionalUi[language].persistenceUnavailable;
  if(error==='loadError')return regionalUi[language].loadError;
  return regionalUi[language].saveError;
}
export function RegionalSettingsPanel({request,canEdit,variant='regional'}:Props){
  const {enabled,language,t,ui,setLanguage}=useRegional();
  const [preferences,setPreferences]=useState<RegionalSettings|null>(null);
  const [revision,setRevision]=useState('');
  const [reload,setReload]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [baseline,setBaseline]=useState('');
  const [toast,setToast]=useState<SaveFeedback|null>(null);
  const [previewCurrency,setPreviewCurrency]=useState<Currency>('PKR');
  useEffect(()=>{
    if(!enabled)return;
    const controller=new AbortController();
    request('/api/identity/organization/regional',{signal:controller.signal}).then(async response=>{
      const data=await response.json();
      if(!response.ok)throw new Error(data.error==='regional.persistenceUnavailable'?'persistenceUnavailable':'loadError');
      // The server already sanitizes; sanitize again so a missing or
      // malformed stored value can never crash the load path into the
      // red error note — the form opens on the app defaults instead.
      const parsed=sanitizeRegionalSettings(data.preferences);
      if(controller.signal.aborted)return;
      setPreferences(parsed);setBaseline(JSON.stringify(parsed));setRevision(data.revision);setError(null);
    }).catch(error=>{if(!controller.signal.aborted)setError(error instanceof Error&&error.message==='persistenceUnavailable'?'persistenceUnavailable':'loadError');});
    return ()=>controller.abort();
  },[enabled,request,reload]);
  if(!enabled)return null;
  const errorText=resolveRegionalErrorText(error,language);
  const update=<K extends keyof RegionalSettings>(key:K,value:RegionalSettings[K])=>{setPreferences(p=>p?{...p,[key]:value}:p);};
  return <section aria-labelledby="regional-title" className="min-w-0 space-y-4 rounded-2xl border border-border bg-card p-4 shadow-workspace-card sm:p-5">
    <SaveFeedbackToast feedback={toast} onDismiss={()=>setToast(null)}/>
    <h3 id="regional-title" className="text-lg font-bold tracking-tight text-foreground">{t('regional.title')}</h3>
    <p className="text-sm text-muted-foreground">{t('regional.history')}</p>
    {errorText && <div role="alert" className="text-sm text-destructive">{errorText}<button type="button" className={`${control} mt-2 w-auto`} onClick={()=>{setPreferences(null);setError(null);setReload(n=>n+1);}}>{ui('retry')}</button></div>}
    {!preferences&&!error&&<p role="status">{ui('loading')}</p>}
    {preferences&&<form onSubmit={async event=>{
      event.preventDefault();if(!canEdit||busy)return;
      setBusy(true);setError(null);
      try{
        const response=await request('/api/identity/organization/regional',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({preferences,revision})});
        const data=await response.json();
        if(!response.ok){setError(data.error??'saveError');setToast({id:Date.now(),kind:'error',message:resolveRegionalErrorText(data.error??'saveError',language)??ui('saveError')});return;}
        const saved=sanitizeRegionalSettings(data.preferences);
        setPreferences(saved);setBaseline(JSON.stringify(saved));setRevision(data.revision);setToast({id:Date.now(),kind:'success',message:ui('saved')});
        // Apply the saved settings in this browser at once, each on its
        // own: the saved language becomes the UI language, the saved time
        // zone drives event-time display. The other settings are untouched.
        setLanguage(saved.language);
        setActiveTimeZone(saved.timeZone);
      }catch{setError('saveError');setToast({id:Date.now(),kind:'error',message:resolveRegionalErrorText('saveError',language)??ui('saveError')});}finally{setBusy(false);}
    }} className="space-y-4">
      <fieldset disabled={!canEdit||busy} className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-sm font-medium text-foreground">{ui('businessDefaults')}</legend>
        {variant==='regional'&&<label className="min-w-0 space-y-2 text-sm text-foreground"><span className="font-medium">{t('regional.language')}</span><select className={control} value={preferences.language} onChange={e=>update('language',e.target.value as RegionalSettings['language'])}><option value="en">English</option><option value="es">Español</option><option value="it">Italiano</option><option value="ur">اردو</option></select></label>}
        {variant==='regional'&&<label className="min-w-0 space-y-2 text-sm text-foreground"><span className="font-medium">{t('regional.locale')}</span><select className={control} value={preferences.locale} onChange={e=>update('locale',e.target.value as RegionalSettings['locale'])}>{locales.map(locale=><option key={locale} value={locale}>{locale}</option>)}</select></label>}
        {variant==='regional'&&<label className="min-w-0 space-y-2 text-sm text-foreground"><span className="font-medium">{t('regional.timeZone')}</span><input className={control} dir="ltr" value={preferences.timeZone} onChange={e=>update('timeZone',e.target.value)} list="regional-timezones"/><datalist id="regional-timezones"><option value="Asia/Karachi"/><option value="Europe/Madrid"/><option value="Europe/Rome"/><option value="Europe/London"/><option value="America/New_York"/></datalist></label>}
        {variant==='currency'&&<label className="min-w-0 space-y-2 text-sm text-foreground"><span className="font-medium">{t('regional.currency')}</span><input className={control} readOnly value={preferences.accountingCurrency} aria-describedby="regional-currency-note"/></label>}
      </fieldset>
      {variant==='currency'&&<p id="regional-currency-note" className="text-sm text-muted-foreground">{ui('currencyFollowsHeader')}</p>}
      {variant==='regional'&&(canEdit?<button type="submit" disabled={busy||JSON.stringify(preferences)===baseline} className="min-h-11 w-full rounded-lg bg-primary px-6 py-2 font-semibold text-primary-foreground sm:w-auto hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">{busy?ui('saving'):t('regional.save')}</button>:<p className="text-sm text-muted-foreground">{ui('ownerOnly')}</p>)}
      
    </form>}
    {variant==='currency'&&<><label className="block max-w-xs space-y-2 text-sm text-foreground"><span className="font-medium">{ui('preview')}</span><select className={control} value={previewCurrency} onChange={e=>setPreviewCurrency(e.target.value as Currency)}>{Object.keys(currencies).map(code=><option key={code} value={code}>{code}</option>)}</select></label>
    <output className="block text-lg tabular-nums text-foreground"><bdi>{formatDocumentMoney({amount:'1234.56',currency:previewCurrency},preferences?.locale??({en:'en-PK',es:'es-ES',it:'it-IT',ur:'ur-PK'} as const)[language])}</bdi></output></>}
  </section>;
}
