import type { SectionId } from "@/lib/tradeos/types";

export type NavigationItem = { id: SectionId; label: string };
const taskSections: Array<{ label: string; ids: SectionId[] }> = [
  { label: "Home", ids: ["dashboard"] },
  { label: "Sales & customers", ids: ["sales", "customers", "customer-credit"] },
  { label: "Stock & products", ids: ["products", "inventory", "brands", "categories"] },
  { label: "Purchasing", ids: ["purchases", "suppliers"] },
  { label: "Money", ids: ["customer-payments", "supplier-payments", "expenses", "supplier-ledger"] },
  { label: "Reports & insights", ids: ["profit-loss", "business-intelligence", "business-records", "market-intelligence"] },
  { label: "AI tools", ids: ["ai-assistant", "ai-business-query", "ai-voice-operator", "ai-analytics"] },
  { label: "Team & admin", ids: ["employees", "setup-import", "business-settings"] },
];

/** Presentation only: callers provide the already permission-filtered items. */
export function groupNavigationItems(items: NavigationItem[]) {
  const assigned = new Set<SectionId>(taskSections.flatMap(group => group.ids));
  return [
    ...taskSections.map(group => ({ label: group.label, items: items.filter(item => group.ids.includes(item.id)) })),
    { label: "More", items: items.filter(item => !assigned.has(item.id)) },
  ].filter(group => group.items.length > 0);
}
