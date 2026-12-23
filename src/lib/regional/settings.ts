export const languages = ['en', 'es', 'it', 'ur'] as const;
export type Language = typeof languages[number];
export const locales = ['en-PK', 'en-US', 'en-GB', 'es-ES', 'it-IT', 'ur-PK'] as const;
export type RegionalLocale = typeof locales[number];

// Extend only with reviewed accounting precision; Intl alone accepts invented codes.
export const currencies = {
  PKR: { digits: 2, name: 'Pakistani rupee' },
  EUR: { digits: 2, name: 'Euro' },
  USD: { digits: 2, name: 'US dollar' },
  GBP: { digits: 2, name: 'Pound sterling' },
  AED: { digits: 2, name: 'UAE dirham' },
  SAR: { digits: 2, name: 'Saudi riyal' },
  JPY: { digits: 0, name: 'Japanese yen' },
  KWD: { digits: 3, name: 'Kuwaiti dinar' },
} as const;
export type Currency = keyof typeof currencies;
export type RegionalSettings = {
  language: Language;
  locale: RegionalLocale;
  timeZone: string;
  accountingCurrency: Currency;
};
export const legacyRegionalSettings: Readonly<RegionalSettings> = Object.freeze({
  language: 'en', locale: 'en-PK', timeZone: 'Asia/Karachi', accountingCurrency: 'PKR',
});
export function isCurrency(value: unknown): value is Currency {
  return typeof value === 'string' && Object.hasOwn(currencies, value);
}
export function direction(language: Language): 'rtl' | 'ltr' { return language === 'ur' ? 'rtl' : 'ltr'; }

/** Display locale for dates/times in the selected UI language. Timezone handling
 * is intentionally untouched — callers must not pass a timeZone option here. */
export function localeFor(language: Language): RegionalLocale {
  switch (language) {
    case 'es': return 'es-ES';
    case 'it': return 'it-IT';
    case 'ur': return 'ur-PK';
    default: return 'en-PK';
  }
}

/** Canonical browser-language cookie parsing, shared by the pre-paint bootstrap
 * and the React provider. Accepts exactly the supported language codes;
 * encoded, malformed, empty or unknown values fall back to null (English/LTR).
 * Values are matched literally — never decoded — so both paths resolve identically. */
export function parseLanguageCookie(cookie: string): Language | null {
  for (const part of cookie.split(';')) {
    const trimmed = part.replace(/^\s+/, '');
    if (trimmed.startsWith('tradeos-ui-language=')) {
      const value = trimmed.slice('tradeos-ui-language='.length);
      return (languages as readonly string[]).includes(value) ? (value as Language) : null;
    }
  }
  return null;
}

/** Canonical display-currency cookie parsing, mirroring parseLanguageCookie.
 * Accepts exactly the supported currency codes; anything else falls back to null (PKR). */
export function parseCurrencyCookie(cookie: string): Currency | null {
  for (const part of cookie.split(';')) {
    const trimmed = part.replace(/^\s+/, '');
    if (trimmed.startsWith('tradeos-ui-currency=')) {
      const value = trimmed.slice('tradeos-ui-currency='.length);
      return isCurrency(value) ? value : null;
    }
  }
  return null;
}

/** Pre-paint bootstrap: applies the saved browser language's lang/dir before first
 * paint so Urdu users never see an LTR flash. Mirrors DISPLAY_ZOOM_BOOTSTRAP_SCRIPT.
 * Parsing mirrors parseLanguageCookie exactly (no decoding); the cookie is only
 * written when the regional QA gate is enabled, and layout.tsx only inlines this
 * script behind the same gate. */
export const LANGUAGE_BOOTSTRAP_SCRIPT = `try{var lang=null;var parts=document.cookie.split(';');for(var i=0;i<parts.length;i++){var p=parts[i].replace(/^\\s+/,'');if(p.indexOf('tradeos-ui-language=')===0){var v=p.substring(p.indexOf('=')+1);if(v==='en'||v==='es'||v==='it'||v==='ur'){lang=v;}break;}}if(lang==='ur'){document.documentElement.lang='ur';document.documentElement.dir='rtl';}else if(lang==='es'){document.documentElement.lang='es';document.documentElement.dir='ltr';}else if(lang==='it'){document.documentElement.lang='it';document.documentElement.dir='ltr';}}catch(e){}`;

export function parseTimeZone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const zone = value.trim();
  if (!zone) return null;
  try { new Intl.DateTimeFormat('en', { timeZone: zone }).format(0); }
  catch { return null; }
  return zone;
}

/** Per-field sanitizer for stored regional preferences. Each field is
 * validated on its own and falls back to the app's existing default
 * (legacyRegionalSettings: en / en-PK / Asia/Karachi / PKR) when missing,
 * null or malformed; unknown keys are ignored. Never throws, so a partially
 * corrupt stored object still yields usable settings and can always be
 * re-saved. The strict parseRegionalSettings below stays the validator for
 * supplied (new) values. */
