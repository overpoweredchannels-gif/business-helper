import "./validation-environment";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { GET as getLedger } from "../src/app/api/identity/employees/[id]/ledger/route";
import { normalizeSectionCards } from "../src/lib/dashboard/section-cards";

// Employee Settings hub, slice 1 (30 Nov 2026): the standalone /manager
// (Field Sales Admin) section is deprecated and the Team list + employee
// profile now live in one hub inside the main app. The developer-only
// sections (Activity Logs, Security Check, Deployment, Task Manager,
// Mobile App) lose their user-facing buttons; saved dashboard widgets that
// still reference them are dropped by normalizeSectionCards, never rendered.

const read = (path: string) => readFileSync(path, "utf8");
const count = (source: string, needle: string) => source.split(needle).length - 1;

const hub = read("src/components/employees/EmployeeSettingsHub.tsx");
const profile = read("src/components/employees/EmployeeProfileView.tsx");
const management = read("src/components/fsm/EmployeeManagement.tsx");
const page = read("src/app/page.tsx");
const constants = read("src/lib/tradeos/constants.ts");
const navGroups = read("src/lib/dashboard/navigation-groups.ts");
const sectionCards = read("src/lib/dashboard/section-cards.ts");
const ownerLayout = read("src/components/salesman/OwnerFsmLayout.tsx");
const messages = read("src/lib/regional/messages.ts");
const uiMessages = read("src/lib/regional/ui-messages.ts");
const ledgerRoute = read("src/app/api/identity/employees/[id]/ledger/route.ts");
const manifest = JSON.parse(read("DESKTOP_ROUTE_CLASSIFICATION.json")) as {
  counts: Record<string, number>;
  routes: Record<string, Record<string, unknown>>;
};

assert.match(hub, /if \(!isOwner\) return null/);
assert.match(hub, /EmployeeManagement onOpen=/);
assert.match(hub, /<section key=\{feature.id\}/, "Each feature mounts its own view");
assert.match(hub, /<DraftApprovalsView profileId=\{employee.profile_id\}/);
assert.match(hub, /<LeaveApprovalsView employeeId=\{employee.id\}/);
assert.match(hub, /<EmployeeActivity id=\{employee.id\} kind="collections"/);
assert.match(hub, /<LiveTrackingView compact profileId=\{employee.profile_id\}/);

// 2. Profile view: ledger over cloudFetch + readJsonBody, never a raw fetch that
//    can throw the empty-body JSON error on desktop.
assert.match(
  profile,
  /cloudFetch\(`\/api\/identity\/employees\/\$\{employeeId\}\/ledger`\)/,
  "6. Profile view loads the ledger through cloudFetch",
);
assert.match(profile, /readJsonBody\(res\)/, "7. Profile view parses with readJsonBody");
assert.doesNotMatch(profile, /authorizedFetch/, "8. Profile view has no authorizedFetch left");
assert.doesNotMatch(profile, /\.json\(\)/, "9. Profile view has no raw .json() call left");
// Targets are removed and feedback is WhatsApp-only — neither aggregate may be read or rendered here.
assert.doesNotMatch(profile, /aggregates\.targets|aggregates\.feedback/, "10. Profile view never reads the targets/feedback aggregates");
const lucideImport = profile.match(/import \{[^}]*\} from "lucide-react"/)?.[0] ?? "";
assert.doesNotMatch(lucideImport, /Target|MessageSquareText|Radar/, "10b. Profile view imports no target/feedback/live-tracking icons");
assert.match(profile, /ResetPasswordCard/, "11. Profile view keeps the Reset Password card");

