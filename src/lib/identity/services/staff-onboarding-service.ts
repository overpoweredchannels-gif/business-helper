import { createSupabaseService } from "@/lib/supabase/server";
import { createHash, randomBytes, randomUUID } from "crypto";
import { EmployeeRepository } from "../repositories/employee-repository";
import {
  buildBaseLoginId,
  makeUniqueLoginId,
  generateInviteCode,
  buildHiddenEmail,
  validateStaffPassword,
} from "../staff-invitation";
import { logAuditEvent } from "../audit";
import { INVITED_STAFF_ROLE } from "../staff-roles";
import type { ActorContext } from "../types";
import {
  buildLockoutMessage,
  checkLoginAllowed,
  clearFailedLogins,
  normalizeLockoutIdentifier,
  recordFailedLogin,
  SupabaseLoginAttemptStore,
} from "../login-lockout";
import { legacyPhoneForms, normalizeMobileNumber } from "@/lib/auth/phone";

export interface StaffInviteResult {
  ok: boolean;
  error?: string;
  loginId?: string;
  code?: string;
  expiresAt?: string;
}

export interface StaffInviteInfo {
  ok: boolean;
  error?: string;
  employeeId?: string;
  fullName?: string;
  loginId?: string;
  designation?: string;
  organizationName?: string;
  status?: string;
}

export interface StaffAcceptResult {
  ok: boolean;
  error?: string;
  loginId?: string;
}

export interface StaffLoginResult {
  ok: boolean;
  error?: string;
  accessToken?: string;
  refreshToken?: string;
  // Set when the sign-in was refused because the identifier is locked
  // after 5 failed attempts (15-minute lock). The route maps this to 429.
  locked?: boolean;
  retryAfterSeconds?: number;
}

const HIDDEN_EMAIL_DOMAIN = "staff.tradeos.internal";

/**
 * Generic credential error (HYBRID Slice 2 oracle fix): identical for an
 * unknown Profile ID and a wrong password, so the response never reveals
 * whether the ID exists. The old split messages (one for an unknown ID,
 * another for a wrong password) leaked exactly that.
 */
export const STAFF_LOGIN_GENERIC_ERROR = "Profile ID ya password ghalat hai";

/**
 * Same oracle discipline for mobile + password sign-in: one message for an
 * unknown number, a wrong password, an inactive account, and a number
 * shared by more than one profile, so the response never reveals whether
 * the number is registered.
 */
export const MOBILE_LOGIN_GENERIC_ERROR = "Mobile number ya password ghalat hai";

/**
 * Dummy hidden email for the password-check path when the Profile ID is
 * unknown. No such account exists, so signInWithPassword always fails —
 * but it costs the same GoTrue round-trip as a real password check, so the
 * unknown-ID response takes the same time as a wrong-password response.
 */
const UNKNOWN_PROFILE_DUMMY_EMAIL = `no-such-profile@${HIDDEN_EMAIL_DOMAIN}`;

const INVALID_INVITE = "This invitation is invalid, expired, or already used. Ask the owner for a fresh link.";

function digestInvite(code: string): string | null {
  const token = code.trim().toUpperCase();
  return /^[A-HJ-NP-Z2-9]{26}$/.test(token) ? createHash("sha256").update(token).digest("hex") : null;
}

export class StaffOnboardingService {
  private readonly employeeRepository: EmployeeRepository;

  constructor(private readonly createClient = createSupabaseService) {
    this.employeeRepository = new EmployeeRepository(createClient);
  }

