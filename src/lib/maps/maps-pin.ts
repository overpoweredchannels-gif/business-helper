/**
 * Google Maps pin extraction — pull the exact latitude/longitude out of
 * a pasted Google Maps link so the Business Profile pin fills itself
 * instead of the owner copying coordinates by hand.
 *
 * Pure module (no network): full links carry the pin in the URL itself.
 * Short share links (maps.app.goo.gl / goo.gl) carry nothing — those
 * are resolved server-side by /api/maps/resolve-pin, which follows the
 * redirect on an allowlist of Google hosts and runs this same
 * extractor on the final URL.
 *
 * Priority order matters: a place link contains BOTH the viewport
 * centre (/@lat,lng,zoom) and the actual pin (!3d<lat>!4d<lng>), and
 * they can differ by hundreds of metres. The pin wins.
 */

export interface MapsPin {
  latitude: number;
  longitude: number;
}

const COORD = "-?\\d{1,3}(?:\\.\\d+)?";

/** Round to the 7dp the profile columns store (numeric(10,7)). */
function round7(value: number): number {
  return Math.round(value * 1e7) / 1e7;
}

function validPin(latitude: number, longitude: number): MapsPin | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  // 0,0 is the Gulf of Guinea — a failed parse, never a shop pin.
  if (latitude === 0 && longitude === 0) return null;
  return { latitude: round7(latitude), longitude: round7(longitude) };
}

function pinFromPair(latText: string | undefined, lngText: string | undefined): MapsPin | null {
  if (latText === undefined || lngText === undefined) return null;
  return validPin(Number(latText), Number(lngText));
}

/** True for the Google Maps hosts the profile accepts (mirrors the
 * settings-safety google_maps_url validation). */
export function isGoogleMapsUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return (
    host === "maps.app.goo.gl" ||
    host === "goo.gl" ||
    host === "maps.google.com" ||
    ((host.startsWith("www.google.") || host.startsWith("google.")) &&
      url.pathname.startsWith("/maps"))
  );
}

/** Short share links contain no coordinates — they need the server
 * redirect resolver before extraction can work. */
export function isGoogleMapsShortLink(value: string): boolean {
  try {
    const host = new URL(value.trim()).hostname.toLowerCase();
    return host === "maps.app.goo.gl" || host === "goo.gl";
  } catch {
    return false;
  }
}

/**
 * Extract the pin from a Google Maps URL (or a bare "lat, lng" paste).
 * Returns null when the link carries no usable coordinates — e.g. a
 * short share link, a place-name search link, or anything malformed.
 * Never guesses: a name-only link yields null, not a geocode.
 */
export function extractMapsPin(value: string): MapsPin | null {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return null;

  // Bare coordinates pasted straight into the link box: "31.5204, 74.3587".
  const bare = new RegExp(`^(${COORD})\\s*,\\s*(${COORD})$`).exec(text);
  if (bare) return pinFromPair(bare[1], bare[2]);

  // geo:31.5204,74.3587 (Android share intents).
  const geo = new RegExp(`^geo:(${COORD}),(${COORD})`, "i").exec(text);
  if (geo) return pinFromPair(geo[1], geo[2]);

  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (!isGoogleMapsUrl(text)) return null;

  const haystack = `${url.pathname}${url.search}${url.hash}`;

  // 1. The place pin itself: .../data=!3m1!4b1!4m6!3m5!1s0x...!8m2!3d31.5204!4d74.3587
  const pin = new RegExp(`!3d(${COORD})!4d(${COORD})`).exec(haystack);
  if (pin) {
    const found = pinFromPair(pin[1], pin[2]);
    if (found) return found;
  }

  // 2. Query parameters that name a point: ?q=lat,lng (the classic
  // share/search form), ?query=, ?ll=, ?center=, directions endpoints.
  for (const key of ["q", "query", "ll", "center", "destination", "daddr", "saddr"]) {
    const raw = url.searchParams.get(key);
    if (!raw) continue;
    const pair = new RegExp(`^\\s*(${COORD})\\s*,\\s*(${COORD})\\s*$`).exec(raw);
    if (pair) {
      const found = pinFromPair(pair[1], pair[2]);
      if (found) return found;
    }
  }

  // 3. Viewport centre: /maps/@31.5204,74.3587,17z — the map was
  // centred on the pin when the link was copied, so this is the pin
  // for links that carry nothing more precise.
  const viewport = new RegExp(`/@(${COORD}),(${COORD})(?:,|/|$)`).exec(url.pathname);
  if (viewport) {
    const found = pinFromPair(viewport[1], viewport[2]);
    if (found) return found;
  }

  return null;
}
