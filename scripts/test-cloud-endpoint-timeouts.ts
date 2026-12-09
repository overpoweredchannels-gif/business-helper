import "./validation-environment";
import assert from "node:assert/strict";
import {
  callCloudEndpoint,
  callCloudEndpointRetryingOnTimeout,
  CloudTimeoutError,
  CLOUD_LOGIN_TIMEOUT_MS,
  CLOUD_WRITE_TIMEOUT_MS,
  CLOUD_APPROVE_TIMEOUT_MS,
} from "../src/lib/desktop/cloud-endpoint";

type Step = "hang" | "typeerror" | number; // number = HTTP status
let steps: Step[] = [];
let calls = 0;

globalThis.fetch = ((_url: unknown, init?: RequestInit) => {
  calls += 1;
  const step = steps.shift() ?? 200;
  if (step === "hang") {
    return new Promise((_res, rej) => {
      init?.signal?.addEventListener("abort", () => rej(new DOMException("Aborted", "AbortError")));
    });
  }
  if (step === "typeerror") return Promise.reject(new TypeError("Failed to fetch"));
  return Promise.resolve(new Response("{}", { status: step }));
}) as typeof fetch;

const reset = (s: Step[]) => { steps = [...s]; calls = 0; };

async function main() {
  assert.equal(CLOUD_LOGIN_TIMEOUT_MS, 30_000);
  assert.equal(CLOUD_WRITE_TIMEOUT_MS, 45_000);
  assert.equal(CLOUD_APPROVE_TIMEOUT_MS, 60_000);

  // 1. timeout -> CloudTimeoutError, same message shape as before
  reset(["hang"]);
  await assert.rejects(
    () => callCloudEndpoint("/api/x", { method: "GET" }, 50),
    (e: unknown) => e instanceof CloudTimeoutError && e.message === "Cloud request timed out after 50ms",
  );

  // 2. GET: timeout then success -> retried once
  reset(["hang", 200]);
  const r2 = await callCloudEndpointRetryingOnTimeout("/api/x", { method: "GET" }, 50);
  assert.equal(r2.status, 200); assert.equal(calls, 2);

  // 3. GET: two timeouts -> throws, exactly 2 calls
  reset(["hang", "hang"]);
  await assert.rejects(() => callCloudEndpointRetryingOnTimeout("/api/x", { method: "GET" }, 50), CloudTimeoutError);
  assert.equal(calls, 2);

  // 4. HTTP error status is never retried
  reset([401, 200]);
  const r4 = await callCloudEndpointRetryingOnTimeout("/api/x", { method: "GET" }, 50);
  assert.equal(r4.status, 401); assert.equal(calls, 1);

  // 5. network TypeError is never retried
  reset(["typeerror", 200]);
  await assert.rejects(() => callCloudEndpointRetryingOnTimeout("/api/x", { method: "GET" }, 50), TypeError);
  assert.equal(calls, 1);

  // 6. non-idempotent POST is refused before any network call
  reset([200]);
  await assert.rejects(
    () => callCloudEndpointRetryingOnTimeout("/api/sales/drafts/abc", { method: "POST" }, 50),
    /Refusing to auto-retry/,
  );
  assert.equal(calls, 0);

  // 7. staff login POST is allowed and retried once on timeout
  reset(["hang", 200]);
  const r7 = await callCloudEndpointRetryingOnTimeout("/api/identity/staff/login", { method: "POST" }, 50);
  assert.equal(r7.status, 200); assert.equal(calls, 2);

  console.log("PASS test-cloud-endpoint-timeouts");
}
main().catch((e) => { console.error("FAIL", e); process.exit(1); });