  /** Create a new link, including when replacing a previously issued one. */
  async generateInvite(actor: ActorContext, employeeId: string): Promise<StaffInviteResult> {
    if (!actor.isOwner || !actor.organizationId || !actor.profileId) {
      return { ok: false, error: "Only the store owner can invite staff." };
    }
    const employee = await this.employeeRepository.findForInvitation(employeeId, actor.organizationId);
    if (!employee || employee.organization_id !== actor.organizationId || employee.status === "archived") {
      return { ok: false, error: "Employee is unavailable for an invitation." };
    }
    if (employee.invite_status === "accepted") {
      return { ok: false, error: "This employee has already accepted their invitation." };
    }

    const supabase = this.createClient();
    const code = generateInviteCode();
    const hash = digestInvite(code);
    if (!hash) return { ok: false, error: "Could not create the invitation. Please try again." };
    if (employee.profile_id) {
      if (!employee.login_id || !employee.hidden_email) {
        return { ok: false, error: "This employee already has a linked account." };
      }
      const { data: expiresAt, error } = await supabase.rpc("rotate_employee_invite", {
        p_employee: employee.id, p_org: actor.organizationId, p_hash: hash,
      });
      if (error || !expiresAt) {
        return { ok: false, error: "Could not replace this invitation. Wait for any activation to finish and try again." };
      }
      return { ok: true, loginId: employee.login_id, code, expiresAt };
    }

    const isLoginIdTaken = async (loginId: string) => {
      const result = await supabase.from("profiles").select("id").eq("login_id", loginId).maybeSingle();
      if (result.error) throw result.error;
      return Boolean(result.data);
    };
    const base = buildBaseLoginId(employee.full_name);
    for (let attempt = 0; attempt < 3; attempt++) {
      const candidate = attempt === 0 ? base : `${base}${randomBytes(3).toString("hex")}`;
      const loginId = await makeUniqueLoginId(candidate, isLoginIdTaken);
      const hiddenEmail = buildHiddenEmail(loginId, actor.organizationId);
      const { data: created, error: authError } = await supabase.auth.admin.createUser({
        email: hiddenEmail,
        password: `idp_${randomBytes(24).toString("base64url")}X1`,
        email_confirm: true,
        app_metadata: { organization_id: actor.organizationId },
        user_metadata: { full_name: employee.full_name, staff_onboarding: true },
      });
      if (authError?.code === "email_exists" || authError?.code === "user_already_exists") continue;
      if (authError || !created.user) break;
      const userId = created.user.id;

      const { error: profileError } = await supabase.from("profiles").insert({
        id: userId,
        organization_id: actor.organizationId,
        auth_user_id: userId,
        email: hiddenEmail,
        login_id: loginId,
        phone: employee.phone,
        full_name: employee.full_name,
        display_name: employee.full_name,
        role: INVITED_STAFF_ROLE,
        is_active: false,
      });
      if (profileError) {
        // A definite constraint failure did not create the profile.
        if (profileError.code === "23505") {
          await supabase.auth.admin.deleteUser(userId);
          continue;
        }
        break;
      }

      const { data: expiresAt, error: linkError } = await supabase.rpc("link_employee_invite", {
        p_employee: employee.id, p_org: actor.organizationId, p_user: userId, p_hash: hash,
        p_login: loginId, p_email: hiddenEmail,
      });
      if (!linkError && !expiresAt) {
        // A concurrent issuance won. This identity was never linked.
        await supabase.from("profiles").delete().eq("id", userId).eq("organization_id", actor.organizationId);
        await supabase.auth.admin.deleteUser(userId);
      }
      // On a transport error the write may have committed. Leave the
      // account inactive; the next issuance can replace a committed link.
      if (linkError || !expiresAt) break;
      return { ok: true, loginId, code, expiresAt };
    }
    return { ok: false, error: "Could not create the invitation. Please try again." };
  }

  async getInviteInfo(code: string, organizationId?: string): Promise<StaffInviteInfo> {
    const hash = digestInvite(code);
    if (!hash) return { ok: false, error: INVALID_INVITE };
    const supabase = this.createClient();
    let query = supabase.from("employees")
      .select("id, full_name, login_id, designation, invite_status, organization_id")
      .eq("invite_code", hash).eq("invite_status", "pending").eq("status", "inactive")
      .gt("invite_expires_at", new Date().toISOString());
    if (organizationId) query = query.eq("organization_id", organizationId);
    const { data, error } = await query.maybeSingle();
    if (error || !data) return { ok: false, error: INVALID_INVITE };

    const { data: org } = await supabase.from("organizations").select("name").eq("id", data.organization_id).maybeSingle();
    return {
      ok: true,
      employeeId: data.id,
      fullName: data.full_name,
      loginId: data.login_id,
      designation: data.designation,
      organizationName: org?.name ?? "",
      status: data.invite_status,
    };
  }

