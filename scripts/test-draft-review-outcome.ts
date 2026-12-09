import "./validation-environment";
import assert from "node:assert/strict";
import { isAmbiguousDraftFailure as amb, waitForDraftOutcome } from "../src/lib/sales/draft-review-outcome";

const seq = (list: (string | null)[]) => {
  let i = 0;
  return { read: async () => list[Math.min(i++, list.length - 1)], count: () => i };
};
const noSleep = async () => {};

async function main() {
  let s = seq(["converted"]);
  assert.equal(await waitForDraftOutcome(s.read, "approve", noSleep), "done");

  s = seq(["approved", "approved", "converted"]);
  assert.equal(await waitForDraftOutcome(s.read, "approve", noSleep), "done");

  s = seq(["pending_approval", "pending_approval"]);
  assert.equal(await waitForDraftOutcome(s.read, "approve", noSleep), "pending");

  // claim shows up on the second look: not reported as failure
  s = seq(["pending_approval", "approved", "converted"]);
  assert.equal(await waitForDraftOutcome(s.read, "approve", noSleep), "done");

  s = seq(["rejected"]);
  assert.equal(await waitForDraftOutcome(s.read, "approve", noSleep), "unknown");

  s = seq([null]);
  assert.equal(await waitForDraftOutcome(s.read, "approve", noSleep), "unknown");

  // stuck in 'approved' for the whole window -> unknown, bounded
  s = seq(["approved"]);
  assert.equal(await waitForDraftOutcome(s.read, "approve", noSleep, 5), "unknown");

  assert.equal(s.count(), 5);

  // reject: 'approved' is not an in-flight state for reject
  s = seq(["approved"]);
  assert.equal(await waitForDraftOutcome(s.read, "reject", noSleep), "unknown");
  s = seq(["rejected"]);
  assert.equal(await waitForDraftOutcome(s.read, "reject", noSleep), "done");

  // isAmbiguousDraftFailure: timeout / network only count when no HTTP
  // response ever arrived; a platform 502/503/504 counts; a route-level
  // 500/400 with our JSON message does not.
  const base = { didTimeOut: false, isNetworkTypeError: false, responseStatus: null as number | null, message: "" };
  assert.equal(amb({ ...base, didTimeOut: true }), true);
  assert.equal(amb({ ...base, isNetworkTypeError: true }), true);
  assert.equal(amb({ ...base, message: "Draft was already processed by another approver" }), true);
  assert.equal(amb({ ...base, responseStatus: 504 }), true);
  assert.equal(amb({ ...base, responseStatus: 502 }), true);
  // TypeError thrown AFTER a response arrived (code bug) must not trigger a status check
  assert.equal(amb({ ...base, isNetworkTypeError: true, responseStatus: 200 }), false);
  assert.equal(amb({ ...base, responseStatus: 500, message: "Failed to approve the draft" }), false);
  assert.equal(amb({ ...base, responseStatus: 400, message: "Invalid cash received amount." }), false);
  assert.equal(amb(base), false);

  console.log("PASS test-draft-review-outcome");
}
main().catch((e) => { console.error("FAIL", e); process.exit(1); });
