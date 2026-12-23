"use client";

import { useEffect, useSyncExternalStore } from "react";

const readHash = () => window.location.hash;
const serverHash = () => "";

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
  };
}

export function useEmployeeAnchor() {
  return useSyncExternalStore(subscribe, readHash, serverHash);
}

export function EmployeeAnchor() {
  const hash = useEmployeeAnchor();
  useEffect(() => {
    if (!["#customers", "#my-sales", "#tracking"].includes(hash)) return;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(hash.slice(1));
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [hash]);
  return null;
}