export function sanitizeRegionalSettings(input: unknown): RegionalSettings {
  const v = (input && typeof input === 'object' && !Array.isArray(input)) ? input as Record<string, unknown> : {};
  return {
    language: (languages as readonly string[]).includes(v.language as string) ? (v.language as Language) : legacyRegionalSettings.language,
    locale: (locales as readonly string[]).includes(v.locale as string) ? (v.locale as RegionalLocale) : legacyRegionalSettings.locale,
    timeZone: parseTimeZone(v.timeZone) ?? legacyRegionalSettings.timeZone,
    accountingCurrency: isCurrency(v.accountingCurrency) ? v.accountingCurrency : legacyRegionalSettings.accountingCurrency,
  };
}

export function parseRegionalSettings(input: unknown): RegionalSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('regional.invalid');
  const v = input as Record<string, unknown>;
  if (Object.keys(v).some(k => !['language','locale','timeZone','accountingCurrency'].includes(k))) throw new Error('regional.invalid');
  if (!languages.includes(v.language as Language)) throw new Error('regional.languageInvalid');
  if (!locales.includes(v.locale as RegionalLocale)) throw new Error('regional.localeInvalid');
  if (!isCurrency(v.accountingCurrency)) throw new Error('regional.currencyInvalid');
  if (parseTimeZone(v.timeZone) === null) throw new Error('regional.timeZoneInvalid');
  return { language: v.language as Language, locale: v.locale as RegionalLocale, timeZone: v.timeZone as string, accountingCurrency: v.accountingCurrency };
}

/** Native name of each supported UI language, shown the same in every UI
 * language so a user can always recognise their own language. */
export const languageNativeNames: Record<Language, string> = {
  en: 'English', es: 'Español', it: 'Italiano', ur: 'اردو',
};

/** Human label for a stored locale, e.g. "Pakistan — English" in an English
 * UI and "پاکستان — انگریزی" in an Urdu UI. The raw locale code (en-PK) is
 * an internal value and must never be shown to the user. */
export function localeCountryFormatLabel(locale: RegionalLocale, uiLanguage: Language): string {
  const [languagePart, regionPart] = locale.split('-');
  try {
    const region = new Intl.DisplayNames([uiLanguage], { type: 'region' }).of(regionPart);
    const language = new Intl.DisplayNames([uiLanguage], { type: 'language' }).of(languagePart);
    if (region && language) return `${region} — ${language}`;
  } catch { /* fall through to the native-name label below */ }
  return `${regionPart} — ${languageNativeNames[languagePart as Language] ?? languagePart}`;
}

/** Every IANA time zone the runtime knows. The settings UI offers only
 * these in a select, so an invalid free-text zone cannot be entered. */
export function allTimeZones(): string[] {
  try {
    const zones = Intl.supportedValuesOf('timeZone');
    if (zones.length > 0) return zones;
  } catch { /* older runtime: fall back to the common zones below */ }
  return ['Asia/Karachi', 'Asia/Dubai', 'Asia/Riyadh', 'Europe/London', 'Europe/Madrid', 'Europe/Rome', 'America/New_York', 'UTC'];
}

const timeZoneOffsetCache = new Map<string, string>();
/** Current UTC offset label for a zone, e.g. "UTC+05:00". Cached per day so
 * rendering a few hundred options does not rebuild formatters each time. */
export function timeZoneOffsetLabel(zone: string, at: Date = new Date()): string {
  const cacheKey = `${zone}|${at.toDateString()}`;
  const cached = timeZoneOffsetCache.get(cacheKey);
  if (cached) return cached;
  let label = '';
  try {
    const part = new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'longOffset' })
      .formatToParts(at).find(p => p.type === 'timeZoneName')?.value ?? '';
    label = part === 'GMT' ? 'UTC+00:00' : part.replace(/^GMT/, 'UTC');
  } catch { label = ''; }
  timeZoneOffsetCache.set(cacheKey, label);
  return label;
}

/** Human label for a time zone, e.g. "Karachi — Asia (UTC+05:00)". */
export function timeZoneLabel(zone: string, at: Date = new Date()): string {
  const parts = zone.split('/');
  const city = (parts[parts.length - 1] ?? zone).replace(/_/g, ' ');
  const region = parts.length > 1 ? parts.slice(0, -1).join(' / ').replace(/_/g, ' ') : '';
  const offset = timeZoneOffsetLabel(zone, at);
  return `${city}${region ? ` — ${region}` : ''}${offset ? ` (${offset})` : ''}`;
}

/** Zones matching a search query (city, region or offset), always keeping
 * the currently selected zone in the list so the select never loses its
 * value while filtering. */
export function filterTimeZones(zones: string[], query: string, keep?: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return zones;
  const matches = zones.filter(zone =>
    zone.toLowerCase().replace(/_/g, ' ').includes(q) ||
    timeZoneLabel(zone).toLowerCase().includes(q));
  if (keep && zones.includes(keep) && !matches.includes(keep)) return [keep, ...matches];
  return matches;
}
