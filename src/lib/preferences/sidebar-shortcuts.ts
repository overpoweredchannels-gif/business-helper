import { useSyncExternalStore } from "react";
import type { SectionId } from "@/lib/tradeos/types";

export const DEFAULT_FAVOURITES: SectionId[] = ["sales", "inventory"];
const event = "aankh-sidebar-shortcuts-change";
const inMemory = new Map<string, string>();
const fallback = JSON.stringify({ favourites: DEFAULT_FAVOURITES, recent: [] });
type Shortcuts = { favourites: SectionId[]; recent: SectionId[] };
const clean = (value: unknown, max: number): SectionId[] => Array.isArray(value)
  ? [...new Set(value.map(id => id === "customer-payments" ? "inventory" : id).filter((id): id is SectionId => typeof id === "string" && id !== "dashboard"))].slice(0, max) : [];
export function parseSidebarShortcuts(value: string): Shortcuts {
  try {
    const data = JSON.parse(value);
    return { favourites: Array.isArray(data.favourites) ? clean(data.favourites, 6) : [...DEFAULT_FAVOURITES], recent: clean(data.recent, 5) };
  } catch { return { favourites: [...DEFAULT_FAVOURITES], recent: [] }; }
}
function subscribe(callback: () => void) {
  window.addEventListener(event, callback);
  window.addEventListener("storage", callback);
  return () => { window.removeEventListener(event, callback); window.removeEventListener("storage", callback); };
}
function snapshot(key: string) {
  if (inMemory.has(key)) return inMemory.get(key)!;
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
export function useSidebarShortcuts(scope = "session") {
  const key = `aankh_sidebar_shortcuts_v3:${scope}`;
  const raw = useSyncExternalStore(subscribe, () => snapshot(key), () => fallback);
  const value = parseSidebarShortcuts(raw);
  const save = (next: Shortcuts) => {
    const encoded = JSON.stringify(next);
    try { localStorage.setItem(key, encoded); inMemory.delete(key); }
    catch { inMemory.set(key, encoded); }
    window.dispatchEvent(new Event(event));
  };
  return {
    ...value,
    setFavourites: (favourites: SectionId[]) => save({ ...parseSidebarShortcuts(snapshot(key)), favourites: clean(favourites, 6) }),
    visit: (id: SectionId) => {
      const current = parseSidebarShortcuts(snapshot(key));
      if (id !== "dashboard") save({ ...current, recent: clean([id, ...current.recent], 5) });
    },
  };
}
