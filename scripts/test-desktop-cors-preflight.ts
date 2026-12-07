import "./validation-environment";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { OPTIONS, POST } from "../src/app/api/sales/drafts/[id]/route";

const URL_ = "http://localhost/api/sales/drafts/x";
const ctx = { params: Promise.resolve({ id: "x" }) };
const mk = (method: string, origin?: string) =>
  new NextRequest(URL_, { method, headers: origin ? { origin } : {} });

async function main() {
  const loop = "http://127.0.0.1:54321";

  const ok = await OPTIONS(mk("OPTIONS", loop));
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("access-control-allow-origin"), loop);
  assert.equal(ok.headers.get("access-control-allow-methods"), "POST, OPTIONS");
  assert.match(ok.headers.get("access-control-allow-headers") ?? "", /Authorization/);

  const evil = await OPTIONS(mk("OPTIONS", "https://evil.example"));
  assert.equal(evil.headers.get("access-control-allow-origin"), null);
  const none = await OPTIONS(mk("OPTIONS"));
  assert.equal(none.headers.get("access-control-allow-origin"), null);

  // Unauthenticated POST: whatever it returns (403, or 500 via the wrapper's catch),
  // it must carry ACAO, otherwise the desktop shows "Failed to fetch" instead of the real error.
  const res = await POST(mk("POST", loop), ctx);
  assert.ok(res.status === 403 || res.status === 500, `unexpected status ${res.status}`);
  assert.equal(res.headers.get("access-control-allow-origin"), loop);

  console.log("PASS test-desktop-cors-preflight");
}
main().catch((e) => { console.error("FAIL", e); process.exit(1); });
