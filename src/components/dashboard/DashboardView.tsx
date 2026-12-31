"use client";
import { OverviewTrend } from "./OverviewTrend";
import { useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { DashboardMobileTabsOutlet } from "./DashboardMobileTabs";
import { dashboardRange, type DashboardPeriod, type DashboardRange } from "@/lib/dashboard/period";

import {
  KPICard,
  AIInsightCard,
  BusinessHealthCard,
  QuickActions,
  SmartModule,
  RecentActivity,
  RevenueTrendCard,
  ProfitTrendCard,
  TopProductsCard,
  TopCustomersCard,
} from "./widgets";
import { TrendingUp, TrendingDown, DollarSign, Package, Users, Receipt, AlertTriangle, SquarePen, Check, Info, ChevronRight, ClipboardCheck, PackageOpen, X, Sparkles, ChartNoAxesCombined, LayoutDashboard, List, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";
import { DEFAULT_DASHBOARD_ORDER } from "@/lib/preferences/dashboard-order";
import { DashboardWidget } from "./DashboardWidget";
import { useRegional } from "@/components/regional/RegionalProvider";
import type { DashboardWidgetId } from "@/lib/preferences/dashboard-widgets";
import type { BusinessHealthMetric } from "./widgets/BusinessHealthCard";
import type { DashboardMetricKey, DashboardMetricStates, DashboardReadStatus } from "@/lib/dashboard/data-read-state";
import { navigationText } from "@/lib/regional/navigation";

type DashboardPanel = "Overview" | "Activity" | "Insights" | "Tools" | "All widgets";
const dashboardPanels = ["Overview", "Activity", "Insights", "Tools"] as const;
const panelIcons = { Overview: LayoutDashboard, Activity: List, Insights: ChartNoAxesCombined, Tools: Wrench };
const desktopQuery = "(min-width: 1024px)";
function subscribeDesktop(callback: () => void) {
  const media = window.matchMedia(desktopQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}
function cardPanel(id: DashboardWidgetId): DashboardPanel {
  if (id === "recent-activity" || id === "needs-attention") return "Activity";
  if (id.startsWith("chart-") || id === "business-health" || id === "ai-insight") return "Insights";
  if (id.startsWith("kpi-") || id === "greeting") return "Overview";
  return "Tools";
}

interface SmartModuleConfig {
  id: string;
  title: string;
  summary: string;
  badge?: string;
  badgeColor?: "default" | "warning" | "success" | "danger";
  onOpen?: () => void;
  children?: React.ReactNode;
  readStatus?: DashboardReadStatus;
  lastSuccessfulAt?: string;
}

type PeriodMetric = { value: string; unknownCostLines?: number; unknownCostAmount?: string };
interface DashboardViewProps {
  periodScope?: string;
  periodToday?: string;
  periodMetrics?: (range: DashboardRange) => { sales?: PeriodMetric; profit?: PeriodMetric };
  exportActivity?: (range: DashboardRange) => void;
  restricted?: boolean;
  cashFlow?: string;
  userName: string;
  /** Display currency code (e.g. PKR) shown on KPI definition lines. */
  currencyCode?: string;
  setupContent?: React.ReactNode;
  quickSaleContent?: React.ReactNode;
  exportContent?: React.ReactNode;
  widgetOrder?: DashboardWidgetId[];
  onMoveWidget?: (id: DashboardWidgetId, direction: "up" | "down", visible: DashboardWidgetId[]) => void;
  metricReadStates?: DashboardMetricStates;
  metricLastSuccessfulAt?: Partial<Record<DashboardMetricKey, string>>;
  onRetryFailedReads?: () => void;
  todaySales?: { value: string; trend?: { value: number; label: string }; sparkline?: number[] };
  todayProfit?: { value: string; trend?: { value: number; label: string }; sparkline?: number[]; unknownCostLines?: number; unknownCostAmount?: string };
  inventoryValue?: { value: string; trend?: { value: number; label: string } };
  outstandingReceivables?: { value: string };
  outstandingPayables?: { value: string };
  lowStockAlerts?: { value: string; count: number };
  ordersToday?: { value: string };
  customersToday?: { value: string };
  aiInsight?: {
    insight: string;
    /** Freshness label ("Updated X min ago"). No confidence % is shown. */
    updatedLabel?: string;
    action?: string;
    reason?: string;
    onLearnMore?: () => void;
  };
  healthScore?: number;
  healthReadStatus?: DashboardReadStatus;
  healthLastSuccessfulAt?: string;
  healthMetrics?: BusinessHealthMetric[];
  recentActivities?: Array<{
    id: string;
    type: "sale" | "purchase" | "payment" | "stock" | "customer" | "task";
    description: string;
    time: string;
    amount?: string;
  }>;
  pendingTasks?: Array<{ id: string; title: string; priority: string; dueDate?: string }>;
  invoicesDue?: number;
  paymentsDue?: number;
  lowStockItems?: number;
  customersToFollowUp?: number;
  expiringProducts?: number;
  pendingApprovals?: number;
  smartModules?: SmartModuleConfig[];
  revenueData?: Array<{ label: string; value: number }>;
  profitData?: Array<{ label: string; value: number }>;
  /** Unknown-cost lines excluded from the Profit Trend (plotted window). */
  profitUnknownCostLines?: number;
  /** Their revenue, already formatted as dashboard money. */
  profitUnknownCostAmount?: string;
  /** Formats the trend-chart bar values and axis ticks (dashboard money). */
  formatChartValue?: (value: number) => string;
  topProducts?: Array<{ name: string; value: string; detail?: string; trend?: "up" | "down" | "flat" }>;
  topCustomers?: Array<{ name: string; value: string; trend?: "up" | "down" | "flat" }>;
  onQuickAction?: (label: string) => void;
  onQuickSale?: () => void;
  onKPIClick?: (title: string) => void;
  onViewAllActivity?: () => void;
  /** Which home-dashboard cards the user has removed (see DashboardCustomizeBar). */
  hiddenWidgets?: DashboardWidgetId[];
  /** True while the user is arranging the dashboard. */
  customizingWidgets?: boolean;
  onRemoveWidget?: (id: DashboardWidgetId) => void;
  onToggleCustomize?: () => void;
  /** Summary cards the user dropped onto the dashboard from the sidebar. */
  droppedCards?: Array<{ id: DashboardWidgetId; label: string; node: React.ReactNode }>;
}

export function DashboardView({
  userName,
  periodScope,
  periodToday,
  periodMetrics,
  exportActivity,
  restricted = false,
  cashFlow,
  currencyCode,
  setupContent,
  quickSaleContent,
  exportContent,
  widgetOrder = DEFAULT_DASHBOARD_ORDER,
  onMoveWidget,
  metricReadStates,
  metricLastSuccessfulAt,
  onRetryFailedReads,
  todaySales,
  todayProfit,
  inventoryValue,
  outstandingReceivables,
  outstandingPayables,
  lowStockAlerts,
  ordersToday,
  customersToday,
  aiInsight,
  healthScore = 75,
  healthReadStatus,
  healthLastSuccessfulAt,
  healthMetrics = [],
  recentActivities = [],
  invoicesDue = 0,
  paymentsDue = 0,
  lowStockItems = 0,
  customersToFollowUp = 0,
  expiringProducts = 0,
  pendingApprovals = 0,
  smartModules = [],
  revenueData,
  profitData,
  profitUnknownCostLines,
  profitUnknownCostAmount,
  formatChartValue,
  topProducts,
  topCustomers,
  onQuickAction,
  onQuickSale,
  onKPIClick,
  onViewAllActivity,
  hiddenWidgets = [],
  customizingWidgets = false,
  onRemoveWidget,
  onToggleCustomize,
  droppedCards = [],
}: DashboardViewProps) {
  const { t, ui, language } = useRegional();
  const [showDefinitions, setShowDefinitions] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const desktop = useSyncExternalStore(subscribeDesktop, () => window.matchMedia(desktopQuery).matches, () => true);
  const [mobilePanel, setMobilePanel] = useState<DashboardPanel>("Overview");
  const mobileTabsOutlet = useContext(DashboardMobileTabsOutlet);
  const [detailPanel, setDetailPanel] = useState<DashboardPanel | null>(null);
  const detailDialog = useRef<HTMLDialogElement>(null);
  const compact = !restricted && !customizingWidgets && Boolean(periodMetrics);
  const modalVisible = compact && desktop && detailPanel !== null;
  useEffect(() => {
    const dialog = detailDialog.current;
    if (!dialog || !modalVisible) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [modalVisible]);
  const selectMobilePanel = (panel: DashboardPanel) => {
    setMobilePanel(panel);
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  const openPanel = (panel: DashboardPanel) => {
    if (desktop) setDetailPanel(panel);
    else selectMobilePanel(panel);
  };
  const closePanel = () => setDetailPanel(null);
  useEffect(() => {
    const media = window.matchMedia(desktopQuery);
    const transferPanel = () => {
      if (!media.matches && detailPanel !== null) {
        setMobilePanel(detailPanel);
        setDetailPanel(null);
      }
    };
    media.addEventListener("change", transferPanel);
    return () => media.removeEventListener("change", transferPanel);
  }, [detailPanel]);
  const balancesLabel = { en: "Current balances", ur: "موجودہ بیلنس", it: "Saldi attuali", es: "Saldos actuales" }[language];
  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? t('dashboard.greeting.morning') : hour < 17 ? t('dashboard.greeting.afternoon') : t('dashboard.greeting.evening');
  const locale = language === 'es' ? 'es-ES' : language === 'it' ? 'it-IT' : language === 'ur' ? 'ur-PK' : 'en-US';
  const dateStr = now.toLocaleDateString(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  const safeInventoryValue = inventoryValue?.value ?? "--";
  const safeReceivables = outstandingReceivables?.value ?? "--";
  const safePayables = outstandingPayables?.value ?? "--";
  const [savedPeriod, setSavedPeriod] = useState(() => {
    try {
      const stored = periodScope ? JSON.parse(localStorage.getItem(periodScope) ?? "null") : null;
      return {
        period: (["today", "week", "month", "custom"].includes(stored?.period) ? stored.period : "today") as DashboardPeriod,
        start: typeof stored?.start === "string" ? stored.start : "",
        end: typeof stored?.end === "string" ? stored.end : "",
        mode: stored?.mode === "profit" ? "profit" as const : "sales" as const,
      };
    } catch {
      return { period: "today" as const, start: "", end: "", mode: "sales" as const };
    }
  });
  const updatePeriod = (change: Partial<typeof savedPeriod>) => {
    const next = { ...savedPeriod, ...change };
    setSavedPeriod(next);
    try { if (periodScope) localStorage.setItem(periodScope, JSON.stringify(next)); } catch { /* Session choice still works. */ }
  };
  const range = periodToday ? dashboardRange(savedPeriod.period, periodToday, { start: savedPeriod.start, end: savedPeriod.end }) : null;
  const periodValues = range && periodMetrics ? periodMetrics(range) : null;
  const mode = todayProfit && (!todaySales || savedPeriod.mode === "profit") ? "profit" : "sales";
  const selectedMetric = mode === "profit" ? periodValues?.profit ?? todayProfit : periodValues?.sales ?? todaySales;
  const periodLabels = { today: t("records.today"), week: t("sell.invoiceGen.range7days"), month: t("buy.thisMonth"), custom: t("bi.rangeCustom") };
  const periodCaption = savedPeriod.period === "custom" && range ? `${range.start} – ${range.end}` : periodLabels[savedPeriod.period];
  const periodLabel = mode === "profit" ? t("sell.profit") : t("sell.salesColumn");
  const periodReadKey = mode === "profit" ? "today-profit" : "today-sales";
  const periodControl = "min-h-11 min-w-11 rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
  const safeLowStock = lowStockAlerts?.count?.toString() ?? "0";

  const getMetricStatus = (metric: DashboardMetricKey): DashboardReadStatus => metricReadStates?.[metric] ?? "successful-populated";
  // KPI definition line: period + source, with the display currency when the
  // caller supplies it. t() has no interpolation, so compose the string here.
  const definitionFor = (key: Parameters<typeof t>[0]) => currencyCode ? `${t(key)} · ${currencyCode}` : t(key);
  // Today's Profit excludes lines with an unknown cost; when any exist the
  // definition line discloses the excluded revenue and line count. With no
  // unknown-cost lines the definition stays the plain base string.
  const todayProfitDefinition = todayProfit?.unknownCostLines != null && todayProfit.unknownCostLines > 0 && todayProfit.unknownCostAmount
    ? definitionFor('kpi.definitionTodayProfitExcludesUnknownCost').replace('{amount}', todayProfit.unknownCostAmount).replace('{count}', String(todayProfit.unknownCostLines))
    : definitionFor('kpi.definitionTodayProfit');
  const isReadSuccessful = (status: DashboardReadStatus) => status === "successful-empty" || status === "successful-populated";
  const effectiveHealthReadStatus = healthReadStatus ?? getMetricStatus("business-health");
  // `key` is the stable English routing string passed to onKPIClick (page.tsx matches
  // on these); `label` is the translated display string. Never translate the key.
  const taskCandidates: Array<{ key: string; label: string; value: number; icon: typeof AlertTriangle; color: string; metric: DashboardMetricKey; status: DashboardReadStatus }> = [
    { key: "Pending Approvals", label: t('task.pendingApprovals'), value: pendingApprovals, icon: ClipboardCheck, color: "text-warning", metric: "pending-approvals", status: getMetricStatus("pending-approvals") },
    { key: "Collection Tasks", label: t('task.collectionTasks'), value: invoicesDue, icon: Receipt, color: "text-primary", metric: "collection-tasks", status: getMetricStatus("collection-tasks") },
    { key: "Unpaid Purchases", label: t('task.unpaidPurchases'), value: paymentsDue, icon: DollarSign, color: "text-warning", metric: "unpaid-purchases", status: getMetricStatus("unpaid-purchases") },
    { key: "Urgent Reorders", label: t('task.urgentReorders'), value: lowStockItems, icon: PackageOpen, color: "text-destructive", metric: "urgent-reorders", status: getMetricStatus("urgent-reorders") },
    { key: "Customer Follow-ups", label: t('task.customerFollowUps'), value: customersToFollowUp, icon: Users, color: "text-primary", metric: "customer-follow-ups", status: getMetricStatus("customer-follow-ups") },
    { key: "Expiring Stock Checks", label: t('task.expiringStockChecks'), value: expiringProducts, icon: Package, color: "text-destructive", metric: "expiring-stock-checks", status: getMetricStatus("expiring-stock-checks") },
  ];
  const taskList = taskCandidates.filter((task) => !isReadSuccessful(task.status) || task.value > 0)
    .toSorted((a, b) => Number(isReadSuccessful(a.status)) - Number(isReadSuccessful(b.status))
      || Number(b.metric === "pending-approvals") - Number(a.metric === "pending-approvals")
      || Number(b.metric === "urgent-reorders") - Number(a.metric === "urgent-reorders"));
  const previewCount = Math.max(3, taskList.filter(task => !isReadSuccessful(task.status)).length);
  const allAlertReadsReady = taskList.length === 0 && [
    "pending-approvals", "collection-tasks", "unpaid-purchases", "urgent-reorders", "customer-follow-ups", "expiring-stock-checks",
  ].every((metric) => {
    const status = getMetricStatus(metric as DashboardMetricKey);
    return isReadSuccessful(status);
  });

  const widgetHidden = (id: DashboardWidgetId) => hiddenWidgets.includes(id);
  // Each key number is its own card so the user can keep only what they watch daily.
  const kpiCards: Array<{ id: DashboardWidgetId; node: React.ReactNode }> = [
    ...(periodMetrics ? (selectedMetric ? [{
      id: (todaySales ? "kpi-today-sales" : "kpi-today-profit") as DashboardWidgetId,
      node: <KPICard title={periodLabel} value={range ? selectedMetric.value : "—"} readStatus={getMetricStatus(periodReadKey)}
        lastSuccessfulAt={metricLastSuccessfulAt?.[periodReadKey]} onRetry={onRetryFailedReads}
        icon={mode === "profit" ? <TrendingDown className="size-4" /> : <TrendingUp className="size-4" />}
        definition={`${periodCaption}${currencyCode ? ` · ${currencyCode}` : ""}${mode === "profit" && range && "unknownCostLines" in selectedMetric && selectedMetric.unknownCostLines ? ` · ${t("dashboard.profitTrendExcludesUnknownCost").replace("{amount}", selectedMetric.unknownCostAmount ?? "").replace("{count}", String(selectedMetric.unknownCostLines))}` : ""}`}
        onClick={() => onKPIClick?.(mode === "profit" ? "Today's Profit" : "Today's Sales")} />,
    }] : []) : [
    ...(todaySales ? [{
      id: "kpi-today-sales" as DashboardWidgetId,
      node: <KPICard tone="accent" title={t('kpi.todaySales')} value={todaySales.value} readStatus={getMetricStatus("today-sales")} lastSuccessfulAt={metricLastSuccessfulAt?.["today-sales"]} onRetry={onRetryFailedReads} trend={todaySales.trend} icon={<TrendingUp className="size-4" />} sparklineData={todaySales.sparkline} definition={definitionFor('kpi.definitionTodaySales')} onClick={() => onKPIClick?.("Today's Sales")} />,
    }] : []),
    ...(todayProfit ? [{
      id: "kpi-today-profit" as DashboardWidgetId,
      node: <KPICard title={t('kpi.todayProfit')} value={todayProfit.value} readStatus={getMetricStatus("today-profit")} lastSuccessfulAt={metricLastSuccessfulAt?.["today-profit"]} onRetry={onRetryFailedReads} trend={todayProfit.trend} icon={<TrendingDown className="size-4" />} sparklineData={todayProfit.sparkline} definition={todayProfitDefinition} onClick={() => onKPIClick?.("Today's Profit")} />,
    }] : []),
    ]),
    ...(cashFlow ? [{
      id: "kpi-cash-flow" as DashboardWidgetId,
      node: <KPICard title={t("dashboard.cashFlow")} value={cashFlow} readStatus={getMetricStatus("cash-flow")}
        lastSuccessfulAt={metricLastSuccessfulAt?.["cash-flow"]} onRetry={onRetryFailedReads}
        icon={<DollarSign className="size-4" />} definition={balancesLabel} />,
    }] : []),
    ...(inventoryValue ? [{
      id: "kpi-inventory-value" as DashboardWidgetId,
      node: <KPICard title={t('kpi.inventoryValue')} value={safeInventoryValue} readStatus={getMetricStatus("inventory-value")} lastSuccessfulAt={metricLastSuccessfulAt?.["inventory-value"]} onRetry={onRetryFailedReads} trend={inventoryValue.trend} icon={<Package className="size-4" />} definition={definitionFor('kpi.definitionInventoryValue')} definitionAlwaysVisible onClick={() => onKPIClick?.("Inventory Value")} />,
    }] : []),
    ...(outstandingReceivables ? [{
      id: "kpi-receivables" as DashboardWidgetId,
      node: <KPICard title={t('kpi.receivables')} value={safeReceivables} readStatus={getMetricStatus("receivables")} lastSuccessfulAt={metricLastSuccessfulAt?.receivables} onRetry={onRetryFailedReads} icon={<Users className="size-4" />} definition={definitionFor('kpi.definitionReceivables')} onClick={() => onKPIClick?.("Outstanding Receivables")} />,
    }] : []),
    ...(outstandingPayables ? [{
      id: "kpi-payables" as DashboardWidgetId,
      node: <KPICard title={t('kpi.payables')} value={safePayables} readStatus={getMetricStatus("payables")} lastSuccessfulAt={metricLastSuccessfulAt?.payables} onRetry={onRetryFailedReads} icon={<DollarSign className="size-4" />} definition={definitionFor('kpi.definitionPayables')} onClick={() => onKPIClick?.("Outstanding Payables")} />,
    }] : []),
    ...(lowStockAlerts ? [{
      id: "kpi-low-stock" as DashboardWidgetId,
      node: <KPICard tone="warning" title={t('kpi.lowStock')} value={safeLowStock} readStatus={getMetricStatus("low-stock")} lastSuccessfulAt={metricLastSuccessfulAt?.["low-stock"]} onRetry={onRetryFailedReads} icon={<AlertTriangle className="size-4" />} definition={definitionFor('kpi.definitionLowStock')} onClick={() => onKPIClick?.("Low Stock Alerts")} />,
    }] : []),
    ...(!isReadSuccessful(getMetricStatus("pending-approvals")) || pendingApprovals > 0 ? [{
      id: "kpi-approvals" as DashboardWidgetId,
      node: <KPICard title={t('kpi.pendingApprovals')} value={String(pendingApprovals)} readStatus={getMetricStatus("pending-approvals")} lastSuccessfulAt={metricLastSuccessfulAt?.["pending-approvals"]} onRetry={onRetryFailedReads} icon={<AlertTriangle className="size-4" />} onClick={() => onKPIClick?.("Pending Approvals")} />,
    }] : []),
    ...(ordersToday ? [{
      id: "kpi-orders-today" as DashboardWidgetId,
      node: <KPICard title={t('kpi.ordersToday')} value={ordersToday.value} icon={<Receipt className="size-4" />} onClick={() => onKPIClick?.("Orders Today")} />,
    }] : []),
    ...(customersToday ? [{
      id: "kpi-customers-today" as DashboardWidgetId,
      node: <KPICard title={t('kpi.customersToday')} value={customersToday.value} icon={<Users className="size-4" />} onClick={() => onKPIClick?.("Customers Today")} />,
    }] : []),
  ].filter((card) => !widgetHidden(card.id));

  const chartCards: Array<{ id: DashboardWidgetId; node: React.ReactNode }> = [
    // Both trend cards are always on the dashboard: with no data they
    // show their empty state instead of vanishing.
    { id: "chart-revenue" as DashboardWidgetId, node: <RevenueTrendCard data={revenueData ?? []} formatValue={formatChartValue} /> },
    { id: "chart-profit" as DashboardWidgetId, node: <ProfitTrendCard data={profitData ?? []} formatValue={formatChartValue} unknownCostLines={profitUnknownCostLines} unknownCostAmount={profitUnknownCostAmount} /> },
    // The Top Products card is always on the dashboard too: with no
    // selling products it shows its empty state instead of vanishing.
    { id: "chart-top-products" as DashboardWidgetId, node: <TopProductsCard items={topProducts ?? []} periodLabel={periodToday ? t("bi.rangeThisMonth") : undefined} /> },
    // The Top Customers card is always on the dashboard too: with no
    // buying customers it shows its empty state instead of vanishing.
    { id: "chart-top-customers" as DashboardWidgetId, node: <TopCustomersCard items={topCustomers ?? []} /> },
  ].filter((chart) => !widgetHidden(chart.id));


  const renderAttention = (preview = false) => <div className="aankh-card rounded-xl border border-border bg-card p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-foreground">{t('dashboard.needsAttention')}</h2>
              {taskList.length > (preview ? 3 : previewCount) && <button type="button" className="text-sm font-semibold text-primary" aria-expanded={preview ? undefined : expanded} onClick={() => preview ? openPanel("Activity") : setExpanded(!expanded)}>
                {!preview && expanded ? t("dashboard.done") : t("dashboard.viewAll")}
              </button>}
            </div>
            <p className="sr-only">{t('dashboard.needsAttentionHint')}</p>
            {taskList.length === 0 ? (
              <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">{t('dashboard.noAlerts')}</p>
            ) : (
              <div className="overview-tasks">
                {taskList.slice(0, preview ? 3 : expanded ? taskList.length : previewCount).map((task) => {
                  const stateLabel = task.status === "failed" ? t('dashboard.unavailable') : task.status === "loading" ? ui('loading') : task.status === "not-loaded" ? t('dashboard.notLoaded') : String(task.value);
                  const TaskIcon = task.icon;
                  const content = <>
                    <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted"><TaskIcon className={cn("size-5", task.color)} /></span>
                    <span className="min-w-0 flex-1 break-words text-sm font-semibold text-foreground">{task.label}</span>
                    <span className="text-end text-sm font-semibold tabular-nums text-muted-foreground">{stateLabel}</span>
                  </>;
                  return isReadSuccessful(task.status) ? (
                    <button key={task.key} type="button" onClick={() => onKPIClick?.(task.key)} className={cn("flex min-h-11 items-center gap-2.5 rounded-lg border border-border p-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2", task.key === "Pending Approvals" ? "hover:bg-warning/10" : "hover:bg-primary/10")}>{content}<ChevronRight className="size-4 rtl:rotate-180" /></button>
                  ) : (
                    <div key={task.key} className="flex min-h-11 flex-wrap items-center gap-2.5 rounded-lg border border-border p-2 text-start">
                      {content}
                      {(task.status === "failed" || task.status === "not-loaded") && onRetryFailedReads && <button type="button" onClick={onRetryFailedReads} className="min-h-11 rounded-md px-2 text-xs font-semibold text-primary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('dashboard.retry')}</button>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>;
  type Card = { id: DashboardWidgetId; node: React.ReactNode; width: "full" | "half" | "metric"; label?: string };
  const cards: Card[] = [
    ...(setupContent ? [{ id: "setup-import" as const, node: setupContent, width: "full" as const }] : []),
    ...(quickSaleContent ? [{ id: "quick-sale" as const, node: quickSaleContent, width: "full" as const }] : []),
    ...(exportContent ? [{ id: "business-records-export" as const, node: exportContent, width: "half" as const }] : []),
    { id: "quick-actions", node: <QuickActions onAction={onQuickAction} />, width: "full" },
    ...kpiCards.map(card => ({ ...card, width: "metric" as const })),
    ...chartCards.map(card => ({ ...card, width: "half" as const })),
    ...(recentActivities.length || exportActivity ? [{ id: "recent-activity" as const, node: <RecentActivity activities={recentActivities} onViewAll={onViewAllActivity} onExport={exportActivity && range ? () => exportActivity(range) : undefined} />, width: "full" as const }] : []),
    ...(aiInsight ? [{ id: "ai-insight" as const, node: <AIInsightCard {...aiInsight} />, width: "full" as const }] : []),
    ...((taskList.length > 0 || allAlertReadsReady) ? [{ id: "needs-attention" as const, node: renderAttention(), width: "half" as const }] : []),
    { id: "business-health", node: <BusinessHealthCard score={healthScore} metrics={healthMetrics} readStatus={effectiveHealthReadStatus} lastSuccessfulAt={healthLastSuccessfulAt ?? metricLastSuccessfulAt?.["business-health"]} onRetry={onRetryFailedReads} />, width: "half" },
    ...(smartModules.length ? [{ id: "smart-modules" as const, node: (<div className="space-y-2">
            <h2 className="text-sm font-semibold text-foreground">{t('dashboard.businessOverview')}</h2>
            <div className="overview-grid">
              {smartModules.map((m) => (
                <SmartModule key={m.id} sectionId={m.id} title={m.title} summary={m.summary} badge={m.badge} badgeColor={m.badgeColor} onOpen={m.onOpen} readStatus={m.readStatus} lastSuccessfulAt={m.lastSuccessfulAt}>
                  {m.children}
                </SmartModule>
              ))}
            </div>
          </div>), width: "full" as const }] : []),
    ...droppedCards.map(card => ({ ...card, width: "half" as const })),
  ];
  const orderedCards = cards.filter(card => !widgetHidden(card.id) && (!restricted || card.id.startsWith("kpi-") && !["kpi-approvals"].includes(card.id))).toSorted((a, b) => {
    const rank = (id: DashboardWidgetId) => { const index = widgetOrder.indexOf(id); return index < 0 ? widgetOrder.length : index; };
    return rank(a.id) - rank(b.id);
  });
  const visibleIds = orderedCards.map(card => card.id);

  const controls = periodMetrics && (
    <div className="overview-controls">
      <label className="grid gap-1 text-sm">
        <span className="sr-only">{t("sell.invoiceGen.periodHeading")}</span>
        <select className={periodControl} value={savedPeriod.period} onChange={event => updatePeriod({ period: event.target.value as DashboardPeriod })}>
          {Object.entries(periodLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {savedPeriod.period === "custom" && <>
        <label className="grid gap-1 text-sm">{t("records.startDate")}<input type="date" className={periodControl} value={savedPeriod.start} onChange={event => updatePeriod({ start: event.target.value })} /></label>
        <label className="grid gap-1 text-sm">{t("records.endDate")}<input type="date" className={periodControl} min={savedPeriod.start || undefined} value={savedPeriod.end} onChange={event => updatePeriod({ end: event.target.value })} /></label>
      </>}
      {todaySales && todayProfit && <div role="group" aria-label={t("dashboard.businessOverview")} className="flex rounded-lg bg-muted p-1">
        {(["sales", "profit"] as const).map(option => <button key={option} type="button" aria-pressed={mode === option} className={cn(periodControl, mode === option && "border-primary bg-primary text-primary-foreground")} onClick={() => updatePeriod({ mode: option })}>
          {option === "sales" ? t("sell.salesColumn") : t("sell.profit")}
        </button>)}
      </div>}
    </div>
  );
  const hero = periodMetrics && orderedCards.find(card => card.id === "kpi-today-sales" || card.id === "kpi-today-profit");
  const trend = mode === "profit" ? profitData : revenueData;
  const showTrend = !restricted && range && isReadSuccessful(getMetricStatus(periodReadKey))
    && !widgetHidden(mode === "profit" ? "chart-profit" : "chart-revenue");
  const balances = orderedCards.filter(card => ["kpi-receivables", "kpi-payables", "kpi-cash-flow", "kpi-inventory-value"].includes(card.id));
  // Full detail preserves the saved widget order. The compact summary groups balances to bound its height.
  const grouped = !customizingWidgets && balances.length > 0 &&
    balances.every((card, i) => orderedCards.indexOf(card) === orderedCards.indexOf(balances[0]) + i);
  function widget(card: Card, preview = false) {
    const index = orderedCards.indexOf(card);
    return <DashboardWidget key={card.id} id={card.id} label={card.label} customizing={customizingWidgets} onRemove={onRemoveWidget}
      onMove={onMoveWidget ? direction => onMoveWidget(card.id, direction, visibleIds) : undefined}
      moveUpDisabled={index === 0} moveDownDisabled={index === orderedCards.length - 1}
      className={cn("dashboard-cell", card === hero ? "overview-hero" : "dashboard-cell-" + card.width)}>
      {card === hero && controls}
      {preview && card.id === "recent-activity"
        ? <RecentActivity activities={recentActivities.slice(0, 3)} onViewAll={() => openPanel("Activity")} onExport={exportActivity && range ? () => exportActivity(range) : undefined} />
        : preview && card.id === "needs-attention" ? renderAttention(true) : card.node}
      {card === hero && showTrend && trend?.length ? <OverviewTrend key={mode} data={trend} format={formatChartValue}
        label={mode === "profit" ? t("dashboard.profitTrend") : t("dashboard.revenueTrend")} /> : null}
    </DashboardWidget>;
  }
  const balancesNode = (preview = false) => <section key="balances" className="overview-balances aankh-card" data-definitions={preview ? false : showDefinitions}>
    <div className="flex justify-between gap-2">
      <h2 className="font-semibold">{balancesLabel}</h2>
      <button type="button" aria-label={t("dashboard.todayBalancesHint")} aria-expanded={preview ? undefined : showDefinitions}
        className="flex items-center justify-center gap-2 text-xs text-body" onClick={() => preview ? openPanel("Overview") : setShowDefinitions(!showDefinitions)}>
        {currencyCode}<Info className="size-4" />
      </button>
    </div>
    <div className="grid grid-cols-2">{balances.map(card => widget(card,preview))}</div>
  </section>;
  const renderCards = (list: Card[], preview = false) => list.map(card => {
    if ((!grouped && !preview) || !balances.includes(card)) return widget(card, preview);
    return card === balances[0] ? balancesNode(preview && desktop) : null;
  });
  const hasWidget = (id: DashboardWidgetId) => orderedCards.some(card => card.id === id);
  const primaryIds = new Set<DashboardWidgetId>(["needs-attention", "quick-actions", "recent-activity"]);
  const summaryCards = orderedCards.filter(card => card === hero || balances.includes(card) || primaryIds.has(card.id))
    .filter(card => desktop || card === hero || balances.includes(card) || card.id === "needs-attention");
  // The summary is deliberately bounded. Full cards, read states, controls,
  // saved order, hidden widgets, and dropped section cards remain available
  // in the detail panels — not cloned for an invisible second dashboard.
  const detailsFor = (panel: DashboardPanel) => orderedCards.filter(card => panel === "All widgets" || cardPanel(card.id) === panel);
  const detailLink = (label: string, panel: DashboardPanel, icon?: React.ReactNode) =>
    <button type="button" onClick={() => openPanel(panel)} className="v3-detail-link flex w-full min-w-0 items-center gap-2 rounded-lg border border-border bg-card px-3 text-start text-sm font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
      {icon}<span className="min-w-0 flex-1">{label}</span><ChevronRight className="size-4 shrink-0 rtl:rotate-180" />
    </button>;
  const insightsSummary = <section className="v3-insights-summary aankh-card rounded-xl border border-border bg-card p-4">
    <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">{navigationText("Insights",language)} &amp; {navigationText("Tools",language)}</h2>
      <button type="button" className="text-xs font-semibold text-primary" onClick={() => openPanel("Insights")}>{t("dashboard.viewAll")}</button></div>
    {hasWidget("ai-insight") && aiInsight && <button type="button" onClick={() => openPanel("Insights")} className="v3-insight-preview flex w-full items-center gap-2 rounded-lg bg-primary-light p-2 text-start focus-visible:ring-2 focus-visible:ring-ring">
      <Sparkles className="size-5 shrink-0 text-primary" /><span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-primary">{t("dashboard.aiRecommendation")}</span><span className="line-clamp-2 text-xs text-foreground">{aiInsight.insight}</span></span><ChevronRight className="size-4 shrink-0 rtl:rotate-180" />
    </button>}
    {hasWidget("business-health") && detailLink(t("dashboard.businessHealth"), "Insights", <TrendingUp className="size-4 text-primary" />)}
    <div className="grid grid-cols-2 gap-2">
      {hasWidget("chart-top-products") && detailLink(t("dashboard.topProducts"), "Insights", <Package className="size-4 shrink-0 text-primary" />)}
      {hasWidget("chart-top-customers") && detailLink(t("dashboard.topCustomers"), "Insights", <Users className="size-4 shrink-0 text-primary" />)}
    </div>
    {detailLink(navigationText("Tools",language), "Tools")}
  </section>;
  const mobileTabs = compact && <div className="v3-mobile-tabs" role="group" aria-label={navigationText("Navigation and workspace",language)}>
    {dashboardPanels.map(panel => { const Icon = panelIcons[panel]; return <button key={panel} type="button" aria-pressed={mobilePanel === panel || (mobilePanel === "All widgets" && panel === "Overview")} onClick={() => selectMobilePanel(panel)}><Icon className="size-4" />{navigationText(panel,language)}</button>; })}
  </div>;

  return (
    <div className={cn("aankh-dashboard mx-auto w-full max-w-[1440px]", compact && "dashboard-v3-compact")}>
      <header className="flex flex-wrap items-start justify-between gap-2 sm:items-center sm:gap-3">
        <DashboardWidget id="greeting" customizing={customizingWidgets} onRemove={onRemoveWidget} className="min-w-0 flex-1 basis-full sm:basis-auto">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight leading-tight text-foreground font-heading">
            {t("dashboard.businessOverview")}<span className="sr-only"> · {greeting}, <bdi>{userName}</bdi></span>
          </h1>
          <p className="text-sm text-light-text mt-0.5">{dateStr}</p>
        </DashboardWidget>
        {onToggleCustomize && (
          <button
            type="button"
            onClick={onToggleCustomize}
            aria-pressed={customizingWidgets}
            className={cn(
              "workspace-edit-home inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              customizingWidgets
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-muted",
            )}
          >
            {customizingWidgets ? <Check aria-hidden="true" className="size-4 shrink-0" /> : <SquarePen aria-hidden="true" className="size-4 shrink-0" />}
            <span>{customizingWidgets ? t('dashboard.done') : t('dashboard.editHome')}</span>
          </button>
        )}
      </header>
        {onQuickSale && <button type="button" onClick={onQuickSale} className="overview-sale aankh-action flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Receipt className="size-4" />{t('dashboard.quickSaleTitle')}</button>}

      {!hero && controls}
      {mobileTabsOutlet === undefined ? mobileTabs : mobileTabsOutlet && createPortal(mobileTabs, mobileTabsOutlet)}
      <h2 id="dashboard-today-heading" className="sr-only">{t('dashboard.todayBalances')}</h2>
      {compact ? <>
        {desktop || mobilePanel === "Overview" ? <>
          <div className="dashboard-grid v3-summary-grid" data-definitions={showDefinitions}>
            {renderCards(summaryCards, true)}
            {desktop && insightsSummary}
          </div>
          <div className="v3-detail-nav flex flex-wrap items-center justify-end gap-2">
            <button type="button" className="text-xs font-semibold text-primary" onClick={() => openPanel("All widgets")}>{navigationText("All widgets",language)}</button>
          </div>
        </> : <>
          {mobilePanel === "All widgets" && <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="text-sm font-semibold">{navigationText("All widgets", language)}</h2>
            <button type="button" className="min-h-11 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-primary focus-visible:ring-2 focus-visible:ring-ring" onClick={() => selectMobilePanel("Overview")}>{navigationText("Back to overview", language)}</button>
          </div>}
          <div className="dashboard-grid v3-full-grid">{renderCards(detailsFor(mobilePanel))}</div>
        </>}
        {desktop && detailPanel && <dialog ref={detailDialog} className="v3-detail-dialog rounded-xl border border-border bg-card text-foreground" aria-label={navigationText(detailPanel,language)} onCancel={event => { event.preventDefault(); closePanel(); }} onClick={event => { if (event.target === event.currentTarget) closePanel(); }}>
          <div className="v3-detail-content">
            <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card p-4">
              <h2 className="text-lg font-semibold">{navigationText(detailPanel,language)}</h2>
              <button type="button" className="workspace-icon-button" aria-label={t("common.close")} onClick={closePanel}><X className="size-5" /></button>
              <div className="flex w-full flex-wrap gap-2">
                {[...dashboardPanels, "All widgets" as const].map(panel => <button type="button" key={panel} aria-pressed={detailPanel === panel} onClick={() => { setDetailPanel(panel); detailDialog.current?.scrollTo({ top: 0 }); }} className={cn("rounded-lg border border-border px-3 text-sm", detailPanel === panel && "bg-primary text-primary-foreground")}>{navigationText(panel,language)}</button>)}
              </div>
            </header>
            <div className="dashboard-grid v3-full-grid p-4">{renderCards(detailsFor(detailPanel))}</div>
          </div>
        </dialog>}
      </> : <div className="dashboard-grid">{renderCards(orderedCards)}</div>}
    </div>
  );
}
