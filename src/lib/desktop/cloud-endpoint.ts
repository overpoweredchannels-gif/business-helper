/**
 * Cloud-endpoint helper (HYBRID Slice 1).
 *
 * The desktop (Electron) build has no SUPABASE_SERVICE_ROLE_KEY, so CLOUD
 * routes cannot run on the local standalone server — they must run on the
 * production Vercel deployment, called with the signed-in user's Bearer
 * token. This module is the ONLY place renderer code may fetch a CLOUD
 * route: the CI gate (scripts/check-desktop-routes.mjs, check 5) excludes
 * exactly this file and fails any other direct fetch of a migrated CLOUD
 * route. Every later slice (staff login, currency, AI) adds its calls here.
 *
 * Origin: on the web the page is served by Vercel itself, so the relative
 * path is the cloud endpoint. On desktop the page is served by the local
 * standalone server (random loopback port), so the call goes to the
 * production Vercel origin. NEXT_PUBLIC_CLOUD_ORIGIN overrides the origin
 * for tests; otherwise the production deployment is used.
 *
 * Timeout (hardening rule 6 spirit): every cloud call has a bounded timeout
 * (20s default; longer for login, writes and approvals) so a spinner can
 * never hang. A timeout throws a "timed out" error so the desktop offline
 * handling (isNetworkError) treats it as a network failure, not a sign-out.
 */
import { isDesktopApp } from "@/lib/offline/identity-cache";
import { getAccessToken } from "@/lib/tradeos/authorized-fetch";

const CLOUD_ORIGIN =
  process.env.NEXT_PUBLIC_CLOUD_ORIGIN ?? "https://business-helper-ten.vercel.app";

export const CLOUD_REQUEST_TIMEOUT_MS = 20_000;
export const CLOUD_LOGIN_TIMEOUT_MS = 30_000;
export const CLOUD_WRITE_TIMEOUT_MS = 45_000;

/**
 * Timeout for AI answer routes (HYBRID Slice 6). The provider router
 * allows 20s per attempt and the business-brain route runs up to 60s
 * (maxDuration), so the generic 10s timeout would cut legitimate
 * answers off mid-sentence. 60s matches the chat client's own timeout
 * (SERVER_CHAT_TIMEOUT_MS) — still bounded, so a spinner can never hang
 * forever, and a network failure still throws immediately.
 */
export const AI_CLOUD_TIMEOUT_MS = 60_000;

export const CLOUD_APPROVE_TIMEOUT_MS = 60_000;

const CLOUD_LOGIN_PATH = "/api/identity/staff/login";
const CLOUD_MOBILE_LOGIN_PATH = "/api/identity/mobile/login";

export class CloudTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Cloud request timed out after ${timeoutMs}ms`);
    this.name = "CloudTimeoutError";
  }
}

export interface CloudProvisionResult {
  ok: boolean;
  alreadyProvisioned?: boolean;
  organization_id?: string;
  needsOnboarding?: boolean;
}

export interface CloudStaffLoginResult {
  ok: boolean;
  accessToken?: string;
  refreshToken?: string;
  error?: string;
  locked?: boolean;
  retryAfterSeconds?: number;
}

function cloudUrl(path: string): string {
  return isDesktopApp() ? `${CLOUD_ORIGIN}${path}` : path;
}

/**
 * Call a CLOUD route with a timeout. The caller supplies the full
 * RequestInit (including the Authorization Bearer header); the response is
 * returned unparsed so the caller decides how to read errors.
 */
export async function callCloudEndpoint(
  path: string,
  init: RequestInit,
  timeoutMs: number = CLOUD_REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(cloudUrl(path), { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new CloudTimeoutError(timeoutMs);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One retry, only when the first attempt TIMED OUT (aborted client-side).
 * Allowed for GET/HEAD and for staff sign-in only. Any other write is refused
 * so a money/stock call can never be auto-retried by accident.
 */
export async function callCloudEndpointRetryingOnTimeout(
  path: string,
  init: RequestInit,
  timeoutMs: number = CLOUD_REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD" && path !== CLOUD_LOGIN_PATH && path !== CLOUD_MOBILE_LOGIN_PATH) {
    throw new Error(`Refusing to auto-retry non-idempotent cloud call: ${method} ${path}`);
  }
  try {
    return await callCloudEndpoint(path, init, timeoutMs);
  } catch (err) {
    if (!(err instanceof CloudTimeoutError)) throw err;
    return callCloudEndpoint(path, init, timeoutMs);
  }
}

/**
 * Provision the signed-in user's workspace (org + profile + org claim) on
 * the cloud endpoint. Throws with the server's error message (and
 * `status`/`code` attached) when the endpoint answers non-OK, so callers
 * surface the real reason instead of a generic failure.
 */
export async function provisionViaCloud(input: {
  accessToken: string;
  organizationName?: string;
}): Promise<CloudProvisionResult> {
  const res = await callCloudEndpoint("/api/auth/provision", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${input.accessToken}`,
    },
    body: JSON.stringify(
      input.organizationName ? { organization_name: input.organizationName } : {},
    ),
  });

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const message =
      typeof body.error === "string" && body.error
        ? body.error
        : `Workspace provisioning failed (HTTP ${res.status})`;
    const error = new Error(message) as Error & { status?: number; code?: string };
    error.status = res.status;
    if (typeof body.code === "string") error.code = body.code;
    throw error;
  }

  return (await res.json()) as CloudProvisionResult;
}