  /** Activate only the inactive identity reserved by this invitation. */
  async acceptInvite(code: string, password: string, organizationId?: string): Promise<StaffAcceptResult> {
    const passwordError = validateStaffPassword(password);
    if (passwordError) return { ok: false, error: passwordError };
    const hash = digestInvite(code);
    if (!hash) return { ok: false, error: INVALID_INVITE };

    const supabase = this.createClient();
    const claimId = randomUUID();
    const { data, error } = await supabase.rpc("claim_employee_invite", {
      p_hash: hash, p_org: organizationId ?? null, p_claim: claimId,
    }).maybeSingle<{
      employee_id: string; org_id: string; user_id: string; email: string; login_id: string;
    }>();
    if (error || !data) return { ok: false, error: INVALID_INVITE };

    const complete = (activate: boolean) => supabase.rpc("finish_employee_invite", {
      p_employee: data.employee_id, p_org: data.org_id, p_claim: claimId, p_activate: activate,
    });
    const { data: current, error: lookupError } = await supabase.auth.admin.getUserById(data.user_id);
    const user = current?.user;
    if (lookupError || !user || user.email !== data.email ||
        (user.app_metadata.organization_id && user.app_metadata.organization_id !== data.org_id)) {
      await complete(false);
      return { ok: false, error: INVALID_INVITE };
    }

    const { error: passwordErrorFromAuth } = await supabase.auth.admin.updateUserById(data.user_id, {
      password,
      ban_duration: "87600h",
      app_metadata: { ...user.app_metadata, organization_id: data.org_id },
    });
    if (passwordErrorFromAuth) {
      // Leave an uncertain Auth write claimed until the recovery window.
      if (passwordErrorFromAuth.status && passwordErrorFromAuth.status < 500) await complete(false);
      return { ok: false, error: "Could not set the password. Please try again." };
    }

    const { data: activated, error: activationError } = await complete(true);
    if (activationError || !activated) {
      return { ok: false, error: "Could not finish activation. If this link expired, ask the owner for a new one." };
    }

    try {
      await this.enableAcceptedLogin(supabase, data.user_id, data.org_id);
    } catch {
      // If Auth is unavailable now, Profile ID sign-in can finish this step.
    }

    await logAuditEvent({
      organizationId: data.org_id,
      actorProfileId: data.user_id,
      action: "staff_invitation_accepted",
      entityType: "employee",
      entityId: data.employee_id,
      description: "Employee accepted their invitation.",
      success: true,
    });
    return { ok: true, loginId: data.login_id };
  }

  private async enableAcceptedLogin(supabase: ReturnType<typeof createSupabaseService>, userId: string, orgId: string): Promise<boolean> {
    const { data: employee, error } = await supabase.from("employees")
      .select("id").eq("organization_id", orgId).eq("profile_id", userId)
      .eq("invite_status", "accepted").eq("invite_auth_pending", true)
      .eq("status", "active").eq("is_active", true).maybeSingle();
    if (error || !employee) return false;
    const { error: authError } = await supabase.auth.admin.updateUserById(userId, { ban_duration: "none" });
    if (authError) return false;
    await supabase.from("employees").update({ invite_auth_pending: false })
      .eq("organization_id", orgId).eq("id", employee.id).eq("profile_id", userId);
    return true;
  }

