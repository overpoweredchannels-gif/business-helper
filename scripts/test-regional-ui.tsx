import React from 'react';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import {RegionalProvider,LanguageSwitcher} from '../src/components/regional/RegionalProvider';
import {RegionalSettingsPanel} from '../src/components/regional/RegionalSettingsPanel';
import {navigationLabel,navigationText} from '../src/lib/regional/navigation';
import {navigationItems} from '../src/lib/tradeos/constants';
import {messages} from '../src/lib/regional/messages';
import {regionalUi} from '../src/lib/regional/ui-messages';
import {currencies} from '../src/lib/regional/settings';

process.env.NEXT_PUBLIC_SUPABASE_URL='https://rtfowunsyrdygyvubnvs.supabase.co';
for(const language of ['en','es','it','ur'] as const){
  const markup=renderToStaticMarkup(<RegionalProvider initialLanguage={language}><LanguageSwitcher/></RegionalProvider>);
  for(const option of ['English','Español','Italiano','اردو'])assert.ok(markup.includes(option));
  assert.ok(markup.includes('min-h-11'));assert.ok(markup.includes('focus-visible:ring-2'));
  assert.deepEqual(Object.keys(regionalUi[language]).sort(),Object.keys(regionalUi.en).sort());
  assert.deepEqual(Object.keys(messages[language]).sort(),Object.keys(messages.en).sort());
  for(const item of navigationItems){const translated=navigationLabel(item.id,item.label,language);assert.ok(translated);if(language!=='en')assert.notEqual(translated,item.label,`Missing ${language} ${item.id}`);}
  assert.ok(navigationText('Find a page',language));
  // Business Settings splits language/regional defaults from the business
  // currency page. The actual accounting currency follows books_currency;
  // the currency variant offers a non-persistent formatting preview only.
  for(const canEdit of [false,true]){
    const request=async()=>{throw new Error('SSR must not fetch');};
    const regional=renderToStaticMarkup(<RegionalProvider initialLanguage={language}><RegionalSettingsPanel canEdit={canEdit} request={request}/></RegionalProvider>);
    assert.ok(regional.includes('data-testid="personal-language"'),'Personal language remains available while loading');
    assert.match(regional,/<p role="status">/,'Regional defaults show a loading state');
    assert.ok(!regional.includes('<form'),'No settings writes before loading authoritative preferences');
    assert.ok(!regional.includes('data-testid="business-default-language"'));
    for(const code of Object.keys(currencies))assert.ok(!regional.includes(`value="${code}"`),`${language}: currency is not editable in Language & Regional`);
    const currency=renderToStaticMarkup(<RegionalProvider initialLanguage={language}><RegionalSettingsPanel variant="currency" canEdit={canEdit} request={request}/></RegionalProvider>);
    assert.match(currency,/<p role="status">/,'Do not invent an accounting currency before the authoritative value loads');
    assert.ok(currency.includes('id="regional-currency-note"'));
    assert.ok(currency.includes(messages[language]['settings.currencyPreviewTitle']),
      'Currency preview must be labelled separately from language and regional settings');
    assert.equal((currency.match(/<select\b/g)??[]).length,1,'Only the independent currency preview is selectable');
    for(const code of Object.keys(currencies))assert.match(currency,new RegExp(`<option value="${code}"(?: selected="")?>${code}</option>`),`${language}: preview offers ${code}`);
    assert.match(currency,/<output\b[^>]*><bdi>[^<]+<\/bdi><\/output>/,'Money previews must isolate mixed-direction text');
    assert.ok(!currency.includes('<form'),'Currency preview is never a settings write form');
    assert.ok(!currency.includes('aria-describedby="regional-currency-note"'),'Authoritative accounting currency is not fabricated before it loads');
  }
}
process.env.NEXT_PUBLIC_SUPABASE_URL='https://lhqmtgrstvwtysfjjmhz.supabase.co';
// Regional features are enabled for all environments now (qa.ts returns
// true unconditionally) — the switcher renders on the production URL too.
// The old QA-only expectation (empty markup) is stale and already failed
// on pristine main.
assert.ok(renderToStaticMarkup(<RegionalProvider><LanguageSwitcher/></RegionalProvider>).includes('Language on this browser'));
console.log('PASS regional selector rendering, four catalogs, complete navigation link coverage, focus and touch classes. Physical/browser layout not asserted.');
