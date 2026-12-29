import { HelpCenter } from "../../src/components/help/HelpCenter";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { Sidebar } from "../../src/components/dashboard/Sidebar";
import { DashboardLayout } from "../../src/components/dashboard/DashboardLayout";
import { AppFooter } from "../../src/components/branding/AppFooter";
import { navigationItems } from "../../src/lib/tradeos/constants";
import type { SectionId } from "../../src/lib/tradeos/types";

function Fixture() {
  const sales = location.hash === "#sales";
  const restricted = new URLSearchParams(location.search).has("restricted");
  const items = restricted ? navigationItems.filter(item => ["dashboard", "sales", "customers"].includes(item.id)) : navigationItems;
  const [active, setActive] = useState<SectionId>(sales ? "sales" : "dashboard");
  const [customizing, setCustomizing] = useState(false);
  if (new URLSearchParams(location.search).has("layout")) {
    return <><DashboardLayout
      navigationItems={items.filter(item => item.id !== "customer-credit" && item.id !== "customer-payments")}
      activeSection={active}
      onSectionChange={setActive}
      organizationName="Fixture Workspace"
      userName="Fixture Operator"
      notificationCount={1}
      notifications={[{ id: "notice", title: "Inventory notice", section: "inventory" }]}
      onNotificationClick={() => setActive("inventory")}
      onSearchChange={query => query.toLowerCase() === "fixture product"
        ? [{ id: "fixture-product", label: "Fixture product", type: "product", section: "products" }]
        : []}
      onSearchSubmit={() => setActive("products")}
      canCustomize
      onToggleCustomize={() => setCustomizing(value => !value)}
    >
      {sales ? <div className="workspace-flow trading-screen sales-workspace" data-sales-tool="invoice">
        <h1>Sales</h1>
        {["Barcode", "Find product", "Customer"].map(name =>
          <label key={name} className="grid gap-2 py-12"><span>{name}</span><input className="min-h-11 rounded border border-input" /></label>)}
        <div className="h-screen" />
      </div> : <div className="aankh-dashboard"><h1>Navigation fixture</h1></div>}
    </DashboardLayout>{sales && <HelpCenter userId="fixture" />}<AppFooter /></>;
  }
  return <Sidebar items={items} activeSection={active} onSectionChange={setActive} forceVisible hiddenIds={["brands"]} canCustomize customizeMode={customizing} onToggleCustomize={() => setCustomizing(value => !value)} />;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
