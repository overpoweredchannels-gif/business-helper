import "./validation-environment";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { legacyPhoneForms, looksLikeMobileNumber, normalizeMobileNumber } from "../src/lib/auth/phone";
import {
  REMEMBER_SESSION_MS,
  STANDARD_SESSION_MS,
  buildSessionDeadline,
  isDeadlineCookieExpired,
  isSessionDeadlineExpired,
  parseSessionDeadline,
} from "../src/lib/auth/session-persistence";
import {
  MOBILE_LOGIN_GENERIC_ERROR,
  StaffOnboardingService,
} from "../src/lib/identity/services/staff-onboarding-service";

// Mobile + password sign-in (no OTP) and keep-me-signed-in persistence.
//
// 1. Pakistani local forms fold to +92 E.164; landlines/garbage reject.
// 2. Deadline math: ticked exactly 30 days, unticked exactly 8 hours.
// 3. mobileLogin: correct password signs in (normalized and legacy raw
//    phone forms); unknown number, wrong password, inactive account and
//    a duplicated number all return the identical generic error, with a
//    dummy password check on the refusal paths; 5 failures lock.
// 4. Source wiring: styled signed-out gate (no bare page), guard mounted,
//    proxy deadline enforcement, checkbox stamps the deadline.

const root = join(__dirname, "..");

// ── 1. Phone normalization ───────────────────────────────────────────────
for (const input of [
  "0300-1234567", "0300 1234567", "03001234567", "3001234567",
  "923001234567", "00923001234567", "+92 300 1234567", "+923001234567",
  "(0300) 1234567",
]) {
  assert.equal(normalizeMobileNumber(input), "+923001234567", input);
}
assert.equal(normalizeMobileNumber("+44 20 7946 0958"), "+442079460958");
for (const bad of ["", "04235781234", "+92 42 3578 1234", "0300-123", "hello", "0300-12345678", "+92300123456"]) {
  assert.equal(normalizeMobileNumber(bad), null, bad);
}
assert.equal(looksLikeMobileNumber("0300 1234567"), true);
assert.equal(looksLikeMobileNumber("owner@example.com"), false);
assert.ok(legacyPhoneForms("+923001234567").includes("03001234567"));

// ── 2. Session deadline math ─────────────────────────────────────────────
const t0 = 1_800_000_000_000;
assert.equal(REMEMBER_SESSION_MS, 30 * 24 * 60 * 60 * 1000);
assert.equal(STANDARD_SESSION_MS, 8 * 60 * 60 * 1000);
const remembered = buildSessionDeadline("user-1", true, t0);
const standard = buildSessionDeadline("user-1", false, t0);
assert.equal(remembered.expiresAt - t0, REMEMBER_SESSION_MS);
assert.equal(standard.expiresAt - t0, STANDARD_SESSION_MS);
assert.equal(isSessionDeadlineExpired(standard, t0 + STANDARD_SESSION_MS - 1), false);
assert.equal(isSessionDeadlineExpired(standard, t0 + STANDARD_SESSION_MS), true);
assert.equal(isSessionDeadlineExpired(null, t0), false, "legacy session grandfathered");
assert.deepEqual(parseSessionDeadline(JSON.stringify(remembered)), remembered);
assert.equal(parseSessionDeadline("not json"), null);
assert.equal(parseSessionDeadline(JSON.stringify({ userId: "x" })), null);
assert.equal(isDeadlineCookieExpired(String(t0), t0), true);
assert.equal(isDeadlineCookieExpired(String(t0 + 1000), t0), false);
assert.equal(isDeadlineCookieExpired(undefined, t0), false);

// ── 3. mobileLogin against a fake Supabase ───────────────────────────────
type Profile = {
  id: string; email: string | null; is_active: boolean;
  organization_id: string; phone: string | null; phone_normalized: string | null;
};
const PROFILES: Profile[] = [
  { id: "owner-1", email: "owner@example.com", is_active: true, organization_id: "org-1", phone: "0300-1234567", phone_normalized: "+923001234567" },
  { id: "legacy-1", email: "legacy@example.com", is_active: true, organization_id: "org-1", phone: "03217654321", phone_normalized: null },
  { id: "dup-1", email: "dup1@example.com", is_active: true, organization_id: "org-1", phone: "03331112222", phone_normalized: "+923331112222" },
  { id: "dup-2", email: "dup2@example.com", is_active: true, organization_id: "org-2", phone: "03331112222", phone_normalized: "+923331112222" },
  { id: "inactive-1", email: "inactive@example.com", is_active: false, organization_id: "org-1", phone: "03445556666", phone_normalized: "+923445556666" },
];
const CORRECT = "correct-password";