  /** Profile ID + Password login → returns Supabase session tokens for setSession. */
  async staffLogin(loginId: string, password: string): Promise<StaffLoginResult> {
    const normalized = loginId.trim().toUpperCase();
    if (!normalized || !password) {
      return { ok: false, error: "Profile ID and password are required." };
    }

    // The injected client factory (default: createSupabaseService) — the
    // slice test injects a mock client here; runtime behaviour is unchanged.
    const supabase = this.createClient();
    const lockoutStore = new SupabaseLoginAttemptStore(supabase);
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("id, email, is_active, organization_id")
      .eq("login_id", normalized)
      .maybeSingle();

    // Brute-force lockout (phase 23): the key is the resolved staff email
    // when the Profile ID maps to an account, otherwise the entered
    // Profile ID itself — so guessing non-existent Profile IDs is throttled
    // too. The lock is checked BEFORE the password is tested, so a locked
    // attempt never reaches signInWithPassword.
    const lockoutKey = profile?.email
      ? normalizeLockoutIdentifier(profile.email)
      : normalized.toLowerCase();
    const allowed = await checkLoginAllowed(lockoutStore, lockoutKey);
    if (!allowed.allowed) {
      const retryAfterSeconds = allowed.retryAfterSeconds ?? 0;
      return {
        ok: false,
        error: buildLockoutMessage(retryAfterSeconds),
        locked: true,
        retryAfterSeconds,
      };
    }

    if (profileError || !profile) {
      // Unknown Profile ID: record the attempt under the entered ID so
      // enumeration guessing is throttled per ID. The message stays the
      // same generic one — it never reveals whether the lock engaged.
      await recordFailedLogin(lockoutStore, lockoutKey, null);
      // Oracle fix (Slice 2): run the same password-check path as a real
      // account — a dummy sign-in that always fails — so the unknown-ID
      // response takes the same time as a wrong-password response. The
      // result is discarded; the dummy check must never break the flow.
      try {
        await supabase.auth.signInWithPassword({
          email: UNKNOWN_PROFILE_DUMMY_EMAIL,
          password,
        });
      } catch {
        // ignore — the dummy check is timing-only
      }
      return { ok: false, error: STAFF_LOGIN_GENERIC_ERROR };
    }
    if (profile.is_active === false) {
      // Determine whether the account is pending activation (is_active false until
      // the employee opens their invite link) versus actually deactivated (active no
      // longer). Look up the linked employee row — for the SERVER LOG only.
      // The client always gets the generic error (Slice 2 oracle discipline):
      // the response never reveals whether the account is pending or deactivated.
      const { data: emp } = await supabase
        .from("employees")
        .select("invite_status")
        .eq("profile_id", profile.id)
        .maybeSingle();
      const pendingActivation = emp?.invite_status === "pending" || emp?.invite_status === "none";
      console.warn("[staffLogin] sign-in refused for an inactive profile", {
        loginId: normalized,
        profileId: profile.id,
        pendingActivation,
      });
      return { ok: false, error: STAFF_LOGIN_GENERIC_ERROR };
    }
    if (!profile.email) {
      // Same oracle discipline: an account without an email is not ready
      // to sign in, but the client only ever sees the generic error.
      console.warn("[staffLogin] sign-in refused for a profile without an email", {
        loginId: normalized,
        profileId: profile.id,
      });
      return { ok: false, error: STAFF_LOGIN_GENERIC_ERROR };
    }

    const credentials = {
      email: profile.email,
      password,
    };
    let { data: session, error: signInError } = await supabase.auth.signInWithPassword(credentials);
    if (signInError?.code === "user_banned" && profile.organization_id &&
        await this.enableAcceptedLogin(supabase, profile.id, profile.organization_id).catch(() => false)) {
      ({ data: session, error: signInError } = await supabase.auth.signInWithPassword(credentials));
    }
    if (signInError || !session.session) {
      // Wrong password: record the failure. The attempt that trips the
      // lock still returns the generic error; the lock message appears on
      // the NEXT attempt (via the check above). Every sign-in failure —
      // wrong password or any other GoTrue error — returns the same generic
      // message, so the response never reveals whether the ID exists.
      await recordFailedLogin(
        lockoutStore,
        lockoutKey,
        profile.organization_id ?? null,
      );
      return { ok: false, error: STAFF_LOGIN_GENERIC_ERROR };
    }

    // Successful sign-in clears the failed-attempt count for this email.
    await clearFailedLogins(lockoutStore, lockoutKey);

    return {
      ok: true,
      accessToken: session.session.access_token,
      refreshToken: session.session.refresh_token,
    };
  }

