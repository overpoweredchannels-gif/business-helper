"use client";

import { ChartNoAxesColumnIncreasing, ClipboardList, FilePlus2, FileText, ReceiptText, RotateCcw, Truck } from "lucide-react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { salesTools, type SalesTool } from "@/lib/sales/access";
import type { MessageKey } from "@/lib/regional/messages";

const presentation = {
  invoice: { icon: FilePlus2, label: "sell.tabCreateInvoice" },
  history: { icon: ReceiptText, label: "sell.tabLedger" },
  orders: { icon: ClipboardList, label: "sell.tabOrders" },
  returns: { icon: RotateCcw, label: "sell.tabReturns" },
  report: { icon: ChartNoAxesColumnIncreasing, label: "sell.tabReport" },
  loadform: { icon: Truck, label: "sell.tabLoadForm" },
  invoices: { icon: FileText, label: "sell.tabInvoiceGenerator" },
} satisfies Record<SalesTool, { icon: typeof FilePlus2; label: MessageKey }>;

/** Visual navigation only. The parent owns permission filtering and the active sale tool. */
export function SalesWorkspaceNav({ active, allowed, onSelect }: {
  active: SalesTool;
  allowed: (tool: SalesTool) => boolean;
  onSelect: (tool: SalesTool) => void;
}) {
  const { t } = useRegional();
  return <nav className="sales-tool-nav" aria-label={t("sell.salesInvoices")}>
    {/* Sales Orders hidden 29 Dec 2026 (Umair: no purpose, sale invoice
        instead). Nav entry only — tool, data and code stay dormant. */}
    {salesTools.filter(tool => tool.id !== "orders" && allowed(tool.id)).map(tool => {
      const { icon: Icon, label } = presentation[tool.id];
      return <button key={tool.id} type="button" aria-pressed={active === tool.id} onClick={() => onSelect(tool.id)}>
        <Icon aria-hidden="true" strokeWidth={1.8} className="sales-tool-icon" />
        <span>{t(label)}</span>
      </button>;
    })}
  </nav>;
}
