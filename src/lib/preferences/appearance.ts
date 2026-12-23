export type Appearance = "light" | "dark";

const storageKey = "tradeos_appearance";

export function getAppearance(): Appearance {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

export function observeAppearance(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

export function setAppearance(appearance: Appearance) {
  document.documentElement.classList.toggle("dark", appearance === "dark");
  try {
    localStorage.setItem(storageKey, appearance);
  } catch {
    // Keep the current page usable when browser storage is disabled.
  }
}

/** Restore the device's preference before first paint. */
export const APPEARANCE_BOOTSTRAP_SCRIPT = `try{if(localStorage.getItem("${storageKey}")==="dark"){document.documentElement.classList.add("dark");}}catch{}`;
