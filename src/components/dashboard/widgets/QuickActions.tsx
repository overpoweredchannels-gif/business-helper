"use client";

import { Receipt, ShoppingCart, PackagePlus, Banknote, UserPlus, Warehouse } from "lucide-react";
import { useRegional } from "@/components/regional/RegionalProvider";
import type { MessageKey } from "@/lib/regional/messages";

interface QuickAction {
  /** Stable English routing key passed to onAction (page.tsx matches on these). Never translated. */
  label: string;
  /** Catalog key for the translated display label; falls back to `label` when absent. */
  labelKey?: MessageKey;
  icon: React.ReactNode;
  onClick?: () => void;
  primary?: boolean;
}

const defaultActions: QuickAction[] = [
  { label: "New Purchase", labelKey: "quickaction.newPurchase", icon: <ShoppingCart className="size-5" /> },
  { label: "Record Payment", labelKey: "quickaction.recordPayment", icon: <Banknote className="size-5" /> },
  { label: "Add Product", labelKey: "quickaction.addProduct", icon: <PackagePlus className="size-5" /> },
  { label: "Add Customer", labelKey: "quickaction.addCustomer", icon: <UserPlus className="size-5" /> },
  { label: "View Inventory", labelKey: "quickaction.viewInventory", icon: <Warehouse className="size-5" /> },
  { label: "New Sale", labelKey: "quickaction.newSale", icon: <Receipt className="size-5" />, primary: true },
];

interface QuickActionsProps {
  actions?: QuickAction[];
  onAction?: (label: string) => void;
}

export function QuickActions({ actions = defaultActions, onAction }: QuickActionsProps) {
  const { t, language } = useRegional();
  const shortLabels = {
    en: ["Purchase", "Payment", "Product", "Customer", "Stock", "New sale"],
    ur: ["خریداری", "ادائیگی", "مصنوعات", "گاہک", "اسٹاک", "نئی فروخت"],
    es: ["Compra", "Pago", "Producto", "Cliente", "Stock", "Venta"],
    it: ["Acquisto", "Incasso", "Prodotto", "Cliente", "Scorte", "Vendita"],
  }[language];
  return (
    <div className="overview-actions aankh-card rounded-xl border border-border bg-card p-4 sm:p-5">
      <h3 className="mb-3 text-sm font-semibold text-foreground">{t('quickaction.heading')}</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {actions.map((a, index) => (
          <button
            key={a.label}
            type="button"
            onClick={() => onAction?.(a.label)}
            data-help-id="dashboard-quick-actions"
            title={a.labelKey ? t(a.labelKey) : a.label}
            aria-label={a.labelKey ? t(a.labelKey) : a.label}
            className="aankh-action flex min-w-0 flex-col items-center gap-1 rounded-lg text-center text-xs font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span aria-hidden="true" className="shrink-0">{a.icon}</span>
            <span>{actions === defaultActions ? shortLabels[index] : a.labelKey ? t(a.labelKey) : a.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
