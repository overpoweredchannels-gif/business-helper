'use client';
import {useEffect,useMemo,useState} from 'react';
import {useRegional} from './RegionalProvider';
import {allTimeZones,currencies,filterTimeZones,languageNativeNames,languages,localeCountryFormatLabel,locales,sanitizeRegionalSettings,timeZoneLabel,type RegionalSettings,type Currency,type Language} from '@/lib/regional/settings';
import {formatDocumentMoney} from '@/lib/regional/money';
import {setActiveTimeZone} from '@/lib/tradeos/formatters';
import {messages,type MessageKey} from '@/lib/regional/messages';
import {regionalUi} from '@/lib/regional/ui-messages';
import {SaveFeedbackToast,type SaveFeedback} from '@/components/settings/SaveFeedbackToast';

const control='min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
type Props={request:(url:string,init?:RequestInit)=>Promise<Response>;canEdit:boolean;variant?:'regional'|'currency';businessName?:string};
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
export function RegionalSettingsPanel({request,canEdit,variant='regional',businessName}:Props){
  const {enabled,language,t,ui,setLanguage}=useRegional();
  const [preferences,setPreferences]=useState<RegionalSettings|null>(null);
  const [revision,setRevision]=useState('');
  const [reload,setReload]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [baseline,setBaseline]=useState('');
  const [toast,setToast]=useState<SaveFeedback|null>(null);
  const [previewCurrency,setPreviewCurrency]=useState<Currency>('PKR');
  const [zoneSearch,setZoneSearch]=useState('');
  const zones=useMemo(()=>allTimeZones(),[]);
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
  const dirty=!!preferences&&JSON.stringify(preferences)!==baseline;
  const discard=()=>{if(baseline)setPreferences(sanitizeRegionalSettings(JSON.parse(baseline)));setZoneSearch('');setError(null);};
  const save=async()=>{
    if(!canEdit||busy||!preferences)return;
    setBusy(true);setError(null);
    try{
      const response=await request('/api/identity/organization/regional',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({preferences,revision})});
      const data=await response.json();
      if(!response.ok){setError(data.error??'saveError');setToast({id:Date.now(),kind:'error',message:resolveRegionalErrorText(data.error??'saveError',language)??ui('saveError')});return;}
      const saved=sanitizeRegionalSettings(data.preferences);
      setPreferences(saved);setBaseline(JSON.stringify(saved));setRevision(data.revision);setToast({id:Date.now(),kind:'success',message:ui('saved')});
      // The saved time zone drives event-time display at once. The saved
      // business default language deliberately does NOT touch this user's
      // own language choice (per-device cookie) — it only applies to new
      // users and anyone who has not chosen their own.
      setActiveTimeZone(saved.timeZone);
    }catch{setError('saveError');setToast({id:Date.now(),kind:'error',message:resolveRegionalErrorText('saveError',language)??ui('saveError')});}finally{setBusy(false);}
  };
  const visibleZones=preferences?filterTimeZones(zones,zoneSearch,preferences.timeZone):zones;
  const previewNow=new Date();
  const previewDate=preferences?new Intl.DateTimeFormat(preferences.locale,{timeZone:preferences.timeZone,dateStyle:'full'}).format(previewNow):'';
  const previewTime=preferences?new Intl.DateTimeFormat(preferences.locale,{timeZone:preferences.timeZone,timeStyle:'short'}).format(previewNow):'';
  const previewNumber=preferences?new Intl.NumberFormat(preferences.locale).format(1234567.89):'';
  return <section aria-labelledby="regional-title" className="min-w-0 space-y-5 rounded-2xl border border-border bg-card p-4 shadow-workspace-card sm:p-5">
    <SaveFeedbackToast feedback={toast} onDismiss={()=>setToast(null)}/>
    <div>
      <h3 id="regional-title" className="text-lg font-bold tracking-tight text-foreground">{t('regional.title')}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{t('regional.history')}</p>
    </div>
    {variant==='regional'&&<div className="space-y-2">
      <h4 className="text-base font-bold text-foreground">{t('settings.yourLanguage')}</h4>
      <label className="block max-w-sm space-y-2 text-sm text-foreground">
        <span className="sr-only">{t('settings.yourLanguage')}</span>
        <select data-testid="personal-language" className={control} value={language} onChange={e=>setLanguage(e.target.value as Language)}>
          {languages.map(code=><option key={code} value={code}>{languageNativeNames[code]}</option>)}
        </select>
      </label>
      <p className="text-sm text-muted-foreground">{t('settings.yourLanguageHint')}</p>
      {preferences&&preferences.language!==language&&<p role="note" className="rounded-xl border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">{t('settings.personalLanguageDiffers').replace('{personal}',languageNativeNames[language]).replace('{businessDefault}',languageNativeNames[preferences.language])}</p>}
    </div>}
    {variant==='regional'&&<div className="space-y-3 border-t border-border pt-5">
      <div>
        <h4 className="text-base font-bold text-foreground">{t('settings.businessDefaults')}</h4>
        <p className="mt-0.5 text-sm text-muted-foreground">{businessName?.trim()?t('settings.businessDefaultsScope').replace('{business}',businessName.trim()):t('settings.businessDefaultsScopeGeneric')}</p>
      </div>
      {errorText && <div role="alert" className="text-sm text-destructive">{errorText}<button type="button" className={`${control} mt-2 w-auto`} onClick={()=>{setPreferences(null);setError(null);setReload(n=>n+1);}}>{ui('retry')}</button></div>}
      {!preferences&&!error&&<p role="status">{ui('loading')}</p>}
      {preferences&&<form onSubmit={event=>{event.preventDefault();void save();}} className="space-y-4">
        <fieldset disabled={!canEdit||busy} className="grid gap-4 sm:grid-cols-2">
          <label className="min-w-0 space-y-2 text-sm text-foreground">
            <span className="font-medium">{t('settings.businessDefaultLanguage')}</span>
            <select data-testid="business-default-language" className={control} value={preferences.language} onChange={e=>update('language',e.target.value as RegionalSettings['language'])}>
              {languages.map(code=><option key={code} value={code}>{languageNativeNames[code]}</option>)}
            </select>
            <span className="block text-xs text-muted-foreground">{t('settings.businessDefaultLanguageHint')}</span>
          </label>
          <label className="min-w-0 space-y-2 text-sm text-foreground">
            <span className="font-medium">{t('settings.countryFormat')}</span>
            <select data-testid="country-format" className={control} value={preferences.locale} onChange={e=>update('locale',e.target.value as RegionalSettings['locale'])}>
              {locales.map(locale=><option key={locale} value={locale}>{localeCountryFormatLabel(locale,language)}</option>)}
            </select>
            <span className="block text-xs text-muted-foreground">{t('settings.countryFormatHint')}</span>
          </label>
          <div className="min-w-0 space-y-2 text-sm text-foreground sm:col-span-2">
            <label className="block space-y-2">
              <span className="font-medium">{t('regional.timeZone')}</span>
              <input data-testid="timezone-search" type="search" className={control} value={zoneSearch} onChange={e=>setZoneSearch(e.target.value)} placeholder={t('settings.timeZoneSearchPlaceholder')} aria-label={t('settings.timeZoneSearch')} disabled={!canEdit||busy}/>
            </label>
            <select data-testid="timezone-select" dir="ltr" aria-label={t('regional.timeZone')} className={`${control} text-start`} value={preferences.timeZone} onChange={e=>update('timeZone',e.target.value)} disabled={!canEdit||busy}>
              {visibleZones.map(zone=><option key={zone} value={zone}>{timeZoneLabel(zone)}</option>)}
            </select>
            <span className="block text-xs text-muted-foreground">{t('settings.timeZoneHint')}</span>
          </div>
        </fieldset>
        <div className="rounded-xl border border-border bg-muted p-3 sm:p-4" aria-live="polite">
          <p className="text-sm font-bold text-foreground">{t('settings.previewTitle')}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{t('settings.previewHint')}</p>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
            <div className="min-w-0"><dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('settings.previewDate')}</dt><dd className="mt-0.5 break-words font-medium text-foreground"><bdi>{previewDate}</bdi></dd></div>
            <div className="min-w-0"><dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('settings.previewTime')}</dt><dd className="mt-0.5 font-medium tabular-nums text-foreground"><bdi>{previewTime}</bdi></dd></div>
            <div className="min-w-0"><dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('settings.previewNumber')}</dt><dd className="mt-0.5 font-medium tabular-nums text-foreground"><bdi>{previewNumber}</bdi> · <bdi>{formatDocumentMoney({amount:'1234.56',currency:preferences.accountingCurrency},preferences.locale)}</bdi></dd></div>
          </dl>
        </div>
        {canEdit?(dirty&&<div data-testid="settings-save-bar" data-context-help-skip="" className="animate-settingsToast sticky bottom-3 z-40 flex items-center gap-2 rounded-2xl border border-border bg-card p-2.5 ps-4 shadow-workspace-card-hover sm:bottom-5">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-warning"/>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{t('settings.unsavedChanges')}</span>
          <button type="button" onClick={discard} disabled={busy} className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">{t('settings.discard')}</button>
          <button type="submit" disabled={busy} className="min-h-11 shrink-0 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">{busy?ui('saving'):t('settings.saveChanges')}</button>
        </div>):<p className="text-sm text-muted-foreground">{ui('ownerOnly')}</p>}
      </form>}
    </div>}
    {variant==='currency'&&<>
      {errorText && <div role="alert" className="text-sm text-destructive">{errorText}<button type="button" className={`${control} mt-2 w-auto`} onClick={()=>{setPreferences(null);setError(null);setReload(n=>n+1);}}>{ui('retry')}</button></div>}
      {!preferences&&!error&&<p role="status">{ui('loading')}</p>}
      {preferences&&<label className="block max-w-sm space-y-2 text-sm text-foreground"><span className="font-medium">{t('regional.currency')}</span><input className={control} readOnly value={preferences.accountingCurrency} aria-describedby="regional-currency-note"/></label>}
      <p id="regional-currency-note" className="text-sm text-muted-foreground">{ui('currencyFollowsHeader')}</p>
      <label className="block max-w-xs space-y-2 text-sm text-foreground"><span className="font-medium">{ui('preview')}</span><select className={control} value={previewCurrency} onChange={e=>setPreviewCurrency(e.target.value as Currency)}>{Object.keys(currencies).map(code=><option key={code} value={code}>{code}</option>)}</select></label>
      <output className="block text-lg tabular-nums text-foreground"><bdi>{formatDocumentMoney({amount:'1234.56',currency:previewCurrency},preferences?.locale??({en:'en-PK',es:'es-ES',it:'it-IT',ur:'ur-PK'} as const)[language])}</bdi></output>
    </>}
  </section>;
}
