import "./validation-environment";
import "./test-employee-action-permissions";
import assert from "node:assert/strict";
import { navigationItems, sectionPermissionGroups, sectionPermissionMap } from "../src/lib/tradeos/constants";
import { salesTools } from "../src/lib/sales/access";
import { ACTION_PERMISSION_MAP } from "../src/lib/identity/permissions";
import {
  FEATURE_REGISTRY,
  featureForSection,
  featuresOfKind,
  labelForGrantKey,
} from "../src/lib/identity/feature-registry";
import { resolveGrants } from "../src/lib/identity/resolve-grants";

// S1 drift test: the registry must list every nav item, Sales tool, picker
// group entry, sectionPermissionMap key and ACTION_PERMISSION_MAP action.

function grantOf(result: ReturnType<typeof resolveGrants>, id: string) {
  const found = result.features.find((entry) => entry.feature.id === id);
  assert.ok(found, `feature ${id} missing from result`);
  return found;
}

function main(): void {
  // --- Registry shape ---
  const ids = FEATURE_REGISTRY.map((feature) => feature.id);
  assert.equal(new Set(ids).size, ids.length, "registry ids must be unique");

  // --- Drift: nav ---
  for (const item of navigationItems) {
    assert.ok(featureForSection(item.id), `nav item ${item.id} is missing from the registry`);
    assert.equal(featureForSection(item.id)?.inNav, true, `registry must mark ${item.id} inNav`);
  }
  for (const feature of featuresOfKind("section")) {
    assert.equal(
      navigationItems.some((item) => item.id === feature.sectionId),
      feature.inNav === true,
      `inNav flag for ${feature.sectionId} must match navigationItems`,
    );
  }

  // --- Drift: sectionPermissionMap and picker groups ---
  for (const key of Object.keys(sectionPermissionMap)) {
    assert.ok(featureForSection(key), `sectionPermissionMap key ${key} is missing from the registry`);
  }
  for (const feature of featuresOfKind("section")) {
    assert.equal(
      feature.ownerOnly === true,
      sectionPermissionMap[feature.sectionId!] === "owner_only",
      `ownerOnly flag for ${feature.sectionId} must match sectionPermissionMap`,
    );
  }
  for (const group of sectionPermissionGroups) {
    for (const entry of group.sections) {
      const feature = featureForSection(entry.id);
      assert.ok(feature, `picker section ${entry.id} is missing from the registry`);
      assert.equal(feature?.group, group.group, `picker group for ${entry.id} must match the registry`);
    }
  }

  // --- Drift: Sales tools ---
  for (const tool of salesTools) {
    assert.ok(
      featuresOfKind("sales-tool").some((feature) => feature.salesTool === tool.id),
      `Sales tool ${tool.id} is missing from the registry`,
    );
  }
  assert.equal(featuresOfKind("sales-tool").length, salesTools.length, "no stale Sales tools in the registry");

  // --- Drift: actions (both directions) ---
  for (const action of Object.keys(ACTION_PERMISSION_MAP)) {
    assert.ok(
      featuresOfKind("action").some((feature) => feature.action === action),
      `action ${action} is missing from the registry`,
    );
  }
  for (const feature of featuresOfKind("action")) {
    assert.ok(feature.action && feature.action in ACTION_PERMISSION_MAP, `stale registry action ${feature.id}`);
  }

  // --- Labels for stored keys ---
  assert.equal(labelForGrantKey("sales:configured"), null, "internal marker is never shown");
  assert.equal(labelForGrantKey("sales:invoice"), "Create Sales Invoice");
  assert.equal(labelForGrantKey("sales:history"), "Sales Invoice Ledger");
  assert.equal(labelForGrantKey("sales:bogus"), null, "unknown sales sub-key is hidden, not printed raw");
  assert.equal(labelForGrantKey("customers"), undefined, "non-Sales keys keep the caller's label");

  // --- resolveGrants: owner ---
  const owner = resolveGrants({ role: "owner", grantedSections: [] });
  for (const feature of owner.features) {
    assert.equal(feature.granted, true, `owner must have ${feature.feature.id}`);
  }
  assert.deepEqual(grantOf(owner, "section:products").sources, ["owner"]);

  // --- resolveGrants: retired admin role has no implicit access ---
  const admin = resolveGrants({ role: "admin", grantedSections: [] });
  assert.equal(grantOf(admin, "section:products").granted, false);
  assert.equal(grantOf(admin, "sales-tool:returns").granted, false);
  assert.equal(grantOf(admin, "action:create_sale").granted, false);

  // --- resolveGrants: granted_sections is the single source when non-empty ---
  const ticked = resolveGrants({
    role: "staff",
    grantedSections: ["customers", "sales"],
    legacy: { can_manage_products: true },
  });
  assert.equal(grantOf(ticked, "section:customers").granted, true);
  assert.deepEqual(grantOf(ticked, "section:customers").sources, ["tick"]);
  assert.equal(grantOf(ticked, "section:products").granted, false, "legacy boolean ignored when granted_sections is non-empty (UI engine)");
  assert.equal(grantOf(ticked, "section:dashboard").granted, true);
  assert.ok(ticked.apiPermissions.includes("inventory_manage"), "API engine still honours the legacy boolean");
  assert.ok(ticked.apiPermissions.includes("customers_manage"), "API engine maps a ticked section to its permission");

  // --- resolveGrants: legacy fallback when granted_sections is empty ---
  const legacyOnly = resolveGrants({ role: "staff", grantedSections: [], legacy: { can_manage_products: true } });
  assert.deepEqual(grantOf(legacyOnly, "section:products").sources, ["legacy"]);
  assert.equal(grantOf(legacyOnly, "section:customers").granted, false);

  // --- resolveGrants: Sales tools ---
  const broadSales = resolveGrants({ role: "staff", grantedSections: ["sales"] });
  assert.equal(grantOf(broadSales, "sales-tool:invoice").granted, true, "broad Sales grant = invoice");
  assert.equal(grantOf(broadSales, "sales-tool:history").granted, true, "broad Sales grant = ledger");
  assert.equal(grantOf(broadSales, "sales-tool:returns").granted, false);
  const configured = resolveGrants({ role: "staff", grantedSections: ["sales", "sales:configured", "sales:returns"] });
  assert.equal(grantOf(configured, "sales-tool:returns").granted, true);
  assert.equal(grantOf(configured, "sales-tool:invoice").granted, false, "configured grants list only what is ticked");
  const noSales = resolveGrants({ role: "staff", grantedSections: ["customers"] });
  assert.equal(grantOf(noSales, "sales-tool:invoice").granted, false);

  // --- resolveGrants: role bundle is invisible to the tick picker ---
  const salesman = resolveGrants({ role: "salesman", grantedSections: [] });
  assert.ok(salesman.apiPermissions.includes("field_sales"), "salesman role bundle grants field_sales");
  assert.deepEqual(grantOf(salesman, "action:record_visit").sources, ["role"]);
  assert.equal(grantOf(salesman, "section:customers").granted, false);

  // --- resolveGrants: ticked owner-only section is a reported mismatch ---
  const ownerOnlyTick = resolveGrants({ role: "salesman", grantedSections: ["employees"] });
  assert.equal(grantOf(ownerOnlyTick, "section:employees").granted, false, "main app keeps employees owner-only");
  assert.equal(grantOf(ownerOnlyTick, "section:employees").salesmanNav, false, "salesman sidebar hides owner-only sections (S2.0)");
  assert.ok(
    ownerOnlyTick.mismatches.some((entry) => entry.featureId === "section:employees"),
    "the tick/main-app mismatch is reported",
  );
  assert.equal(owner.mismatches.length, 0, "owner has no mismatches");

  // --- resolveGrants: no role, nothing granted ---
  const nobody = resolveGrants({ role: null, grantedSections: [] });
  assert.equal(nobody.features.filter((entry) => entry.granted).length, 1, "only the dashboard is granted");

  console.log("feature registry: all checks passed");
}

main();