assert.match(management, /onOpen: \(employee: EmployeeCardRecord\) => void/);
// Single click opens the card immediately from the directory record; the
// full record refreshes in behind it instead of blocking the open.
assert.match(management, /<button type="button"[^\n]*onClick=\{\(\) => openEmployee\(employee\)/);
assert.match(management, /function openEmployee\(employee: EmployeeCardRecord\) \{\s*\/\/ Single click opens immediately[\s\S]*?onOpen\(\{ \.\.\.employee, organizationName: data\?\.organizationName \}\);/);
assert.match(management, /cloudFetch\(`\/api\/identity\/employees\/\$\{encodeURIComponent\(employee.id\)\}`\)/);
assert.match(management, /onRefresh\(\{ \.\.\.result\.employee/, "full record refreshes in after the instant open");
assert.match(management, /if \(payload\.cnic\?\.startsWith\("•"\)\) delete payload\.cnic;/, "masked directory CNIC is never written back");
// Pending collections are always shown inside approvals, not behind a tab.
assert.match(hub, /aria-label="Pending collections"[\s\S]*?<EmployeeActivity id=\{employee.id\} kind="collections" pendingOnly/);
assert.doesNotMatch(hub, /kind === "Collections"/, "collections no longer hide behind an approvals tab");
// Employee Sales shows today / this month / last 3 months / all time.
const cardViews = readFileSync("src/components/employees/EmployeeCardViews.tsx", "utf8");
assert.match(cardViews, /employeeSalesTotals\(data\.rows, localCalendarDay\(\)\)/);
for (const label of ["Today", "This month", "Last 3 months", "All time"]) {
  assert.match(cardViews, new RegExp(`\\["${label}", salesTotals\\.`), `sales totals show ${label}`);
}

// 4. Main app: employees section renders the hub under the new heading.
assert.match(page, /import EmployeeSettingsHub from "@\/components\/employees\/EmployeeSettingsHub"/, "15. page.tsx imports the hub");
assert.match(page, /<EmployeeSettingsHub key=\{fsmReloadKey\} isOwner=\{currentProfile\?\.role === "owner"\} currency=\{booksCurrency\}\s+directoryActions=/, "16. Employees section renders the hub with the owner flag, books currency and directory-only import/export");
assert.match(management, /t\('sections\.employees'\)/, "The directory heading is Employees");
assert.doesNotMatch(page, /<EmployeeManagement key=/, "18. page.tsx no longer renders bare EmployeeManagement");

// 5. Navigation: the five developer-only / killed sections lose their buttons.
const navItems = constants.slice(
  constants.indexOf("export const navigationItems"),
  constants.indexOf("];", constants.indexOf("export const navigationItems")),
);
for (const id of ["task-manager", "activity-logs", "security-check", "deployment", "mobile-app", "territories", "routes", "live-tracking", "staff-permissions", "approvals", "collections", "staff-duty"]) {
  assert.doesNotMatch(navItems, new RegExp(`id: "${id}"`), `19. navigationItems drops ${id}`);
}
assert.match(navItems, /id: "employees", label: "Employees"/);
const pickerGroup = constants.slice(
  constants.indexOf('group: "Staff & Field Ops"'),
  constants.indexOf("];", constants.indexOf('group: "Staff & Field Ops"')),
);
assert.doesNotMatch(pickerGroup, /id: "task-manager"/, "21. Staff & Field Ops picker drops Task Manager");
for (const id of ["task-manager", "mobile-app", "activity-logs", "security-check", "deployment"]) {
  assert.doesNotMatch(navGroups, new RegExp(`"${id}"`), `22. navigation-groups drops ${id}`);
}
assert.doesNotMatch(sectionCards, /"task-manager"/, "23. Dashboard section cards drop Task Manager");
assert.doesNotMatch(sectionCards, /"activity-logs"/, "24. Dashboard section cards drop Activity Logs");
assert.deepEqual(
  normalizeSectionCards(["task-manager", "activity-logs", "sales"]),
  ["sales"],
  "25. Saved widgets for the removed sections are filtered out, never rendered",
);

// 6. /manager deprecation banner: notice + button into the main app hub.
assert.match(ownerLayout, /ui\('owner\.deprecatedNotice'\)/, "26. Owner layout shows the deprecation notice");
assert.match(ownerLayout, /href="\/#employees"/, "27. Deprecation banner links to the main-app Employee Settings section");
assert.match(ownerLayout, /ui\('owner\.openEmployees'\)/, "28. Deprecation banner has an Open Employees button");

// 7. i18n: every new key exists in all four locales (en/es/it/ur).
for (const key of [
  "sections.employees",
  "employees.hub.employeesTab",
  "employees.hub.profileTab",
  "employees.hub.approvalsTab",
  "employees.hub.collectionsTab",
  "employees.hub.approvalsSoon",
  "employees.hub.collectionsSoon",
  "employees.hub.selectEmployee",
]) {
  assert.equal(count(messages, `'${key}'`), 4, `29. messages.ts has ${key} in all 4 locales`);
}
for (const key of ["owner.deprecatedNotice", "owner.openEmployees"]) {
  assert.equal(count(uiMessages, `'${key}'`), 4, `30. ui-messages.ts has ${key} in all 4 locales`);
}

// 8. Ledger route: hardened with the 99b19a3 JSON-500 pattern, flipped to CLOUD.
assert.match(
  ledgerRoute,
  /try \{\s*supabase = createSupabaseService\(\);/,
  "31. Ledger route wraps createSupabaseService in try/catch",
);
assert.match(ledgerRoute, /Failed to connect to the database/, "32. Ledger route returns a JSON 500, never an empty body");
assert.equal(manifest.routes["/api/identity/employees/[id]/ledger"].classification, "CLOUD", "33. Ledger is classified CLOUD");
assert.equal(manifest.routes["/api/identity/employees/[id]/ledger"].migrated, true, "34. Ledger is marked migrated");
assert.equal(manifest.routes["/api/identity/employees/[id]/card"].classification, "CLOUD");
assert.equal(manifest.routes["/api/identity/employees/[id]/card"].migrated, true);

// 9. Live check: with the service key missing the ledger GET returns a
//    non-empty JSON 500 (same fixture shape as test-employees-desktop-cloud-routes).
async function checkLedgerJson500() {
  const originalFetch = globalThis.fetch;
  const token = "fixture-owner-token";
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    assert.equal(url.origin, process.env.NEXT_PUBLIC_SUPABASE_URL);
    assert.equal(request.method, "GET");
    assert.equal(request.headers.get("authorization"), `Bearer ${token}`);
    if (url.pathname === "/auth/v1/user") {
      return Response.json({ id: "fixture-owner", email: "owner@example.test" });
    }
    if (url.pathname === "/rest/v1/profiles") {
      return Response.json({ id: "fixture-owner", organization_id: "fixture-org", role: "owner", is_active: true });
    }
    throw new Error(`Unexpected fixture request to ${url.pathname}`);
  };
  try {
    const response = await getLedger(
      new NextRequest("https://app.example.test/api/identity/employees/fixture-employee/ledger", {
        headers: { Authorization: `Bearer ${token}`, Origin: "http://localhost:49543" },
      }),
      { params: Promise.resolve({ id: "fixture-employee" }) },
    );
    assert.equal(response.status, 500, "36. Ledger GET returns 500 with the service key missing");
    assert.match(response.headers.get("content-type") ?? "", /^application\/json\b/i, "37. Ledger 500 is JSON, not an empty body");
    const body = await response.json();
    assert.ok(typeof body?.error === "string" && body.error.trim(), "38. Ledger 500 carries a non-empty error message");
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function main() {
  await checkLedgerJson500();
  console.log("Employee Settings hub slice 1 checks passed");
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
