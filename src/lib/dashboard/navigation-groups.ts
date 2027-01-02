import type { SectionId } from "@/lib/tradeos/types";

export type NavigationItem = { id: SectionId; label: string };
const taskSections: Array<{ label: string; ids: SectionId[]; standalone?: boolean }> = [
  { label: "Home", ids: ["dashboard"], standalone: true },
  { label: "Sales", ids: ["sales"], standalone: true },
  { label: "Customers", ids: ["customers", "customer-credit", "customer-payments"], standalone: true },
  { label: "Employees", ids: ["employees"], standalone: true },
  { label: "Inventory", ids: ["inventory"], standalone: true },
  { label: "Suppliers", ids: ["suppliers", "purchases", "supplier-payments", "supplier-ledger"], standalone: true },
  // UMAIR 2027-01-01: no "Money" group — Expenses stands alone,
  // "Reports & insights" is renamed "Analytics", and AI is a single
  // standalone "AI" entry (BI/Market/Voice/Analytics are tabs inside AI).
  { label: "Expenses", ids: ["expenses"], standalone: true },
  { label: "Analytics", ids: ["profit-loss"], standalone: true },
  { label: "Export Business Records", ids: ["business-records"], standalone: true },
  { label: "AANKH AI", ids: ["ai-assistant"], standalone: true },
  { label: "Setup & Data Import", ids: ["setup-import"], standalone: true },
  { label: "Settings", ids: ["business-settings"], standalone: true },
];

/** Presentation only: callers provide the already permission-filtered items. */
export function groupNavigationItems(allItems: NavigationItem[]) {
  // UMAIR 2026-12-31: Products/Brands/Categories live inside Inventory cards, never sidebar.
  // One entry per section, ever: a duplicated id from the caller (or a
  // favourite that also sits in Workspace) must not render twice.
  const seen = new Set<string>();
  const items = allItems.filter(item => {
    if (["products","brands","categories"].includes(item.id) || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
  const assigned = new Set<SectionId>(taskSections.flatMap(group => group.ids));
  return [
    ...taskSections.map(group => ({ label: group.label, standalone: Boolean(group.standalone), items: items.filter(item => group.ids.includes(item.id)) })),
    { label: "More", standalone: false, items: items.filter(item => !assigned.has(item.id)) },
  ].filter(group => group.items.length > 0).sort((a,b) => { const rank=(g:typeof a)=>g.items.some(item=>item.id==='dashboard')?-1:Math.min(...g.items.map(item=>items.findIndex(value=>value.id===item.id))); return rank(a)-rank(b); });
}

/** Keep the legacy flat ID array intact; only swap adjacent members of the
 * same canonical group. Append newly introduced IDs rather than dropping them. */
export function completeNavigationOrder(items: NavigationItem[], saved: string[] | null) {
  return [...new Set([...(saved ?? []), ...items.map(item => item.id)])];
}

export function moveGroupedNavigationItem(items: NavigationItem[], saved: string[] | null, id: string, direction: "up" | "down") {
  const order = completeNavigationOrder(items, saved);
  if (id === 'dashboard') return order; const groups = groupNavigationItems(items); const group = groups.find(value => value.items.some(item => item.id === id)); if (!group) return order; const memberIds = group.standalone ? groups.filter(value=>value.standalone).flatMap(value=>value.items.map(item=>item.id)).filter(key=>key!=='dashboard') : group.items.map(item=>item.id); const members = order.filter(key => memberIds.includes(key as never));
  const index = members.indexOf(id);
  const other = members[index + (direction === "up" ? -1 : 1)];
  if (!other) return order;
  const from = order.indexOf(id), to = order.indexOf(other);
  [order[from], order[to]] = [order[to], order[from]];
  return order;
}

export function dropGroupedNavigationItem(items: NavigationItem[], saved: string[] | null, from: string, target: string) {
  const order = completeNavigationOrder(items, saved);
  if (from === 'dashboard' || target === 'dashboard') return order; const groups = groupNavigationItems(items); const group = groups.find(value => value.items.some(item => item.id === from)); const memberIds = group?.standalone ? groups.filter(value=>value.standalone).flatMap(value=>value.items.map(item=>item.id)).filter(key=>key!=='dashboard') : group?.items.map(item=>item.id) ?? [];
  if (!group || !memberIds.includes(target as never) || from === target) return order;
  const positions = order.flatMap((key,index) => memberIds.includes(key as never) ? [index] : []);
  const members = positions.map(index => order[index]);
  const sourceIndex = members.indexOf(from), targetIndex = members.indexOf(target);
  members.splice(sourceIndex,1);
  members.splice(targetIndex,0,from);
  positions.forEach((position,index) => { order[position] = members[index]; });
  return order;
}
