import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  GOOGLE_MAPS_API_KEY_ENV,
  GoogleMapsLoadError,
  googleMapsErrorMessage,
  loadGoogleMaps,
} from "../src/lib/maps/client-loader";

// One env name for the browser key, everywhere.
assert.equal(GOOGLE_MAPS_API_KEY_ENV, "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY");
for (const file of [
  "src/lib/regional/messages.ts",
  "src/components/location/LiveMap.tsx",
  ".env.example",
]) {
  const text = readFileSync(file, "utf8");
  assert.ok(!text.includes("NEXT_PUBLIC_GOOGLE_MAPS_KEY"), `${file} still uses the old env name`);
  assert.ok(text.includes("NEXT_PUBLIC_GOOGLE_MAPS_API_KEY"), `${file} missing the browser key name`);
}

// Each failure mode names its real cause instead of blaming a missing key.
assert.match(googleMapsErrorMessage("missing_key"), /NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is not set/);
assert.match(googleMapsErrorMessage("auth_failure"), /gm_authFailure/);
assert.match(googleMapsErrorMessage("auth_failure"), /HTTP-referrer/);
assert.match(googleMapsErrorMessage("auth_failure"), /billing/);
assert.match(googleMapsErrorMessage("load_failed"), /could not be loaded/);

// No key in this environment: loadGoogleMaps rejects with the typed error
// (components render error.message) rather than resolving a broken map.
delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
async function main() {
  await assert.rejects(loadGoogleMaps(), (error: unknown) => {
    assert.ok(error instanceof GoogleMapsLoadError);
    assert.equal(error.code, "missing_key");
    return true;
  });
  console.log("google maps loader tests passed");
}
void main();
