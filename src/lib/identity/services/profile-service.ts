import { ProfileRepository, ProfileRecord } from "../repositories/profile-repository";
import { RoleRepository } from "../repositories/role-repository";
import { RESERVED_ROLE_NAMES } from "../roles";
import type { ActorContext } from "../types";
import { staffRoles } from "@/lib/tradeos/constants";
import { legacyPhoneForms, normalizeMobileNumber } from "@/lib/auth/phone";

export class ProfileService {
  constructor(private readonly repository = new ProfileRepository()) {}

  async getCurrentProfile(actor: ActorContext) {
    if (!actor.profileId) {
      throw new Error("Profile context required");
    }

    return this.repository.findById(actor.profileId);
  }

  async listProfiles(actor: ActorContext) {
    if (!actor.organizationId) {
      throw new Error("Organization context required");
    }

    return this.repository.findByOrganization(actor.organizationId);
  }

  async updateStaffProfile(actor: ActorContext, profileId: string, updates: Record<string, unknown>) {
    if (!actor.isOwner) throw new Error("Owner access required.");
    if (!actor.organizationId) throw new Error("Organization context required.");
    if (!profileId) throw new Error("Staff profile is required.");
    if (typeof updates.role !== "string" || updates.role.length === 0) {
      throw new Error("Choose a valid staff role.");
    }
    if (RESERVED_ROLE_NAMES.includes(updates.role.trim().toLowerCase())) {
      throw new Error("Choose a valid staff role.");
    }
    // A role is valid when it is one of the built-in staff roles, or a
    // custom role that exists in this organization (role_definitions).
    // profiles.role is free-text with no enum or foreign key, so no
    // schema change is needed — this check is the only thing that used
    // to reject custom role ids. A role id from another organization,
    // or a deleted/typo'd id, is not found and is rejected.
    if (!staffRoles.includes(updates.role)) {
      const customRole = await new RoleRepository().find(actor.organizationId, updates.role);
      if (!customRole) {
        throw new Error("Choose a valid staff role.");
      }
    }
    if (typeof updates.is_active !== "boolean") throw new Error("Staff account status is invalid.");
    if (updates.display_name !== null && typeof updates.display_name !== "string") {
      throw new Error("Staff display name is invalid.");
    }
    if (profileId === actor.profileId && updates.is_active === false) {
      throw new Error("You cannot deactivate your own account.");
    }
    if (profileId === actor.profileId && actor.role === "owner" && updates.role !== "owner") {
      throw new Error("You cannot remove your own owner role.");
    }

    return this.repository.updateInOrganization(profileId, actor.organizationId, {
      display_name: typeof updates.display_name === "string" ? updates.display_name.trim() || null : null,
      role: updates.role,
      is_active: updates.is_active,
    });
  }

  async linkCurrentAuthUser(actor: ActorContext) {
    if (!actor.profileId) throw new Error("Profile context required.");
    return this.repository.linkAuthUser(actor.profileId);
  }

  async updateProfile(actor: ActorContext, updates: Record<string, unknown>) {
    if (!actor.profileId) {
      throw new Error("Profile context required");
    }

    // Allowlist: a user may only ever edit their own display name / email
    // and the mobile number registered for mobile + password sign-in.
    // Role, organization, activation state and identity fields can never be
    // changed through the self-profile endpoint — those go through the
    // owner-gated staff management flow (saveStaffProfile) instead.
    const allowlisted: Partial<ProfileRecord> = {};
    for (const key of ["full_name", "display_name", "email"] as const) {
      if (key in updates) {
        (allowlisted as Record<string, unknown>)[key] = updates[key];
      }
    }
    if ("phone" in updates) {
      const raw = updates.phone;
      if (raw === null || raw === "") {
        allowlisted.phone = null;
        allowlisted.phone_normalized = null;
      } else if (typeof raw === "string" && normalizeMobileNumber(raw)) {
        const normalized = normalizeMobileNumber(raw)!;
        // Duplicate warning before saving: one mobile = one sign-in
        // account. Checked explicitly (not only via the unique index)
        // so it also fires where legacy duplicates kept the index off.
        const other = await this.repository.findOtherByPhone(
          normalized,
          legacyPhoneForms(normalized),
          actor.profileId,
        );
        if (other) {
          throw new Error("This mobile number is already registered to another account.");
        }
        allowlisted.phone = normalized;
        allowlisted.phone_normalized = normalized;
      } else {
        throw new Error("Enter a valid mobile number, for example 0300 1234567.");
      }
    }

    try {
      return await this.repository.update(actor.profileId, allowlisted);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      const message = error instanceof Error ? error.message : "";
      if (/phone_normalized/i.test(message) && "phone_normalized" in allowlisted) {
        // Pre-migration database: store the raw number only; the
        // backfill normalizes it and login matches the raw form.
        const { phone_normalized: _dropped, ...withoutNormalized } = allowlisted;
        void _dropped;
        return this.repository.update(actor.profileId, withoutNormalized);
      }
      if (code === "23505" && /phone/i.test(message)) {
        throw new Error("This mobile number is already registered to another account.");
      }
      throw error;
    }
  }
}