function buildFake() {
  const attempts = new Map<string, { email: string; organization_id: string | null; failed_attempts: number; locked_until: string | null; last_attempt_at: string }>();
  const signInCalls: string[] = [];

  class Query {
    private filters: Array<[string, unknown]> = [];
    private inFilter: [string, unknown[]] | null = null;
    private mode: "select" | "delete" = "select";
    constructor(private table: string) {}
    select() { return this; }
    eq(col: string, val: unknown) { this.filters.push([col, val]); return this; }
    in(col: string, vals: unknown[]) { this.inFilter = [col, vals]; return this; }
    delete() { this.mode = "delete"; return this; }
    async maybeSingle() {
      const rows = this.rows();
      return { data: rows[0] ?? null, error: null };
    }
    then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
      return Promise.resolve({ data: this.rows(), error: null }).then(onFulfilled, onRejected);
    }
    private rows(): unknown[] {
      if (this.table === "login_attempts") {
        if (this.mode === "delete") {
          for (const [col, val] of this.filters) {
            if (col === "email") attempts.delete(String(val));
          }
          return [];
        }
        return [...attempts.values()].filter((row) =>
          this.filters.every(([col, val]) => (row as Record<string, unknown>)[col] === val));
      }
      if (this.table === "profiles") {
        return PROFILES.filter((profile) => {
          const record = profile as unknown as Record<string, unknown>;
          if (!this.filters.every(([col, val]) => record[col] === val)) return false;
          if (this.inFilter && !this.inFilter[1].includes(record[this.inFilter[0]])) return false;
          return true;
        });
      }
      return [];
    }
  }

  return {
    attempts,
    signInCalls,
    from: (table: string) => new Query(table),
    rpc: async (name: string, args: { p_email: string; p_organization_id: string | null }) => {
      assert.equal(name, "record_login_attempt");
      const existing = attempts.get(args.p_email);
      const failed = (existing?.failed_attempts ?? 0) + 1;
      const row = {
        email: args.p_email,
        organization_id: args.p_organization_id,
        failed_attempts: failed,
        locked_until: failed >= 5 ? new Date(Date.now() + 15 * 60_000).toISOString() : null,
        last_attempt_at: new Date().toISOString(),
      };
      attempts.set(args.p_email, row);
      return { data: row, error: null };
    },
    auth: {
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        signInCalls.push(email);
        const known = PROFILES.some((p) => p.email === email);
        if (known && password === CORRECT) {
          return { data: { session: { access_token: "access", refresh_token: "refresh" } }, error: null };
        }
        return { data: { session: null }, error: { message: "Invalid login credentials", code: "invalid_credentials" } };
      },
    },
  };
}