  /**
   * Mobile number + Password login -> Supabase session tokens for
   * setSession. No OTP and no SMS: this is the same password check as
   * email/Profile-ID sign-in, with the profile resolved server-side by
   * its registered mobile number (profiles.phone_normalized, falling
   * back to the legacy raw phone forms). Supabase's native phone
   * provider is deliberately not used — it would need an SMS provider
   * configured and a confirmed auth phone on every existing account,
   * which email/Google users do not have.
   */
  async mobileLogin(phone: string, password: string): Promise<StaffLoginResult> {
    const normalized = normalizeMobileNumber(phone ?? "");
    if (!normalized || !password) {
      return { ok: false, error: MOBILE_LOGIN_GENERIC_ERROR };
    }

    const supabase = this.createClient();
    const lockoutStore = new SupabaseLoginAttemptStore(supabase);

    type MobileProfile = {
      id: string;
      email: string | null;
      is_active: boolean | null;
      organization_id: string | null;
    };
    let profiles: MobileProfile[] = [];
    const byNormalized = await supabase
      .from("profiles")
      .select("id, email, is_active, organization_id")
      .eq("phone_normalized", normalized);
    if (!byNormalized.error && byNormalized.data) {
      profiles = byNormalized.data as MobileProfile[];
    }
    if (profiles.length === 0) {
      // Pre-migration database (no phone_normalized column yet) or a row
      // the backfill has not reached: match the raw stored forms.
      const byLegacy = await supabase
        .from("profiles")
        .select("id, email, is_active, organization_id")
        .in("phone", legacyPhoneForms(normalized));
      if (!byLegacy.error && byLegacy.data) {
        profiles = byLegacy.data as MobileProfile[];
      }
    }

    const profile = profiles.length === 1 ? profiles[0] : null;
    if (profiles.length > 1) {
      // One number on several profiles (legacy duplicates before the
      // unique index): never guess which account the password belongs
      // to. The owner must make the number unique on one profile.
      console.warn("[mobileLogin] sign-in refused for a number on multiple profiles", {
        profileCount: profiles.length,
      });
    }

    const lockoutKey = profile?.email
      ? normalizeLockoutIdentifier(profile.email)
      : `mobile:${normalized}`;
    const allowed = await checkLoginAllowed(lockoutStore, lockoutKey);
    if (!allowed.allowed) {
      const retryAfterSeconds = allowed.retryAfterSeconds ?? 0;
      return {
        ok: false,
        error: buildLockoutMessage(retryAfterSeconds),
        locked: true,
        retryAfterSeconds,
      };
    }

    const refuse = async (): Promise<StaffLoginResult> => {
      await recordFailedLogin(lockoutStore, lockoutKey, profile?.organization_id ?? null);
      // Timing parity with a real password check (same dummy sign-in as
      // the unknown-Profile-ID path); the result is discarded.
      try {
        await supabase.auth.signInWithPassword({
          email: UNKNOWN_PROFILE_DUMMY_EMAIL,
          password,
        });
      } catch {
        // ignore — the dummy check is timing-only
      }
      return { ok: false, error: MOBILE_LOGIN_GENERIC_ERROR };
    };

    if (!profile || profile.is_active === false || !profile.email) {
      return refuse();
    }

    const credentials = { email: profile.email, password };
    let { data: session, error: signInError } = await supabase.auth.signInWithPassword(credentials);
    if (signInError?.code === "user_banned" && profile.organization_id &&
        await this.enableAcceptedLogin(supabase, profile.id, profile.organization_id).catch(() => false)) {
      ({ data: session, error: signInError } = await supabase.auth.signInWithPassword(credentials));
    }
    if (signInError || !session.session) {
      await recordFailedLogin(lockoutStore, lockoutKey, profile.organization_id ?? null);
      return { ok: false, error: MOBILE_LOGIN_GENERIC_ERROR };
    }

    await clearFailedLogins(lockoutStore, lockoutKey);
    return {
      ok: true,
      accessToken: session.session.access_token,
      refreshToken: session.session.refresh_token,
    };
  }
}

export { HIDDEN_EMAIL_DOMAIN };
