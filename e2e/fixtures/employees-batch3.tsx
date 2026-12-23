import { createRoot } from "react-dom/client";
import { Sidebar } from "../../src/components/dashboard/Sidebar";
import EmployeeSettingsHub from "../../src/components/employees/EmployeeSettingsHub";
import SalesmanLayout from "../../src/components/salesman/SalesmanLayout";
import { AuthUI } from "../../src/components/ui/auth-fuse";
import AttendancePage from "../../src/app/salesman/attendance/page";
import SalesmanDashboard from "../../src/app/salesman/page";
import MyRoutesPage from "../../src/app/salesman/routes/page";
import { RegionalProvider } from "../../src/components/regional/RegionalProvider";
import type { ReactNode } from "react";

const path = window.location.pathname;
const root = createRoot(document.getElementById("root")!);
const render = (page: ReactNode) => root.render(<RegionalProvider>{page}</RegionalProvider>);
if (path === "/login") render(<AuthUI />);
else if (path.startsWith("/salesman")) {
  render(<SalesmanLayout grantedSections={["customers"]} userName="FIELD27">
    {path === "/salesman/attendance" ? <AttendancePage /> : path === "/salesman/routes" ? <MyRoutesPage /> : <SalesmanDashboard />}
  </SalesmanLayout>);
} else {
  render(<div className="flex min-h-dvh bg-background text-foreground">
    <Sidebar items={[{ id: "employees", label: "Employees" }]} activeSection="employees" onSectionChange={() => {}} showPersonalEmployeeLinks forceVisible />
    <main className="min-w-0 flex-1 p-5"><EmployeeSettingsHub isOwner currency="PKR" /></main>
  </div>);
}
