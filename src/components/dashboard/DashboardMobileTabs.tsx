"use client";

import { createContext } from "react";

// The layout owns the sticky outlet; DashboardView owns the tabs and their
// existing selection state. Undefined permits the standalone view to render
// inline, while null means the layout's outlet has not mounted yet.
export const DashboardMobileTabsOutlet = createContext<HTMLDivElement | null | undefined>(undefined);