/**
 * Staff Profile-ID login on the cloud endpoint (HYBRID Slice 2).
 *
 * The login itself carries no Bearer token — the Profile ID + password ARE
 * the credential — so this posts them to the Vercel endpoint, which checks
 * them server-side (with the brute-force lockout) and returns Supabase
 * session tokens for setSession. The server answers the same generic
 * error for an unknown ID and a wrong password; a locked identifier
 * answers 429 with locked: true, and that body is returned as-is so the
 * caller can surface the wait time. Network/timeout errors throw, like
 * provisionViaCloud.
 */
export async function staffLoginViaCloud(input: {
  loginId: string;
  password: string;
}): Promise<CloudStaffLoginResult> {
  return loginViaCloud(CLOUD_LOGIN_PATH, { loginId: input.loginId, password: input.password }, "Staff sign-in");
}

/**
 * Mobile-number + password login on the cloud endpoint (no OTP). Same
 * contract as staffLoginViaCloud: the number resolves to a profile
 * server-side, the password is checked there with the brute-force
 * lockout, and session tokens come back for setSession.
 */
export async function mobileLoginViaCloud(input: {
  phone: string;
  password: string;
}): Promise<CloudStaffLoginResult> {
  return loginViaCloud(CLOUD_MOBILE_LOGIN_PATH, { phone: input.phone, password: input.password }, "Mobile sign-in");
}

async function loginViaCloud(
  path: string,
  body: Record<string, string>,
  label: string,
): Promise<CloudStaffLoginResult> {
  const res = await callCloudEndpointRetryingOnTimeout(
    path,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    CLOUD_LOGIN_TIMEOUT_MS,
  );

  const parsed = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return {
    ok: res.ok && parsed.ok === true,
    accessToken: typeof parsed.accessToken === "string" ? parsed.accessToken : undefined,
    refreshToken: typeof parsed.refreshToken === "string" ? parsed.refreshToken : undefined,
    error:
      typeof parsed.error === "string" && parsed.error
        ? parsed.error
        : res.ok
          ? undefined
          : `${label} failed (HTTP ${res.status})`,
    locked: parsed.locked === true,
    retryAfterSeconds: typeof parsed.retryAfterSeconds === "number" ? parsed.retryAfterSeconds : undefined,
  };
}

/**
 * Current staff member + permissions on the cloud endpoint (HYBRID Slice 2).
 *
 * Drop-in replacement for `authorizedFetch("/api/identity/staff/me")`:
 * same Response shape, same Bearer handling (session token with the
 * restore/refresh tolerance), but on desktop the request goes to the
 * Vercel endpoint instead of the local server, which has no service key
 * and would 500. The server verifies the Bearer itself (resolveActor)
 * and returns the profile/employee/organization/permissions row; org and
 * user come from the token, never from the request.
 */
export async function fetchStaffMe(): Promise<Response> {
  const token = await getAccessToken();
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return callCloudEndpoint("/api/identity/staff/me", { headers });
}

/**
 * Generic CLOUD fetch (HYBRID Slice 6).
 *
 * Fetch-shaped so any renderer call site can use it as a drop-in
 * replacement for `fetch` / `authorizedFetch` on a migrated CLOUD
 * route: same URL + init the caller passes, but the request goes to
 * the Vercel endpoint with the user's Bearer token instead of the
 * local standalone server, which has no service key and would 500.
 * On the web build `callCloudEndpoint` keeps the relative path, so
 * this is identical to `authorizedFetch` there. Network errors and
 * timeouts throw (callers map them to the offline message via
 * `isNetworkError`); HTTP errors come back as a Response for the
 * caller to read, exactly like fetch.
 *
 * `timeoutMs` defaults to the 20s cloud timeout; AI answer routes
 * pass AI_CLOUD_TIMEOUT_MS (60s) instead — see that constant.
 */
export async function cloudFetch(
  input: string,
  init: RequestInit = {},
  timeoutMs: number = CLOUD_REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const token = await getAccessToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const method = (init.method ?? "GET").toUpperCase();
  const call =
    method === "GET" || method === "HEAD" ? callCloudEndpointRetryingOnTimeout : callCloudEndpoint;
  return call(input, { ...init, headers }, timeoutMs);
}

/**
 * AI answer routes (HYBRID Slice 6): `/api/ai-business-query` and
 * `/api/business-brain` share the 60s AI timeout (AI_CLOUD_TIMEOUT_MS)
 * instead of the generic 10s — see that constant for why.
 */
export async function cloudFetchAi(input: string, init: RequestInit = {}): Promise<Response> {
  return cloudFetch(input, init, AI_CLOUD_TIMEOUT_MS);
}

/**
 * Purchase submit on the cloud endpoint (HYBRID Slice 4 — the B1 fix).
 *
 * `fetch`-shaped so the purchase sync engine can use it as its default
 * fetch on desktop: same URL + init the caller passes, but the request
 * goes to the Vercel endpoint with the user's Bearer token instead of
 * the local standalone server, which has no service key and would 500
 * on `POST /api/purchases`. The server verifies the Bearer itself
 * (`resolveActor` via `requirePermission`) and the `create_purchase_atomic`
 * RPC stays service-role-only server-side — the desktop never calls the
 * RPC directly. On the web build `callCloudEndpoint` keeps the relative
 * path, so this is identical to `authorizedFetch` there.
 */
export async function purchaseCloudFetch(input: string, init: RequestInit = {}): Promise<Response> {
  return cloudFetch(input, init);
}
