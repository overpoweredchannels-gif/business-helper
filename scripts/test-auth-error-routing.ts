import "./validation-environment";
import assert from "node:assert/strict";
import { isEmailFieldError, isProfileFieldError, routeAuthError } from "../src/lib/auth/auth-error-routing";

async function main() {
  const generic = "Profile ID ya password ghalat hai";
  assert.equal(isProfileFieldError(generic, "Profile ID"), true);
  assert.equal(isEmailFieldError(generic, "Email"), false);

  for (const transport of [
    "Cloud request timed out after 10000ms",
    "Failed to fetch",
    "Staff sign-in failed (HTTP 502)",
    "Invalid login credentials",
  ]) {
    assert.equal(isProfileFieldError(transport, "Profile ID"), false, transport);
    assert.equal(isEmailFieldError(transport, "Email"), false, transport);
  }

  assert.equal(isEmailFieldError("Please enter a valid email", "Email"), true);
  // an empty translated label must never match everything
  assert.equal(isProfileFieldError("Failed to fetch", ""), false);
  assert.equal(isEmailFieldError("Failed to fetch", ""), false);

  // routeAuthError: every error shows in exactly one place, for either method
  const labels = { email: "Email", profileId: "Profile ID" };
  for (const e of [
    "Profile ID ya password ghalat hai",
    "Please enter a valid email",
    "Cloud request timed out after 10000ms",
    "Failed to fetch",
    "Staff sign-in failed (HTTP 502)",
    "Invalid login credentials",
  ]) {
    for (const m of ["email", "staff"] as const) {
      const r = routeAuthError(e, m, labels);
      const shown = [r.emailFieldError, r.mobileFieldError, r.profileFieldError, r.banner].filter(Boolean).length;
      assert.equal(shown, 1, `${m}: "${e}" must be shown exactly once`);
    }
  }
  assert.deepEqual(routeAuthError(null, "staff", labels), { emailFieldError: null, mobileFieldError: null, profileFieldError: null, banner: null });
  assert.equal(routeAuthError("Profile ID ya password ghalat hai", "staff", labels).profileFieldError !== null, true);
  assert.equal(routeAuthError("Profile ID ya password ghalat hai", "email", labels).banner !== null, true);

  console.log("PASS test-auth-error-routing");
}
main().catch((e) => { console.error("FAIL", e); process.exit(1); });
