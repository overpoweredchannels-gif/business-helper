import assert from "node:assert/strict";
import {
  buildDrawerPayload,
  buildProfilePayload,
  parseSettingsHash,
  settingsHash,
  settingsSnapshotDirty,
} from "../src/features/business-settings/settings-route";
import {
  extractMapsPin,
  isGoogleMapsShortLink,
  isGoogleMapsUrl,
} from "../src/lib/maps/maps-pin";

// Routing
assert.equal(parseSettingsHash("#settings"), "home");
assert.equal(parseSettingsHash("#business-settings"), "home");
assert.equal(parseSettingsHash("#settings/profile"), "profile");
assert.equal(parseSettingsHash("#settings/regional"), "regional");
assert.equal(parseSettingsHash("#settings/currency"), "currency");
assert.equal(parseSettingsHash("#settings/drawer"), "drawer");
// Slice 05: the legacy Business Rules hash falls back to the hub.
assert.equal(parseSettingsHash("#settings/business-rules"), "home");
assert.equal(parseSettingsHash("#settings/nonsense"), "home");
assert.equal(parseSettingsHash("#sales"), null);
assert.equal(parseSettingsHash(""), null);
assert.equal(settingsHash("home"), "#settings");
assert.equal(settingsHash("profile"), "#settings/profile");

// Profile payload scope: identity only, nothing else leaks in.
const profile = buildProfilePayload({
  name: "  OP TRADERS ",
  phone: " 0370 ",
  address: "",
  city: "Kotla",
  logoUrl: " https://example.com/logo.png ",
  whatsappNumber: "+923001234567",
  email: " shop@example.com ",
  googleMapsUrl: "https://maps.app.goo.gl/abc",
  latitude: "31.5204",
  longitude: "74.3587",
  ntn: "1234567-8",
  strn: "",
  saleFooterText: " Thank you for shopping! ",
  purchaseFooterText: "",
});
assert.deepEqual(profile, {
  name: "OP TRADERS",
  phone: "0370",
  address: null,
  city: "Kotla",
  logo_url: "https://example.com/logo.png",
  whatsapp_number: "+923001234567",
  email: "shop@example.com",
  google_maps_url: "https://maps.app.goo.gl/abc",
  latitude: 31.5204,
  longitude: 74.3587,
  ntn: "1234567-8",
  strn: null,
  invoice_footer_note: "Thank you for shopping!",
  purchase_footer_note: null,
});
for (const forbidden of [
  "working_hours",
  "staff_sales_mode",
  "overselling_policy",
  "default_payment_terms",
  "books_currency",
  "drawer_no_sale_staff_allowed",
]) {
  assert.ok(!(forbidden in profile), `profile payload leaked ${forbidden}`);
}

// Drawer payload: permission only.
assert.deepEqual(buildDrawerPayload(true), {
  drawer_no_sale_staff_allowed: true,
});

// Dirty check
assert.equal(settingsSnapshotDirty(null, { name: "x" }), false);
assert.equal(settingsSnapshotDirty({ name: "x" }, { name: "x" }), false);
assert.equal(settingsSnapshotDirty({ name: "x" }, { name: "y" }), true);

// Maps pin auto-extract: the place pin (!3d/!4d) beats the viewport
// centre (/@), query points work, short links and name-only links
// yield null (never a guess), non-Google hosts are refused.
assert.deepEqual(
  extractMapsPin("https://www.google.com/maps/place/OP+TRADERS/@31.5204,74.3587,17z/data=!3m1!4b1!4m6!3m5!1s0x391904:0x1234!8m2!3d31.5212345!4d74.3598765"),
  { latitude: 31.5212345, longitude: 74.3598765 },
  "place pin wins over viewport centre",
);
assert.deepEqual(
  extractMapsPin("https://www.google.com/maps/@31.5204,74.3587,17z"),
  { latitude: 31.5204, longitude: 74.3587 },
);
assert.deepEqual(
  extractMapsPin("https://maps.google.com/?q=31.5204,74.3587"),
  { latitude: 31.5204, longitude: 74.3587 },
);
assert.deepEqual(
  extractMapsPin("https://www.google.com/maps/dir/?api=1&destination=-33.8688,151.2093"),
  { latitude: -33.8688, longitude: 151.2093 },
);
assert.deepEqual(extractMapsPin("31.5204, 74.3587"), { latitude: 31.5204, longitude: 74.3587 });
assert.deepEqual(extractMapsPin("geo:31.5204,74.3587"), { latitude: 31.5204, longitude: 74.3587 });
assert.equal(extractMapsPin("https://maps.app.goo.gl/abc123"), null, "short link carries no pin");
assert.equal(isGoogleMapsShortLink("https://maps.app.goo.gl/abc123"), true);
assert.equal(isGoogleMapsShortLink("https://www.google.com/maps/@31.5,74.3,17z"), false);
assert.equal(extractMapsPin("https://www.google.com/maps/search/OP+TRADERS+Lahore"), null, "name-only link never guesses");
assert.equal(extractMapsPin("https://example.com/maps/@31.5204,74.3587,17z"), null, "non-Google host refused");
assert.equal(extractMapsPin("https://www.google.com/maps/@91,74.3587,17z"), null, "out-of-range latitude refused");
assert.equal(extractMapsPin("https://www.google.com/maps/@0,0,17z"), null, "0,0 is a failed parse, not a pin");
assert.equal(extractMapsPin(""), null);
assert.equal(extractMapsPin("not a url"), null);
assert.equal(isGoogleMapsUrl("https://maps.app.goo.gl/abc"), true);
assert.equal(isGoogleMapsUrl("http://maps.app.goo.gl/abc"), false);
assert.equal(isGoogleMapsUrl("https://www.google.com/search?q=x"), false);

console.log("business-settings route/payload tests passed");
