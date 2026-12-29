"use client";
// Client-side Google Maps loader for interactive map components (territory map
// picker, route builder, live map, trace, business location). Loads the Maps
// JS API with the Places + Geometry libraries once per browser session and
// caches the loading promise so multiple components never inject duplicate
// <script> tags.
//
// The browser key MUST come from NEXT_PUBLIC_GOOGLE_MAPS_API_KEY — that exact
// name everywhere (Vercel env, .env.local, docs). GOOGLE_MAPS_API_KEY is the
// separate server-side key used by src/lib/maps/google-maps.ts and is never
// exposed to the browser.
//
// Failure modes are reported distinctly so the UI never blames the wrong
// thing:
//   missing_key   — NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is empty in this build
//   auth_failure  — Google called window.gm_authFailure: the key was rejected
//                   (invalid key, HTTP-referrer restriction does not allow
//                   this domain, Maps JavaScript API not enabled, or billing
//                   not enabled on the Google Cloud project)
//   load_failed   — the script itself could not be fetched / timed out
//                   (network, ad-blocker, CSP)

export const GOOGLE_MAPS_API_KEY_ENV = "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY";

export type GoogleMapsLoadErrorCode = "missing_key" | "auth_failure" | "load_failed";

export class GoogleMapsLoadError extends Error {
  readonly code: GoogleMapsLoadErrorCode;
  constructor(code: GoogleMapsLoadErrorCode, message: string) {
    super(message);
    this.name = "GoogleMapsLoadError";
    this.code = code;
  }
}

export function googleMapsErrorMessage(code: GoogleMapsLoadErrorCode): string {
  switch (code) {
    case "missing_key":
      return `Google Maps is not configured: ${GOOGLE_MAPS_API_KEY_ENV} is not set for this deployment. Add it in the environment variables and redeploy.`;
    case "auth_failure":
      return `Google Maps rejected the API key in ${GOOGLE_MAPS_API_KEY_ENV} (gm_authFailure). Check that the key is valid, its HTTP-referrer restrictions allow this domain, the Maps JavaScript API is enabled, and billing is enabled on the Google Cloud project — then reload.`;
    case "load_failed":
      return "Google Maps could not be loaded. Check the network connection (or an ad-blocker/CSP blocking maps.googleapis.com) and reload.";
  }
}

let googleMapPromise: Promise<any> | null = null;
let lastKey: string | null = null;
let authFailure: GoogleMapsLoadError | null = null;
const authFailureListeners = new Set<(error: GoogleMapsLoadError) => void>();

declare global {
  interface Window {
    google: any;
    gm_authFailure?: () => void;
  }
}

/**
 * Subscribe to a gm_authFailure that can arrive AFTER the script resolved
 * (Google validates the key asynchronously, so a map can render briefly and
 * then be replaced by Google's error overlay). Components use this to swap
 * the broken map for the real error message. Returns an unsubscribe fn.
 */
export function onGoogleMapsAuthFailure(
  listener: (error: GoogleMapsLoadError) => void,
): () => void {
  authFailureListeners.add(listener);
  if (authFailure) listener(authFailure);
  return () => {
    authFailureListeners.delete(listener);
  };
}

function installAuthFailureHandler(onFailure: (error: GoogleMapsLoadError) => void) {
  const previous = window.gm_authFailure;
  window.gm_authFailure = () => {
    previous?.();
    if (!authFailure) {
      authFailure = new GoogleMapsLoadError("auth_failure", googleMapsErrorMessage("auth_failure"));
    }
    onFailure(authFailure);
    authFailureListeners.forEach((listener) => listener(authFailure!));
  };
}

function getApiKey(): string {
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY as string | undefined;
  return (key ?? "").trim();
}

const LOAD_TIMEOUT_MS = 20_000;

function loadOnce(key: string): Promise<any> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (authFailure) return Promise.reject(authFailure);
  if (window.google && window.google.maps) return Promise.resolve(window.google);
  if (googleMapPromise && lastKey === key) return googleMapPromise;

  lastKey = key;
  const callbackName = `__tradeosMaps_${Date.now()}`;

  googleMapPromise = new Promise((resolve, reject) => {
    if (!key) {
      reject(new GoogleMapsLoadError("missing_key", googleMapsErrorMessage("missing_key")));
      return;
    }
    let settled = false;
    const fail = (error: GoogleMapsLoadError) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      delete (window as any)[callbackName];
      // A network failure may succeed on a later retry; an auth failure will
      // not until the key/config is fixed and the page reloads.
      if (error.code === "load_failed") googleMapPromise = null;
      reject(error);
    };
    const timeout = window.setTimeout(() => {
      fail(new GoogleMapsLoadError("load_failed", googleMapsErrorMessage("load_failed")));
    }, LOAD_TIMEOUT_MS);

    // Must be installed before the script loads: Google calls
    // window.gm_authFailure instead of (or after) the load callback when the
    // key is rejected, and without this hook the failure is silent.
    installAuthFailureHandler(fail);

    (window as any)[callbackName] = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      delete (window as any)[callbackName];
      if (window.google && window.google.maps) {
        resolve(window.google);
      } else {
        googleMapPromise = null;
        reject(new GoogleMapsLoadError("load_failed", googleMapsErrorMessage("load_failed")));
      }
    };
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      key,
    )}&libraries=places,geometry&callback=${callbackName}`;
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      fail(new GoogleMapsLoadError("load_failed", googleMapsErrorMessage("load_failed")));
    };
    document.head.appendChild(script);
  });

  return googleMapPromise;
}

/** Load Google Maps, rejecting with a GoogleMapsLoadError that names the cause. */
export async function loadGoogleMaps(): Promise<any> {
  const key = getApiKey();
  if (!key) {
    throw new GoogleMapsLoadError("missing_key", googleMapsErrorMessage("missing_key"));
  }
  return loadOnce(key);
}

/** Legacy helper: resolves null on any failure instead of rejecting. */
export async function getGoogleMaps(): Promise<any> {
  try {
    return await loadGoogleMaps();
  } catch {
    return null;
  }
}
