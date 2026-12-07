import "./validation-environment";
import assert from "node:assert/strict";
import {
  decideEmployeeAccess,
  isActiveEmployee,
  requireEmployee,
} from "../src/lib/identity/require-employee";
import type { ActorContext } from "../src/lib/identity/types";

// requireEmployee helper (Leave fix, Claude patch 6 Dec 2026).
// This repo has no mock runner for src — tests are tsx scripts — so the
// decision step is exercised through the pure decideEmployeeAccess export
// (same logic requireEmployee runs after the employee lookup), and the
// live wrapper is exercised on the offline path (no token -> 401).
// The employee lookup itself needs a live Supabase; it is covered by the
// QA smoke test instead.

const baseActor: ActorContext = {
  profileId: "profile-1",
  organizationId: "org-1",
  email: "hamza@example.test",
  role: "salesman",
  isOwner: false,
  isActive: true,
  permissions: [],
};
const ownerActor: ActorContext = {
  ...baseActor,
  role: "owner",
  isOwner: true,
};
const activeRow = { id: "emp-1", status: "active", is_active: true };

async function main(): Promise<void> {
  // --- isActiveEmployee: both columns must agree. ---
  assert.equal(isActiveEmployee({ id: "e", status: "active", is_active: true }), true, "active + true is active");
  assert.equal(isActiveEmployee({ id: "e", status: "active", is_active: null }), true, "active + null is_active is active (not false)");
  assert.equal(isActiveEmployee({ id: "e", status: "active", is_active: false }), false, "active + is_active false is not active");
  assert.equal(isActiveEmployee({ id: "e", status: "inactive", is_active: true }), false, "inactive is not active");
  assert.equal(isActiveEmployee({ id: "e", status: "archived", is_active: true }), false, "archived is not active");
  assert.equal(isActiveEmployee({ id: "e", status: null, is_active: true }), false, "null status is not active");

  // --- decideEmployeeAccess: no actor -> 401. ---
  assert.deepEqual(
    decideEmployeeAccess(null, activeRow, null),
    { allowed: false, status: 401, reason: "Authentication required" },
    "no actor gets 401",
  );

  // --- 403 when actor has no profileId / no organizationId. ---
  assert.deepEqual(
    decideEmployeeAccess({ ...baseActor, profileId: "" }, activeRow, null),
    { allowed: false, status: 403, reason: "No employee profile" },
    "no profileId gets 403",
  );
  assert.deepEqual(
    decideEmployeeAccess({ ...baseActor, organizationId: "" }, activeRow, null),
    { allowed: false, status: 403, reason: "No employee profile" },
    "no organizationId gets 403",
  );

  // --- 500 when the employee query errors (non-owner). ---
  assert.deepEqual(
    decideEmployeeAccess(baseActor, null, { message: "boom" }),
    { allowed: false, status: 500, reason: "Unable to resolve employee record" },
    "employee query error gets 500",
  );

  // --- 403 for non-owner with no employee row. ---
  assert.deepEqual(
    decideEmployeeAccess(baseActor, null, null),
    { allowed: false, status: 403, reason: "Active employee record required" },
    "non-owner with no employee row gets 403",
  );

  // --- 403 for non-owner with status inactive / archived / is_active false. ---
  for (const row of [
    { id: "e", status: "inactive", is_active: true },
    { id: "e", status: "archived", is_active: true },
    { id: "e", status: "active", is_active: false },
  ]) {
    assert.deepEqual(
      decideEmployeeAccess(baseActor, row, null),
      { allowed: false, status: 403, reason: "Active employee record required" },
      `non-owner with row ${JSON.stringify(row)} gets 403`,
    );
  }

  // --- Allows an active employee with zero permissions. ---
  assert.deepEqual(
    decideEmployeeAccess({ ...baseActor, permissions: [] }, activeRow, null),
    { allowed: true, employee: activeRow },
    "active employee with zero permissions is allowed",
  );

  // --- Owner without employee row passes with employee null when allowOwnerWithoutRecord. ---
  assert.deepEqual(
    decideEmployeeAccess(ownerActor, null, null, { allowOwnerWithoutRecord: true }),
    { allowed: true, employee: null },
    "owner without row passes with employee null when allowOwnerWithoutRecord",
  );

  // --- Owner with duplicate-row query error passes with employee null when allowOwnerWithoutRecord. ---
  assert.deepEqual(
    decideEmployeeAccess(ownerActor, null, { message: "more than one row" }, { allowOwnerWithoutRecord: true }),
    { allowed: true, employee: null },
    "owner with query error passes with employee null when allowOwnerWithoutRecord",
  );

  // --- Owner without employee row is blocked without allowOwnerWithoutRecord. ---
  assert.deepEqual(
    decideEmployeeAccess(ownerActor, null, null),
    { allowed: false, status: 403, reason: "Active employee record required" },
    "owner without row is blocked without allowOwnerWithoutRecord",
  );

  // --- Owner with an active row passes with that row. ---
  assert.deepEqual(
    decideEmployeeAccess(ownerActor, activeRow, null, { allowOwnerWithoutRecord: true }),
    { allowed: true, employee: activeRow },
    "owner with active row passes with the row",
  );

  // --- Live wrapper, offline path: no token -> 401, no Supabase call. ---
  const noToken = await requireEmployee(new Request("http://localhost/api/leave"));
  assert.deepEqual(
    noToken,
    { allowed: false, status: 401, reason: "Authentication required" },
    "requireEmployee with no token returns 401",
  );

  console.log("requireEmployee helper tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
