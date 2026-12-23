"use client";

import { createContext, useContext } from "react";
import { getActiveBooksCurrency } from "@/lib/tradeos/formatters";

export const EmployeeBooksCurrency = createContext<ReturnType<typeof getActiveBooksCurrency> | null>(null);

export function useEmployeeBooksCurrency() {
  return useContext(EmployeeBooksCurrency) ?? getActiveBooksCurrency();
}
