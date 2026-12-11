import { hasSalesTool } from "../sales/access";
import { sectionPermissionMap } from "../tradeos/constants";
import type { StaffPermissionKey } from "../tradeos/types";
import { ACTION_PERMISSION_MAP } from "./permissions";
import { getRolePermissions, LEGACY_PERMISSION_MAP } from "./roles";
import type { ModulePermission } from "./types";
import { FEATURE_REGISTRY, type FeatureDef } from "./feature-registry";

// S1 (11 Dec 2026): READ-ONLY report of what a person effectively has today.
// resolveGrants mirrors the three existing engines exactly and changes none of
// them:
//   1. main-app sidebar   -> canAccessSection in src/app/page.tsx
//   2. Sales tools        -> hasSalesTool in src/lib/sales/access.ts
//   3. API permissions    -> the merge in resolveActor (api-context.ts)
//   4. salesman sidebar   -> SalesmanLayout (granted_sections.includes(id))
// It is pure (no Supabase) so it can be tested and called from the UI.

export type GrantSource = "owner" | "admin-role" | "default" | "tick" | "legacy" | "role";

export interface ResolveGrantsInput {
  role?: string | null;
  grantedSections?: string[] | null;
  /** The staff_permissions row (legacy booleans live here). */
  legacy?: Record<string, unknown> | null;
  canCreateSales?: boolean | null;
  /** Override when the caller already has custom-role permissions. */
  rolePermissions?: ModulePermission[];
}

export interface FeatureGrant {
  feature: FeatureDef;
  granted: boolean;
  sources: GrantSource[];
  /** section kind: what the salesman sidebar shows (granted_sections only). */
  salesmanNav?: boolean;
}

export interface GrantMismatch {
  featureId: string;
  label: string;
  reason: string;
}

export interface ResolvedGrants {
  features: FeatureGrant[];
  apiPermissions: ModulePermission[];
  mismatches: GrantMismatch[];
}

function ownerSource(role: string | null | undefined): GrantSource | null {
  if (role === "owner") return "owner";
  if (role === "admin") return "admin-role";
  return null;
}

export function resolveGrants(input: ResolveGrantsInput): ResolvedGrants {
  const role = input.role ?? null;
  const grants = input.grantedSections ?? [];
  const legacy = input.legacy ?? null;
  const fullAccess = ownerSource(role);

  // API permission merge, same order and mapping as resolveActor.
  const permissionSources = new Map<ModulePermission, Set<GrantSource>>();
  const addPermission = (permission: ModulePermission, source: GrantSource) => {
    const set = permissionSources.get(permission) ?? new Set<GrantSource>();
    set.add(source);
    permissionSources.set(permission, set);
  };
  const rolePermissions = input.rolePermissions ?? (role ? getRolePermissions(role) : []);
  rolePermissions.forEach((permission) => addPermission(permission, "role"));
  for (const [legacyField, permission] of Object.entries(LEGACY_PERMISSION_MAP)) {
    if (legacy && legacy[legacyField] === true) addPermission(permission, "legacy");
  }
  for (const sectionId of grants) {
    const required = sectionPermissionMap[sectionId as keyof typeof sectionPermissionMap];
    if (required && required !== "owner_admin") {
      const mapped = LEGACY_PERMISSION_MAP[required as keyof typeof LEGACY_PERMISSION_MAP];
      if (mapped) addPermission(mapped, "tick");
    }
  }

  const salesAccess = { role, granted_sections: grants, can_create_sales: input.canCreateSales === true };
  const features: FeatureGrant[] = [];
  const mismatches: GrantMismatch[] = [];

  for (const feature of FEATURE_REGISTRY) {
    if (feature.kind === "section" && feature.sectionId) {
      const id = feature.sectionId;
      const salesmanNav = grants.includes(id);
      let sources: GrantSource[] = [];
      if (id === "dashboard") sources = ["default"];
      else if (fullAccess) sources = [fullAccess];
      else {
        const required = sectionPermissionMap[id];
        if (required !== "owner_admin") {
          if (grants.length > 0) {
            if (grants.includes(id)) sources = ["tick"];
          } else if (required && Boolean(legacy?.[required as StaffPermissionKey])) {
            sources = ["legacy"];
          }
        }
      }
      features.push({ feature, granted: sources.length > 0, sources, salesmanNav });
      if (!fullAccess && id !== "dashboard") {
        if (salesmanNav && sources.length === 0) {
          mismatches.push({
            featureId: feature.id,
            label: feature.label,
            reason: "Ticked, but the main app keeps it owner-only; only the salesman sidebar shows it.",
          });
        }
      }
    } else if (feature.kind === "sales-tool" && feature.salesTool) {
      const granted = hasSalesTool(salesAccess, feature.salesTool);
      let sources: GrantSource[] = [];
      if (granted) sources = fullAccess ? [fullAccess] : [grants.length ? "tick" : "legacy"];
      features.push({ feature, granted, sources });
    } else if (feature.kind === "action" && feature.action) {
      const required = ACTION_PERMISSION_MAP[feature.action] ?? [];
      if (fullAccess === "owner") {
        features.push({ feature, granted: true, sources: ["owner"] });
      } else {
        const granted = required.length > 0 && required.every((permission) => permissionSources.has(permission));
        const sources = granted
          ? Array.from(new Set(required.flatMap((permission) => Array.from(permissionSources.get(permission) ?? []))))
          : [];
        features.push({ feature, granted, sources });
      }
    }
  }

  return { features, apiPermissions: Array.from(permissionSources.keys()), mismatches };
}
