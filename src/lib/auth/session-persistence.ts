/**
 * "Keep me signed in" session persistence.
 *
 * Supabase itself has no per-sign-in session lifetime: the browser client
 * stores the refresh token in a cookie with a 400-day maxAge and keeps
 * refreshing it, so before this module the tick box only labelled a
 * device_sessions row and changed nothing about how long the sign-in
 * actually lasted.
 *
 * The rule now (Umair, approved): ticked = the sign-in lasts 30 days,
 * unticked = 8 hours. At sign-in we stamp an absolute deadline in
 * localStorage and in a plain cookie (so the proxy can enforce it on
 * navigation too). SessionDeadlineGuard signs the user out locally when
 * the deadline passes; the proxy redirects an expired-deadline request to
 * /login and clears the Supabase auth cookies. Token refreshes never move
 * the deadline — it is fixed at sign-in time.
 *
 * Sessions that predate this module have no deadline record and are left
 * alone (grandfathered) until their next sign-in stamps one; kicking
 * every live shop session out on deploy would be worse than the wait.
 *
 * The deadline is a client-side persistence rule, not a server security
 * boundary: a copied refresh token is still governed by Supabase Auth
 * settings (refresh-token reuse / session timebox in the dashboard).
 */

export const REMEMBER_SESSION_MS = 30 * 24 * 60 * 60 * 1000;
export const STANDARD_SESSION_MS = 8 * 60 * 60 * 1000;

export const SESSION_DEADLINE_STORAGE_KEY = "aankh.sessionDeadline.v1";
export const SESSION_DEADLINE_COOKIE = "aankh-session-deadline";
const PENDING_REMEMBER_STORAGE_KEY = "aankh.pendingRemember.v1";
/** A Google redirect that never comes back must not stamp a later sign-in. */
export const PENDING_REMEMBER_TTL_MS = 15 * 60 * 1000;

export interface SessionDeadlineRecord {
  userId: string;
  remember: boolean;
  issuedAt: number;
  expiresAt: number;
}

export function sessionDurationMs(remember: boolean): number {
  return remember ? REMEMBER_SESSION_MS : STANDARD_SESSION_MS;
}

export function buildSessionDeadline(
  userId: string,
  remember: boolean,
  now: number = Date.now(),
): SessionDeadlineRecord {
  return { userId, remember, issuedAt: now, expiresAt: now + sessionDurationMs(remember) };
}

export function parseSessionDeadline(raw: string | null | undefined): SessionDeadlineRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SessionDeadlineRecord>;
    if (
      typeof parsed.userId !== "string" || !parsed.userId ||
      typeof parsed.remember !== "boolean" ||
      typeof parsed.issuedAt !== "number" || !Number.isFinite(parsed.issuedAt) ||
      typeof parsed.expiresAt !== "number" || !Number.isFinite(parsed.expiresAt) ||
      parsed.expiresAt <= parsed.issuedAt
    ) {
      return null;
    }
    return {
      userId: parsed.userId,
      remember: parsed.remember,
      issuedAt: parsed.issuedAt,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return null;
  }
}

export function isSessionDeadlineExpired(
  record: SessionDeadlineRecord | null,
  now: number = Date.now(),
): boolean {
  return record !== null && now >= record.expiresAt;
}

/** Cookie value: just the absolute deadline, readable by the proxy. */
export function encodeDeadlineCookie(record: SessionDeadlineRecord): string {
  return String(record.expiresAt);
}

export function parseDeadlineCookie(value: string | null | undefined): number | null {
  if (!value) return null;
  const expiresAt = Number(value);
  return Number.isFinite(expiresAt) && expiresAt > 0 ? expiresAt : null;
}

export function isDeadlineCookieExpired(
  value: string | null | undefined,
  now: number = Date.now(),
): boolean {
  const expiresAt = parseDeadlineCookie(value);
  return expiresAt !== null && now >= expiresAt;
}

// ── Browser side (no-ops off the browser) ────────────────────────────────

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function writeDeadlineCookie(record: SessionDeadlineRecord): void {
  if (typeof document === "undefined") return;
  // The cookie must outlive the deadline it carries, otherwise the
  // browser drops it exactly when it expires and the proxy never sees
  // an expired value to enforce. The value is the absolute deadline;
  // the extra 30 days is only cookie lifetime, cleared on sign-out and
  // by the proxy's expired-deadline redirect.
  const maxAgeSeconds =
    Math.max(0, Math.floor((record.expiresAt - Date.now()) / 1000)) + 30 * 24 * 60 * 60;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie =
    `${SESSION_DEADLINE_COOKIE}=${encodeDeadlineCookie(record)}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${secure}`;
}

/**
 * Stamp the deadline for a just-completed sign-in. Called for every
 * method (email, mobile, staff Profile ID, Google via the pending flag).
 */
export function applySessionPersistence(userId: string, remember: boolean): SessionDeadlineRecord {
  const record = buildSessionDeadline(userId, remember);
  storage()?.setItem(SESSION_DEADLINE_STORAGE_KEY, JSON.stringify(record));
  storage()?.removeItem(PENDING_REMEMBER_STORAGE_KEY);
  writeDeadlineCookie(record);
  return record;
}

export function readSessionDeadline(): SessionDeadlineRecord | null {
  return parseSessionDeadline(storage()?.getItem(SESSION_DEADLINE_STORAGE_KEY));
}

export function clearSessionPersistence(): void {
  storage()?.removeItem(SESSION_DEADLINE_STORAGE_KEY);
  storage()?.removeItem(PENDING_REMEMBER_STORAGE_KEY);
  if (typeof document !== "undefined") {
    document.cookie = `${SESSION_DEADLINE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
  }
}

/**
 * Google sign-in leaves the page, so the tick is parked before the
 * redirect and consumed by SessionDeadlineGuard when the session lands
 * (web callback and desktop deep link both end with a live session).
 */
export function parkPendingRemember(remember: boolean, now: number = Date.now()): void {
  storage()?.setItem(
    PENDING_REMEMBER_STORAGE_KEY,
    JSON.stringify({ remember, parkedAt: now }),
  );
}

export function consumePendingRemember(now: number = Date.now()): boolean | null {
  const raw = storage()?.getItem(PENDING_REMEMBER_STORAGE_KEY);
  if (!raw) return null;
  storage()?.removeItem(PENDING_REMEMBER_STORAGE_KEY);
  try {
    const parsed = JSON.parse(raw) as { remember?: unknown; parkedAt?: unknown };
    if (typeof parsed.remember !== "boolean" || typeof parsed.parkedAt !== "number") return null;
    if (now - parsed.parkedAt > PENDING_REMEMBER_TTL_MS) return null;
    return parsed.remember;
  } catch {
    return null;
  }
}
