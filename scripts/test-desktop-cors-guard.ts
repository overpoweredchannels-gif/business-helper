import fs from "node:fs";
import path from "node:path";

type Entry = { classification?: string; called_from_desktop?: string };

const root = process.cwd();
const manifestPath = ["", "docs", "scripts"]
  .map((d) => path.join(root, d, "DESKTOP_ROUTE_CLASSIFICATION.json"))
  .find((p) => fs.existsSync(p));
if (!manifestPath) {
  console.error("FAIL: DESKTOP_ROUTE_CLASSIFICATION.json not found (adjust the candidate dirs)");
  process.exit(1);
}
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as { routes: Record<string, Entry> };

// Shrink-only. Fill from `npx tsx scripts/test-desktop-cors-guard.ts --list`, review each, remove as fixed.
// List reviewed by Claude (7 Dec 2026): all 11 go in as-is, no exclusions.
// KNOWN_GAPS is a ratchet, not an exemption — each entry is a candidate
// bug to triage in a separate "desktop CORS sweep" slice, not an accepted state.
const KNOWN_GAPS: string[] = [
  "/api/market-intelligence/analyze",
  "/api/maps/eta",
  "/api/maps/reverse-geocode",
  "/api/identity/employees/[id]/ledger",
  "/api/identity/employees/[id]/reset-password",
  "/api/identity/invite",
  "/api/identity/staff/accept",
  "/api/identity/staff/invite-info",
  "/api/identity/staff/unlock",
  "/api/import-export/guidance",
  "/api/staff/delete-inactive",
];

const calledFromDesktop = (e: Entry) => !/^no\b/i.test(e.called_from_desktop ?? "");
const needsCors = (e: Entry) =>
  calledFromDesktop(e) && (e.classification === "CLOUD" || /cloudFetch/i.test(e.called_from_desktop ?? ""));

function routeFile(route: string): string {
  return path.join(root, "src", "app", "api", route.replace(/^\/api/, ""), "route.ts");
}

function problemFor(route: string): string | null {
  const file = routeFile(route);
  if (!fs.existsSync(file)) return "route file not found";
  const src = fs.readFileSync(file, "utf8");
  const hasOptions = /export\s+(async\s+)?function\s+OPTIONS\b|export\s+const\s+OPTIONS\b/.test(src);
  if (!hasOptions) return "no exported OPTIONS handler";

  if (!src.includes("desktopPreflightResponse")) return "OPTIONS does not use desktopPreflightResponse";
  if (!src.includes("applyCors")) return "responses do not use applyCors";
  return null;
}

const violations = new Map<string, string>();
for (const [route, entry] of Object.entries(manifest.routes)) {
  if (!needsCors(entry)) continue;
  const p = problemFor(route);
  if (p) violations.set(route, p);
}

if (process.argv.includes("--list")) {
  for (const [r, p] of violations) console.log(`"${r}", // ${p}`);
  console.log(`${violations.size} violation(s)`);
  process.exit(0);
}

const newGaps = [...violations.keys()].filter((r) => !KNOWN_GAPS.includes(r));
const staleGaps = KNOWN_GAPS.filter((r) => !violations.has(r));

if (newGaps.length || staleGaps.length) {
  for (const r of newGaps) console.error(`FAIL new CORS gap: ${r} (${violations.get(r)})`);
  for (const r of staleGaps) console.error(`FAIL KNOWN_GAPS entry is now fixed, remove it: ${r}`);
  process.exit(1);
}
console.log(`PASS test-desktop-cors-guard (${violations.size} known gap(s) remaining)`);
