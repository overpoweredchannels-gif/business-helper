import "./validation-environment";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { OPTIONS, POST } from "../src/app/api/sales/drafts/[id]/route";
import * as live from "../src/app/api/location/live/route";
import * as history from "../src/app/api/location/history/route";
import * as territories from "../src/app/api/territories/route";
import * as territoryCustomers from "../src/app/api/territories/[id]/customers/route";
import * as routes from "../src/app/api/routes/route";
import * as route from "../src/app/api/routes/[id]/route";
import * as dashboard from "../src/app/api/routes/dashboard/route";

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

  for (const [path, handlers, methods] of [
    ["/api/location/live", live, "GET"],
    ["/api/location/history", history, "GET"],
    ["/api/territories", territories, "GET, POST"],
    ["/api/territories/x/customers", territoryCustomers, "GET, PATCH"],
    ["/api/routes", routes, "GET, POST"],
    ["/api/routes/x", route, "GET, PATCH, POST, DELETE"],
    ["/api/routes/dashboard", dashboard, "GET"],
  ] as const) {
    const request = (method: string, origin: string) =>
      new NextRequest(`http://localhost${path}`, { method, headers: { origin } });
    const preflight = await handlers.OPTIONS(request("OPTIONS", loop));
    assert.equal(preflight.status, 204, path);
    assert.equal(preflight.headers.get("access-control-allow-methods"), `${methods}, OPTIONS`, path);
    assert.equal(preflight.headers.get("access-control-allow-origin"), loop, path);
    assert.match(preflight.headers.get("access-control-allow-headers") ?? "", /Authorization/, path);
    const rejectedOrigin = await handlers.OPTIONS(request("OPTIONS", "https://other.example"));
    assert.equal(rejectedOrigin.headers.get("access-control-allow-origin"), null, path);

    const denied = await handlers.GET(request("GET", loop), ctx);
    assert.ok(denied.status === 401 || denied.status === 403, `${path} denied unauthenticated GET`);
    assert.equal(denied.headers.get("access-control-allow-origin"), loop, path);
    assert.match(denied.headers.get("content-type") ?? "", /application\/json/, path);
  }

  console.log("PASS test-desktop-cors-preflight");
}
main().catch((e) => { console.error("FAIL", e); process.exit(1); });
