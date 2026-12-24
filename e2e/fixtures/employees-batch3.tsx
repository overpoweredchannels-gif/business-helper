import { createRoot } from "react-dom/client";
import { Sidebar } from "../../src/components/dashboard/Sidebar";
import { DashboardLayout } from "../../src/components/dashboard/DashboardLayout";
import EmployeeSettingsHub from "../../src/components/employees/EmployeeSettingsHub";
import SalesmanLayout from "../../src/components/salesman/SalesmanLayout";
import { AuthUI } from "../../src/components/ui/auth-fuse";
import AttendancePage from "../../src/app/salesman/attendance/page";
import SalesmanDashboard from "../../src/app/salesman/page";
import MyRoutesPage from "../../src/app/salesman/routes/page";
import LeavePage from "../../src/app/salesman/leave/page";
import ProfilePage from "../../src/app/salesman/profile/page";
import CollectionsPage from "../../src/app/salesman/collections/page";
import NotificationsPage from "../../src/app/salesman/notifications/page";
import { RegionalProvider } from "../../src/components/regional/RegionalProvider";
import type { ReactNode } from "react";
import { setAppearance, type Appearance } from "../../src/lib/preferences/appearance";

const path = window.location.pathname;
const themeProof = new URLSearchParams(window.location.search).has("theme-proof");
if (themeProof) {
  window.addEventListener("fixture-appearance", event => setAppearance((event as CustomEvent<Appearance>).detail));
}
const root = createRoot(document.getElementById("root")!);
const render = (page: ReactNode) => root.render(<RegionalProvider>{page}</RegionalProvider>);
if (path === "/login") render(<AuthUI />);
else if (path.startsWith("/salesman")) {
  render(<SalesmanLayout grantedSections={["customers"]} userName="FIELD27">
    {path === "/salesman/attendance" ? <AttendancePage /> : path === "/salesman/routes" ? <MyRoutesPage />
      : path === "/salesman/leave" ? <LeavePage /> : path === "/salesman/profile" ? <ProfilePage />
      : path === "/salesman/collections" ? <CollectionsPage /> : path === "/salesman/notifications" ? <NotificationsPage /> : <SalesmanDashboard />}
  </SalesmanLayout>);
} else if (themeProof) {
  render(<DashboardLayout navigationItems={[{ id: "dashboard", label: "Dashboard" }, { id: "employees", label: "Employees" }]}
    activeSection="employees" organizationName="Fixture business" userName="Store owner" onSectionChange={() => {}}>
    <div className="p-5"><EmployeeSettingsHub isOwner currency="PKR" /></div>
  </DashboardLayout>);
} else {
  render(<div className="flex min-h-dvh bg-background text-foreground">
    <Sidebar items={[{ id: "employees", label: "Employees" }]} activeSection="employees" onSectionChange={() => {}} showPersonalEmployeeLinks forceVisible />
    <main className="min-w-0 flex-1 p-5"><EmployeeSettingsHub isOwner currency="PKR" /></main>
  </div>);
}