async function main() {
  // Correct password, typed in local form.
  {
    const fake = buildFake();
    const service = new StaffOnboardingService(() => fake as never);
    const result = await service.mobileLogin("0300-1234567", CORRECT);
    assert.equal(result.ok, true);
    assert.equal(result.accessToken, "access");
    assert.deepEqual(fake.signInCalls, ["owner@example.com"]);
  }
  // Legacy raw phone (phone_normalized not backfilled) still resolves.
  {
    const fake = buildFake();
    const service = new StaffOnboardingService(() => fake as never);
    const result = await service.mobileLogin("+92 321 7654321", CORRECT);
    assert.equal(result.ok, true, "legacy raw phone form");
  }
  // Oracle discipline: identical generic error on every refusal, and the
  // unknown/inactive/duplicate paths still run a (dummy) password check.
  for (const [phone, password, label] of [
    ["03999999999", CORRECT, "unknown number"],
    ["03001234567", "wrong-password", "wrong password"],
    ["03445556666", CORRECT, "inactive account"],
    ["03331112222", CORRECT, "duplicated number"],
    ["not-a-number", CORRECT, "garbage input"],
  ] as const) {
    const fake = buildFake();
    const service = new StaffOnboardingService(() => fake as never);
    const result = await service.mobileLogin(phone, password);
    assert.equal(result.ok, false, label);
    assert.equal(result.error, MOBILE_LOGIN_GENERIC_ERROR, label);
    if (label !== "garbage input") {
      assert.equal(fake.signInCalls.length, 1, `${label}: exactly one password check`);
    }
    if (label === "unknown number" || label === "duplicated number" || label === "inactive account") {
      assert.ok(fake.signInCalls[0].endsWith("@staff.tradeos.internal"), `${label}: dummy check, never the real account`);
    }
  }
  // Lockout: 5 wrong passwords lock the number; the 6th attempt (even
  // correct) is refused as locked without a password check.
  {
    const fake = buildFake();
    const service = new StaffOnboardingService(() => fake as never);
    for (let i = 0; i < 5; i++) {
      const result = await service.mobileLogin("03001234567", "wrong-password");
      assert.equal(result.error, MOBILE_LOGIN_GENERIC_ERROR);
    }
    const callsBefore = fake.signInCalls.length;
    const locked = await service.mobileLogin("03001234567", CORRECT);
    assert.equal(locked.ok, false);
    assert.equal(locked.locked, true);
    assert.equal(fake.signInCalls.length, callsBefore, "locked attempt never reaches password check");
  }

  // ── 4. Source wiring ───────────────────────────────────────────────────
  const read = (path: string) => readFileSync(join(root, path), "utf8");
  const page = read("src/app/page.tsx");
  assert.ok(page.includes("SignedOutGate"), "signed-out gate is the styled frame");
  assert.ok(!page.includes('place-content-center bg-background p-6'), "bare signed-out page is gone");
  assert.ok(read("src/app/layout.tsx").includes("SessionDeadlineGuard"), "guard mounted in root layout");
  assert.ok(read("src/proxy.ts").includes("isDeadlineCookieExpired"), "proxy enforces deadline");
  const authFuse = read("src/components/ui/auth-fuse.tsx");
  assert.ok(authFuse.includes("mobileLoginViaCloud"), "form calls mobile login");
  assert.ok(authFuse.includes("applySessionPersistence(userData.user.id, rememberMe)"), "sign-in stamps deadline");
  assert.ok(authFuse.includes("parkPendingRemember(rememberMe)"), "Google parks the tick");
  assert.ok(read("src/app/auth/callback/page.tsx").includes("AuthFrame"), "callback page styled");
  assert.ok(
    read("src/lib/migrations/20270101_mobile_signin_phone.sql").includes("profiles_phone_normalized_uidx"),
    "migration adds unique phone index",
  );

  // Settings owner mobile field: register the number for mobile +
  // password login from Business Settings profile (owner only), saving
  // to the profile phone with normalize/validation/duplicate warning.
  const settingsView = read("src/components/settings/BusinessSettingsView.tsx");
  assert.ok(settingsView.includes("OwnerMobileCard"), "settings profile renders owner mobile card");
  assert.ok(settingsView.includes("{owner && <OwnerMobileCard"), "owner mobile card is owner-only");
  const ownerMobile = read("src/components/settings/OwnerMobileCard.tsx");
  assert.ok(ownerMobile.includes("/api/identity/profile/current"), "card loads/saves own profile");
  assert.ok(ownerMobile.includes("normalizeMobileNumber"), "card validates/normalizes before save");
  assert.ok(ownerMobile.includes("ownerMobileDuplicate"), "card shows duplicate warning");
  const profileService = read("src/lib/identity/services/profile-service.ts");
  assert.ok(profileService.includes("findOtherByPhone"), "service pre-checks duplicate mobile");
  assert.ok(profileService.includes("already registered to another account"), "duplicate is refused with a clear message");

  console.log("PASS test-signin-mobile");
}

main().catch((error) => {
  console.error("FAIL test-signin-mobile", error);
  process.exit(1);
});
