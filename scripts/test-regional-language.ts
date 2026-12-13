import assert from "node:assert/strict";
import {
  allTimeZones,
  filterTimeZones,
  languageNativeNames,
  languages,
  localeCountryFormatLabel,
  locales,
  parseTimeZone,
  timeZoneLabel,
  timeZoneOffsetLabel,
} from "../src/lib/regional/settings";
import { messages } from "../src/lib/regional/messages";

// Human country/format labels: never the raw locale code, in any UI language.
for (const ui of languages) {
  for (const locale of locales) {
    const label = localeCountryFormatLabel(locale, ui);
    assert.ok(label.length > 3, `${ui} ${locale} label`);
    assert.ok(!label.includes(locale), `${ui} ${locale} must not show raw code: ${label}`);
    assert.ok(label.includes("—"), `${ui} ${locale} label shape: ${label}`);
  }
}
assert.equal(localeCountryFormatLabel("en-PK", "en"), "Pakistan — English");
assert.equal(localeCountryFormatLabel("ur-PK", "en"), "Pakistan — Urdu");
assert.equal(localeCountryFormatLabel("en-US", "en"), "United States — English");

// Native language names are stable across UI languages.
assert.deepEqual(languageNativeNames, { en: "English", es: "Español", it: "Italiano", ur: "اردو" });

// Time zone select source: every offered zone is a valid IANA zone, so an
// invalid free-text zone cannot be chosen.
const zones = allTimeZones();
assert.ok(zones.length >= 100, `expected full IANA list, got ${zones.length}`);
assert.ok(zones.includes("Asia/Karachi"));
for (const zone of zones) assert.equal(parseTimeZone(zone), zone, zone);

// Human zone labels carry city + UTC offset, never underscores.
assert.match(timeZoneLabel("Asia/Karachi"), /^Karachi — Asia \(UTC\+05:00\)$/);
assert.equal(timeZoneOffsetLabel("Asia/Karachi"), "UTC+05:00");
assert.ok(!timeZoneLabel("America/New_York").includes("_"));

// Search filters by city and keeps the selected zone visible.
const karachi = filterTimeZones(zones, "karachi", "Europe/London");
assert.ok(karachi.includes("Asia/Karachi"));
assert.equal(karachi[0], "Europe/London", "selected zone stays in list while filtering");
assert.ok(filterTimeZones(zones, "new york").includes("America/New_York"));
assert.deepEqual(filterTimeZones(zones, "  "), zones);
assert.equal(filterTimeZones(zones, "zz-no-such-city").length, 0);

// Slice 04 copy exists in all four catalogs with parity.
const sliceKeys = [
  "settings.yourLanguage", "settings.yourLanguageHint", "settings.businessDefaults",
  "settings.businessDefaultsScope", "settings.businessDefaultsScopeGeneric",
  "settings.businessDefaultLanguage", "settings.businessDefaultLanguageHint",
  "settings.countryFormat", "settings.countryFormatHint", "settings.timeZoneHint",
  "settings.timeZoneSearch", "settings.timeZoneSearchPlaceholder", "settings.previewTitle",
  "settings.previewHint", "settings.previewDate", "settings.previewTime",
  "settings.previewNumber", "settings.personalLanguageDiffers",
] as const;
for (const ui of languages) {
  for (const key of sliceKeys) assert.ok(messages[ui][key]?.length > 0, `${ui} ${key}`);
  assert.deepEqual(Object.keys(messages[ui]).sort(), Object.keys(messages.en).sort(), `${ui} parity`);
}

console.log(`PASS regional language helpers: ${zones.length} IANA zones, human labels, search filter, ${sliceKeys.length} keys x 4 locales.`);
