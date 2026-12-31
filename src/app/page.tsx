Warning: truncated output (original token count: 436902)
... 699030 bytes omitted ...

"use client";

import { entryNavigationHandlers, focusNextEntryField } from "@/components/invoices/entry-navigation";
import { PhoneWithCode } from "@/components/customers/PhoneWithCode";
import { initKeyboardModality, wasLastInputKeyboard } from "@/lib/keyboard-modality";
import { ConversionPauseBanner } from "@/components/regional/ConversionPauseBanner";
import { extractMapsPin, isGoogleMapsShortLink } from "@/lib/maps/maps-pin";
import { useRegional } from "@/components/regional/RegionalProvider";
import { navigationLabel } from "@/lib/regional/navigation";
import { dropGroupedNavigationItem, moveGroupedNavigationItem } from "@/lib/dashboard/navigation-groups";
import type { MessageKey } from "@/lib/regional/messages";
import { allPages } from "@/lib/supabase/all-pages";
import { highlightSearchMatches, rankSearchResults, rankSearchResultsWithTiers, type SearchRankFields } from "@/lib/products/search-rank";
import { ProductCatalogState, ProductCatalogErrorBanner } from "@/components/products/ProductCatalogState";
import { CatalogIdentity, CatalogTable } from "@/components/products/CatalogPresentation";
import { CustomerCatalogState, CustomerCatalogErrorBanner } from "@/components/customers/CustomerCatalogState";
import { InvoiceLineNavigation } from "@/components/invoices/InvoiceLineNavigation";
import { enteredInvoiceLines } from "@/lib/invoices/entry-lines";
import { POSReceipt, POSReceiptPreview, type Receipt } from "@/components/sales/POSReceipt";
import TemplateCustomizer from "@/components/print/TemplateCustomizer";
import { SEEDED_WALK_IN_CUSTOMER_NAME, buildAtomicSaleReceipt, buildOfflineSaleReceipt } from "@/lib/print/retail-receipt";
import { fillWhatsAppTemplate, firstWhatsAppLink, parseWhatsAppNumber } from "@/lib/share/whatsapp";
import { formatAvailableStock } from "@/lib/products/stock-display";
import { RetailPOS, type CounterSale } from "@/components/sales/RetailPOS";
import { MiniTabBar } from "@/components/sales/MiniTabBar";
import { SalesWorkspaceNav } from "@/components/sales/SalesWorkspaceNav";
import {
  MINI_TABS_LIMIT,
  emptyMiniTabSale,
  loadMiniTabs,
  miniTabCurrencyStatus,
  miniTabsStorageKey,
  newMiniTab as createMiniTab,
  restampEmptyMiniTabs,
  type MiniTab,
  type MiniTabsStore,
} from "@/lib/sales/mini-tabs";
import type { HeldCounterSale } from "@/lib/sales/held-sales";
import { QuickAddCustomerDialog, type QuickAddCustomerFields } from "@/components/sales/QuickAddCustomerDialog";
import { validateSaleDraft } from "@/lib/sales/sale-draft";
import { buildRetailDrawerSummary } from "@/lib/sales/retail-summary";
import { calculateSaleAmounts, calculateSaleLineDiscountAmount, hasAllowedPrecision, resolveSaleCashReceived, roundMoney, SALE_MONEY_DECIMAL_PLACES, SALE_QUANTITY_DECIMAL_PLACES } from "@/lib/sales/sale-amounts";
import { QUEUE_CHANGED_EVENT, clearQueueNotices, createAtomicSale, drainPendingSalesQueue, readPendingAtomicSale, readPendingSalesQueue, readQueueNotices, reconcilePendingAtomicSale, type PendingSale } from "@/lib/sales/atomic-sale-client";
import { loadOfflineCustomers, loadOfflineProducts, saveOfflineCustomers, saveOfflineProducts } from "@/lib/offline/offline-store";
import { loadHistoryMirror, saveHistoryMirror } from "@/lib/offline/history-mirror";
import { editLocalCustomerRow, getLocalCustomersBackend, newLocalCustomerCreateRow, notifyLocalCustomersChanged, type LocalCustomerRow } from "@/lib/offline/local-customers";
import { WALK_IN_CUSTOMER_NAME, ensureWalkInCustomerSeed, mergeLocalCustomersWithWalkInSeed, walkInCustomerRecord } from "@/lib/offline/walk-in-customer";
import { LOCAL_PURCHASES_CHANGED_EVENT, getLocalPurchasesBackend, newLocalPurchaseRow, notifyLocalPurchasesChanged, type LocalPurchaseRow } from "@/lib/offline/local-purchases";
import { LOCAL_SUPPLIERS_CHANGED_EVENT, editLocalSupplierRow, getLocalSuppliersBackend, mergeLocalSuppliers, newLocalSupplierCreateRow, notifyLocalSuppliersChanged, type LocalSupplierRow } from "@/lib/offline/local-suppliers";
import { getLocalReturnsBackend, isPendingReturnHistoryId, mergePendingPurchaseReturnItems, mergePendingPurchaseReturns, mergePendingSalesReturnItems, mergePendingSalesReturns, newLocalReturnRow, notifyLocalReturnsChanged, pendingReturnRequestKey, type LocalReturnRow } from "@/lib/offline/local-returns";
import { getLocalPaymentsBackend, isPendingPaymentHistoryId, mergePendingCustomerAllocations, mergePendingCustomerPayments, mergePendingSupplierAllocations, mergePendingSupplierPayments, newLocalPaymentRow, newLocalVoidRow, notifyLocalPaymentsChanged, type LocalPaymentRow } from "@/lib/offline/local-payments";
import { getLocalExpensesBackend, mergePendingExpenses, newLocalExpenseRow, notifyLocalExpensesChanged, type LocalExpenseRow } from "@/lib/offline/local-expenses";
import { isPendingPurchaseHistoryId, mergePendingPurchases, pendingPurchaseToItems } from "@/lib/purchases/pending-purchase-history";
import { deriveOfflineCustomerBalance } from "@/lib/offline/customer-balance-offline";
import { isPendingHistoryId, mergePendingHistory } from "@/lib/sales/pending-history";
import { retrySyncIssue, startSilentSyncEngine } from "@/lib/offline/sync-engine";
import { SYNC_ISSUES_CHANGED_EVENT, getSyncIssuesBackend, openSyncIssues, type SyncIssue } from "@/lib/offline/sync-issues";
import { desktopBackupBridge, exportDesktopBackup, restoreDesktopBackup } from "@/lib/offline/backup";
import { SyncIssuesPanel } from "@/components/sales/SyncIssuesPanel";
import {
  clearIdentityCache,
  identityCacheForUser,
  isDesktopApp,
  isIdentityCacheExpired,
  isNetworkError,
  readIdentityCache,
  readIdentityCacheAsync,
  saveIdentityCache,
  type CachedIdentity,
} from "@/lib/offline/identity-cache";
import { shouldRunProvision } from "@/lib/offline/desktop-provision";
import { computeCreditAllocationsByTransaction, computeReturnedValueBySalesTransaction, summarizeCustomerCredit } from "@/lib/sales/returns-offset";
import type { CustomerCreditRow } from "@/lib/accounting/customer-credit-read";
import { pickerCustomersFromVisible, visibleCustomersForActor } from "@/lib/sales/visible-customers";
import { creditBalanceTimeline } from "@/lib/sales/credit-balance";
import { formatProductsSummary, getPaymentStatusBadgeKind, getSalesPaymentStatusKind, paymentStatusBadgeClass } from "@/lib/history/payment-status";
import { excludeVoidedPayments, historyAmountsForPayment, isVoidedPayment } from "@/lib/payments/voided-payments";
import { computeFifoInventoryValuation, FIFO_VALUATION_CUTOVER } from "@/lib/inventory/valuation";
import { BarcodeInput } from "@/components/invoices/BarcodeInput";
import { useScannerCapture } from "@/components/invoices/scanner-capture";
import { addBarcodeLine, addScannedLine } from "@/lib/invoices/barcode";
import { createScanSubmitter, hasExactBarcodeMatch, isBarcodeShaped, type ScanSubmitter } from "@/lib/invoices/scan-submit";
import { applyRecentLinePrice } from "@/lib/invoices/recent-price";
import { createPurchase, shouldParkPurchaseSaveError } from "@/lib/purchases/client";
import type { PurchaseItemRecord } from "@/lib/purchases/repositories/purchase-repository";
import { browserCreateAttempt, requestBrowserCreateApproval, type BrowserCreateAttempt } from "@/lib/identity/browser-create-approval";
import { isCreateApprovalReceipt } from "@/lib/identity/create-approval-receipt";
import {
  correctOutstandingBalance,
  createPaymentAttemptKey,
  editPaymentAtomic,
  isUncertainPaymentError,
  reconcileOutstandingBalances,
  submitPaymentAtomic,
  voidPaymentAtomic,
  type ReconcileRow,
} from "@/lib/payments/submit-payment";
import { computePurchaseReturnValueByReturnId, computeReturnedValueByPurchaseTransaction, isPayablePurchasePaymentType, netPurchaseInvoiceAllocation, paidAtEntryCreditForPurchase, payableBySupplierId } from "@/lib/purchases/returns-offset";
import { buildReturnPrefillLines } from "@/lib/returns/prefill";
import { cancelPurchaseReturnAtomic, cancelSalesReturnAtomic } from "@/lib/returns/cancel-return";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent as ReactChangeEvent, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { salesTools, hasSalesTool, configureSalesTools, type SalesTool } from "@/lib/sales/access";
import { wizardLanding, wizardSaleToolAllowed, wizardSectionAllowed, type WorkspaceAccess } from "@/lib/identity/workspace-access";
import { staffSaleOutcome } from "@/lib/sales/staff-sale-gate";
import { noSaleOutcome, parseDrawerNoSaleStaffAllowed, type NoSaleReasonCode } from "@/lib/sales/drawer-gate";
import { drawerEventTypeForReturn, drawerEventTypeForSale, kickDrawer, type DrawerEventType } from "@/lib/print/drawer";
import { readDrawerSettings } from "@/lib/print/drawer-settings";
import { createDrawerEventRecorder, DRAWER_EVENTS_TABLE, readDrawerOutbox, type DrawerEventRow } from "@/lib/print/drawer-events";
import { connectDrawerSerial, connectDrawerUsb, createBrowserDrawerTransports } from "@/lib/print/drawer-transport";
import { readSellMode, writeSellMode } from "@/lib/sales/sell-mode";
import { buildSalesInvoicePreviewRowsHtml } from "@/lib/sales/sales-invoice-preview";
import { buildPurchaseInvoicePreviewRowsHtml } from "@/lib/purchases/purchase-invoice-preview";
import { buildSalesOrderPreviewRowsHtml } from "@/lib/sales/sales-order-preview";
import { buildSalesReturnPreviewRowsHtml } from "@/lib/sales/sales-return-preview";
import { buildPurchaseOrderPreviewRowsHtml } from "@/lib/purchases/purchase-order-preview";
import { buildPurchaseReturnPreviewRowsHtml } from "@/lib/purchases/purchase-return-preview";
import { ProductSearchSelect } from "@/components/invoices/ProductSearchSelect";
import { SearchSuggestField } from "@/components/search/SearchSuggestField";
import { buildCustomerSuggestionData, buildProductSuggestionData, orderCrossTypeSuggestions, pinSelectedFirst } from "@/components/search/suggestion-items";
import type { SuggestionStatus } from "@/components/search/SuggestionPopover";
import { MyPendingSales } from "@/components/salesman/MyPendingSales";
import { MySalesPerformance } from "@/components/salesman/MySalesPerformance";
import { withSessionRetry } from "@/lib/supabase/session-retry";
import { Bell, X, Package as CatalogPackageIcon, Shapes as CatalogCategoryIcon, Tags as CatalogBrandIcon } from "lucide-react";
import type { SaveFeedback } from "@/components/settings/SaveFeedbackToast";
import { BusinessSettingsView, BusinessSettingsSaveBar } from "@/components/settings/BusinessSettingsView";
import { PaymentAccountSelect } from "@/components/settings/PaymentAccountSelect";
import { InvoiceMultiplePayment, InvoicePaymentBreakdown } from "@/components/settings/InvoiceMultiplePayment";
import { invoicePaymentText, type InvoicePaymentPart } from "@/lib/payments/invoice-payment-parts";
import { SplitPaymentRows, newSplitRow, storeSplitRow, restoreSplitRow, saleSplitParts, type SplitRow } from "@/components/settings/SplitPaymentRows";
import { type PostingSelection } from "@/features/business-settings/payment-posting";
import { checkPendingSplitBeforeSinglePayment, prepareSplitPayment, savedPaymentSelection, submitSplitPayment } from "@/lib/payments/submit-split-payment";
import { PaymentAccountButtons } from "@/components/settings/PaymentAccountButtons";
import BusinessLocationMapPicker from "@/components/settings/BusinessLocationMapPicker";
import { buildDrawerPayload, buildProfilePayload, parseSettingsHash, settingsHash, settingsSnapshotDirty, type SettingsPage } from "@/features/business-settings/settings-route";
import { ensureOrganizationClaimInSession } from "@/lib/supabase/session-claim";
import { cloudFetch, cloudFetchAi, fetchStaffMe, provisionViaCloud, CloudTimeoutError, CLOUD_APPROVE_TIMEOUT_MS, CLOUD_WRITE_TIMEOUT_MS } from "@/lib/desktop/cloud-endpoint";
import { readJsonBody } from "@/lib/tradeos/safe-json";
import { isAmbiguousDraftFailure, waitForDraftOutcome } from "@/lib/sales/draft-review-outcome";
import { DashboardLayout, DashboardView, StaffDashboardView, EmployeeLiveTracking, DashboardCustomizePanel, DashboardWidget, SectionSummaryCard, SetupImportPrompt, type SectionSummary } from "@/components/dashboard";
import { RecordHistoryPanel } from "@/components/sales/RecordHistoryPanel";
import SaleHistoryViews from "@/components/sales/SaleHistoryViews";
import { useDashboardOrder } from "@/lib/preferences/use-dashboard-order";
import { cn } from "@/lib/utils";
import { useSetupCompletion } from "@/lib/setup/use-setup-completion";
import { SETUP_BANNER_RETENTION_DAYS, hasSetupBannerRetired, rememberSetupBannerRetired } from "@/lib/setup/setup-progress";
import { useDashboardWidgets } from "@/lib/preferences/use-dashboard-widgets";
import { DASHBOARD_SECTION_DRAG_TYPE, dashboardSectionCardDefinition, dashboardSectionWidgetId } from "@/lib/dashboard/section-cards";
import { DashboardReadTracker, dashboardReadSources, deriveDashboardMetricLastSuccessAt, deriveDashboardMetricStates, emptyDashboardSourceStates, runDashboardSourceRead, shouldRetryAuthForNotLoadedReads, type DashboardReadSource } from "@/lib/dashboard/data-read-state";
import { loadDashboardExpenses } from "@/lib/dashboard/expenses-loader";
import { businessHealthCashFlowStatus, businessHealthProfitMarginStatus, getBusinessHealthScore } from "@/lib/dashboard/health";
import { buildAssistantKpiBlock, salesLineCogsInMainUnits } from "@/lib/ai/assistant-kpi-block";
import { formatAiMoney } from "@/lib/ai/ai-money";
import { buildProfitTrendData, buildRevenueTrendData, profitLineContribution } from "@/lib/dashboard/trends";
import { activityDay, dashboardRange, inDashboardRange, type DashboardRange } from "@/lib/dashboard/period";
import { exportBusinessActivityCsv } from "@/lib/dashboard/business-records-export";
import { buildTopProductRows, previousPeriodRange, topProductLineNetRevenue } from "@/lib/dashboard/top-products";
import { buildTopCustomerRows } from "@/lib/dashboard/top-customers";
import { dashboardAiInsightKind } from "@/lib/dashboard/ai-insight";
import { smartModuleRows, urgentReorderRows } from "@/lib/dashboard/smart-modules";
import { countExpiringStockChecks, isUnpaidPurchase, matchesPurchasePaymentFilter, NEEDS_ATTENTION_OUTSTANDING_PAYMENT_FILTER, NEEDS_ATTENTION_URGENT_REORDER_FILTER, reorderRecommendationMatchesFilter, taskFilterForNeedsAttentionTile, taskMatchesTypeFilter } from "@/lib/dashboard/needs-attention";
import { accumulateVoiceTranscript, aiSectionKind, floatingAiDestination, voiceListenEndOutcome, voiceListenStartDecision, voiceOperatorCleanupOnLeave, type VoiceRecognitionResult } from "@/lib/ai/voice-operator";
import { AI_ALERT_SYNC_SAVE_KIND_LABEL, SHOWN_AI_ALERT_STATUSES, loadConfirmedVoidPartyId, paymentVoidAlertSync, shouldRegenerateAiAlertsAfterSave, staleAiAlertUpdateTarget, type AiAlertSyncSave } from "@/lib/ai/ai-alert-sync";
import { buildCustomerLedger } from "@/lib/ai/customer-ledger";
import { buildSupplierLedger } from "@/lib/ai/supplier-ledger";
import { loadRawBusinessData } from "@/lib/brain/supabase-loader";
import { broadcastAiAlertsInvalidated, subscribeAiAlertsInvalidated } from "@/lib/ai/ai-alert-sync-broadcast";
import { dayKeyedAlertEntityId } from "@/lib/ai/ai-alert-entity-ids";
import { aiAlertDedupeKey, buildActiveAiAlertKeySet, filterNewAlertCandidates } from "@/lib/ai/ai-alert-dedupe";
import { aiAlertThresholdsRelative } from "@/lib/ai/ai-alert-thresholds";
import { formatVisibleAiAlertsContext, rankVisibleAiAlerts } from "@/lib/ai/ai-alert-presentation";
import { buildRecentActivities } from "@/lib/dashboard/recent-activity";
import { acquireBrowserLocation, getBrowserLocationErrorMessage } from "@/lib/location/browser-geolocation";
import { getGateway } from "@/lib/conversation";
import { bootstrapOrganizationData } from "@/lib/brain/supabase-loader";
import { getBusinessBrain } from "@/lib/brain";
import { chatWithBusinessBrain, buildChatResponse, SERVER_CHAT_UNREACHABLE_ERROR } from "@/lib/ai/server-chat";
import type { ChatResponse } from "@/lib/conversation";
import type { ChatContext } from "@/hooks/useAIChat";
import { version as appVersion } from "../../package.json";
import { AIAssistant } from "@/components/ai/AIAssistant";
import { AiPage, AiQueryPanel, type AiQueryMetric } from "@/components/ai/AiPage";
import { AiVoiceOperator } from "@/components/ai/AiVoiceOperator";
import {
  buildAssignableRoles,
  hasAssignableRolePermission,
  isAssignableRoleId,
  type CustomRoleInput,
} from "@/lib/identity/assignable-roles";
import RoleManagement from "@/components/identity/RoleManagement";
import EffectiveAccess from "@/components/identity/EffectiveAccess";
import { labelForGrantKey } from "@/lib/identity/feature-registry";
import PermissionMatrix from "@/components/identity/PermissionMatrix";
import SessionManagement from "@/components/identity/SessionManagement";
import LoginLockoutPanel from "@/components/identity/LoginLockoutPanel";
import AuditLogPanel from "@/components/identity/AuditLogPanel";
import { SetupReview } from "@/components/import-export/SetupReview";
import { BusinessRecordsExport } from "@/components/dashboard/BusinessRecordsExport";
import { DashboardQuickSaleWidget } from "@/components/dashboard/DashboardQuickSaleWidget";
import ImportWizard from "@/components/inventory/ImportWizard";
import InventoryCards from "@/components/inventory/InventoryCards";
import ImportExportSection from "@/components/import-export/ImportExportSection";
import SetupImportHub from "@/components/import-export/SetupImportHub";
import LoadFormGenerator from "@/components/sales/LoadFormGenerator";
import SalesInvoiceGenerator from "@/components/sales/SalesInvoiceGenerator";
import { DailyColumns, MixBar, RankedBars } from "@/components/sales/SalesReportCharts";
import EmployeeSettingsHub from "@/components/employees/EmployeeSettingsHub";
import { employeeDisplayName } from "@/lib/identity/employee-card";
import NotificationCenter from "@/components/fsm/NotificationCenter";
import { BELL_NOTIFICATION_LIMIT, getVisibleNotifications, type VisibleNotification } from "@/lib/notifications/visible-notifications";
import TerritoriesManager from "@/components/fsm/TerritoriesManager";
import RoutesManager from "@/components/fsm/RoutesManager";
import LiveTrackingView from "@/components/fsm/LiveTrackingView";
import HistoricalRecords from "@/components/import-export/HistoricalRecords";
import { customerScope, validCollection } from "@/lib/sales/customer-accounts";
import { LedgerCard } from "@/components/LedgerCard";
import { CustomerDirectory } from "@/components/customers/CustomerDirectory";
import { control as profileControl } from "@/components/employees/CardControls";
import CustomerHistory, { useAccounts } from "@/components/sales/CustomerHistory";
import {
  aiAssistantExampleCommands,
  aiAssistantRoadmapItems,
  defaultSecurityChecks,
  deploymentManualChecklistItems,
  marketAffectedAreaOptions,
  marketCategoryOptions,
  marketConfidenceOptions,
  marketImpactDirectionOptions,
  marketImpactLevelOptions,
  marketImportQueueExampleChips,
  marketIntelligenceExampleChips,
  marketIntelligenceStatusOptions,
  mobileReadinessItems,
  mobileRoadmapItems,
  navigationItems,
  legacyEmployeeSections,
  sectionPermissionGroups,
  sectionPermissionMap,
  isOwnerOnlySection,
  taskPriorities,
  taskPriorityLabels,
  taskStatuses,
  taskTypeLabels,
  taskTypes,
} from "@/lib/tradeos/constants";
import {
  addDaysToDateInputValue,
  calculateDistanceMeters,
  downloadCsv,
  escapeHtml,
  formatBooksMoney,
  formatDate,
  formatDateTime,
  formatQuantity,
  formatStockQty,
  getActiveBooksCurrency,
  getActiveTimeZone,
  getDateOnly,
  getMonthRange,
  getUsableTimestamp,
  isDateInRange,
  setActiveBooksCurrency,
  setActiveTimeZone,
  toDateInputValue,
} from "@/lib/tradeos/formatters";
import { buildSupplierExportRows } from "@/lib/suppliers/export";
import { computeSuppliersSummary, allocateOldestDueFirst, ledgerPeriod, dueDateOf } from "@/lib/suppliers/summary";
import {
  supplierCreditSummary,
  supplierOverLimitSummary,
  validateSupplierCreditFields,
} from "@/lib/suppliers/display";
import { calendarDayOfRecord } from "@/lib/regional/dates";
import { resolveBooksCurrency } from "@/lib/books/currency";
import { languages, parseCurrencyCookie, parseLanguageCookie, parseTimeZone, type Currency, type Language } from "@/lib/regional/settings";
import type {
  AiActionDraft,
  AiActionMessage,
  AiAlert,
  AiBusinessQueryLog,
  AiBusinessQueryResult,
  AiDailyBriefing,
  AiVoiceOperatorMessage,
  AiVoiceOperatorSession,
  AuditLog,
  Brand,
  Category,
  Customer,
  Employee,
  MarketAiAnalysis,
  MarketIntelligenceItem,
  MarketImportQueueItem,
  MarketNewsSource,
  NewPurchaseExpenseReminder,
  NotificationItem,
  Product,
  PurchaseLine,
  PurchaseOrder,
  PurchaseOrderItem,
  PurchaseReturn,
  PurchaseReturnItem,
  PurchaseTransaction,
  SalesOrder,
  SalesOrderItem,
  SalesReturn,
  SalesReturnItem,
  SalesTransaction,
  SectionId,
  SecurityCheck,
  CurrentLocationSnapshot,
  StaffDutySession,
  StaffLocationPoint,
  StaffPermission,
  StaffPermissionKey,
  StaffProfile,
  Supplier,
  SupplierLedgerDisplayEntry,
  SupplierLedgerEntry,
  SupplierPurchasePaymentAllocation,
  Task,
  TaskSuggestion,
} from "@/lib/tradeos/types";
import { isValidUuid, normalizeOptionalUuid, safeNumber, safeTextOrNull } from "@/lib/tradeos/validators";
import {
  hasSubunit,
  quantityToMainUnits,
  subunitPriceFromMain,
  unitLabelFor,
  type UnitMode,
} from "@/lib/tradeos/units";
import {
  validateProductInput,
  validateBrandName,
  validateCategoryName,
} from "@/lib/products/validation";
import { validateAdjustmentInput } from "@/lib/inventory/validation";
import {
  buildInventorySnapshots,
  estimatedDaysLeftFor,
  formatMovementChange,
  getBatchBreakdown,
  isAdjustmentType,
  movementLabel,
  productInsightsStatusFor,
  queryLedger,
  reorderTableStatusFor,
  stockStatusFor,
} from "@/lib/inventory/service";
import {
  PURCHASE_PAYMENT_TYPE_DEFAULT,
  PURCHASE_PAYMENT_TYPE_OPTIONS,
  validatePurchaseOrderInput,
  validateReceiveQuantities,
  validatePurchaseReturnInput,
} from "@/lib/purchases/validation";
import {
  validateSalesOrderInput,
  validateSalesReturnInput,
} from "@/lib/sales/validation";
import {
  generatePurchaseInvoiceWithClient,
  generatePurchaseOrderWithClient,
  generateSalesOrderWithClient,
  generateSalesReturnInvoiceWithClient,
  generatePurchaseReturnInvoiceWithClient,
  generateSalesInvoice,
  generateSalesReturnInvoice,
  generatePurchaseReturnInvoice,
} from "@/lib/invoices/invoice-number-service";
import type { InventoryTransaction } from "@/lib/inventory/types";

type TradeOsSpeechRecognitionEvent = {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: {
        transcript: string;
      };
    };
  };
};

type TradeOsSpeechRecognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((event: TradeOsSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error?: string; message?: string }) => void) | null;
  onend: (() => void) | null;
};

type TradeOsSpeechRecognitionConstructor = new () => TradeOsSpeechRecognition;

type TradeOsSpeechWindow = Window & {
  SpeechRecognition?: TradeOsSpeechRecognitionConstructor;
  webkitSpeechRecognition?: TradeOsSpeechRecognitionConstructor;
};

type PurchaseListSort = "date_desc" | "date_asc" | "number" | "supplier" | "status";

interface PurchaseListFilters {
  search: string;
  supplierId: string;
  dateFrom: string;
  dateTo: string;
  status: string;
  productId: string;
  batch: string;
  sort: PurchaseListSort;
}

const DEFAULT_PURCHASE_LIST_FILTERS: PurchaseListFilters = {
  search: "",
  supplierId: "all",
  dateFrom: "",
  dateTo: "",
  status: "all",
  productId: "all",
  batch: "",
  sort: "date_desc",
};

const PURCHASE_INVOICE_STATUS_OPTIONS = [
  { value: "pending", label: "Expense review pending" },
  { value: "no_additional_expense", label: "No additional expense" },
  { value: "expenses_added", label: "Expenses added" },
  { value: "review_later", label: "Review later" },
];

const PURCHASE_INVOICE_PAYMENT_OPTIONS = [
  { value: "paid", label: "Paid" },
  { value: "partially_paid", label: "Partially paid" },
  { value: "unpaid", label: "Unpaid" },
  // "outstanding" is the union the Unpaid Purchases tile counts —
  // remaining > 0, i.e. unpaid OR partially paid. The plain "unpaid"
  // value would drop partially paid rows, so the tile's deep link
  // needs this value for the arrival list to match the tile's count.
  { value: "outstanding", label: "Outstanding" },
  { value: "returned", label: "Returned" },
];

// Sales History payment-status filter options, mirroring the purchase
// filter. Values are the sales badge kinds (paid / partial / unpaid /
// overdue / returned) so the filter compares the same value the row
// badge renders — a fully returned sale matches "returned" and never
// "paid". Labels come from salesPaymentLabelByValue in the component
// (sell.statusPaid / sell.statusPartial / sell.statusOverdue /
// buy.statusUnpaid / buy.returnedLabel); no new translation keys.
const SALES_INVOICE_PAYMENT_OPTIONS = [
  { value: "paid", label: "Paid" },
  { value: "partial", label: "Partial" },
  { value: "unpaid", label: "Unpaid" },
  { value: "overdue", label: "Overdue" },
  { value: "returned", label: "Returned" },
];

const PURCHASE_ORDER_STATUS_OPTIONS = [
  { value: "ordered", label: "Ordered" },
  { value: "partial", label: "Partially received" },
  { value: "received", label: "Received" },
  { value: "cancelled", label: "Cancelled" },
];

const PURCHASE_RETURN_STATUS_OPTIONS = [
  { value: "confirmed", label: "Confirmed" },
  { value: "cancelled", label: "Cancelled" },
];

const PURCHASE_LIST_SORT_OPTIONS: { value: PurchaseListSort; label: string }[] = [
  { value: "date_desc", label: "Newest first" },
  { value: "date_asc", label: "Oldest first" },
  { value: "number", label: "Number (A-Z)" },
  { value: "supplier", label: "Supplier (A-Z)" },
  { value: "status", label: "Status (A-Z)" },
];

async function authorizedFetch(input: string, init: RequestInit = {}): Promise<Response> {
  // The session can be momentarily absent right after sign-in or a navigation
  // (the browser client is still restoring it from storage), so a bare
  // getSession() is not treated as "signed out": re-read once after a short
  // pause and, if the token is still missing, attempt one refresh before the
  // request goes out. A request that still has no token goes out
  // unauthenticated and the API answers 401, exactly as before.
  let token = (await supabase.auth.getSession()).data.session?.access_token ?? null;
  if (!token) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    token = (await supabase.auth.getSession()).data.session?.access_token ?? null;
  }
  if (!token) {
    try {
      const { data } = await supabase.auth.refreshSession();
      token = data.session?.access_token ?? null;
    } catch {
      // ignore — the request below will carry no token and the API 401s
    }
    if (!token) {
      token = (await supabase.auth.getSession()).data.session?.access_token ?? null;
    }
  }
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}

// Dashboard overview amounts are books amounts, formatted in the
// books currency like every other surface. There is no display
// currency conversion any more: a stale display cookie must never
// divide or relabel a books amount (the old formatCurrency path did
// exactly that in the pre-snap window). Module-level (not a
// render-scope closure): a closure here tripped the React Compiler's
// preserve-manual-memoization check on an unrelated memo.
function formatDashboardMoney(value: unknown, known = true) {
  return known ? formatBooksMoney(value) : "…";
}

// AI Insight freshness label — module-level (not a render-scope closure):
// the formatter reads the live clock (Date.now()), which the React
// Compiler's purity check flags when it lives in a render-scope closure.
// The card shows when its underlying data was produced — the alert row's
// own created_at for the alert branch, the last successful products read
// for the low-stock fallback. A rule-based alert has no confidence to
// show, so no % is rendered anywhere. The two branches tell different
// truths and use different keys: an alert was GENERATED at its created_at,
// while the fallback insight rests on products data last UPDATED at the
// products read time.
const aiGeneratedLabelKeys = {
  justNow: 'dashboard.aiGeneratedJustNow',
  minAgo: 'dashboard.aiGeneratedMinAgo',
  hoursAgo: 'dashboard.aiGeneratedHoursAgo',
  daysAgo: 'dashboard.aiGeneratedDaysAgo',
} as const;
const aiDataUpdatedLabelKeys = {
  justNow: 'dashboard.aiDataUpdatedJustNow',
  minAgo: 'dashboard.aiDataUpdatedMinAgo',
  hoursAgo: 'dashboard.aiDataUpdatedHoursAgo',
  daysAgo: 'dashboard.aiDataUpdatedDaysAgo',
} as const;
type AiInsightLabelKeys = typeof aiGeneratedLabelKeys | typeof aiDataUpdatedLabelKeys;
function formatAiInsightLabel(timestamp: string | null | undefined, keys: AiInsightLabelKeys, t: (key: MessageKey) => string): string | undefined {
  if (!timestamp) return undefined;
  const labelledAt = new Date(timestamp).getTime();
  if (Number.isNaN(labelledAt)) return undefined;
  const elapsedMs = Date.now() - labelledAt;
  if (elapsedMs < 0) return t(keys.justNow);
  const minutes = Math.floor(elapsedMs / 60000);
  if (minutes < 1) return t(keys.justNow);
  if (minutes < 60) return t(keys.minAgo).replace('{minutes}', String(minutes));
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t(keys.hoursAgo).replace('{hours}', String(hours));
  const days = Math.floor(hours / 24);
  return t(keys.daysAgo).replace('{days}', String(days));
}

// Overselling warning rows for the sale form (warn only, never a block).
// Module-level with explicit parameters: a render-scope IIFE/closure here
// made the React Compiler bail out of Home, which surfaced as new
// preserve-manual-memoization lint errors plus extra warnings (PR #71).
function computeOversellWarnings(
  lines: readonly { product_id: string | null; quantity: string; bonus?: string; unit_mode?: UnitMode }[],
  products: readonly { id: string | number; name: string; units_per_pack?: number | null; current_stock?: number | null }[],
): { name: string; qty: number; available: number }[] {
  const requested = new Map<string, { name: string; qty: number; available: number }>();
  for (const line of lines) {
    if (!line.product_id) continue;
    const product = products.find((p) => String(p.id) === String(line.product_id));
    if (!product) continue;
    const qty = quantityToMainUnits((Number(line.quantity) || 0) + (Number(line.bonus) || 0), line.unit_mode ?? "main", product.units_per_pack);
    const cur = requested.get(String(product.id));
    requested.set(String(product.id), cur
      ? { name: cur.name, qty: cur.qty + qty, available: cur.available }
      : { name: product.name, qty, available: product.current_stock != null ? safeNumber(product.current_stock) : 0 });
  }
  return [...requested.values()].filter((r) => r.qty > r.available);
}

function useInvoiceCustomerOptions(
  pickerCustomers: readonly Customer[],
  customers: readonly Customer[],
  selectedCustomerId: string | null,
) {
  return useMemo(
    () => buildInvoiceCustomerOptions(pickerCustomers, customers, selectedCustomerId),
    [pickerCustomers, customers, selectedCustomerId],
  );
}

function buildInvoiceCustomerOptions(
  pickerCustomers: readonly Customer[],
  customers: readonly Customer[],
  selectedCustomerId: string | null,
): { id: string; label: string }[] {
  const options = pickerCustomers.map((customer) => ({ id: customer.id, label: [customer.customer_name, customer.shop_name, customer.phone].filter(Boolean).join(" — ") }));
  // A just-created/selected customer must stay visible even if a
  // refetch has not caught up — otherwise the field looks empty.
  const selected = selectedCustomerId ? customers.find((c) => String(c.id) === String(selectedCustomerId)) : undefined;
  if (selected && !options.some((o) => String(o.id) === String(selected.id))) {
    return [{ id: selected.id, label: [selected.customer_name, selected.shop_name, selected.phone].filter(Boolean).join(" — ") }, ...options];
  }
  return options;
}

function useNextInvoicePreview(sales: readonly SalesTransaction[]) {
  return useMemo(() => {
    let max = 0;
    for (const tx of sales) {
      const match = /^S-(\d+)$/.exec(String(tx.invoice_number ?? ""));
      if (match) max = Math.max(max, Number(match[1]));
    }
    return max > 0 ? `S-${String(max + 1).padStart(6, "0")}` : null;
  }, [sales]);
}

export default function Home() {
  const router = useRouter();
  const { t, language, setCurrency, setLanguage } = useRegional();
  // Auth-guard error lines, translated once per render and reused by the
  // 60+ handlers below (keeps the t() calls out of the handler bodies).
  const orgNotLoadedMessage = t('page.orgNotLoaded');
  const orgNotLoadedErrorMessage = t('page.orgNotLoadedError');
  const orgNotLoadedActionTemplate = t('page.orgNotLoadedAction');
  const profileNotLoadedMessage = t('page.profileNotLoaded');
  const staffProfileNotLoadedMessage = t('page.staffProfileNotLoaded');
  // Option-label maps: codes stay English (comparisons, filters, stored
  // values); only the displayed label is translated. The CSV export sites
  // keep using the English maps (creditPolicyLabels, module arrays).
  const taskStatusLabelMap: Record<string, string> = {
    pending: t('page.taskStatusPending'),
    in_progress: t('page.taskStatusInProgress'),
    completed: t('page.taskStatusCompleted'),
    cancelled: t('page.taskStatusCancelled'),
  };
  const creditPolicyLabelMap: Record<string, string> = {
    cash_only: t('page.creditCashOnly'),
    limit_only: t('page.creditLimitOnly'),
    days_only: t('page.creditDaysOnly'),
    limit_and_days: t('page.creditLimitAndDays'),
    unrestricted: t('page.creditUnrestricted'),
  };
  const marketCategoryLabelByValue: Record<string, string> = {
    cooking_oil_ghee: t('page.marketCatCookingOilGhee'),
    sugar: t('page.marketCatSugar'),
    wheat_flour: t('page.marketCatWheatFlour'),
    rice: t('page.marketCatRice'),
    pulses: t('page.marketCatPulses'),
    spices: t('page.marketCatSpices'),
    beverages: t('page.marketCatBeverages'),
    dairy: t('page.marketCatDairy'),
    fuel_transport: t('page.marketCatFuelTransport'),
    packaging: t('page.marketCatPackaging'),
    currency_imports: t('page.marketCatCurrencyImports'),
    taxes_policy: t('page.marketCatTaxesPolicy'),
    weather_agriculture: t('page.marketCatWeatherAgriculture'),
    general_fmcg: t('page.marketCatGeneralFmcg'),
  };
  const marketImpactLabelByValue: Record<string, string> = {
    price_up: t('page.marketImpactPriceUp'),
    price_down: t('page.marketImpactPriceDown'),
    supply_shortage: t('page.marketImpactSupplyShortage'),
    supply_improvement: t('page.marketImpactSupplyImprovement'),
    demand_up: t('page.marketImpactDemandUp'),
    demand_down: t('page.marketImpactDemandDown'),
    neutral: t('page.marketImpactNeutral'),
  };
  const marketLevelLabelByValue: Record<string, string> = {
    low: t('page.marketLevelLow'),
    medium: t('page.marketLevelMedium'),
    high: t('page.marketLevelHigh'),
    critical: t('page.marketLevelCritical'),
  };
  const marketConfLabelByValue: Record<string, string> = {
    low: t('page.marketConfLow'),
    medium: t('page.marketConfMedium'),
    high: t('page.marketConfHigh'),
  };
  const marketStatusLabelByValue: Record<string, string> = {
    active: t('page.marketStatusActive'),
    watching: t('page.marketStatusWatching'),
    archived: t('page.marketStatusArchived'),
  };
  const urgencyLabelByValue: Record<string, string> = {
    "Very High": t('page.marketUrgencyVeryHigh'),
    High: t('page.marketUrgencyHigh'),
    Medium: t('page.marketUrgencyMedium'),
    Low: t('page.marketUrgencyLow'),
    Monitor: t('page.marketUrgencyMonitor'),
  };
  const payStatusLabelMap: Record<string, string> = {
    Paid: t('page.payStatusPaid'),
    Overdue: t('page.payStatusOverdue'),
    "Payment Pending": t('page.payStatusPending'),
  };
  const paymentMethodLabelMap: Record<string, string> = {
    cash: t('money.cash'),
    bank: t('money.bank'),
    card: t('money.card'),
    other: t('money.cheque'),
  };
  const expenseTypeLabelMap: Record<string, string> = {
    "Purchase Transport": t('page.expPurchaseTransport'),
    "Sales Delivery": t('page.expSalesDelivery'),
    Fuel: t('page.expFuel'),
    "Vehicle Rent": t('page.expVehicleRent'),
    "Loading/Unloading": t('page.expLoading'),
    Salary: t('page.expSalary'),
    Electricity: t('page.expElectricity'),
    "Shop/Warehouse Rent": t('page.expShopRent'),
    "Food/Travel": t('page.expFoodTravel'),
    Maintenance: t('page.expMaintenance'),
    Other: t('page.expOther'),
  };
  const marketCategoryOptionsT = marketCategoryOptions.map((option) => ({ ...option, label: marketCategoryLabelByValue[option.value] ?? option.label }));
  const marketImpactDirectionOptionsT = marketImpactDirectionOptions.map((option) => ({ ...option, label: marketImpactLabelByValue[option.value] ?? option.label }));
  const marketImpactLevelOptionsT = marketImpactLevelOptions.map((option) => ({ ...option, label: marketLevelLabelByValue[option.value] ?? option.label }));
  const marketConfidenceOptionsT = marketConfidenceOptions.map((option) => ({ ...option, label: marketConfLabelByValue[option.value] ?? option.label }));
  const marketIntelligenceStatusOptionsT = marketIntelligenceStatusOptions.map((option) => ({ ...option, label: marketStatusLabelByValue[option.value] ?? option.label }));
  const [activeSection, setActiveSection] = useState<SectionId>("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [printPreviewTitle, setPrintPreviewTitle] = useState("");
  const [printPreviewHtml, setPrintPreviewHtml] = useState("");
  const [isPrintPreviewOpen, setIsPrintPreviewOpen] = useState(false);
  const [reorderRecommendationFilter, setReorderRecommendationFilter] = useState("all");
  const [reorderRecommendationSearch, setReorderRecommendationSearch] = useState("");
  const [name, setName] = useState("");
  const [unitType, setUnitType] = useState("");
  const [subunitType, setSubunitType] = useState("");
  const [unitsPerPack, setUnitsPerPack] = useState("");
  const [minimumStockLevel, setMinimumStockLevel] = useState("");
  const [reorderLevel, setReorderLevel] = useState("");
  const [trackBatch, setTrackBatch] = useState(false);
  const [trackExpiry, setTrackExpiry] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [brandNameState, setBrandName] = useState("");
  const [brandMessage, setBrandMessage] = useState<string | null>(null);
  const [brandError, setBrandError] = useState<string | null>(null);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandsLoading, setBrandsLoading] = useState(false);

  const [categoryNameState, setCategoryName] = useState("");
  const [parentCategoryId, setParentCategoryId] = useState<string | null>(null);
  const [categoryOversellingPolicy, setCategoryOversellingPolicy] = useState("inherit");
  const [categoryMessage, setCategoryMessage] = useState<string | null>(null);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);

  const [selectedBrandId, setSelectedBrandId] = useState<string | null>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [archivingProductId, setArchivingProductId] = useState<string | null>(null);
  const [productSearch, setProductSearch] = useState("");
  // Record chosen from the Products suggestion panel, pinned first in the
  // ranked list. Cleared when the query is edited or the scope changes.
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [productEditorOpen, setProductEditorOpen] = useState(false);
  const [productToView, setProductToView] = useState<Product | null>(null);
  const [productSku, setProductSku] = useState("");
  const [productBarcode, setProductBarcode] = useState("");
  const [productLastPurchasePrice, setProductLastPurchasePrice] = useState("");
  const [productDefaultPurchasePrice, setProductDefaultPurchasePrice] = useState("");
  const [productSellingPrice, setProductSellingPrice] = useState("");
  const [productIsActive, setProductIsActive] = useState(true);
  const [productOversellingPolicy, setProductOversellingPolicy] = useState("inherit");
  // Current Stock at creation (2026-10-26): optional opening stock typed
  // in the Add Product form. Create-only — editing never rewrites stock.
  const [productCurrentStock, setProductCurrentStock] = useState("");
  // Focus signal for the Add Product barcode box (bumped after a save or
  // cancel so the next product's scan starts there without a click).
  const [productBarcodeFocusSignal, setProductBarcodeFocusSignal] = useState(0);
  // Where a barcode scan/Enter advances to: the walk reaches the barcode
  // box twice — first as the scan entry (then Name), later after SKU
  // (then Unit Type). Reset on every form reset.
  const productBarcodeNextRef = useRef<"name" | "unitType">("name");

  const brandNameById = useMemo(() => new Map(brands.map((brand) => [brand.id, brand.name])), [brands]);
  const categoryNameById = useMemo(() => new Map(categories.map((category) => [category.id, category.name])), [categories]);

  const filteredProducts = useMemo(() => {
    const ranked = !productSearch.trim()
      ? products
      : rankSearchResults(products, productSearch, (product) => ({
          name: product.name,
          sku: product.sku,
          barcode: product.barcode,
          brandName: product.brand_id ? brandNameById.get(product.brand_id) ?? null : null,
          categoryName: product.category_id ? categoryNameById.get(product.category_id) ?? null : null,
        }));
    // A record chosen from the suggestion panel keeps its identity: it is
    // pinned first even when several records share its name.
    return pinSelectedFirst(ranked, selectedProductId, (product) => String(product.id));
  }, [productSearch, products, brandNameById, categoryNameById, selectedProductId]);

  // Suggestion-panel data for the Products section search field: one pass over
  // the already-authorized product list. Tenant/role/permission filtering stays
  // with the products fetch; this only reorders for display.
  const productSuggestionData = useMemo(
    () => buildProductSuggestionData(products, brandNameById, categoryNameById, formatBooksMoney),
    [products, brandNameById, categoryNameById],
  );

  const activeProducts = useMemo(
    () => products.filter((product) => product.is_active !== false),
    [products]
  );

  // Invoice-line product selector options + rank fields, built in one pass and
  // memoized so the selector neither rebuilds nor re-ranks on parent renders.
  const invoiceProductOptions = useMemo(
    () => activeProducts.map((product) => ({
      id: String(product.id),
      label: [product.name, product.brand_id ? brandNameById.get(product.brand_id) : null, product.sku].filter(Boolean).join(" — "),
    })),
    [activeProducts, brandNameById]
  );
  const invoiceProductRankFields = useMemo(() => {
    const map = new Map<string, SearchRankFields>();
    for (const product of activeProducts) {
      map.set(String(product.id), {
        name: product.name,
        sku: product.sku,
        barcode: product.barcode,
        brandName: product.brand_id ? brandNameById.get(product.brand_id) ?? null : null,
      });
    }
    return map;
  }, [activeProducts, brandNameById]);

  const [customerName, setCustomerName] = useState("");
  const [shopName, setShopName] = useState("");
  const [customerOrganizationName, setCustomerOrganizationName] = useState("");
  const [customerContactPerson, setCustomerContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [city, setCity] = useState("");
  const [area, setArea] = useState("");
  const [address, setAddress] = useState("");
  const [shippingAddress, setShippingAddress] = useState("");
  // Exact shop location (optional): captured from the device at the shop or
  // picked on the map, saved as latitude/longitude so route pins appear
  // automatically. Strings so the fields can also be typed/pasted.
  const [customerLatitude, setCustomerLatitude] = useState("");
  const [customerLongitude, setCustomerLongitude] = useState("");
  const [customerLocationNote, setCustomerLocationNote] = useState<string | null>(null);
  const [customerLocationBusy, setCustomerLocationBusy] = useState(false);
  const [customerMapOpen, setCustomerMapOpen] = useState(false);
  const [customerType, setCustomerType] = useState("Retailer");
  const [creditPolicy, setCreditPolicy] = useState("cash_only");
  const [creditLimit, setCreditLimit] = useState("");
  const [creditDays, setCreditDays] = useState("");
  const [allowOverLimit, setAllowOverLimit] = useState(false);
  const [allowOverdueSales, setAllowOverdueSales] = useState(false);
  const [customerMessage, setCustomerMessage] = useState<string | null>(null);
  const [customerError, setCustomerError] = useState<string | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [customerSearch, setCustomerSearch] = useState("");
  // Record chosen from the Customers suggestion panel, pinned first in the
  // ranked list. Cleared when the query is edited or the scope changes.
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [customerEditingId, setCustomerEditingId] = useState<string | null>(null);
  const [viewCustomerHistoryId, setViewCustomerHistoryId] = useState<string | null>(null);
  const customerListScroll = useRef(0);
  const [customerDefault, setCustomerDefault] = useState("");
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [customerNotes, setCustomerNotes] = useState("");

  const [supplierName, setSupplierName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [supplierPhone, setSupplierPhone] = useState("");
  const [supplierWhatsapp, setSupplierWhatsapp] = useState("");
  const [supplierCity, setSupplierCity] = useState("");
  const [supplierArea, setSupplierArea] = useState("");
  const [supplierCreditLimit, setSupplierCreditLimit] = useState("");
  const [supplierCreditDays, setSupplierCreditDays] = useState("");
  const [supplierCreditPolicy, setSupplierCreditPolicy] = useState("");
  const [supplierPreferredPaymentMethod, setSupplierPreferredPaymentMethod] = useState("");
  const [supplierAllowOverLimit, setSupplierAllowOverLimit] = useState(false);
  const [supplierAllowOverdueSales, setSupplierAllowOverdueSales] = useState(false);
  const [showArchivedSuppliers, setShowArchivedSuppliers] = useState(true);
  const [showSupplierRecycleBin, setShowSupplierRecycleBin] = useState(false);
  const [supplierNotes, setSupplierNotes] = useState("");
  const [supplierMessage, setSupplierMessage] = useState<string | null>(null);
  const [supplierError, setSupplierError] = useState<string | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [suppliersLoading, setSuppliersLoading] = useState(false);
  const [supplierEditingId, setSupplierEditingId] = useState<string | null>(null);
  const [supplierSearch, setSupplierSearch] = useState("");
  const [profileSupplierId, setProfileSupplierId] = useState<string | null>(null);
  const [supplierTab, setSupplierTab] = useState<"overview" | "purchases" | "payments" | "ledger" | "expenses">("overview");
  const [addingSupplier, setAddingSupplier] = useState(false);

  const [selectedSupplierId, setSelectedSupplierId] = useState<string | null>(null);
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [purchaseLines, setPurchaseLines] = useState<PurchaseLine[]>([]);
  const [purchaseExpenseLines, setPurchaseExpenseLines] = useState<Array<{ expense_type: string; amount: string; notes: string; payee_type: string; payment_account_id: string | null }>>([]);
  // Cash vs credit (2026-11-25): the purchase form's payment-type
  // selector. "cash" means paid at entry (no payable); "credit" means
  // not yet paid (payable). Default cash — the previous behaviour was a
  // hardcoded "cash", so the default keeps every existing flow identical
  // until the user chooses credit.
  const [purchasePaymentType, setPurchasePaymentType] = useState<"cash" | "credit">(PURCHASE_PAYMENT_TYPE_DEFAULT);
  const [invoiceMessage, setInvoiceMessage] = useState<string | null>(null);
  const [invoiceError, setInvoiceError] = useState<string | null>(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [purchaseTransactions, setPurchaseTransactions] = useState<PurchaseTransaction[]>([]);
  const [purchaseLoading, setPurchaseLoading] = useState(false);
  const [newPurchaseExpenseReminder, setNewPurchaseExpenseReminder] =
    useState<NewPurchaseExpenseReminder | null>(null);
  const [purchaseExpenseStatusMessage, setPurchaseExpenseStatusMessage] = useState<string | null>(null);

  // Slice 3: the signup form that set this is deleted (dead code) — the
  // value stays "" and only serves as the last fallback in the org-name
  // chains below. Kept so those chains keep their exact behaviour.
  const [organizationName] = useState("");
  const [currentOrganization, setCurrentOrganization] = useState<any | null>(null);
  const assistantBooksCurrency = currentOrganization?.books_currency ?? currentOrganization?.regional_preferences?.accountingCurrency;
  const [businessSettingsName, setBusinessSettingsName] = useState("");
  const [businessSettingsPhone, setBusinessSettingsPhone] = useState("");
  const [businessSettingsAddress, setBusinessSettingsAddress] = useState("");
  const [businessSettingsCity, setBusinessSettingsCity] = useState("");
  // Slice 03 profile extras. Loaded by a separate select so a database
  // without the profile migration still loads/saves the core profile;
  // extras stay disabled (with an explanation) until the columns exist.
  const [businessSettingsLogoUrl, setBusinessSettingsLogoUrl] = useState("");
  const [businessSettingsWhatsapp, setBusinessSettingsWhatsapp] = useState("");
  const [businessSettingsEmail, setBusinessSettingsEmail] = useState("");
  const [businessSettingsMapsUrl, setBusinessSettingsMapsUrl] = useState("");
  const [businessSettingsLatitude, setBusinessSettingsLatitude] = useState("");
  const [businessSettingsLongitude, setBusinessSettingsLongitude] = useState("");
  // Maps pin auto-extract status: "extracted" after the link filled
  // the coordinates, "resolving" while a short share link is being
  // resolved server-side, null otherwise.
  const [mapsPinStatus, setMapsPinStatus] = useState<"extracted" | "resolving" | null>(null);
  const mapsUrlLatestRef = useRef("");
  const [businessSettingsNtn, setBusinessSettingsNtn] = useState("");
  const [businessSettingsStrn, setBusinessSettingsStrn] = useState("");
  const [profileExtrasAvailable, setProfileExtrasAvailable] = useState(true);
  const [logoUploading, setLogoUploading] = useState(false);
  const [businessSettingsDrawerNoSaleStaffAllowed, setBusinessSettingsDrawerNoSaleStaffAllowed] = useState(false);
  const [drawerEvents, setDrawerEvents] = useState<DrawerEventRow[]>([]);
  const [drawerEventsLoading, setDrawerEventsLoading] = useState(false);
  const [drawerEventTypeFilter, setDrawerEventTypeFilter] = useState("");
  const [drawerEventResultFilter, setDrawerEventResultFilter] = useState("");
  const [drawerNotice, setDrawerNotice] = useState("");
  // Books currency (Currency rework): the org's real working currency.
  // Resolved from the organization row in populateBusinessSettings; the
  // switch flow is owner-only and runs through POST /api/books/convert —
  // it is deliberately NOT part of the business-settings save payload.
  const [booksCurrency, setBooksCurrency] = useState<Currency>(() => getActiveBooksCurrency());
  const [booksCurrencyKnown, setBooksCurrencyKnown] = useState<boolean>(() => { try { const raw = typeof localStorage !== "undefined" ? localStorage.getItem("aankh:identity-cache:v1") : null; return !!(raw && JSON.parse(raw)?.booksCurrency); } catch { return false; } });
  // Live mirror of booksCurrency for callbacks with [] deps (onBrainChat):
  // reading the state there would capture the initial "PKR" forever.
  const booksCurrencyRef = useRef<Currency>(getActiveBooksCurrency());
  const formatDashboardMoneyKnown = (value: unknown) => formatDashboardMoney(value, booksCurrencyKnown);
  const [businessSettingsLoading, setBusinessSettingsLoading] = useState(false);
  const [businessSettingsError, setBusinessSettingsError] = useState<string | null>(null);
  // Save feedback toast (animated tick) — replaces the small green line
  // that was too easy to miss (Umair feedback 13 Dec).
  const [settingsToast, setSettingsToast] = useState<SaveFeedback | null>(null);
  const showSettingsToast = (kind: SaveFeedback["kind"], message: string) =>
    setSettingsToast({ id: Date.now(), kind, message });
  // Slice 01 — Business Settings hub/subpage shell. settingsLoadState
  // gates every save: a form that has not loaded the real org row (or
  // failed to) can never overwrite it with blanks/defaults (DEF-004).
  const [settingsPage, setSettingsPage] = useState<SettingsPage>("home");
  const [settingsLoadState, setSettingsLoadState] = useState<"idle" | "loading" | "ready" | "failed">("idle");
  const [settingsBaseline, setSettingsBaseline] = useState<Record<string, unknown> | null>(null);
  // Slice 02 — settings safety: server field errors, dirty mirror for
  // navigation guards (defined before the dirty helpers), save lock,
  // and an org-fetch sequence so a late response for a previous
  // organization can never populate the form.
  const [settingsFieldErrors, setSettingsFieldErrors] = useState<Record<string, string>>({});
  const settingsDirtyRef = useRef(false);
  const applyingHashRef = useRef(false);
  const settingsSaveInFlightRef = useRef(false);
  const settingsOrgFetchSeqRef = useRef(0);
  const settingsOrgIdRef = useRef<string | null>(null);
  const settingsDiscardRef = useRef<(() => void) | null>(null);
  const activeSectionRef = useRef<string>("dashboard");
  const settingsPageRef = useRef<SettingsPage>("home");
  // Slice S8 — a backup Export / Restore is in flight (desktop shell only).
  const [backupBusy, setBackupBusy] = useState(false);
  // Sunday small fix — a legacy (unstamped) backup was picked for
  // restore: the warning is shown and the user confirms explicitly.
  const [backupLegacyPending, setBackupLegacyPending] = useState(false);
  // Slice 10 — web restore (replace model, Umair 25 Dec): picked backup
  // awaiting the owner's explicit replace confirmation.
  const [webRestorePending, setWebRestorePending] = useState<{ backup: unknown; exportedAt: string; totalRows: number } | null>(null);
  const [webRestoreConfirmed, setWebRestoreConfirmed] = useState(false);
  // Audit fix 25 Dec: last 3 web backups downloaded on THIS device
  // (date, size, verified). Local record only — the files themselves
  // live wherever the owner saved them; nothing is uploaded.
  const [backupHistory, setBackupHistory] = useState<Array<{ at: string; size: number; verified: boolean }>>(() => {
    try {
      const raw = typeof window !== "undefined" ? window.localStorage.getItem("aankh-backup-history") : null;
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.slice(0, 3) : [];
    } catch { return []; }
  });
  const [currentUser, setCurrentUser] = useState<any | null>(null);
  const [authResolving, setAuthResolving] = useState(true);
  const signingOut = useRef(false);
  const expenseCreateAttempt = useRef<BrowserCreateAttempt | null>(null);
  const purchaseOrderCreateAttempt = useRef<BrowserCreateAttempt | null>(null);
  const productCreateAttempt = useRef<BrowserCreateAttempt | null>(null);
  const salesOrderCreateAttempt = useRef<BrowserCreateAttempt | null>(null);
  const [currentProfile, setCurrentProfile] = useState<any | null>(null);
  const [currentOrganizationId, setCurrentOrganizationId] = useState<string | null>(null);
  // Business Brain bootstrap: the brain singleton is only created by
  // bootstrapOrganizationData, which nothing called — so every AI surface
  // permanently rendered "Business Brain Not Ready". Track readiness in state
  // (the gateway status read during render never re-renders on its own) and
  // bootstrap once per organization.
  const [brainReady, setBrainReady] = useState(false);
  const brainBootstrapOrgRef = useRef<string | null>(null);

  // Scope key for the suggestion panels: remounts them on account or
  // organization change so old-scope queries, selections, and open popovers
  // are cleared immediately. Same-scope renders keep the key stable, so
  // drafts and other same-scope state are preserved.
  const searchScopeKey = `${currentUser?.id ?? "anon"}:${currentOrganizationId ?? "none"}`;
  useEffect(() => {
    // User/organization change: clear parent-owned search text AND selected
    // IDs. Ordinary same-user token refreshes and same-scope retries keep the
    // key stable, so drafts and same-scope state are preserved.
    setProductSearch("");
    setCustomerSearch("");
    setCustomerEditingId(null);
    setCustomerDefault("");
    setViewCustomerHistoryId(null);
    setAddingCustomer(false);
    setSelectedProductId(null);
    setSelectedCustomerId(null);
  }, [searchScopeKey]);

  // Bootstrap the Business Brain once the signed-in organization is known.
  // Guarded per organization so re-renders and token refreshes do not
  // re-load the whole business dataset; a failed attempt clears the guard so
  // a later state change can retry.
  useEffect(() => {
    if (!currentOrganizationId) {
      // Signed out / no organization: reset only if a bootstrap had run.
      if (brainBootstrapOrgRef.current) {
        brainBootstrapOrgRef.current = null;
        setBrainReady(false);
      }
      return;
    }
    const organizationNameForBrain = currentOrganization?.name ?? businessSettingsName;
    if (!organizationNameForBrain) return;
    if (brainBootstrapOrgRef.current === currentOrganizationId) return;
    brainBootstrapOrgRef.current = currentOrganizationId;
    let cancelled = false;
    void (async () => {
      const result = await bootstrapOrganizationData(
        supabase,
        currentOrganizationId,
        organizationNameForBrain,
        currentProfile?.full_name ?? currentProfile?.display_name ?? currentProfile?.email ?? currentUser?.email ?? "",
      );
      if (cancelled) return;
      setBrainReady(result.success || getGateway().getStatus().ready);
      if (!result.success && brainBootstrapOrgRef.current === currentOrganizationId) {
        brainBootstrapOrgRef.current = null;
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentOrganizationId, currentOrganization?.name, businessSettingsName]);

  // Headings that "View all" focuses to reveal the full ranked list.
  const productsListHeadingRef = useRef<HTMLHeadingElement>(null);
  const customersListHeadingRef = useRef<HTMLHeadingElement>(null);
  const [dashboardSourceStates, setDashboardSourceStates] = useState(emptyDashboardSourceStates);
  const dashboardReadTrackerRef = useRef<DashboardReadTracker | null>(null);
  if (!dashboardReadTrackerRef.current) dashboardReadTrackerRef.current = new DashboardReadTracker(setDashboardSourceStates);
  // Product catalog loading is derived from the shared read-state tracker (not a
  // local boolean) so a stale fetch can never clear the loading flag of a newer
  // one, and failures are distinguishable from an empty catalog.
  const productsReadStatus = dashboardSourceStates.products.status;
  const customersReadStatus = dashboardSourceStates.customers.status;
  const productsLoading = productsReadStatus === "loading" || productsReadStatus === "not-loaded";
  const profileLoadRequestRef = useRef(0);
  const authCheckRequestRef = useRef(0);
  // Last auth user id checkAuthUser resolved. The auth-state listener uses it
  // to re-resolve the profile only when the signed-in user actually changes.
  const lastResolvedAuthUserIdRef = useRef<string | null>(null);
  const dashboardAccountIdRef = useRef<string | null>(null);
  const paymentVoidAlertSyncQueue = useRef(Promise.resolve());
  const [authError, setAuthError] = useState<string | null>(null);
  // HYBRID must-have 2 (Slice 1): provision succeeded but the org claim is
  // missing — the dashboard must not render with zero data.
  const [workspaceBlocked, setWorkspaceBlocked] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskType, setTaskType] = useState("general");
  const [taskPriority, setTaskPriority] = useState("medium");
  const [taskStatus, setTaskStatus] = useState("pending");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [taskNotes, setTaskNotes] = useState("");
  const [selectedTaskCustomerId, setSelectedTaskCustomerId] = useState("");
  const [selectedTaskSupplierId, setSelectedTaskSupplierId] = useState("");
  const [selectedTaskProductId, setSelectedTaskProductId] = useState("");
  const [selectedTaskPurchaseId, setSelectedTaskPurchaseId] = useState("");
  const [selectedTaskSaleId, setSelectedTaskSaleId] = useState("");
  const [taskLoading, setTaskLoading] = useState(false);
  const [taskMessage, setTaskMessage] = useState<string | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [taskFilter, setTaskFilter] = useState("all");
  const [taskSearch, setTaskSearch] = useState("");
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [auditLogSearch, setAuditLogSearch] = useState("");
  const [auditLogEntityFilter, setAuditLogEntityFilter] = useState("all");
  const [auditLogActionFilter, setAuditLogActionFilter] = useState("all");
  const [auditLogDateFrom, setAuditLogDateFrom] = useState("");
  const [auditLogDateTo, setAuditLogDateTo] = useState("");
  const [expandedAuditLogIds, setExpandedAuditLogIds] = useState<Record<string, boolean>>({});
  const [staffProfiles, setStaffProfiles] = useState<StaffProfile[]>([]);
  const [staffPermissions, setStaffPermissions] = useState<StaffPermission[]>([]);
  const [selfStaffPermission, setSelfStaffPermission] = useState<StaffPermission | null>(null);
  const [workspaceAccess, setWorkspaceAccess] = useState<WorkspaceAccess | null>(null);
  const [selfStaffPermissionLoaded, setSelfStaffPermissionLoaded] = useState(false);
  const [selfEmployee, setSelfEmployee] = useState<Employee | null>(null);
  const [staffPermissionsLoaded, setStaffPermissionsLoaded] = useState(false);
  const [staffPermissionMessage, setStaffPermissionMessage] = useState<string | null>(null);
  const [staffPermissionError, setStaffPermissionError] = useState<string | null>(null);
  const [selectedStaffProfileId, setSelectedStaffProfileId] = useState("");
  const [staffProfileDrafts, setStaffProfileDrafts] = useState<
    Record<string, { display_name: string; role: string; is_active: boolean }>
  >({});
  // Custom roles the org defined, fetched from GET /api/identity/roles.
  // The staff Role dropdown offers the built-in staffRoles plus these,
  // so a custom role can be assigned to a staff member. Until the fetch
  // lands the dropdown falls back to built-in roles only.
  const [assignableCustomRoles, setAssignableCustomRoles] = useState<CustomRoleInput[]>([]);
  // Tombstone for custom roles deleted in this session (mirrors the one
  // in RoleManagement): the post-delete refetch can return a stale list
  // that still contains the deleted role, so deleted ids are filtered
  // out of every refetch result until a reload, when the server data is
  // fresh again.
  const deletedAssignableRoleIdsRef = useRef<Set<string>>(new Set());
  const [staffSectionDraft, setStaffSectionDraft] = useState<string[]>([]);
  // Per-action payment permissions (phase 17 columns). The draft mirrors the
  // selected staff member's stored booleans; owners always have full
  // payment access through the gate, so their draft is forced to all true.
  type StaffPaymentActionKey =
    | "can_create_customer_payments"
    | "can_edit_customer_payments"
    | "can_void_customer_payments"
    | "can_create_supplier_payments"
    | "can_edit_supplier_payments"
    | "can_void_supplier_payments";
  const staffPaymentActionKeys: StaffPaymentActionKey[] = [
    "can_create_customer_payments",
    "can_edit_customer_payments",
    "can_void_customer_payments",
    "can_create_supplier_payments",
    "can_edit_supplier_payments",
    "can_void_supplier_payments",
  ];
  const [staffPaymentActionsDraft, setStaffPaymentActionsDraft] = useState<
    Record<StaffPaymentActionKey, boolean>
  >({
    can_create_customer_payments: false,
    can_edit_customer_payments: false,
    can_void_customer_payments: false,
    can_create_supplier_payments: false,
    can_edit_supplier_payments: false,
    can_void_supplier_payments: false,
  });
  const [inventoryTransactions, setInventoryTransactions] = useState<InventoryTransaction[]>([]);
  const [inventoryTransactionsLoading, setInventoryTransactionsLoading] = useState(false);
  const [inventoryTab, setInventoryTab] = useState<"dashboard" | "adjustments" | "ledger" | "import">("dashboard");
  const [adjustmentProductId, setAdjustmentProductId] = useState("");
  const [adjustmentDirection, setAdjustmentDirection] = useState<"in" | "out">("in");
  const [adjustmentQuantity, setAdjustmentQuantity] = useState("");
  const [adjustmentReason, setAdjustmentReason] = useState("");
  const [adjustmentBatchNumber, setAdjustmentBatchNumber] = useState("");
  const [adjustmentExpiryDate, setAdjustmentExpiryDate] = useState("");
  const [adjustmentSubmitting, setAdjustmentSubmitting] = useState(false);
  const [adjustmentMessage, setAdjustmentMessage] = useState<string | null>(null);
  const [adjustmentError, setAdjustmentError] = useState<string | null>(null);
  // ── Bulk Add-to-Stock (paste product lines) ────────────────────────────────
  const [bulkStockText, setBulkStockText] = useState("");
  const [bulkStockLines, setBulkStockLines] = useState<
    Array<{ productId: string; name: string; qty: string; currentStock: number; matched: boolean }>
  >([]);
  const [bulkStockSubmitting, setBulkStockSubmitting] = useState(false);
  const [bulkStockMessage, setBulkStockMessage] = useState<string | null>(null);
  const [bulkStockError, setBulkStockError] = useState<string | null>(null);
  const [ledgerMovementFilter, setLedgerMovementFilter] = useState("all");
  const [ledgerProductFilter, setLedgerProductFilter] = useState("all");
  const [ledgerSearch, setLedgerSearch] = useState("");
  const [securityChecks, setSecurityChecks] = useState<SecurityCheck[]>([]);
  const [securityCheckNotes, setSecurityCheckNotes] = useState<Record<string, string>>({});
  const [securityCheckMessage, setSecurityCheckMessage] = useState<string | null>(null);
  const [securityCheckError, setSecurityCheckError] = useState<string | null>(null);
  const [deploymentChecklistState, setDeploymentChecklistState] = useState<Record<string, boolean>>({});
  const [aiActionDrafts, setAiActionDrafts] = useState<AiActionDraft[]>([]);
  const [aiCommandText, setAiCommandText] = useState("");
  const [aiAssistantMessage, setAiAssistantMessage] = useState<string | null>(null);
  const [aiAssistantError, setAiAssistantError] = useState<string | null>(null);
  const [selectedAiDraftId, setSelectedAiDraftId] = useState("");
  const [aiDraftAnswerInputs, setAiDraftAnswerInputs] = useState<Record<string, Record<string, string>>>({});
  const [aiDraftStatusFilter, setAiDraftStatusFilter] = useState("all");
  const [aiDraftActionTypeFilter, setAiDraftActionTypeFilter] = useState("all");
  const [aiDraftSearch, setAiDraftSearch] = useState("");
  const [selectedConversationDraftId, setSelectedConversationDraftId] = useState("");
  const [aiConversationMessages, setAiConversationMessages] = useState<AiActionMessage[]>([]);
  const [aiConversationInput, setAiConversationInput] = useState("");
  const [aiConversationMessage, setAiConversationMessage] = useState<string | null>(null);
  const [aiConversationError, setAiConversationError] = useState<string | null>(null);
  const [activeMissingField, setActiveMissingField] = useState("");
  const [aiAlerts, setAiAlerts] = useState<AiAlert[]>([]);
  const visibleAiAlerts = useMemo(
    () => rankVisibleAiAlerts(aiAlerts.filter((alert) => alert.organization_id === currentOrganizationId)),
    [aiAlerts, currentOrganizationId]
  );

  // Server-routed chat (AI chat fix, 2026-11-16): the browser must never call
  // the LLM provider router directly — server-only API keys are invisible in
  // the browser, so every provider came back unconfigured and every chat
  // message failed. Route through /api/business-brain, which holds the keys
  // server-side, sending the already-loaded business context + recent turns.
  const [isVoiceAnswerListening, setIsVoiceAnswerListening] = useState(false);
  const [voiceAnswerMessage, setVoiceAnswerMessage] = useState<string | null>(null);
  const [voiceAnswerError, setVoiceAnswerError] = useState<string | null>(null);
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [voiceInputMessage, setVoiceInputMessage] = useState<string | null>(null);
  const [voiceInputError, setVoiceInputError] = useState<string | null>(null);
  const [voiceTranscriptPreview, setVoiceTranscriptPreview] = useState("");
  const speechRecognitionRef = useRef<TradeOsSpeechRecognition | null>(null);
  const [aiVoiceSessions, setAiVoiceSessions] = useState<AiVoiceOperatorSession[]>([]);
  const [aiVoiceMessages, setAiVoiceMessages] = useState<AiVoiceOperatorMessage[]>([]);
  const [selectedAiVoiceSessionId, setSelectedAiVoiceSessionId] = useState("");
  const [aiVoiceInput, setAiVoiceInput] = useState("");
  const [aiVoiceLanguage, setAiVoiceLanguage] = useState("auto");
  const [aiVoiceOperatorMessage, setAiVoiceOperatorMessage] = useState<string | null>(null);
  const [aiVoiceOperatorError, setAiVoiceOperatorError] = useState<string | null>(null);
  const [aiVoiceOperatorLoading, setAiVoiceOperatorLoading] = useState(false);
  const aiVoiceOperatorLoadingRef = useRef(false);
  const [isAiVoiceListening, setIsAiVoiceListening] = useState(false);
  const [isAiVoiceSpeaking, setIsAiVoiceSpeaking] = useState(false);
  const [aiVoiceTranscriptPreview, setAiVoiceTranscriptPreview] = useState("");
  const [aiVoiceAutoSpeak, setAiVoiceAutoSpeak] = useState(true);
  const [aiVoiceLastResponse, setAiVoiceLastResponse] = useState("");
  const [aiVoiceAutoSendEnabled, setAiVoiceAutoSendEnabled] = useState(false);
  const [aiVoiceAutoSendDelayMs, setAiVoiceAutoSendDelayMs] = useState(1500);
  const [aiVoiceAutoSendCountdown, setAiVoiceAutoSendCountdown] = useState(0);
  const [aiVoiceAutoSendTimerActive, setAiVoiceAutoSendTimerActive] = useState(false);
  const [aiVoicePendingAutoSendText, setAiVoicePendingAutoSendText] = useState("");
  const [aiVoiceSpeechCleanPreview, setAiVoiceSpeechCleanPreview] = useState("");
  const [aiVoiceHandsFreeMessage, setAiVoiceHandsFreeMessage] = useState<string | null>(null);
  const [aiVoiceHandsFreeError, setAiVoiceHandsFreeError] = useState<string | null>(null);
  const [aiVoiceActiveActionDraftId, setAiVoiceActiveActionDraftId] = useState("");
  const [aiVoiceActiveActionDraft, setAiVoiceActiveActionDraft] = useState<AiActionDraft | null>(null);
  const [aiVoiceActiveMissingField, setAiVoiceActiveMissingField] = useState("");
  const [aiVoiceActionConversationMessage, setAiVoiceActionConversationMessage] = useState<string | null>(null);
  const [aiVoiceActionConversationError, setAiVoiceActionConversationError] = useState<string | null>(null);
  const [aiVoiceAwaitingConfirmation, setAiVoiceAwaitingConfirmation] = useState(false);
  const aiVoiceRecognitionRef = useRef<TradeOsSpeechRecognition | null>(null);
  const aiVoiceUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const aiVoiceInputRef = useRef<HTMLTextAreaElement | null>(null);
  const aiVoiceAutoSendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiVoiceAutoSendIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const aiVoiceFinalTranscriptRef = useRef("");
  const aiVoiceLastAutoSentRef = useRef<{ text: string; sentAt: number }>({ text: "", sentAt: 0 });
  const notificationScope = currentProfile?.id && currentOrganizationId ? `${currentOrganizationId}:${currentProfile.id}` : "";
  const [notificationRows, setNotificationRows] = useState<{ scope: string; rows: NotificationItem[] }>({ scope: "", rows: [] });
  const [notificationReadState, setNotificationReadState] = useState<{ scope: string; ids: Set<string> }>({ scope: "", ids: new Set() });
  const [notificationLoadError, setNotificationLoadError] = useState<{ scope: string; message: string } | null>(null);
  const notificationRequest = useRef(0);
  const [saleAlert, setSaleAlert] = useState<NotificationItem | null>(null);
  const [aiDailyBriefings, setAiDailyBriefings] = useState<AiDailyBriefing[]>([]);
  const [aiBriefingMessage, setAiBriefingMessage] = useState<string | null>(null);
  const [aiBriefingError, setAiBriefingError] = useState<string | null>(null);
  const [aiBriefingLoading, setAiBriefingLoading] = useState(false);
  const [aiAlertStatusFilter, setAiAlertStatusFilter] = useState("active");
  const [aiAlertSeverityFilter, setAiAlertSeverityFilter] = useState("all");
  const [aiBusinessQuestion, setAiBusinessQuestion] = useState("");
  const [aiBusinessLanguage, setAiBusinessLanguage] = useState("auto");
  const [aiBusinessQueryMessage, setAiBusinessQueryMessage] = useState<string | null>(null);
  const [aiBusinessQueryError, setAiBusinessQueryError] = useState<string | null>(null);
  const [aiBusinessQueryLoading, setAiBusinessQueryLoading] = useState(false);
  const [aiBusinessQueryLogs, setAiBusinessQueryLogs] = useState<AiBusinessQueryLog[]>([]);
  const [aiBusinessQueryResult, setAiBusinessQueryResult] = useState<AiBusinessQueryResult | null>(null);
  const [aiQueryMetrics, setAiQueryMetrics] = useState<AiQueryMetric[]>([]);
  const [aiQueryScope, setAiQueryScope] = useState<string | null>(null);
  const [aiBusinessDateRange, setAiBusinessDateRange] = useState<{
    start: string;
    end: string;
    label: string;
    preset: string;
  }>({ start: toDateInputValue(new Date()), end: toDateInputValue(new Date()), label: t('bi.rangeToday'), preset: "today" });
  const [isAiBusinessSpeaking, setIsAiBusinessSpeaking] = useState(false);
  const [aiBusinessVoiceMessage, setAiBusinessVoiceMessage] = useState<string | null>(null);
  const [aiBusinessVoiceError, setAiBusinessVoiceError] = useState<string | null>(null);
  const [selectedAiBusinessVoiceName, setSelectedAiBusinessVoiceName] = useState("");
  const [availableSpeechVoices, setAvailableSpeechVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [aiBusinessVoiceRate, setAiBusinessVoiceRate] = useState("1.0");
  const [aiBusinessVoicePitch, setAiBusinessVoicePitch] = useState("1.0");
  const [autoReadAiBusinessAnswer, setAutoReadAiBusinessAnswer] = useState(false);
  const currentUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const [marketNewsSources, setMarketNewsSources] = useState<MarketNewsSource[]>([]);
  const [marketIntelligenceItems, setMarketIntelligenceItems] = useState<MarketIntelligenceItem[]>([]);
  const [marketImportQueueItems, setMarketImportQueueItems] = useState<MarketImportQueueItem[]>([]);
  const [marketAiAnalyses, setMarketAiAnalyses] = useState<MarketAiAnalysis[]>([]);
  const [marketIntelligenceMessage, setMarketIntelligenceMessage] = useState<string | null>(null);
  const [marketIntelligenceError, setMarketIntelligenceError] = useState<string | null>(null);
  const [marketImportQueueMessage, setMarketImportQueueMessage] = useState<string | null>(null);
  const [marketImportQueueError, setMarketImportQueueError] = useState<string | null>(null);
  const [marketAiAnalysisMessage, setMarketAiAnalysisMessage] = useState<string | null>(null);
  const [marketAiAnalysisError, setMarketAiAnalysisError] = useState<string | null>(null);
  const [marketAiAnalysisLoadingId, setMarketAiAnalysisLoadingId] = useState("");
  const [selectedAiAnalysisId, setSelectedAiAnalysisId] = useState("");
  const [marketIntelligenceSearch, setMarketIntelligenceSearch] = useState("");
  const [marketIntelligenceCategoryFilter, setMarketIntelligenceCategoryFilter] = useState("all");
  const [marketIntelligenceImpactFilter, setMarketIntelligenceImpactFilter] = useState("all");
  const [marketIntelligenceStatusFilter, setMarketIntelligenceStatusFilter] = useState("all");
  const [marketIntelligenceTab, setMarketIntelligenceTab] = useState("overview");
  const [marketIntelligenceRiskFilter, setMarketIntelligenceRiskFilter] = useState("all");
  const [marketIntelligenceOpportunityFilter, setMarketIntelligenceOpportunityFilter] = useState("all");
  const [marketIntelligenceUrgencyFilter, setMarketIntelligenceUrgencyFilter] = useState("all");
  const [marketIntelligenceAreaFilter, setMarketIntelligenceAreaFilter] = useState("all");
  const [marketIntelligenceSourceFilter, setMarketIntelligenceSourceFilter] = useState("all");
  const [marketImportQueueSearch, setMarketImportQueueSearch] = useState("");
  const [marketImportQueueStatusFilter, setMarketImportQueueStatusFilter] = useState("all");
  const [selectedMarketImportQueueId, setSelectedMarketImportQueueId] = useState("");
  const [marketTitle, setMarketTitle] = useState("");
  const [marketSummary, setMarketSummary] = useState("");
  const [marketSourceName, setMarketSourceName] = useState("");
  const [marketSourceUrl, setMarketSourceUrl] = useState("");
  const [marketCategory, setMarketCategory] = useState("");
  const [marketRelatedProductCategory, setMarketRelatedProductCategory] = useState("");
  const [marketRelatedProductId, setMarketRelatedProductId] = useState("");
  const [marketImpactDirection, setMarketImpactDirection] = useState("");
  const [marketImpactLevel, setMarketImpactLevel] = useState("");
  const [marketConfidenceLevel, setMarketConfidenceLevel] = useState("");
  const [marketAffectedArea, setMarketAffectedArea] = useState("");
  const [marketSuggestedAction, setMarketSuggestedAction] = useState("");
  const [marketNewsDate, setMarketNewsDate] = useState(toDateInputValue(new Date()));
  const [marketStatus, setMarketStatus] = useState("active");
  const [marketNewsSourceName, setMarketNewsSourceName] = useState("");
  const [marketNewsSourceType, setMarketNewsSourceType] = useState("");
  const [marketNewsSourceUrl, setMarketNewsSourceUrl] = useState("");
  const [marketNewsSourceCountry, setMarketNewsSourceCountry] = useState("Pakistan");
  const [marketNewsSourceIsActive, setMarketNewsSourceIsActive] = useState(true);
  const [marketImportSourceName, setMarketImportSourceName] = useState("");
  const [marketImportSourceUrl, setMarketImportSourceUrl] = useState("");
  const [marketImportRawTitle, setMarketImportRawTitle] = useState("");
  const [marketImportRawSummary, setMarketImportRawSummary] = useState("");
  const [marketImportRawText, setMarketImportRawText] = useState("");
  const [marketImportSuggestedCategory, setMarketImportSuggestedCategory] = useState("");
  const [marketImportSuggestedImpactDirection, setMarketImportSuggestedImpactDirection] = useState("");
  const [marketImportSuggestedImpactLevel, setMarketImportSuggestedImpactLevel] = useState("");
  const [marketImportSuggestedConfidenceLevel, setMarketImportSuggestedConfidenceLevel] = useState("");
  const [marketImportSuggestedAffectedArea, setMarketImportSuggestedAffectedArea] = useState("");
  const [marketImportSuggestedAction, setMarketImportSuggestedAction] = useState("");
  const [marketImportNotes, setMarketImportNotes] = useState("");
  const [dutySessions, setDutySessions] = useState<StaffDutySession[]>([]);
  const [locationPoints, setLocationPoints] = useState<StaffLocationPoint[]>([]);
  const [activeDutySession, setActiveDutySession] = useState<StaffDutySession | null>(null);
  const [currentDutyLocation, setCurrentDutyLocation] = useState<CurrentLocationSnapshot | null>(null);
  const [locationTrackingMessage, setLocationTrackingMessage] = useState<string | null>(null);
  const [locationTrackingError, setLocationTrackingError] = useState<string | null>(null);
  const [isTrackingLocation, setIsTrackingLocation] = useState(false);
  const [selectedStaffForLocation, setSelectedStaffForLocation] = useState("");
  const locationWatchIdRef = useRef<number | null>(null);
  const activeDutySessionIdRef = useRef<string | null>(null);
  const lastSavedLocationRef = useRef<{ latitude: number; longitude: number; capturedAt: number } | null>(null);

  const readDashboardSource = async <T,>(
    source: DashboardReadSource,
    organizationId: string,
    load: () => Promise<T[]>,
    commit: (rows: T[]) => void,
    reportError: (error: unknown) => void,
  ) => {
    const accountId = dashboardAccountIdRef.current;
    if (!accountId) return;
    await runDashboardSourceRead(dashboardReadTrackerRef.current!, source, accountId, organizationId, load, commit, reportError);
  };

  const clearDashboardSourceData = () => {
    setSalesReturns([]);
    setSalesReturnItems([]);
    setPurchaseReturns([]);
    setPurchaseReturnItems([]);
    setBrands([]);
    setCategories([]);
    setProducts([]);
    setCustomers([]);
    setSuppliers([]);
    setPurchaseTransactions([]);
    setPurchaseItems([]);
    setCustomerPayments([]);
    setCustomerPaymentAllocations([]);
    setSupplierPayments([]);
    setSupplierPaymentAllocations([]);
    setExpenses([]);
    setSalesTransactions([]);
    setSalesItems([]);
    setSalesOrders([]);
    setTasks([]);
    // Invoice/POS selections reference organization data by id. They must not
    // survive an account or organization switch: a stale line could otherwise
    // be invoiced against the newly authorized organization. (These setters are
    // declared later in this component; every call site runs after mount, so
    // the closure references are safe.)
    setSalesLines([]);
    setPurchaseLines([]); setPurchaseExpenseLines([]);
    setSelectedCustomerIdForSale(null);
    setSelectedSupplierId(null);
  };

  const invalidateDashboardSession = () => {
    profileLoadRequestRef.current += 1;
    dashboardAccountIdRef.current = null;
    dashboardReadTrackerRef.current!.invalidate();
    clearDashboardSourceData();
  };

  useEffect(() => {
    checkAuthUser();
    // Re-resolve the profile if the signed-in user changes under the app
    // (e.g. another tab signs in as a different user, or a stale session is
    // restored). Without this the rendered identity can go stale or flip to
    // the other account while the profile state still shows the first user.
    // Routine token refreshes keep the same user id and do not re-trigger.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const nextUserId = session?.user?.id ?? null;
      if (!signingOut.current && nextUserId !== lastResolvedAuthUserIdRef.current) {
        setAuthResolving(true);
        // Supabase still holds its auth lock while notifying subscribers.
        setTimeout(() => { if (!signingOut.current) void checkAuthUser(); }, 0);
      }
    });
    return () => subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!authResolving && !currentUser) router.replace("/login");
  }, [authResolving, currentUser, router]);

  // Deep-link routing: "/#section-id" opens that section directly. Used by the
  // salesman sidebar links that point staff into the main business app, e.g.
  // "/#customer-credit".
  useEffect(() => {
    const applyHash = () => {
      if (typeof window === "undefined") return;
      const hash = window.location.hash.replace(/^#/, "");
      if (!hash) return;
      applyingHashRef.current = true;
      try {
        const settingsTarget = parseSettingsHash(hash);
        if (settingsTarget) {
          handleSectionChange("business-settings", settingsTarget);
          return;
        }
        if (navigationItems.some((item) => item.id === hash) || legacyEmployeeSections.includes(hash as SectionId)) {
          if (hash === "purchases" || hash === "supplier-payments" || hash === "supplier-ledger") {
            setSupplierTab(hash === "purchases" ? "purchases" : hash === "supplier-payments" ? "payments" : "ledger");
            handleSectionChange("suppliers");
          } else {
            handleSectionChange(hash === "customer-credit" || hash === "customer-payments" ? "customers" : hash as SectionId);
          }
        }
      } finally {
        applyingHashRef.current = false;
      }
    };
    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Field-staff roles use the /salesman app
    // UNLESS they have been granted specific business sections via
    // Staff & Permissions (staff_permissions.granted_sections). Staff with
    // granted business sections may use the main app "/", where the sidebar is
    // filtered to exactly the sections they were granted.
    const role = currentProfile?.role;
    if (!currentUser || !role) return;
    if (role === "owner") return;
    // An explicit return from personal tools opens the main shell.
    // Business sections still use the active access policy.
    if (new URLSearchParams(window.location.search).get("workspace") === "main") return;
    if (!workspaceAccess) return;
    if (workspaceAccess.mode === "wizard") {
      if (wizardLanding(workspaceAccess.actions) === "/salesman") router.replace("/salesman");
      return;
    }
    const fieldStaffRoles = ["salesman", "field_officer", "collection_officer", "delivery_rider", "warehouse_staff"];
    if (!fieldStaffRoles.includes(role)) return;
    const ownPermission =
      staffPermissions.find(
        (permission) => permission.profile_id === currentProfile?.id
      ) ?? selfStaffPermission;
    const granted = ownPermission?.granted_sections ?? [];
    // Mirror canAccessSection's fallback: granted_sections is the source of
    // truth once set, but a legacy row (empty granted_sections) grants a
    // business section through its booleans. Without this the redirect
    // bounces a legacy-granted staff member to /salesman even though the
    // section gate itself would let them in.
    const legacySectionKeys = (
      Object.values(sectionPermissionMap) as Array<StaffPermissionKey | "owner_only" | undefined>
    ).filter((key): key is StaffPermissionKey => key !== undefined && key !== "owner_only");
    const hasLegacyBusinessAccess =
      granted.length === 0 && legacySectionKeys.some((key) => Boolean(ownPermission?.[key]));
    const hasBusinessAccess =
      granted.some(
        (sectionId) => sectionId !== "dashboard" && !isOwnerOnlySection(sectionId as SectionId)
      ) || hasLegacyBusinessAccess;
    // Wait until both the org-wide client fetch AND the server-side
    // /api/identity/staff/me row have resolved so we do not wrongly bounce a
    // staff member who was granted business sections.
    const permissionsResolved = staffPermissionsLoaded && selfStaffPermissionLoaded;
    if (!permissionsResolved) return;
    if (!hasBusinessAccess) {
      router.replace("/salesman");
    }
  }, [currentUser, currentProfile?.role, currentProfile?.id, staffPermissions, staffPermissionsLoaded, selfStaffPermission, selfStaffPermissionLoaded, workspaceAccess, router]);

  useEffect(() => {
    aiVoiceOperatorLoadingRef.current = aiVoiceOperatorLoading;
  }, [aiVoiceOperatorLoading]);

  useEffect(() => {
    return () => {
      if (typeof navigator !== "undefined" && locationWatchIdRef.current !== null) {
        navigator.geolocation.clearWatch(locationWatchIdRef.current);
      }
      if (speechRecognitionRef.current) {
        speechRecognitionRef.current.onresult = null;
        speechRecognitionRef.current.onerror = null;
        speechRecognitionRef.current.onend = null;
        speechRecognitionRef.current.abort?.();
      }
      if (aiVoiceRecognitionRef.current) {
        aiVoiceRecognitionRef.current.onresult = null;
        aiVoiceRecognitionRef.current.onerror = null;
        aiVoiceRecognitionRef.current.onend = null;
        aiVoiceRecognitionRef.current.abort?.();
      }
      if (aiVoiceAutoSendTimerRef.current) {
        clearTimeout(aiVoiceAutoSendTimerRef.current);
      }
      if (aiVoiceAutoSendIntervalRef.current) {
        clearInterval(aiVoiceAutoSendIntervalRef.current);
      }
      if (typeof window !== "undefined" && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;

    const loadVoices = () => {
      setAvailableSpeechVoices(window.speechSynthesis.getVoices());
    };

    loadVoices();
    window.speechSynthesis.addEventListener("voiceschanged", loadVoices);

    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
      window.speechSynthesis.cancel();
      currentUtteranceRef.current = null;
      setIsAiBusinessSpeaking(false);
    };
  }, []);

  useEffect(() => {
    const selectedPermission = staffPermissions.find(
      (permission) => permission.profile_id === selectedStaffProfileId
    );
    setStaffSectionDraft(configureSalesTools([...(selectedPermission?.granted_sections ?? [])]));
    setStaffPaymentActionsDraft({
      can_create_customer_payments: selectedPermission?.can_create_customer_payments ?? false,
      can_edit_customer_payments: selectedPermission?.can_edit_customer_payments ?? false,
      can_void_customer_payments: selectedPermission?.can_void_customer_payments ?? false,
      can_create_supplier_payments: selectedPermission?.can_create_supplier_payments ?? false,
      can_edit_supplier_payments: selectedPermission?.can_edit_supplier_payments ?? false,
      can_void_supplier_payments: selectedPermission?.can_void_supplier_payments ?? false,
    });
  }, [selectedStaffProfileId, staffPermissions, staffProfiles]);

  const fetchExpenses = async (organizationId: string | null) => {
    if (!organizationId) {
      setExpenses([]);
      return;
    }
    const accountId = dashboardAccountIdRef.current;
    if (!accountId) return;
    // Slice S7 — desktop merges the pending (unsynced) expenses
    // from the local store into the list, and reads the SQLite
    // expenses mirror when the network is gone (or the live fetch
    // fails), so an expense saved offline shows at once. A synced
    // row's `request_key` drops its pending twin, so one expense
    // never renders twice. The mirror always stores server rows
    // only. The web build keeps its live-only fetch.
    const scope = offlineCacheScope(organizationId);
    let pendingExpenses: LocalExpenseRow[] = [];
    if (scope && isDesktopApp()) {
      try {
        pendingExpenses = await getLocalExpensesBackend().list(scope);
      } catch {
        pendingExpenses = [];
      }
    }
    const mergeLocal = (rows: any[]): any[] => {
      if (!scope || !isDesktopApp()) return rows;
      try {
        return mergePendingExpenses(rows, pendingExpenses);
      } catch {
        return rows;
      }
    };
    const loadMirror = async (): Promise<any[] | null> => {
      if (!scope || !isDesktopApp()) return null;
      const mirror = await loadHistoryMirror<any>("expense", scope);
      if (mirror.rows.length === 0) return null;
      return mirror.rows;
    };
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const mirrored = await loadMirror();
      if (mirrored) {
        setExpenses(mergeLocal(mirrored));
        return;
      }
      if (pendingExpenses.length > 0) {
        setExpenses(mergeLocal([]));
        return;
      }
    }
    await loadDashboardExpenses<{ id: string | number } & Record<string, unknown>>(
      supabase,
      dashboardReadTrackerRef.current!,
      accountId,
      organizationId,
      (rows) => {
        if (scope && isDesktopApp()) void saveHistoryMirror("expense", scope, rows);
        setExpenses(mergeLocal(rows));
      },
      (error) => {
        console.error("Error fetching expenses:", error);
        // Live fetch failed: fall back to the mirror + pending rows.
        void loadMirror().then((mirrored) => {
          if (mirrored) setExpenses(mergeLocal(mirrored));
          else if (pendingExpenses.length > 0) setExpenses(mergeLocal([]));
        });
      },
    );
  };

  const fetchTasks = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setTasks([]);
      return;
    }

    await readDashboardSource(
      "tasks",
      orgId,
      async () => {
        const { data, error } = await supabase
          .from("tasks")
          .select("*")
          .eq("organization_id", orgId)
          .order("due_date", { ascending: true, nullsFirst: false })
          .order("created_at", { ascending: false });
        if (error) throw error;
        return data ?? [];
      },
      setTasks,
      (error) => console.error("Supabase fetch tasks error:", error),
    );
  };

  const fetchAuditLogs = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setAuditLogs([]);
      return;
    }

    const { data, error } = await supabase
      .from("audit_logs")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      console.error("Supabase fetch audit logs error:", JSON.stringify(error, null, 2));
      return;
    }

    setAuditLogs(data ?? []);
  };

  const fetchAiActionDrafts = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setAiActionDrafts([]);
      return;
    }

    const { data, error } = await supabase
      .from("ai_action_drafts")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      console.error("Supabase fetch AI action drafts error:", JSON.stringify(error, null, 2));
      return;
    }

    setAiActionDrafts(data ?? []);
  };

  const fetchAiActionMessages = async (draftId?: string | null, organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    const selectedDraftId = draftId ?? selectedConversationDraftId;
    if (!orgId || !selectedDraftId) {
      setAiConversationMessages([]);
      return [];
    }

    const { data, error } = await supabase
      .from("ai_action_messages")
      .select("*")
      .eq("organization_id", orgId)
      .eq("ai_action_draft_id", selectedDraftId)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("Supabase fetch AI action messages error:", JSON.stringify(error, null, 2));
      return [];
    }

    const messages = data ?? [];
    setAiConversationMessages(messages);
    return messages;
  };

  const fetchAiBusinessQueryLogs = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setAiBusinessQueryLogs([]);
      return;
    }

    const { data, error } = await supabase
      .from("ai_business_query_logs")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      console.error("Supabase fetch AI business query logs error:", JSON.stringify(error, null, 2));
      return;
    }

    setAiBusinessQueryLogs(data ?? []);
  };

  const fetchAiVoiceOperatorSessions = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setAiVoiceSessions([]);
      return;
    }

    const { data, error } = await supabase
      .from("ai_voice_operator_sessions")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(20);

    if (error) {
      console.error("Supabase fetch AI voice sessions error:", JSON.stringify(error, null, 2));
      return;
    }

    setAiVoiceSessions(data ?? []);
  };

  const fetchAiVoiceOperatorMessages = async (
    sessionId?: string | null,
    organizationId?: string | null
  ) => {
    const orgId = organizationId ?? currentOrganizationId;
    const activeSessionId = sessionId ?? selectedAiVoiceSessionId;
    if (!orgId || !activeSessionId) {
      setAiVoiceMessages([]);
      return [];
    }

    const { data, error } = await supabase
      .from("ai_voice_operator_messages")
      .select("*")
      .eq("organization_id", orgId)
      .eq("voice_session_id", activeSessionId)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("Supabase fetch AI voice messages error:", JSON.stringify(error, null, 2));
      return [];
    }

    setAiVoiceMessages(data ?? []);
    return data ?? [];
  };

  // Returns the fetched rows so the AI-alert sync hook can decide on
  // fresh server data instead of the (possibly stale) rendered state.
  const fetchAiAlerts = async (organizationId?: string | null): Promise<AiAlert[]> => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setAiAlerts([]);
      return [];
    }

    const { data, error } = await supabase
      .from("ai_alerts")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      console.error("Supabase fetch AI alerts error:", JSON.stringify(error, null, 2));
      return [];
    }

    // Retain the recent history, and include unresolved alerts even when
    // newer history would otherwise push them out of the latest 100 rows.
    const history = (data ?? []).filter((alert) => !SHOWN_AI_ALERT_STATUSES.includes(alert.status));
    const rows = new Map(history.map((alert) => [alert.id, alert]));
    const pageSize = 100;
    for (let offset = 0; ; offset += pageSize) {
      const { data: activeRows, error: activeError } = await supabase
        .from("ai_alerts")
        .select("*")
        .eq("organization_id", orgId)
        .in("status", [...SHOWN_AI_ALERT_STATUSES])
        .order("created_at", { ascending: false })
        .order("id")
        .range(offset, offset + pageSize - 1);
      if (activeError) {
        console.error("Supabase fetch visible AI alerts error:", activeError);
        return [];
      }
      for (const alert of activeRows ?? []) rows.set(alert.id, alert);
      if ((activeRows?.length ?? 0) < pageSize) break;
    }
    const alerts = [...rows.values()].sort((left, right) => right.created_at.localeCompare(left.created_at));
    setAiAlerts(alerts);
    return alerts;
  };

  // Dedupe-only read of ai_alerts: key columns only, active rows only.
  // This read deliberately does NOT touch rendered state (no setAiAlerts) — it
  // exists only for the generator's dedupe. Returns null (NOT an empty
  // set) on error, so the caller can tell "no active alerts" apart
  // from "the read failed": the caller falls back to rendered state
  // only on null, and writes an Audit Log entry for the failure
  // (37→36, 2026-11-23 — a silent fallback hides the failure the
  // same way the silent generation failure did before dd6a210).
  const fetchActiveAiAlertKeys = async (organizationId?: string | null): Promise<Set<string> | null> => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) return new Set();
    const { data, error } = await supabase
      .from("ai_alerts")
      .select("alert_type, source_entity_type, source_entity_id")
      .eq("organization_id", orgId)
      .eq("status", "active");
    if (error) {
      console.error("Supabase fetch active AI alert keys error:", JSON.stringify(error, null, 2));
      return null;
    }
    return new Set((data ?? []).map((row) => aiAlertDedupeKey(row)));
  };

  // Audit, never console-only: a failed dedupe read that falls back
  // to rendered state must be visible in the Audit Log (same rule as
  // the generation-failure entry from dd6a210). Best-effort, never
  // blocks the generator.
  const auditAiAlertDedupeReadFailure = async (context: string): Promise<void> => {
    try {
      await createAuditLog({
        action: "created",
        entity_type: "ai_alert",
        entity_id: null,
        entity_label: "AI business alerts",
        description: `AI alert dedupe read failed (${context}); fell back to rendered state`,
        new_values: { context, fallback: "rendered_state" },
      });
    } catch (auditError) {
      console.error("AI alert dedupe-read-failure audit log failed (non-fatal):", auditError);
    }
  };

  const fetchRealNotifications = async (organizationId?: string | null) => {
    if (!notificationScope || (organizationId && organizationId !== currentOrganizationId)) return;
    const request = ++notificationRequest.current;
    try {
      const response = await authorizedFetch("/api/notifications?limit=100");
      const data = await response.json();
      if (request !== notificationRequest.current) return;
      if (!data.ok || !Array.isArray(data.notifications)) {
        setNotificationLoadError({ scope: notificationScope, message: data.error || t('fsm.notifications.loadFailed') });
        return;
      }
      const fresh = data.notifications as NotificationItem[];
      setNotificationRows({ scope: notificationScope, rows: fresh });
      setNotificationLoadError(null);

      const draft = fresh.find((n) => n.category === "draft_sale" && !n.is_read);
      if (draft) {
        const isFirstPoll = seenNotificationIdsRef.current.size === 0;
        const isNew = !seenNotificationIdsRef.current.has(draft.id);
        if (isNew) {
          const next = new Set(seenNotificationIdsRef.current);
          fresh.forEach((n) => next.add(n.id));
          seenNotificationIdsRef.current = next;
          if (!isFirstPoll) {
            setSaleAlert(draft);
            playNotificationSound();
          }
        }
      }
    } catch (err) {
      if (request === notificationRequest.current) {
        setNotificationLoadError({ scope: notificationScope, message: err instanceof Error ? err.message : t('fsm.notifications.loadFailed') });
      }
    }
  };

  const updateStoredNotifications = async (method: "PATCH" | "DELETE", body: Record<string, string>) => {
    const response = await authorizedFetch("/api/notifications", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || t('fsm.notifications.updateFailed'));
    await fetchRealNotifications();
  };

  const markNotificationsRead = async (id: string) => {
    try {
      await updateStoredNotifications("PATCH", { id });
    } catch (error) {
      console.warn("mark notification read error:", error);
    }
  };

  const markDerivedNotificationsRead = (ids: string[]) => {
    setNotificationReadState((previous) => ({
      scope: notificationScope,
      ids: new Set([...(previous.scope === notificationScope ? previous.ids : []), ...ids]),
    }));
  };

  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const playNotificationSound = () => {
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = "sine";
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.8);
      osc.start();
      osc.stop(ctx.currentTime + 0.8);
      osc.onended = () => ctx.close();
    } catch {
      /* audio not available */
    }
  };

  const fetchAiDailyBriefings = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setAiDailyBriefings([]);
      return;
    }

    const { data, error } = await supabase
      .from("ai_daily_briefings")
      .select("*")
      .eq("organization_id", orgId)
      .order("briefing_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(30);

    if (error) {
      console.error("Supabase fetch AI daily briefings error:", JSON.stringify(error, null, 2));
      return;
    }

    setAiDailyBriefings(data ?? []);
  };

  const fetchMarketNewsSources = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setMarketNewsSources([]);
      return;
    }

    const { data, error } = await supabase
      .from("market_news_sources")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Supabase fetch market news sources error:", JSON.stringify(error, null, 2));
      return;
    }

    setMarketNewsSources(data ?? []);
  };

  const fetchMarketIntelligenceItems = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setMarketIntelligenceItems([]);
      return;
    }

    const { data, error } = await supabase
      .from("market_intelligence_items")
      .select("*")
      .eq("organization_id", orgId)
      .order("news_date", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      console.error("Supabase fetch market intelligence items error:", JSON.stringify(error, null, 2));
      return;
    }

    setMarketIntelligenceItems(data ?? []);
  };

  const fetchMarketImportQueueItems = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setMarketImportQueueItems([]);
      return;
    }

    const { data, error } = await supabase
      .from("market_import_queue")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      console.error("Supabase fetch market import queue error:", JSON.stringify(error, null, 2));
      return;
    }

    setMarketImportQueueItems(data ?? []);
  };

  const fetchMarketAiAnalyses = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setMarketAiAnalyses([]);
      return;
    }

    const { data, error } = await supabase
      .from("market_ai_analyses")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      console.error("Supabase fetch market AI analyses error:", JSON.stringify(error, null, 2));
      return;
    }

    setMarketAiAnalyses(data ?? []);
  };

  const fetchSecurityChecks = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setSecurityChecks([]);
      setSecurityCheckNotes({});
      return;
    }

    const { data, error } = await supabase
      .from("security_checks")
      .select("*")
      .eq("organization_id", orgId)
      .order("checked_at", { ascending: false, nullsFirst: false });

    if (error) {
      console.error("Supabase fetch security checks error:", JSON.stringify(error, null, 2));
      return;
    }

    const checks = data ?? [];
    setSecurityChecks(checks);
    setSecurityCheckNotes(
      checks.reduce((notes, check) => {
        notes[check.check_key] = check.notes ?? "";
        return notes;
      }, {} as Record<string, string>)
    );
  };

  const fetchSelfStaffPermission = async (profileRequestId: number) => {
    try {
      // One retry: the first attempt can race the session being restored
      // right after sign-in/navigation, and a single 401 here leaves the
      // staff member with no permissions — the org-wide staff_permissions
      // read is RLS-denied for staff, so this API row is the only source
      // the section gate can use.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const response = await fetchStaffMe();
          const data = await response.json();
          if (profileRequestId !== profileLoadRequestRef.current) return;
          if (response.ok) {
            setSelfStaffPermission(data?.me?.permissions ?? null);
            setWorkspaceAccess(data?.me?.workspaceAccess ?? null);
            setSelfEmployee(data?.me?.employee ?? null);
            return;
          }
        } catch {
          // fall through to the retry below
        }
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
      }
    } finally {
      if (profileRequestId === profileLoadRequestRef.current) setSelfStaffPermissionLoaded(true);
    }
  };

  const fetchStaffProfilesAndPermissions = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setStaffProfiles([]);
      setStaffPermissions([]);
      setStaffPermissionsLoaded(false);
      setSelectedStaffProfileId("");
      return;
    }

    let profilesResult = await supabase
      .from("profiles")
      .select("id, organization_id, email, role, is_active, display_name, auth_user_id, login_id, phone")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: true });

    if (profilesResult.error) {
      console.warn("Profile created_at ordering unavailable, retrying by email:", profilesResult.error);
      profilesResult = await supabase
        .from("profiles")
        .select("id, organization_id, email, role, is_active, display_name, auth_user_id, login_id, phone")
        .eq("organization_id", orgId)
        .order("email", { ascending: true });
    }

    if (profilesResult.error) {
      console.error("Supabase fetch staff profiles error:", JSON.stringify(profilesResult.error, null, 2));
      // Mark the fetch resolved even on failure: the gate's loading guard
      // waits on this flag, and a failed profiles read must not leave a
      // staff member stuck with neither the section nor the denial.
      setStaffPermissionsLoaded(true);
      return;
    }

    const { data: permissionsData, error: permissionsError } = await supabase
      .from("staff_permissions")
      .select("*")
      .eq("organization_id", orgId);

    if (permissionsError) {
      console.error("Supabase fetch staff permissions error:", JSON.stringify(permissionsError, null, 2));
      setStaffPermissionsLoaded(true);
      return;
    }

    const profiles = profilesResult.data ?? [];
    setStaffProfiles(profiles);
    setStaffPermissions(permissionsData ?? []);
    setStaffPermissionsLoaded(true);
    setStaffProfileDrafts(
      profiles.reduce((drafts, profile) => {
        drafts[profile.id] = {
          display_name: profile.display_name ?? "",
          role: profile.role ?? "staff",
          is_active: profile.is_active !== false,
        };
        return drafts;
      }, {} as Record<string, { display_name: string; role: string; is_active: boolean }>)
    );

    const employeeProfiles = profiles.filter((profile) => profile.role !== "owner");
    const nextSelectedStaffProfileId =
      selectedStaffProfileId && employeeProfiles.some((profile) => profile.id === selectedStaffProfileId)
        ? selectedStaffProfileId
        : employeeProfiles[0]?.id ?? "";
    setSelectedStaffProfileId(nextSelectedStaffProfileId);
  };

  const handleDeleteInactiveStaff = async () => {
    if (!currentOrganizationId) return;
    if (!confirm(t('page.confirmDeleteInactiveStaff'))) return;
    try {
      const res = await cloudFetch("/api/staff/delete-inactive", { method: "POST" });
      const data = await readJsonBody(res);
      if (!data?.ok) throw new Error(data?.error ?? t('page.failedDeleteInactiveStaff'));
      alert(((data.deletedCount ?? 0) === 1 ? t('page.deletedInactiveProfilesOne') : t('page.deletedInactiveProfilesMany')).replace('{count}', String(data.deletedCount ?? 0)));
      fetchStaffProfilesAndPermissions(currentOrganizationId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('page.failedDeleteInactiveStaff');
      alert(msg);
    }
  };

  const fetchDutySessions = async (organizationId?: string | null, profileId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setDutySessions([]);
      setActiveDutySession(null);
      activeDutySessionIdRef.current = null;
      return;
    }

    const { data, error } = await supabase
      .from("staff_duty_sessions")
      .select("*")
      .eq("organization_id", orgId)
      .order("started_at", { ascending: false })
      .limit(100);

    if (error) {
      console.error("Supabase fetch staff duty sessions error:", JSON.stringify(error, null, 2));
      return;
    }

    const sessions = data ?? [];
    setDutySessions(sessions);
    const currentProfileId = profileId ?? currentProfile?.id ?? null;
    const ownActiveSession =
      sessions.find((session) => session.profile_id === currentProfileId && session.status === "on_duty") ?? null;
    setActiveDutySession(ownActiveSession);
    activeDutySessionIdRef.current = ownActiveSession?.id ?? null;
  };

  const fetchLocationPoints = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setLocationPoints([]);
      return;
    }

    const { data, error } = await supabase
      .from("staff_location_points")
      .select("*")
      .eq("organization_id", orgId)
      .order("captured_at", { ascending: false })
      .limit(300);

    if (error) {
      console.error("Supabase fetch staff location points error:", JSON.stringify(error, null, 2));
      return;
    }

    setLocationPoints(data ?? []);
  };

  const populateBusinessSettings = (
    organization: any | null,
    options?: { preserveEdits?: boolean },
  ) => {
    setCurrentOrganization(organization);
    // Slice 02: a background refetch of the SAME org must not clobber
    // unsaved edits. Baseline (last-saved snapshot) still refreshes
    // below, so Discard/Save compare against the newest stored values.
    const preserveEdits =
      options?.preserveEdits === true &&
      organization?.id != null &&
      organization.id === settingsOrgIdRef.current;
    if (organization?.id) settingsOrgIdRef.current = organization.id;
    if (!preserveEdits) {
    setBusinessSettingsName(organization?.name ?? "");
    setBusinessSettingsPhone(organization?.phone ?? "");
    setBusinessSettingsAddress(organization?.address ?? "");
    setBusinessSettingsCity(organization?.city ?? "");
    setBusinessSettingsLogoUrl(organization?.logo_url ?? "");
    setBusinessSettingsWhatsapp(organization?.whatsapp_number ?? "");
    setBusinessSettingsEmail(organization?.email ?? "");
    setBusinessSettingsMapsUrl(organization?.google_maps_url ?? "");
    setBusinessSettingsLatitude(organization?.latitude == null ? "" : String(organization.latitude));
    setBusinessSettingsLongitude(organization?.longitude == null ? "" : String(organization.longitude));
    setBusinessSettingsNtn(organization?.ntn ?? "");
    setBusinessSettingsStrn(organization?.strn ?? "");
    setBusinessSettingsDrawerNoSaleStaffAllowed(parseDrawerNoSaleStaffAllowed(organization?.drawer_no_sale_staff_allowed));
    }
    // Books currency: the column when the migration has run, else the
    // legacy regional_preferences.accountingCurrency, else PKR — the
    // same resolution the migration backfill writes, so the value (and
    // every amount's meaning) is identical before and after it runs.
    const resolvedBooksCurrency = resolveBooksCurrency(
      organization?.books_currency,
      organization?.regional_preferences,
    );
    setBooksCurrency(resolvedBooksCurrency);
    booksCurrencyRef.current = resolvedBooksCurrency;
    setActiveBooksCurrency(resolvedBooksCurrency);
    if (organization) setBooksCurrencyKnown(true);
    // Regional preferences: the organisation's saved time zone drives
    // event-time display (formatDateTime/formatTime read it from the
    // formatters module); an absent or invalid stored zone leaves the
    // device-local display unchanged. The saved language is the UI
    // default only when this browser has no language choice yet — a
    // cookie already set always wins, so changing the saved language
    // never resets a browser's own choice.
    setActiveTimeZone(parseTimeZone(organization?.regional_preferences?.timeZone));
    if (parseLanguageCookie(document.cookie) === null) {
      const storedLanguage = organization?.regional_preferences?.language;
      if (typeof storedLanguage === "string" && (languages as readonly string[]).includes(storedLanguage)) {
        setLanguage(storedLanguage as Language);
      }
    }
    // There is no separate display currency any more: a stale display
    // cookie (from the display era, or another tab) must not keep
    // converting books amounts through a PKR-based rate. Snap it to
    // books; the provider effect then skips its saved-rate fetch too.
    // Compare the LIVE cookie, not the closure's displayCurrency: the
    // mount render's value can be the SSR snapshot ('PKR') while the
    // real cookie is another currency, which made this snap silently
    // skip on every load (proven 2026-10-30: a EUR cookie over PKR
    // books never snapped back across many reloads).
    const liveDisplayCurrency = parseCurrencyCookie(document.cookie);
    if (liveDisplayCurrency !== resolvedBooksCurrency) {
      setCurrency(resolvedBooksCurrency);
    }
    if (organization?.id) {
      setSettingsBaseline({
        name: organization?.name ?? "",
        phone: organization?.phone ?? "",
        address: organization?.address ?? "",
        city: organization?.city ?? "",
        logoUrl: organization?.logo_url ?? "",
        whatsappNumber: organization?.whatsapp_number ?? "",
        email: organization?.email ?? "",
        googleMapsUrl: organization?.google_maps_url ?? "",
        latitude: organization?.latitude == null ? "" : String(organization.latitude),
        longitude: organization?.longitude == null ? "" : String(organization.longitude),
        ntn: organization?.ntn ?? "",
        strn: organization?.strn ?? "",
        drawerNoSaleStaffAllowed: parseDrawerNoSaleStaffAllowed(organization?.drawer_no_sale_staff_allowed),
      });
      setSettingsLoadState("ready");
    } else {
      setSettingsBaseline(null);
      setSettingsLoadState("idle");
    }
  };

  const fetchCurrentOrganization = async (
    organizationId?: string | null,
    options?: { preserveEdits?: boolean },
  ) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      populateBusinessSettings(null);
      return;
    }
    const fetchSeq = ++settingsOrgFetchSeqRef.current;
    setSettingsLoadState("loading");

    // All four columns the old tolerant read dropped one by one
    // (staff_sales_mode, drawer_no_sale_staff_allowed, books_currency,
    // regional_preferences)
    // are guaranteed by migration phase 21, so this is a direct select:
    // a missing column is a real schema error and must surface through
    // the error path below, never silently drop a setting. Do NOT
    // reintroduce selectWithColumnFallback here — the 2026-10-23
    // incident showed the tolerant read hiding a missing column until
    // settings silently loaded wrong (and the save below silently
    // dropped the two owner toggles while reporting success).
    // Main + profile-extras selects run in parallel: sequentially they
    // doubled the cold "Loading your business settings..." wait.
    const [orgResult, extrasResult] = await Promise.all([
      supabase
        .from("organizations")
        .select(
          "id, name, phone, address, city, overselling_policy, staff_sales_mode, drawer_no_sale_staff_allowed, books_currency, regional_preferences",
        )
        .eq("id", orgId)
        .maybeSingle(),
      supabase
        .from("organizations")
        .select("logo_url, whatsapp_number, email, google_maps_url, latitude, longitude, ntn, strn")
        .eq("id", orgId)
        .maybeSingle(),
    ]);
    const { data, error } = orgResult;

    // Slice 02: a newer fetch (or an org switch) superseded this one —
    // a late response must never populate the form for the wrong org.
    if (fetchSeq !== settingsOrgFetchSeqRef.current) return;
    if (error) {
      console.error("Supabase fetch organization error:", JSON.stringify(error, null, 2));
      // Slice S1 (desktop only): a network failure loading the org is an
      // offline cold start, not a missing org — use the cached org row.
      // Slice S2: the async read checks SQLite first, so a wiped browser
      // profile still restores from the durable record.
      if (isDesktopApp() && isNetworkError(error)) {
        const cached = await readIdentityCacheAsync();
        if (cached?.organizationRow && cached.organizationId === orgId) {
          populateBusinessSettings(cached.organizationRow);
          return;
        }
      }
      setSettingsLoadState("failed");
      setBusinessSettingsError(t('page.bizSettingsLoadFailedErr').replace('{error}', JSON.stringify(error, null, 2)));
      return;
    }

    // Slice 03 extras: separate tolerant select (see state comment).
    let mergedOrganization = data;
    if (data) {
      const { data: extras, error: extrasError } = extrasResult;
      setProfileExtrasAvailable(!extrasError);
      if (!extrasError && extras) mergedOrganization = { ...data, ...extras };
    }
    populateBusinessSettings(mergedOrganization, {
      preserveEdits: options?.preserveEdits ?? settingsDirtyRef.current,
    });
    // Slice S1: keep the offline identity cache fresh on every successful
    // online org load (the SQLite backend in S2 replaces the storage
    // behind this call, not the call sites).
    if (data) {
      saveIdentityCache({
        organizationId: data.id,
        organizationRow: mergedOrganization,
        booksCurrency: booksCurrencyRef.current,
      });
    }
  };

  // Slice S1 — offline cold start: restore the app identity from the
  // cached profile + org without any network call. The cached profile row
  // IS the profile (same shape as the live select), and the cached org row
  // feeds populateBusinessSettings exactly like the live one, so currency,
  // org name and policy all resolve the same way. The dashboard tracker is
  // activated for this account first — readDashboardSource ignores every
  // read until then — and only the two catalogue loaders run, because they
  // are the ones with an offline cache fallback; every other list refreshes
  // on reconnect (see the online-transition effect).
  const restoreCachedIdentity = (cached: CachedIdentity) => {
    dashboardReadTrackerRef.current!.activate(cached.profileId, cached.organizationId);
    dashboardAccountIdRef.current = cached.profileId;
    setAuthError(null);
    setCurrentProfile(
      cached.profileRow ?? {
        id: cached.profileId,
        organization_id: cached.organizationId,
        display_name: cached.displayName,
        email: cached.email,
        role: cached.role,
      },
    );
    setCurrentOrganizationId(cached.organizationId);
    if (cached.organizationRow) {
      populateBusinessSettings(cached.organizationRow);
    } else if (cached.booksCurrency) {
      setBooksCurrency(cached.booksCurrency);
      booksCurrencyRef.current = cached.booksCurrency;
      setActiveBooksCurrency(cached.booksCurrency);
      setBooksCurrencyKnown(true);
    }
    offlineIdentityRestoredRef.current = true;
    void fetchProducts(cached.organizationId);
    void fetchCustomers(cached.organizationId, cached.role);
  };

  // Returns true when the profile resolved — live, or from the cached
  // identity on desktop — and false when it failed to load. Callers that
  // show a success message (sign-in) must only do so on true.
  const loadProfile = async (userId: string | null): Promise<boolean> => {
    const profileRequestId = ++profileLoadRequestRef.current;
    dashboardAccountIdRef.current = null;
    dashboardReadTrackerRef.current!.invalidate();
    clearDashboardSourceData();
    if (!userId || typeof userId !== "string") {
      console.error("Invalid userId passed to loadProfile:", userId);
      setCurrentProfile(null);
      setCurrentOrganizationId(null);
      return false;
    }

    console.log("Loading profile for userId:", userId);

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();

    if (profileRequestId !== profileLoadRequestRef.current) return false;

    if (profileError) {
      console.error("Profile load error details:", JSON.stringify(profileError, null, 2));
      // Slice 3 (HYBRID, desktop only): a profile-load failure of ANY kind
      // falls back to the cached identity for this user when one exists —
      // restoreCachedIdentity activates the dashboard tracker from the
      // cache, so the cards show real state instead of staying
      // "Not loaded" forever with a dead Retry. Slice S1 only fell back
      // on network errors; a 500 / timeout / PostgREST error left the
      // tracker invalidated (B5). Slice S2: the async read checks SQLite
      // first, so a wiped browser profile still restores. The cached
      // identity is re-validated live on the next online transition.
      if (isDesktopApp()) {
        const cached = identityCacheForUser(await readIdentityCacheAsync(), userId);
        if (cached) {
          restoreCachedIdentity(cached);
          return true;
        }
      }
      setCurrentProfile(null);
      setCurrentOrganizationId(null);
      setAuthError(t('page.profileLoadFailed'));
      return false;
    }

    if (!profile) {
      // No cache fallback here: the query succeeded and the row genuinely
      // does not exist (e.g. RLS hides it when the org claim is missing) —
      // restoring a stale cached identity would render the zero dashboard
      // the claim block exists to prevent. This is an error screen.
      console.error("No profile found for user:", userId);
      setCurrentProfile(null);
      setCurrentOrganizationId(null);
      setAuthError(t('page.noProfileFound'));
      return false;
    }

    if (!profile.organization_id) {
      // Same: an incomplete profile row is a real account state, not a
      // load failure — no cache fallback.
      console.error("Profile has no organization_id for user:", userId);
      setCurrentProfile(null);
      setCurrentOrganizationId(null);
      setAuthError(t('page.profileIncompleteOrg'));
      return false;
    }

    let resolvedProfile = profile;
    if (!profile.auth_user_id && profile.id && profile.organization_id) {
      const authLinkResponse = await authorizedFetch("/api/identity/profile/current", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ link_auth_user: true }),
      });

      if (profileRequestId !== profileLoadRequestRef.current) return false;

      if (!authLinkResponse.ok) {
        console.error("Profile auth_user_id link error:", authLinkResponse.status);
      } else {
        resolvedProfile = { ...profile, auth_user_id: userId };
        console.log("Profile auth_user_id linked successfully:", {
          profileId: profile.id,
          organizationId: profile.organization_id,
        });
      }
    }

    console.log("Profile loaded successfully:", { userId, organizationId: resolvedProfile.organization_id });
    dashboardReadTrackerRef.current!.activate(userId, resolvedProfile.organization_id);
    dashboardAccountIdRef.current = userId;
    setAuthError(null);
    setCurrentProfile(resolvedProfile);
    setCurrentOrganizationId(resolvedProfile.organization_id);
    // Slice S1: keep the offline identity cache fresh on every successful
    // online profile load (the SQLite backend in S2 replaces the storage
    // behind this call, not the call sites).
    saveIdentityCache({
      profileId: resolvedProfile.id,
      organizationId: resolvedProfile.organization_id,
      displayName: resolvedProfile.display_name ?? null,
      email: resolvedProfile.email ?? null,
      role: resolvedProfile.role ?? null,
      profileRow: resolvedProfile,
    });
    fetchCurrentOrganization(resolvedProfile.organization_id);
    fetchBrands(resolvedProfile.organization_id);
    fetchCategories(resolvedProfile.organization_id);
    fetchProducts(resolvedProfile.organization_id);
    fetchCustomers(resolvedProfile.organization_id, resolvedProfile.role);
    fetchSuppliers(resolvedProfile.organization_id);
    fetchPurchaseTransactions(resolvedProfile.organization_id);
    fetchPurchaseOrders(resolvedProfile.organization_id).then(() =>
      fetchPurchaseOrderItems(resolvedProfile.organization_id)
    );
    Promise.all([fetchPurchaseReturns(resolvedProfile.organization_id), fetchPurchaseReturnItems(resolvedProfile.organization_id)]);
    fetchSalesOrders(resolvedProfile.organization_id, resolvedProfile).then(() =>
      fetchSalesOrderItems(resolvedProfile.organization_id)
    );
    Promise.all([fetchSalesReturns(resolvedProfile.organization_id), fetchSalesReturnItems(resolvedProfile.organization_id)]);
    fetchSalesTransactions(resolvedProfile.organization_id, resolvedProfile);
    fetchCustomerPayments(resolvedProfile.organization_id, resolvedProfile.role);
    fetchCustomerPaymentAllocations(resolvedProfile.organization_id, resolvedProfile.role);
    fetchSupplierPayments(resolvedProfile.organization_id);
    fetchSupplierPaymentAllocations(resolvedProfile.organization_id);
    fetchExpenses(resolvedProfile.organization_id);
    fetchTasks(resolvedProfile.organization_id);
    fetchAuditLogs(resolvedProfile.organization_id);
    fetchAiActionDrafts(resolvedProfile.organization_id);
    fetchAiBusinessQueryLogs(resolvedProfile.organization_id);
    fetchAiVoiceOperatorSessions(resolvedProfile.organization_id);
    fetchAiAlerts(resolvedProfile.organization_id);
    fetchRealNotifications(resolvedProfile.organization_id);
    fetchAiDailyBriefings(resolvedProfile.organization_id);
    fetchMarketNewsSources(resolvedProfile.organization_id);
    fetchMarketIntelligenceItems(resolvedProfile.organization_id);
    fetchMarketImportQueueItems(resolvedProfile.organization_id);
    fetchMarketAiAnalyses(resolvedProfile.organization_id);
    fetchStaffProfilesAndPermissions(resolvedProfile.organization_id);
    setSelfEmployee(null);
    setSelfStaffPermission(null);
    setWorkspaceAccess(null);
    setSelfStaffPermissionLoaded(false);
    fetchSelfStaffPermission(profileRequestId);
    fetchSecurityChecks(resolvedProfile.organization_id);
    fetchDutySessions(resolvedProfile.organization_id, resolvedProfile.id);
    fetchLocationPoints(resolvedProfile.organization_id);
    fetchPurchaseItems(resolvedProfile.organization_id);
    fetchSalesItems(resolvedProfile.organization_id, resolvedProfile);
    fetchInventoryTransactions(resolvedProfile.organization_id);
    return true;
  };

  useEffect(() => {
    if (!notificationScope) return;
    fetchRealNotifications(currentOrganizationId);
    const interval = window.setInterval(() => fetchRealNotifications(currentOrganizationId), 30000);
    return () => {
      window.clearInterval(interval);
      notificationRequest.current++;
    };
  }, [notificationScope, currentOrganizationId]);

  useEffect(() => {
    if (!saleAlert) return;
    const timer = window.setTimeout(() => setSaleAlert(null), 8000);
    return () => window.clearTimeout(timer);
  }, [saleAlert]);

  const checkAuthUser = async () => {
    if (signingOut.current) return;
    const authRequestId = ++authCheckRequestRef.current;
    setAuthResolving(true);
    try {
      await resolveWorkspaceUser(authRequestId);
    } catch {
      if (authRequestId !== authCheckRequestRef.current) return;
      setAuthError(t('page.workspaceProvisionFailed'));
    } finally {
      if (authRequestId === authCheckRequestRef.current) setAuthResolving(false);
    }
  };

  const resolveWorkspaceUser = async (authRequestId: number) => {
    const logTag = `[CHECK_AUTH ${Date.now()}]`;
    console.log(`${logTag} ===== checkAuthUser invoked =====`);
    console.log(`${logTag} URL=${typeof window !== "undefined" ? window.location.href : "server"}`);

    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (authRequestId !== authCheckRequestRef.current) return;
    if (sessionError) {
      console.error(`${logTag} sessionError:`, sessionError);
      // Slice 3 (HYBRID, desktop only): a getSession failure is not proof
      // of sign-out — a transient storage/network hiccup throws here too.
      // Slice 7 narrows the restore: it happens ONLY when the failure is
      // a NETWORK failure (offline cold start, or an expired token whose
      // refresh cannot reach Supabase — gotrue returns the refresh error
      // here) AND the cached identity is inside the 7-day grace. A
      // non-network failure means the refresh actually failed while
      // online — the session is dead — so the user signs out cleanly
      // below instead of staying "logged in" on a dead session.
      if (isDesktopApp() && isNetworkError(sessionError)) {
        const cached = await readIdentityCacheAsync();
        if (cached && !isIdentityCacheExpired(cached)) {
          setCurrentUser({ id: cached.profileId, email: cached.email ?? "" });
          lastResolvedAuthUserIdRef.current = cached.profileId;
          restoreCachedIdentity(cached);
          return;
        }
      }
      // Slice 7 — clean sign-out: the session cannot be refreshed (or
      // the cache is past grace). Drop the cached identity too, so a
      // later offline launch cannot resurrect the dead session.
      clearIdentityCache();
      lastResolvedAuthUserIdRef.current = null;
      setCurrentUser(null);
      setCurrentProfile(null);
      setCurrentOrganizationId(null);
      invalidateDashboardSession();
      return;
    }

    if (!sessionData?.session) {
      console.log(`${logTag} no session found — user not authenticated`);
      // Slice 7: the stored session is definitively gone (gotrue clears
      // it after a failed refresh) — drop the cached identity with it,
      // so a later offline launch cannot restore a user with no session.
      clearIdentityCache();
      lastResolvedAuthUserIdRef.current = null;
      setCurrentUser(null);
      setCurrentProfile(null);
      setCurrentOrganizationId(null);
      invalidateDashboardSession();
      return;
    }

    console.log(`${logTag} session found. expires_at=${sessionData.session.expires_at}, access_token length=${sessionData.session.access_token?.length ?? 0}`);

    const { data, error } = await supabase.auth.getUser();
    if (authRequestId !== authCheckRequestRef.current) return;
    if (error) {
      console.error(`${logTag} getUser error:`, error);
      // Slice S1 (desktop only): a NETWORK failure here must not sign the
      // user out — the stored session is still valid, only unreachable.
      // Trust the cached session + cached identity and continue offline.
      // A non-network auth error (invalid token, 401) still signs out
      // below. The cached identity is only restored for the session's own
      // user, never for a different (stale) account. Slice 7: the
      // restore is grace-gated inside `identityCacheForUser` (7 days).
      if (isDesktopApp() && isNetworkError(error)) {
        const sessionUser = sessionData.session?.user ?? null;
        const cached = identityCacheForUser(await readIdentityCacheAsync(), sessionUser?.id ?? null);
        if (cached && sessionUser) {
          console.log(`${logTag} offline cold start — restoring cached identity for ${sessionUser.id}`);
          setCurrentUser(sessionUser);
          lastResolvedAuthUserIdRef.current = sessionUser.id;
          restoreCachedIdentity(cached);
          return;
        }
      }
      // Slice 7 — clean sign-out: a non-network getUser error means the
      // session is dead (invalid token). Drop the cached identity too.
      clearIdentityCache();
      setCurrentUser(null);
      setCurrentProfile(null);
      setCurrentOrganizationId(null);
      invalidateDashboardSession();
      return;
    }

    const user = data.user ?? null;
    console.log(`${logTag} user loaded: id=${user?.id ?? "null"}, email=${user?.email ?? "null"}, email_confirmed_at=${user?.email_confirmed_at ?? "null"}, confirmed_at=${user?.confirmed_at ?? "null"}`);
    invalidateDashboardSession();
    if (lastResolvedAuthUserIdRef.current !== user?.id) {
      setCurrentProfile(null);
      setCurrentOrganizationId(null);
      setWorkspaceBlocked(false);
    }
    setCurrentUser(user);
    lastResolvedAuthUserIdRef.current = user?.id ?? null;
    // Slice S1: live auth succeeded — we are no longer running on a
    // cached identity (clears the reconnect re-validation flag).
    offlineIdentityRestoredRef.current = false;
    if (user?.id) {
      try {
        // Slice 1: provision runs on the cloud endpoint via the helper —
        // the desktop's local server has no service key, so the relative
        // URL would 500 there. The helper picks the Vercel origin on
        // desktop and the relative URL on web. Offline the fetch throws a
        // network error, which the catch below still handles with the
        // cached-identity fallback.
        console.log(`${logTag} calling provisionWorkspace...`);
        const provisionResult = await provisionWorkspace();
        if (authRequestId !== authCheckRequestRef.current) return;
        // HYBRID must-have 2: provision can succeed while the org claim
        // still fails to land in the session token. Loading the profile
        // then would render a dashboard of zeros (RLS reads the claim).
        // Block with a clear error screen instead.
        if (!provisionResult.claimOk) {
          console.error(`${logTag} provision succeeded but the organization_id claim is missing — blocking the dashboard`);
          setWorkspaceBlocked(true);
          setCurrentProfile(null);
          setCurrentOrganizationId(null);
          invalidateDashboardSession();
          return;
        }
        console.log(`${logTag} provisionWorkspace succeeded, calling loadProfile...`);
        await loadProfile(user.id);
        console.log(`${logTag} loadProfile succeeded`);
      } catch (provisionErr) {
        console.error(`${logTag} CATCH: provisionWorkspace threw:`, provisionErr);
        console.error(`${logTag} CATCH: provisionErr is Error? ${provisionErr instanceof Error}`);
        console.error(`${logTag} CATCH: provisionErr.message =`, provisionErr instanceof Error ? provisionErr.message : String(provisionErr));
        console.error(`${logTag} CATCH: provisionErr.stack =`, provisionErr instanceof Error ? provisionErr.stack : "N/A");
        // Slice S1 (desktop only): a network failure in provision while a
        // cached identity exists is an offline cold start, not a sign-out.
        // Slice S2: the async read checks SQLite first.
        if (isDesktopApp() && isNetworkError(provisionErr)) {
          const cached = identityCacheForUser(await readIdentityCacheAsync(), user.id);
          if (cached) {
            console.log(`${logTag} offline cold start after provision failure — restoring cached identity`);
            setCurrentUser(user);
            lastResolvedAuthUserIdRef.current = user.id;
            restoreCachedIdentity(cached);
            return;
          }
        }
        setAuthError(provisionErr instanceof Error ? provisionErr.message : t('page.workspaceProvisionFailed'));
        setCurrentProfile(null);
        setCurrentOrganizationId(null);
        invalidateDashboardSession();
      }
    } else {
      console.log(`${logTag} user?.id is falsy — calling setCurrentProfile(null)`);
      setCurrentProfile(null);
      setCurrentOrganizationId(null);
      invalidateDashboardSession();
    }
  };

  // Provision the workspace for the authenticated user via the cloud
  // endpoint (helper). Idempotent: returns alreadyProvisioned=true when the
  // workspace already exists. Throws on failure so the caller's existing
  // error path can surface the message. Returns claimOk=false when
  // provisioning succeeded but the organization_id claim did not land in
  // the session token — the caller blocks the dashboard instead of
  // rendering zeros (HYBRID must-have 2).
  const provisionWorkspace = async () => {
    const logTag = `[CLIENT_PROVISION ${Date.now()}]`;
    console.log(`${logTag} ===== CLIENT PROVISION STARTED =====`);
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    console.log(`${logTag} session exists? ${Boolean(sessionData?.session)}, accessToken length? ${accessToken?.length ?? 0}`);

    if (!accessToken) {
      console.log(`${logTag} FAIL: no access token in session`);
      throw new Error(t('page.authSessionUnavailable'));
    }

    const provisionBody = await provisionViaCloud({ accessToken });
    console.log(`${logTag} SUCCESS: alreadyProvisioned=${provisionBody.alreadyProvisioned ?? false}, organization_id=${provisionBody.organization_id ?? "N/A"}`);

    // The current access token was minted before the organization_id claim
    // was written. Force a refresh so every RLS-gated request immediately
    // carries the claim, and verify it landed.
    const claimOk = await ensureOrganizationClaimInSession();
    console.log(`${logTag} claim present after refresh? ${claimOk}`);

    console.log(`${logTag} ===== CLIENT PROVISION COMPLETE =====`);
    return { alreadyProvisioned: provisionBody.alreadyProvisioned, claimOk };
  };

  const handleLogout = async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    authCheckRequestRef.current += 1;
    setAuthError(null);
    setAuthLoading(true);
    invalidateDashboardSession();

    try {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) {
        throw error;
      }
      setCurrentUser(null);
      setCurrentProfile(null);
      setCurrentOrganizationId(null);
      setAuthResolving(false);
      lastResolvedAuthUserIdRef.current = null;
      // Slice S1: a signed-out device must never restore the previous
      // user from the identity cache on an offline cold start.
      clearIdentityCache();
      router.replace("/login");
    } catch (err) {
      signingOut.current = false;
      setAuthError(err instanceof Error ? err.message : t('page.failedLogout'));
      console.error("Logout error:", err);
    } finally {
      setAuthLoading(false);
    }
  };

  const requireOrganization = (actionName: string) => {
    if (!currentOrganizationId) {
      const message = orgNotLoadedActionTemplate.replace('{action}', actionName);
      console.error(message);
      setAuthError(message);
      return false;
    }
    return true;
  };

  const fetchBrands = async (organizationId?: string | null) => {
    setBrandsLoading(true);
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setBrands([]);
      setBrandsLoading(false);
      return;
    }

    await readDashboardSource("brands", orgId, async () => {
      const { data, error } = await supabase
        .from("brands")
        .select("id, name")
        .eq("organization_id", orgId)
        .order("name", { ascending: true });
      if (error) throw error;
      return data ?? [];
    }, setBrands, (error) => console.error("Supabase fetch brands error:", error));
    setBrandsLoading(false);
  };

  const clearCreditOverrideState = () => {
    setCreditWarning(null);
    setCreditOverrideConfirmation(null);
  };

  const handleAddSalesLine = () => {
    clearCreditOverrideState();
    setSalesLines([
      ...salesLines,
      { product_id: null, quantity: "", selling_price: "", discount: "", discount_type: "flat", bonus: "", unit_mode: "main" },
    ]);
  };

  const handleRemoveSalesLine = (index: number) => {
    clearCreditOverrideState();
    setSalesLines(salesLines.filter((_, i) => i !== index));
  };

  const loadRecentCustomerPrices = async (customerId: string) => {
    try {
      const response = await cloudFetch(`/api/customers/${customerId}/pricing`);
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error ?? t('page.failedLoadRecentPrices'));
      const prices = (result.prices ?? []) as Array<{
        product_id: string;
        last_selling_price: number;
        unit_mode: UnitMode;
        last_sold_at: string;
      }>;
      setRecentCustomerPrices((current) => {
        const next = { ...current };
        for (const price of prices) next[`${customerId}:${price.product_id}`] = price;
        return next;
      });
      return new Map(prices.map((price) => [String(price.product_id), price]));
    } catch (error) {
      console.error("Failed to load customer-specific prices:", error);
      return new Map<string, { product_id: string; last_selling_price: number; unit_mode: UnitMode; last_sold_at: string }>();
    }
  };

  const applyRecentPrice = (line: SalesLine, product: Product | undefined, recent: RecentCustomerPrice | undefined) => {
    return applyRecentLinePrice(line, product, recent);
  };

  const handleSalesLineChange = (
    index: number,
    field: keyof SalesLine,
    value: string | null
  ) => {
    clearCreditOverrideState();
    const newLines = [...salesLines];
    // A discount typed with a trailing "%" means percent regardless of
    // the line's type select: strip it and set the type, so "5%" is
    // never silently saved as a flat 5.
    if (field === "discount" && typeof value === "string" && value.trim().endsWith("%")) {
      newLines[index] = { ...newLines[index], discount: value.trim().slice(0, -1).trim(), discount_type: "percent" };
      setSalesLines(newLines);
      return;
    }
    newLines[index] = { ...newLines[index], [field]: value } as SalesLine;
    // if product selected, populate default selling price (per main unit)
    if (field === "product_id" && value) {
      // A product chosen by search/pick resolves any earlier scan
      // complaint; the barcode box only adds lines and must never leave a
      // stale error sitting next to a valid basket.
      setSalesError(null);
      const prod = products.find((p) => String(p.id) === value);
      if (prod) {
        setScannedProductNames(current => ({ ...current, [String(prod.id)]: prod.name }));
        const recent = selectedCustomerIdForSale
          ? recentCustomerPrices[`${selectedCustomerIdForSale}:${value}`]
          : undefined;
        if (recent) {
          newLines[index] = applyRecentPrice(newLines[index], prod, recent);
          setSalesLines(newLines);
          return;
        }
        const mainPrice = prod.default_selling_price != null ? Number(prod.default_selling_price) : 0;
        if (hasSubunit(prod) && mainPrice > 0) {
          newLines[index].selling_price = String(subunitPriceFromMain(mainPrice, prod.units_per_pack ?? 0));
          newLines[index].unit_mode = "subunit";
        } else {
          newLines[index].selling_price = mainPrice > 0 ? String(mainPrice) : "";
          newLines[index].unit_mode = "main";
        }
      }
    }
    // when the unit changes, auto-derive the per-unit price from the main price
    if (field === "unit_mode" && value) {
      const prod = products.find((p) => String(p.id) === String(newLines[index].product_id));
      const recent = selectedCustomerIdForSale && newLines[index].product_id
        ? recentCustomerPrices[`${selectedCustomerIdForSale}:${newLines[index].product_id}`]
        : undefined;
      const perPack = prod?.units_per_pack;
      if (recent && prod) {
        if (value === recent.unit_mode) {
          newLines[index].selling_price = String(recent.last_selling_price);
        } else if (value === "subunit" && recent.unit_mode === "main" && perPack && perPack > 0) {
          newLines[index].selling_price = String(subunitPriceFromMain(recent.last_selling_price, perPack));
        } else if (value === "main" && recent.unit_mode === "subunit" && perPack && perPack > 0) {
          newLines[index].selling_price = String(recent.last_selling_price * perPack);
        }
        setSalesLines(newLines);
        return;
      }
      const mainPrice =
        prod?.default_selling_price != null
          ? Number(prod.default_selling_price)
          : safeNumber(newLines[index].selling_price);
      if (value === "subunit") {
        newLines[index].selling_price =
          perPack && perPack > 0 && mainPrice > 0 ? String(subunitPriceFromMain(mainPrice, perPack)) : "";
      } else if (prod?.default_selling_price != null) {
        newLines[index].selling_price = String(prod.default_selling_price);
      }
    }
    setSalesLines(newLines);
  };

  // Keyboard-only path from the last product line to Save (2026-11-16):
  // Enter on the last line field focuses "+ Add Product Line"; from
  // Universal keyboard rule (2026-11-16, UMAIR approved): one sequential
  // chain for the sale form — Add Product Line -> Discount type ->
  // Discount amount -> Tax Rate -> Cash Received -> Save. Enter confirms
  // the current step (native click on Add/Save, jump to the amount on
  // the toggle); Right/Down moves to the next step, Left/Up moves to
  // the previous step to edit. There is no "Go to Save" button any
  // more — Save is the last step of the chain, never beside the
  // product lines. On the Discount type the arrows switch Flat/% (a
  // radiogroup); at the ends they move on — Left on Flat returns to
  // Add Product Line, Right on % moves to the discount amount.
  const handleSaleActionArrowKeys = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.currentTarget;
    const focusElement = (selector: string) => {
      const el = document.querySelector(selector);
      if (el instanceof HTMLElement) el.focus();
    };
    const isNext = event.key === "ArrowRight" || event.key === "ArrowDown";
    const isPrev = event.key === "ArrowLeft" || event.key === "ArrowUp";
    if (isNext) {
      if (target.hasAttribute("data-sale-add-line")) {
        event.preventDefault();
        focusElement("[data-sale-discount-type][aria-checked='true']");
      } else if (target.getAttribute("data-sale-discount-type") === "flat") {
        event.preventDefault();
        clearCreditOverrideState();
        setSalesDiscountType("percent");
        focusElement("[data-sale-discount-type='percent']");
      } else if (target.getAttribute("data-sale-discount-type") === "percent") {
        event.preventDefault();
        focusElement("[data-sale-invoice-discount]");
      }
    } else if (isPrev) {
      if (target.hasAttribute("data-sale-add-line")) {
        // Back to the last field of the last product line (Bonus) so the
        // cashier can edit the line they just finished.
        event.preventDefault();
        if (salesLines.length > 0) focusElement(`[data-sale-bonus="${salesLines.length - 1}"]`);
      } else if (target.getAttribute("data-sale-discount-type") === "percent") {
        event.preventDefault();
        clearCreditOverrideState();
        setSalesDiscountType("flat");
        focusElement("[data-sale-discount-type='flat']");
      } else if (target.getAttribute("data-sale-discount-type") === "flat") {
        event.preventDefault();
        focusElement("[data-sale-add-line]");
      } else if (target.hasAttribute("data-sale-save")) {
        event.preventDefault();
        if (document.querySelector("[data-sale-cash-received]")) focusElement("[data-sale-cash-received]");
        else focusElement("[data-sale-tax-rate]");
      }
    } else if (event.key === "Enter" && target.hasAttribute("data-sale-discount-type")) {
      event.preventDefault();
      focusElement("[data-sale-invoice-discount]");
    }
  };

  // Totals-block keys (2026-11-16, universal rule): Enter confirms the
  // value and moves to the next step; Right/Down skips to the next step;
  // Left/Up goes back to the previous step to edit. Left/Right only
  // navigate at the caret edges of a text input, so the cashier can
  // still move the caret inside a value; Up/Down always navigate
  // (single-line inputs have no native Up/Down). Without this the
  // shared chain would fall back to adding a product line here.
  const handleSaleTotalsKeys = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.currentTarget;
    const focusElement = (selector: string) => {
      const el = document.querySelector(selector);
      if (el instanceof HTMLElement) el.focus();
    };
    const isAmount = target.hasAttribute("data-sale-invoice-discount");
    const isTax = target.hasAttribute("data-sale-tax-rate");
    const isCash = target.hasAttribute("data-sale-cash-received");
    if (!isAmount && !isTax && !isCash) return;
    const hasCash = document.querySelector("[data-sale-cash-received]") !== null;
    const atCaretEdge = (key: string) => {
      if (!(target instanceof HTMLInputElement)) return true;
      if (key === "ArrowLeft") return target.selectionStart === 0 && target.selectionEnd === 0;
      if (key === "ArrowRight") return target.selectionStart === target.value.length && target.selectionEnd === target.value.length;
      return true;
    };
    const next = () => {
      if (isAmount) focusElement("[data-sale-tax-rate]");
      else if (isTax) focusElement(hasCash ? "[data-sale-cash-received]" : "[data-sale-save]");
      else focusElement("[data-sale-save]");
    };
    const prev = () => {
      if (isAmount) focusElement("[data-sale-discount-type][aria-checked='true']");
      else if (isTax) focusElement("[data-sale-invoice-discount]");
      else focusElement("[data-sale-tax-rate]");
    };
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      next();
      return;
    }
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      if (!atCaretEdge(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      next();
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      if (!atCaretEdge(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      prev();
    }
  };

  const handleSalesCustomerChange = async (customerId: string) => {
    const requestVersion = ++salesPricingRequest.current;
    const unchangedLines = new Set(salesLines);
    setSelectedCustomerIdForSale(customerId === "" ? null : customerId);
    clearCreditOverrideState();
    if (!customerId) { setSalesPaymentType("cash"); setSaleAccountId(""); return; }
    // Payment type follows the customer: a credit customer (preferred
    // credit, or any non-cash-only policy on the wholesale form) starts
    // on Credit, a cash-only/walk-in customer on Cash. Previously every
    // pick forced Cash and clearing flipped oddly, so a credit invoice
    // had to be re-chosen by hand.
    const pickedForPayment = customers.find((customer) => String(customer.id) === String(customerId));
    if (pickedForPayment) {
      const wantsCredit = pickedForPayment.credit_policy !== "cash_only"
        && (pickedForPayment.preferred_payment_method === "credit" || !quickSaleMode);
      setSalesPaymentType(wantsCredit ? "credit" : "cash");
      if (wantsCredit) setSaleAccountId("");
    }
    // Payment-type step (2026-11-16): a cash-only customer is cash by
    // definition, so nothing is asked. A customer who may take credit
    // is asked Cash or Credit right here — the payment-type select is
    // focused and opened, and choosing advances the chain. Retail POS
    // has its own payment picker, so this only runs on the full form.
    if (!quickSaleMode) {
      const pickedCustomer = customers.find((customer) => String(customer.id) === String(customerId));
      if (pickedCustomer && pickedCustomer.credit_policy !== "cash_only" && pickedCustomer.preferred_payment_method !== "credit") {
        requestAnimationFrame(() => {
          const paymentTypeSelect = document.querySelector("[data-sale-payment-type]");
          if (!(paymentTypeSelect instanceof HTMLSelectElement)) return;
          paymentTypeSelect.focus();
          try {
            paymentTypeSelect.showPicker();
          } catch {
            // showPicker is unavailable in some browsers; focus alone
            // still lands the cashier on the payment-type question.
          }
        });
      }
    }
    const prices = await loadRecentCustomerPrices(customerId);
    if (requestVersion !== salesPricingRequest.current) return;
    setSalesLines((current) => current.map((line) => {
      if (!line.product_id || !unchangedLines.has(line)) return line;
      return applyRecentPrice(line, products.find((product) => String(product.id) === String(line.product_id)), prices.get(String(line.product_id)));
    }));
  };

  // Phase C (user-visit UX): quick-add a customer from inside the sale.
  // Only name/phone/address/payment-mode are asked. No credit limit is
  // sent, so the API stores null (unlimited until the owner sets one).
  // Credit mode creates the customer with an unrestricted policy — a
  // cash_only policy would make the very next credit save fail — and
  // Cash mode with cash_only. On success the new customer joins the
  // local list and is selected in this sale with the matching payment
  // type, so the cashier keeps scanning without leaving the sale.
  const handleQuickAddCustomer = async (fields: QuickAddCustomerFields) => {
    if (currentProfile?.role !== "owner") return;
    setQuickAddCustomerBusy(true);
    setQuickAddCustomerError(null);
    const creditPolicy = fields.paymentMode === "credit" ? "unrestricted" : "cash_only";
    // Slice S5 — desktop offline (or a POST that never reaches the
    // server): save the customer on this device with a client-generated
    // UUID — the same id becomes the server id on sync, so a sale made
    // against it needs no rewrite. The audit log is server-side only,
    // so it is skipped for a local save (the sync creates the row).
    // The web build keeps the POST flow exactly as-is.
    const saveLocally = async (): Promise<Customer | null> => {
      if (!isDesktopApp() || !currentOrganizationId || !currentProfile?.id) return null;
      const scope = `${currentOrganizationId}:${currentProfile.id}`;
      const local: Customer = {
        id: crypto.randomUUID(),
        customer_name: fields.name,
        shop_name: null,
        phone: fields.phone || null,
        whatsapp: null,
        city: null,
        area: null,
        address: fields.address || null,
        customer_type: "Retailer",
        credit_policy: creditPolicy,
        credit_limit: null,
        credit_days: null,
        allow_over_limit: false,
        allow_overdue_sales: false,
        preferred_payment_method: fields.paymentMode,
        is_active: true,
      };
      try {
        await getLocalCustomersBackend().upsert(scope, newLocalCustomerCreateRow(local as unknown as Record<string, unknown>));
      } catch {
        return null;
      }
      notifyLocalCustomersChanged();
      return local;
    };
    const afterSaved = async (created: Customer, savedOffline: boolean) => {
      setCustomers(current => current.some(customer => customer.id === created.id) ? current : [...current, created]);
      setQuickAddCustomerOpen(false);
      setQuickAddCustomerError(null);
      await handleSalesCustomerChange(created.id);
      handleSalesPaymentTypeChange(fields.paymentMode === "credit" ? "credit" : "cash");
      setSalesMessage(savedOffline
        ? t('offline.customerSavedOffline').replace('{name}', created.customer_name)
        : t('pos.quickAddCustomerAdded').replace('{name}', created.customer_name));
      setSaleScanFocus(value => value + 1);
      void fetchCustomers();
    };
    if (isDesktopApp() && typeof navigator !== "undefined" && !navigator.onLine) {
      const local = await saveLocally();
      setQuickAddCustomerBusy(false);
      if (!local) {
        setQuickAddCustomerError(t('page.failedSaveCustomer'));
        return;
      }
      await afterSaved(local, true);
      return;
    }
    let response: Response;
    try {
      response = await cloudFetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_name: fields.name,
          phone: fields.phone || null,
          address: fields.address || null,
          preferred_payment_method: fields.paymentMode,
          credit_policy: creditPolicy,
        }),
      });
    } catch {
      // The POST never reached the server — on desktop save on this
      // device instead of failing the sale; on web report the failure.
      if (isDesktopApp()) {
        const local = await saveLocally();
        setQuickAddCustomerBusy(false);
        if (!local) {
          setQuickAddCustomerError(t('page.failedSaveCustomer'));
          return;
        }
        await afterSaved(local, true);
        return;
      }
      setQuickAddCustomerBusy(false);
      setQuickAddCustomerError(t('page.failedSaveCustomer'));
      return;
    }
    const result = await response.json();
    setQuickAddCustomerBusy(false);
    if (response.ok && isCreateApprovalReceipt(result)) {
      setQuickAddCustomerError("Customer sent for approval. Select the customer after approval.");
      return;
    }
    if (!response.ok || !result.ok || !result.customer?.id) {
      setQuickAddCustomerError(result.error ?? t('page.failedSaveCustomer'));
      return;
    }
    const created: Customer = {
      id: result.customer.id,
      customer_name: result.customer.customer_name ?? fields.name,
      shop_name: null,
      phone: fields.phone || null,
      whatsapp: null,
      city: null,
      area: null,
      address: fields.address || null,
      customer_type: "Retailer",
      credit_policy: creditPolicy,
      credit_limit: null,
      credit_days: null,
      allow_over_limit: false,
      allow_overdue_sales: false,
      preferred_payment_method: fields.paymentMode,
      is_active: true,
    };
    await createAuditLog({
      action: "created",
      entity_type: "customer",
      entity_id: created.id,
      entity_label: created.customer_name,
      description: t('page.createdCustomer').replace('{name}', created.customer_name),
      new_values: {
        customer_name: created.customer_name,
        phone: created.phone,
        credit_policy: creditPolicy,
      },
    });
    await afterSaved(created, false);
  };

  const handleSalesOrderCustomerChange = async (customerId: string) => {
    setSoCustomerId(customerId);
    if (!customerId) return;
    const prices = await loadRecentCustomerPrices(customerId);
    setSoLines((current) => current.map((line) => {
      if (!line.product_id) return line;
      return applyRecentPrice(line, products.find((product) => String(product.id) === String(line.product_id)), prices.get(String(line.product_id)));
    }));
  };

  const handleSalesPaymentTypeChange = (paymentType: "cash" | "card" | "credit") => {
    setSalesPaymentType(paymentType);
    if (paymentType === "credit") { setSaleSplitRows(null); }
    // Payment type and account must agree: Cash type means the built-in
    // Cash account, never a named account left selected underneath.
    if (paymentType === "cash") setSaleAccountId("");
    clearCreditOverrideState();
    // A credit sale needs a real customer: the Walk-in customer is cash-only,
    // so switching to credit while it is selected clears the selection and
    // forces an explicit customer choice (the save stays blocked until then).
    if (paymentType === "credit" && selectedCustomerIdForSale && selectedCustomerIdForSale === walkInCustomerId.current) {
      setSelectedCustomerIdForSale(null);
    }
  };

  const handleSalesInvoiceDateChange = (value: string) => {
    setSalesInvoiceDate(value);
    clearCreditOverrideState();
  };

  const handleCustomerPaymentCustomerChange = (customerId: string) => {
    setSelectedCustomerPaymentId(customerId === "" ? null : customerId);
    setCustomerPaymentAllocationsByInvoice({});
  };

  const handleCustomerPaymentAmountChange = (amount: string) => {
    setCustomerPaymentAmount(amount);
    setCustomerPaymentAllocationsByInvoice({});
  };

  const handleCustomerPaymentAllocationChange = (invoiceId: string, amount: string) => {
    setCustomerPaymentAllocationsByInvoice((current) => ({
      ...current,
      [invoiceId]: amount,
    }));
  };

  const handleAutoAllocateCustomerPayment = () => {
    const paymentAmount = Number(customerPaymentAmount);
    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      setCustomerPaymentError(t('page.validPaymentAutoAlloc'));
      setCustomerPaymentMessage(null);
      return;
    }

    let remainingPaymentAmount = paymentAmount;
    const nextAllocations: Record<string, string> = {};

    unpaidCreditInvoicesForSelectedPaymentCustomer.forEach((invoice) => {
      if (remainingPaymentAmount <= 0) return;
      const allocationAmount = Math.min(remainingPaymentAmount, invoice.remainingUnpaidAmount);
      if (allocationAmount > 0) {
        nextAllocations[invoice.transaction.id] = String(allocationAmount);
        remainingPaymentAmount -= allocationAmount;
      }
    });

    setCustomerPaymentError(null);
    setCustomerPaymentAllocationsByInvoice(nextAllocations);
  };

  const handleSupplierPaymentSupplierChange = (supplierId: string) => {
    setSelectedSupplierPaymentId(supplierId === "" ? null : supplierId);
    setSupplierPaymentAllocationsByInvoice({});
  };

  const handleSupplierPaymentAmountChange = (amount: string) => {
    setSupplierPaymentAmount(amount);
    setSupplierPaymentAllocationsByInvoice({});
  };

  const handleSupplierPaymentAllocationChange = (invoiceId: string, amount: string) => {
    setSupplierPaymentAllocationsByInvoice((current) => ({
      ...current,
      [invoiceId]: amount,
    }));
  };

  const handleAutoAllocateSupplierPayment = () => {
    const paymentAmount = Number(supplierPaymentAmount);
    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      setSupplierPaymentError(t('page.validPaymentAutoAlloc'));
      setSupplierPaymentMessage(null);
      return;
    }

    // Oldest due first (due = purchase date + supplier credit days);
    // manual edits afterwards still override. Any excess stays
    // unallocated and is the supplier's explicit advance.
    const { allocations, advance } = allocateOldestDueFirst({
      amount: paymentAmount,
      openInvoices: unpaidPurchaseInvoicesForSelectedPaymentSupplier.map((invoice) => ({
        id: invoice.transaction.id,
        remainingPayable: invoice.remainingPayableAmount,
        purchaseDate: invoice.purchaseDate,
        dueDate: dueDateOf({
          supplierId: invoice.transaction.supplier_id,
          remainingPayable: invoice.remainingPayableAmount,
          purchaseDate: invoice.purchaseDate,
          creditDays: invoice.supplier?.credit_days ?? null,
        }),
      })),
    });
    const nextAllocations: Record<string, string> = {};
    allocations.forEach(({ id, amount }) => { nextAllocations[id] = String(amount); });

    setSupplierPaymentError(null);
    setSupplierPaymentMessage(advance > 0
      ? `Allocated oldest due first. ${formatBooksMoney(advance)} extra will stay as this supplier's advance.`
      : null);
    setSupplierPaymentAllocationsByInvoice(nextAllocations);
  };

  const createAuditLog = async (params: {
    action: string;
    entity_type: string;
    entity_id?: string | number | null;
    entity_label?: string | null;
    description?: string | null;
    old_values?: Record<string, unknown> | null;
    new_values?: Record<string, unknown> | null;
  }) => {
    if (!currentOrganizationId) {
      console.error("Organization not loaded. Cannot create audit log.");
      return;
    }

    const payload = {
      organization_id: currentOrganizationId,
      actor_profile_id: currentProfile?.id ?? null,
      actor_email: currentProfile?.email ?? currentUser?.email ?? null,
      action: params.action,
      entity_type: params.entity_type,
      entity_id: params.entity_id == null ? null : String(params.entity_id),
      entity_label: params.entity_label ?? null,
      description: params.description ?? null,
      old_values: params.old_values ?? null,
      new_values: params.new_values ?? null,
    };

    try {
      const { error } = await supabase.from("audit_logs").insert(payload);

      if (error) {
        console.error("Supabase audit log insert error:", JSON.stringify(error, null, 2));
        return;
      }

      await fetchAuditLogs(currentOrganizationId);
    } catch (err) {
      console.error("Unexpected audit log insert error:", err);
    }
  };

  // G3 Slice A — expense-review status flips go through PATCH
  // /api/purchases/[id] (service-role, CLOUD) instead of a direct
  // client write on purchase_transactions. Web uses authorizedFetch;
  // desktop uses cloudFetch (10s timeout, Vercel origin). The client
  // sends the status only — the server sets expense_reviewed_at (now())
  // and rejects any other key with 400. Returns { ok: true } on
  // success, { ok: false, error } otherwise — callers decide whether
  // the failure is fatal (review buttons) or a warning (AI draft,
  // expense save). A network error throws nothing: it comes back as
  // { ok: false } so the caller can treat it the same way.
  const updatePurchaseExpenseReview = async (
    purchaseId: string,
    body: { expense_review_status: string },
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const fetchImpl = isDesktopApp() ? cloudFetch : authorizedFetch;
      const res = await fetchImpl(`/api/purchases/${purchaseId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await readJsonBody(res);
        const message =
          typeof data?.error === "string" && data.error ? data.error : `HTTP ${res.status}`;
        return { ok: false, error: message };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err ?? "") };
    }
  };

  const expenseTypes = [
    "Purchase Transport",
    "Sales Delivery",
    "Fuel",
    "Vehicle Rent",
    "Loading/Unloading",
    "Salary",
    "Electricity",
    "Shop/Warehouse Rent",
    "Food/Travel",
    "Maintenance",
    "Other",
  ];
  const aiRequiredFields: Record<string, string[]> = {
    create_task: ["title"],
    create_purchase_draft: ["supplier_id", "product_id", "quantity", "purchase_price", "selling_price"],
    create_sale_draft: ["customer_id", "product_id", "quantity", "selling_price", "payment_type"],
    create_expense_draft: ["amount", "expense_type"],
  };
  const aiQuestionLabels: Record<string, string> = {
    supplier_id: t('page.aiQSupplier'),
    customer_id: t('page.aiQCustomer'),
    product_id: t('page.aiQProduct'),
    quantity: t('page.aiQQuantity'),
    purchase_price: t('page.aiQPurchasePrice'),
    selling_price: t('page.aiQSellingPrice'),
    payment_type: t('page.aiQPaymentType'),
    title: t('page.aiQTitle'),
    amount: t('page.aiQAmount'),
    expense_type: t('page.aiQExpenseType'),
  };
  const aiConversationQuestionOrder: Record<string, string[]> = {
    create_purchase_draft: ["supplier_id", "product_id", "quantity", "purchase_price", "selling_price"],
    create_sale_draft: ["customer_id", "product_id", "quantity", "selling_price", "payment_type"],
    create_expense_draft: ["amount", "expense_type"],
    create_task: ["title"],
  };
  const aiConversationQuestionText: Record<string, string> = {
    supplier_id: t('page.aiQSupplier'),
    customer_id: t('page.aiQCustomer'),
    product_id: t('page.aiQProduct'),
    quantity: t('page.aiQQuantityCartons'),
    purchase_price: t('page.aiQPurchasePrice'),
    selling_price: t('page.aiQSellingPrice'),
    payment_type: t('page.aiQPaymentType'),
    amount: t('page.aiQAmount'),
    expense_type: t('page.aiQExpenseTypeWhat'),
    title: t('page.aiQTitle'),
  };
  const getNextMissingField = (actionType: string, missingFields: string[]) => {
    const preferredOrder = aiConversationQuestionOrder[actionType] ?? [];
    return preferredOrder.find((field) => missingFields.includes(field)) ?? missingFields[0] ?? "";
  };
  const getAiDraftMissingFields = (draft: AiActionDraft) =>
    Array.isArray(draft.missing_fields) ? draft.missing_fields.filter(Boolean) : [];
  const getParsedText = (data: Record<string, unknown>, field: string) => {
    const value = data[field];
    return typeof value === "string" && value.trim() ? value.trim() : "";
  };
  const getParsedNumber = (data: Record<string, unknown>, field: string) => {
    const value = Number(data[field]);
    return Number.isFinite(value) && value > 0 ? value : null;
  };
  const matchTextEntity = <T extends { id: string | number }>(
    command: string,
    items: T[],
    getLabels: (item: T) => Array<string | null | undefined>
  ) => {
    const normalizedCommand = command.toLowerCase();
    return (
      items.find((item) =>
        getLabels(item).some((label) => {
          const normalizedLabel = String(label ?? "").trim().toLowerCase();
          return (
            normalizedLabel.length >= 3 &&
            (normalizedCommand.includes(normalizedLabel) ||
              (normalizedCommand.length >= 3 && normalizedLabel.includes(normalizedCommand)))
          );
        })
      ) ?? null
    );
  };
  const extractCommandNumbers = (command: string) =>
    Array.from(command.matchAll(/\b\d+(?:\.\d+)?\b/g)).map((match) => Number(match[0]));
  const productSizePattern = /^\s*(ml|milliliter|millilitre|l|liter|litre|g|gram|kg|kilo)\b/i;
  const isProductSizeNumber = (command: string, matchIndex: number, matchLength: number) =>
    productSizePattern.test(command.slice(matchIndex + matchLength));
  const extractQuantityFromText = (text: string) => {
    const quantityMatch = text.match(/\b(\d+(?:\.\d+)?)\s*(carton|cartons|box|boxes|piece|pieces|pcs|unit|units)\b/i);
    if (quantityMatch) return Number(quantityMatch[1]);
    const wordQuantityMatch = text.match(
      /\b(one|two|three|four|five|six|seven|eight|nine|ten)\s*(carton|cartons|box|boxes|piece|pieces|pcs|unit|units)\b/i
    );
    return wordQuantityMatch ? parseSimpleSpokenNumber(wordQuantityMatch[1]) : null;
  };
  const parseSimpleSpokenNumber = (text: string) => {
    const normalizedText = text
      .toLowerCase()
      .replace(/[-,]/g, " ")
      .replace(/\b(price|rate|amount|purchase|selling|sale|cost|is|hai|kya|kitni|rs|rupees|pkr)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const directNumber = normalizedText.match(/\b\d+(?:\.\d+)?\b/);
    if (directNumber) return Number(directNumber[0]);
    const spokenNumberMap: Record<string, number> = {
      zero: 0,
      one: 1,
      two: 2,
      three: 3,
      four: 4,
      five: 5,
      six: 6,
      seven: 7,
      eight: 8,
      nine: 9,
      ten: 10,
      eleven: 11,
      twelve: 12,
      thirteen: 13,
      fourteen: 14,
      fifteen: 15,
      sixteen: 16,
      seventeen: 17,
      eighteen: 18,
      nineteen: 19,
      twenty: 20,
      thirty: 30,
      forty: 40,
      fifty: 50,
      hundred: 100,
      thousand: 1000,
    };
    if (normalizedText === "one thousand") return 1000;
    if (normalizedText === "twelve hundred") return 1200;
    if (normalizedText === "fifteen hundred") return 1500;
    const words = normalizedText.split(" ").filter(Boolean);
    if (words.length === 1) return spokenNumberMap[words[0]] ?? null;
    if (words.length === 2 && words[1] === "hundred" && spokenNumberMap[words[0]]) return spokenNumberMap[words[0]] * 100;
    if (words.length === 2 && words[1] === "thousand" && spokenNumberMap[words[0]]) return spokenNumberMap[words[0]] * 1000;
    return null;
  };
  const extractFirstNonSizeNumber = (text: string) => {
    for (const match of text.matchAll(/\b\d+(?:\.\d+)?\b/g)) {
      if (!isProductSizeNumber(text, match.index ?? 0, match[0].length)) {
        return Number(match[0]);
      }
    }
    return parseSimpleSpokenNumber(text);
  };
  const extractPriceFromText = (text: string, field?: "purchase_price" | "selling_price") => {
    const lowerText = text.toLowerCase();
    const specificPattern =
      field === "purchase_price"
        ? /(?:purchase price|purchase rate|cost price|cost|buying price|buy price|price|rate|at)\s*(?:is|=|:)?\s*(\d+(?:\.\d+)?)/i
        : field === "selling_price"
          ? /(?:selling price|sale price|sell price|price|rate|at)\s*(?:is|=|:)?\s*(\d+(?:\.\d+)?)/i
          : /(?:price|rate|at)\s*(?:is|=|:)?\s*(\d+(?:\.\d+)?)/i;
    const specificMatch = lowerText.match(specificPattern);
    if (specificMatch) return Number(specificMatch[1]);
    return extractFirstNonSizeNumber(text);
  };
  const tokenizeSearchText = (text: string) =>
    text
      .toLowerCase()
      .split(/[^a-z0-9.]+/)
      .map((token) => token.trim())
      .filter((token) => token.length >= 2);
  const matchProductFromText = (text: string) => {
    const tokens = tokenizeSearchText(text);
    if (tokens.length === 0) return null;
    const scoredProducts = products
      .map((product) => {
        const productName = String(product.name ?? "").toLowerCase();
        const score = tokens.reduce((sum, token) => sum + (productName.includes(token) ? 1 : 0), 0);
        return { product, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || String(a.product.name).localeCompare(String(b.product.name)));
    return scoredProducts[0]?.product ?? null;
  };
  const expenseActionKeywords = /\b(expense|transport|delivery|fuel|vehicle|rent|loading|unloading|salary|electricity|food|travel|maintenance)\b/;
  const detectAiExpenseType = (command: string) => {
    if (command.includes("transport")) return "Purchase Transport";
    if (command.includes("delivery")) return "Sales Delivery";
    if (command.includes("fuel")) return "Fuel";
    if (command.includes("vehicle")) return "Vehicle Rent";
    if (command.includes("loading") || command.includes("unloading")) return "Loading/Unloading";
    if (command.includes("salary")) return "Salary";
    if (command.includes("electricity")) return "Electricity";
    if (command.includes("rent")) return "Shop/Warehouse Rent";
    if (command.includes("food") || command.includes("travel")) return "Food/Travel";
    if (command.includes("maintenance")) return "Maintenance";
    if (command.includes("other")) return "Other";
    return null;
  };
  const generateAiInvoiceNumber = (prefix: string) => {
    const timestamp = new Date()
      .toISOString()
      .replace(/[-:TZ.]/g, "")
      .slice(0, 14);
    return `${prefix}-${timestamp}`;
  };
  const getLatestPurchasePriceSnapshotForProduct = (productId: string | number) => {
    const latestPurchaseItem = purchaseItems
      .filter(
        (item) =>
          String(item.product_id) === String(productId) &&
          Number.isFinite(Number(item.purchase_price)) &&
          Number(item.purchase_price) > 0
      )
      .sort((a, b) => {
        const aTransaction = purchaseTransactions.find((tx) => tx.id === a.purchase_transaction_id);
        const bTransaction = purchaseTransactions.find((tx) => tx.id === b.purchase_transaction_id);
        return new Date(bTransaction?.created_at ?? 0).getTime() - new Date(aTransaction?.created_at ?? 0).getTime();
      })[0];
    const product = products.find((item) => String(item.id) === String(productId));
    const latestPurchasePrice = Number(latestPurchaseItem?.purchase_price);
    const productLastPurchasePrice = Number(product?.last_purchase_price);
    return Number.isFinite(latestPurchasePrice) && latestPurchasePrice > 0
      ? latestPurchasePrice
      : Number.isFinite(productLastPurchasePrice) && productLastPurchasePrice > 0
        ? productLastPurchasePrice
        : null;
  };
  const getAvailableStockForProduct = (productId: string | number) => {
    const product = products.find((item) => String(item.id) === String(productId));
    return product && product.current_stock != null
      ? safeNumber(product.current_stock)
      : 0;
  };
  const getEffectiveOversellingPolicy = (product: Product): "allow" | "block" => {
    if (product.overselling_policy === "allow" || product.overselling_policy === "block") {
      return product.overselling_policy;
    }
    let categoryId = product.category_id;
    let hops = 0;
    while (categoryId && hops < 20) {
      const category = categories.find((c) => String(c.id) === String(categoryId));
      if (!category) break;
      if (category.overselling_policy === "allow" || category.overselling_policy === "block") {
        return category.overselling_policy;
      }
      categoryId = category.parent_category_id;
      hops += 1;
    }
    return currentOrganization?.overselling_policy === "block" ? "block" : "allow";
  };
  const getOversellingViolationMessage = (product: Product, quantity: number, unitMode?: string): string | null => {
    if (getEffectiveOversellingPolicy(product) !== "block") return null;
    const available = getAvailableStockForProduct(product.id);
    // Stock is tracked in main units; convert subunit quantities first.
    const mainQuantity =
      unitMode === "subunit" && Number(product.units_per_pack ?? 0) > 0
        ? quantity / Number(product.units_per_pack)
        : quantity;
    if (mainQuantity > available) {
      return t('page.cannotSell').replace('{qty}', String(quantity)).replace('{unit}', unitMode === "subunit" ? t('sell.units') : "").replace('{product}', product.name).replace('{available}', String(available));
    }
    return null;
  };
  const evaluateAiDraftData = (actionType: string, parsedData: Record<string, unknown>) => {
    const product = products.find((item) => String(item.id) === String(parsedData.product_id));
    const supplier = suppliers.find((item) => String(item.id) === String(parsedData.supplier_id));
    const customer = customers.find((item) => String(item.id) === String(parsedData.customer_id));
    const linkedPurchase = purchaseTransactions.find((item) => String(item.id) === String(parsedData.purchase_transaction_id));
    const linkedSale = salesTransactions.find((item) => String(item.id) === String(parsedData.sales_transaction_id));
    const quantity = getParsedNumber(parsedData, "quantity");
    const purchasePrice = getParsedNumber(parsedData, "purchase_price");
    const sellingPrice = getParsedNumber(parsedData, "selling_price");
    const amount = getParsedNumber(parsedData, "amount");
    const paymentType = getParsedText(parsedData, "payment_type");
    const expenseType = getParsedText(parsedData, "expense_type");
    const normalizedData = {
      ...parsedData,
      product_name: product?.name ?? parsedData.product_name ?? null,
      supplier_name: supplier?.supplier_name ?? parsedData.supplier_name ?? null,
      customer_name: customer?.customer_name ?? parsedData.customer_name ?? null,
      purchase_invoice_number: linkedPurchase?.invoice_number ?? parsedData.purchase_invoice_number ?? null,
      sales_invoice_number: linkedSale?.invoice_number ?? parsedData.sales_invoice_number ?? null,
    };
    const requiredFields = aiRequiredFields[actionType] ?? ["supported_action_type"];
    const missingFields = requiredFields.filter((field) => {
      if (field === "supplier_id") return !supplier;
      if (field === "customer_id") return !customer;
      if (field === "product_id") return !product;
      if (field === "quantity") return !quantity;
      if (field === "purchase_price") return !purchasePrice;
      if (field === "selling_price") return !sellingPrice;
      if (field === "payment_type") return paymentType !== "cash" && paymentType !== "credit";
      if (field === "amount") return !amount;
      if (field === "title") return !getParsedText(normalizedData, "title");
      if (field === "expense_type") return !expenseType || !expenseTypes.includes(expenseType);
      return true;
    });
    const followUpQuestions = missingFields.map((field) => ({
      field,
      question: aiQuestionLabels[field] ?? t('page.provideField').replace('{field}', field),
      input_type: ["quantity", "purchase_price", "selling_price", "amount"].includes(field) ? "number" : "text",
    }));
    const readyToExecute = missingFields.length === 0 && actionType !== "unknown";
    let confirmationSummary = t('page.commandUnmatched');
    let executionPreview: Record<string, unknown> = { note: confirmationSummary };

    if (actionType === "create_task") {
      const title = getParsedText(normalizedData, "title");
      confirmationSummary = t('page.prepareTask').replace('{title}', title || t('page.taskTitleNeeded'));
      executionPreview = {
        title,
        priority: "medium",
        status: "pending",
      };
    } else if (actionType === "create_purchase_draft") {
      const total = (quantity ?? 0) * (purchasePrice ?? 0);
      confirmationSummary = t('page.preparePurchaseDraft').replace('{product}', product?.name ?? t('page.unknownProduct')).replace('{supplier}', supplier?.supplier_name ?? t('page.unknownSupplier'));
      executionPreview = {
        supplier: supplier?.supplier_name ?? null,
        product: product?.name ?? null,
        quantity,
        purchase_price: purchasePrice,
        selling_price: sellingPrice,
        estimated_total_purchase_value: total,
        note: t('page.createPurchaseInvoiceDesc'),
      };
    } else if (actionType === "create_sale_draft") {
      const availableStock = product ? getAvailableStockForProduct(product.id) : null;
      const total = (quantity ?? 0) * (sellingPrice ?? 0);
      confirmationSummary = t('page.prepareSaleDraft').replace('{customer}', customer?.customer_name ?? t('sell.unknownCustomer')).replace('{product}', product?.name ?? t('page.unknownProduct'));
      executionPreview = {
        customer: customer?.customer_name ?? null,
        product: product?.name ?? null,
        quantity,
        selling_price: sellingPrice,
        estimated_sale_total: total,
        payment_type: paymentType || null,
        available_stock: availableStock,
        stock_warning:
          availableStock !== null && quantity !== null && availableStock < quantity
            ? t('page.stockBelowRequested').replace('{available}', String(availableStock)).replace('{quantity}', String(quantity))
            : null,
        note: t('page.createSalesInvoiceDesc'),
      };
    } else if (actionType === "create_expense_draft") {
      confirmationSummary = t('page.prepareExpenseDraft').replace('{type}', expenseType || t('page.unknownExpenseType')).replace('{amount}', formatBooksMoney(amount));
      executionPreview = {
        expense_type: expenseType || null,
        amount,
        notes: getParsedText(normalizedData, "notes") || null,
        linked_supplier: supplier?.supplier_name ?? null,
        linked_customer: customer?.customer_name ?? null,
        linked_purchase_invoice: linkedPurchase?.invoice_number ?? null,
        linked_sales_invoice: linkedSale?.invoice_number ?? null,
        note: t('page.createExpenseDesc'),
      };
    }

    return {
      parsedData: normalizedData,
      missingFields,
      followUpQuestions,
      readyToExecute,
      confirmationSummary,
      executionPreview,
      related_customer_id: customer?.id ?? null,
      related_supplier_id: supplier?.id ?? null,
      related_product_id: product?.id ?? null,
    };
  };
  const parseAiCommand = (command: string) => {
    const trimmedCommand = command.trim();
    const lowerCommand = trimmedCommand.toLowerCase();
    const matchedProduct = matchProductFromText(trimmedCommand) ?? matchTextEntity(trimmedCommand, products, (product) => [product.name]);
    const matchedCustomer = matchTextEntity(trimmedCommand, customers, (customer) => [
      customer.customer_name,
      customer.shop_name,
    ]);
    const matchedSupplier = matchTextEntity(trimmedCommand, suppliers, (supplier) => [
      supplier.supplier_name,
      supplier.contact_person,
    ]);
    const purchasePriceMatch = lowerCommand.match(/purchase price\s+(\d+(?:\.\d+)?)/);
    const sellingPriceMatch = lowerCommand.match(/selling price\s+(\d+(?:\.\d+)?)/);
    const amountMatch = lowerCommand.match(/(?:expense|transport|delivery|fuel|vehicle|rent|loading|unloading|salary|electricity|food|travel|maintenance)[^\d]*(\d+(?:\.\d+)?)/);
    const actionType = lowerCommand.match(/\b(task|call|remind|follow up)\b/)
      ? "create_task"
      : lowerCommand.match(expenseActionKeywords)
        ? "create_expense_draft"
        : lowerCommand.match(/\b(purchase|bought|buy|from supplier)\b/)
          ? "create_purchase_draft"
          : lowerCommand.match(/\b(sale|sell|sold|customer)\b/)
            ? "create_sale_draft"
            : "unknown";
    const parsedData: Record<string, unknown> = {
      title: actionType === "create_task" ? trimmedCommand.replace(/^add task:\s*/i, "").trim() : null,
      product_id: matchedProduct?.id ?? null,
      customer_id: matchedCustomer?.id ?? null,
      supplier_id: matchedSupplier?.id ?? null,
      quantity: actionType === "create_purchase_draft" || actionType === "create_sale_draft" ? extractQuantityFromText(trimmedCommand) : null,
      purchase_price: purchasePriceMatch ? Number(purchasePriceMatch[1]) : actionType === "create_purchase_draft" ? extractPriceFromText(trimmedCommand, "purchase_price") : null,
      selling_price: sellingPriceMatch ? Number(sellingPriceMatch[1]) : actionType === "create_purchase_draft" || actionType === "create_sale_draft" ? extractPriceFromText(trimmedCommand, "selling_price") : null,
      payment_type: lowerCommand.includes("credit") ? "credit" : lowerCommand.includes("cash") ? "cash" : null,
      amount: amountMatch ? Number(amountMatch[1]) : actionType === "create_expense_draft" ? extractFirstNonSizeNumber(trimmedCommand) : null,
      expense_type: actionType === "create_expense_draft" ? detectAiExpenseType(lowerCommand) : null,
      original_command: trimmedCommand,
    };
    return { actionType, ...evaluateAiDraftData(actionType, parsedData) };
  };

  const addAiActionMessage = async ({
    draftId,
    role,
    messageType,
    messageText,
    relatedField = null,
    parsedValue = null,
  }: {
    draftId: string | null;
    role: "owner" | "assistant" | "system";
    messageType: "command" | "question" | "answer" | "confirmation" | "execution" | "error" | "text";
    messageText: string;
    relatedField?: string | null;
    parsedValue?: unknown;
  }) => {
    if (!currentOrganizationId || !messageText.trim()) {
      return null;
    }

    const payload = {
      organization_id: currentOrganizationId,
      profile_id: currentProfile?.id ?? null,
      ai_action_draft_id: draftId,
      role,
      message_type: messageType,
      message_text: messageText.trim(),
      related_field: relatedField ?? null,
      parsed_value: parsedValue ?? null,
    };

    const { data, error } = await supabase
      .from("ai_action_messages")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      console.error("Supabase AI action message insert error:", JSON.stringify(error, null, 2));
      return null;
    }

    return data as AiActionMessage;
  };

  const ensureAiQuestionMessage = async (
    draft: AiActionDraft,
    field: string,
    existingMessages: AiActionMessage[] = aiConversationMessages
  ) => {
    if (!field) return existingMessages;
    const alreadyAsked = existingMessages.some(
      (message) => message.role === "assistant" && message.message_type === "question" && message.related_field === field
    );
    if (alreadyAsked) {
      return existingMessages;
    }

    const questionText = aiConversationQuestionText[field] ?? aiQuestionLabels[field] ?? t('page.aiQProvide').replace('{field}', field);
    const insertedMessage = await addAiActionMessage({
      draftId: draft.id,
      role: "assistant",
      messageType: "question",
      messageText: questionText,
      relatedField: field,
    });
    return insertedMessage ? [...existingMessages, insertedMessage] : existingMessages;
  };

  const getConversationDraft = () =>
    aiActionDrafts.find((draft) => draft.id === selectedConversationDraftId) ?? null;

  const parseConversationAnswer = (draft: AiActionDraft, field: string, answer: string) => {
    const trimmedAnswer = answer.trim();
    const lowerAnswer = trimmedAnswer.toLowerCase();
    let parsedValue: unknown = null;
    let matchedCustomerId: string | null = draft.related_customer_id ?? null;
    let matchedSupplierId: string | null = draft.related_supplier_id ?? null;
    let matchedProductId: string | number | null = draft.related_product_id ?? null;

    if (field === "supplier_id") {
      const matchedSupplier = matchTextEntity(trimmedAnswer, suppliers, (supplier) => [
        supplier.supplier_name,
        supplier.contact_person,
      ]);
      parsedValue = matchedSupplier?.id ?? null;
      matchedSupplierId = matchedSupplier?.id ?? null;
    } else if (field === "customer_id") {
      const matchedCustomer = matchTextEntity(trimmedAnswer, customers, (customer) => [
        customer.customer_name,
        customer.shop_name,
      ]);
      parsedValue = matchedCustomer?.id ?? null;
      matchedCustomerId = matchedCustomer?.id ?? null;
    } else if (field === "product_id") {
      const matchedProduct = matchProductFromText(trimmedAnswer);
      parsedValue = matchedProduct?.id ?? null;
      matchedProductId = matchedProduct?.id ?? null;
    } else if (field === "quantity") {
      parsedValue = extractQuantityFromText(trimmedAnswer) ?? extractFirstNonSizeNumber(trimmedAnswer);
    } else if (field === "purchase_price") {
      parsedValue = extractPriceFromText(trimmedAnswer, "purchase_price");
    } else if (field === "selling_price") {
      parsedValue = extractPriceFromText(trimmedAnswer, "selling_price");
    } else if (field === "payment_type") {
      parsedValue =
        lowerAnswer.includes("credit") || lowerAnswer.includes("udhaar") || lowerAnswer.includes("qarz")
          ? "credit"
          : lowerAnswer.includes("cash") || lowerAnswer.includes("naqad")
            ? "cash"
            : null;
    } else if (field === "amount") {
      parsedValue = extractFirstNonSizeNumber(trimmedAnswer);
    } else if (field === "expense_type") {
      parsedValue = detectAiExpenseType(lowerAnswer) ?? expenseTypes.find((type) => type.toLowerCase() === lowerAnswer) ?? null;
    } else if (field === "title") {
      parsedValue = trimmedAnswer || null;
    } else {
      parsedValue = trimmedAnswer || null;
    }

    return {
      parsedValue,
      related_customer_id: matchedCustomerId,
      related_supplier_id: matchedSupplierId,
      related_product_id: matchedProductId,
    };
  };

  const createAiActionDraft = async () => {
    setAiAssistantError(null);
    setAiAssistantMessage(null);

    if (!requireOrganization("create AI action draft")) {
      setAiAssistantError(orgNotLoadedMessage);
      return;
    }

    if (!currentProfile?.id) {
      setAiAssistantError(profileNotLoadedMessage);
      return;
    }

    const commandText = aiCommandText.trim();
    if (!commandText) {
      setAiAssistantError(t('page.aiEnterCommandFirst'));
      return;
    }

    const parsed = parseAiCommand(commandText);
    const now = new Date().toISOString();
    const payload = {
      organization_id: currentOrganizationId,
      profile_id: currentProfile.id,
      command_text: commandText,
      action_type: parsed.actionType,
      status: "draft",
      parsed_data: parsed.parsedData,
      missing_fields: parsed.missingFields,
      confirmation_summary: parsed.confirmationSummary,
      follow_up_questions: parsed.followUpQuestions,
      follow_up_answers: {},
      ready_to_execute: parsed.readyToExecute,
      execution_preview: parsed.executionPreview,
      related_customer_id: parsed.related_customer_id,
      related_supplier_id: parsed.related_supplier_id,
      related_product_id: parsed.related_product_id,
      updated_at: now,
    };

    const { data, error } = await supabase
      .from("ai_action_drafts")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      console.error("Supabase AI action draft insert error:", JSON.stringify(error, null, 2));
      setAiAssistantError(t('page.aiDraftCreateFailedErr').replace('{error}', JSON.stringify(error, null, 2)));
      return;
    }

    await createAuditLog({
      action: "created",
      entity_type: "ai_action_draft",
      entity_id: data?.id ?? null,
      entity_label: parsed.actionType,
      description: t('page.createdAiDraft').replace('{summary}', parsed.confirmationSummary),
      new_values: payload,
    });
    setSelectedAiDraftId(data?.id ?? "");
    setSelectedConversationDraftId(data?.id ?? "");
    setAiCommandText("");
    setAiAssistantMessage(t('page.aiDraftCreatedReview'));
    await fetchAiActionDrafts(currentOrganizationId);
    if (data?.id) {
      await continueAiConversation(data as AiActionDraft);
    }
  };

  const updateAiDraftStatus = async (
    draft: AiActionDraft,
    nextStatus: "needs_info" | "cancelled"
  ) => {
    if (!requireOrganization("update AI action draft")) {
      setAiAssistantError(orgNotLoadedMessage);
      return;
    }

    const now = new Date().toISOString();
    const { error } = await supabase
      .from("ai_action_drafts")
      .update({
        status: nextStatus,
        updated_at: now,
        error_message: null,
      })
      .eq("id", draft.id)
      .eq("organization_id", currentOrganizationId);

    if (error) {
      console.error("Supabase AI action draft update error:", JSON.stringify(error, null, 2));
      setAiAssistantError(t('page.draftUpdateFailedErr').replace('{error}', JSON.stringify(error, null, 2)));
      return;
    }

    await createAuditLog({
      action: nextStatus === "cancelled" ? "cancelled" : "updated",
      entity_type: "ai_action_draft",
      entity_id: draft.id,
      entity_label: draft.action_type,
      description: nextStatus === "cancelled" ? t('page.auditCancelledAiDraft') : t('page.auditMarkedNeedsInfoAiDraft'),
      old_values: { status: draft.status },
      new_values: { status: nextStatus },
    });
    setAiAssistantMessage(nextStatus === "cancelled" ? t('page.draftCancelled') : t('page.draftMarkedNeedsInfo'));
    setAiAssistantError(null);
    await fetchAiActionDrafts(currentOrganizationId);
  };

  const saveAiDraftAnswers = async (draft: AiActionDraft) => {
    setAiAssistantError(null);
    setAiAssistantMessage(null);

    if (!requireOrganization("save AI draft answers")) {
      setAiAssistantError(orgNotLoadedMessage);
      return;
    }

    const answers = aiDraftAnswerInputs[draft.id] ?? {};
    const normalizedAnswers = Object.entries(answers).reduce<Record<string, unknown>>((values, [field, value]) => {
      if (["quantity", "purchase_price", "selling_price", "amount"].includes(field)) {
        const numericValue = Number(value);
        values[field] = Number.isFinite(numericValue) && numericValue > 0 ? numericValue : null;
      } else {
        values[field] = value || null;
      }
      return values;
    }, {});
    const previousAnswers = draft.follow_up_answers ?? {};
    const parsedData = {
      ...(draft.parsed_data ?? {}),
      ...normalizedAnswers,
    };
    const evaluation = evaluateAiDraftData(draft.action_type, parsedData);
    const now = new Date().toISOString();
    const updatePayload = {
      parsed_data: evaluation.parsedData,
      missing_fields: evaluation.missingFields,
      confirmation_summary: evaluation.confirmationSummary,
      follow_up_questions: evaluation.followUpQuestions,
      follow_up_answers: {
        ...previousAnswers,
        ...normalizedAnswers,
      },
      ready_to_execute: evaluation.readyToExecute,
      execution_preview: evaluation.executionPreview,
      related_customer_id: evaluation.related_customer_id,
      related_supplier_id: evaluation.related_supplier_id,
      related_product_id: evaluation.related_product_id,
      status: evaluation.readyToExecute ? "draft" : "needs_info",
      updated_at: now,
      error_message: null,
    };

    const { error } = await supabase
      .from("ai_action_drafts")
      .update(updatePayload)
      .eq("id", draft.id)
      .eq("organization_id", currentOrganizationId);

    if (error) {
      console.error("Supabase AI draft answers update error:", JSON.stringify(error, null, 2));
      setAiAssistantError(t('page.answersSaveFailedErr').replace('{error}', JSON.stringify(error, null, 2)));
      return;
    }

    await createAuditLog({
      action: "updated",
      entity_type: "ai_action_draft",
      entity_id: draft.id,
      entity_label: draft.action_type,
      description: t('page.aiDraftAnswersUpdatedDesc'),
      old_values: { missing_fields: draft.missing_fields, follow_up_answers: previousAnswers },
      new_values: updatePayload,
    });
    setAiDraftAnswerInputs((current) => ({ ...current, [draft.id]: {} }));
    setAiAssistantMessage(evaluation.readyToExecute ? t('page.answersReady') : t('page.answersNeedInfo'));
    await fetchAiActionDrafts(currentOrganizationId);
  };

  const continueAiConversation = async (draft: AiActionDraft) => {
    setAiConversationError(null);
    setAiConversationMessage(null);
    setSelectedConversationDraftId(draft.id);
    setSelectedAiDraftId(draft.id);

    const existingMessages = await fetchAiActionMessages(draft.id, currentOrganizationId);
    let nextMessages = existingMessages;
    if (!nextMessages.some((message) => message.message_type === "command")) {
      const commandMessage = await addAiActionMessage({
        draftId: draft.id,
        role: "owner",
        messageType: "command",
        messageText: draft.command_text,
      });
      if (commandMessage) nextMessages = [...nextMessages, commandMessage];
    }

    const evaluation = evaluateAiDraftData(draft.action_type, draft.parsed_data ?? {});
    const missingFields =
      getAiDraftMissingFields(draft).length > 0 ? getAiDraftMissingFields(draft) : evaluation.missingFields;
    const nextField = getNextMissingField(draft.action_type, missingFields);
    setActiveMissingField(nextField);

    if (nextField) {
      nextMessages = await ensureAiQuestionMessage(draft, nextField, nextMessages);
      setAiConversationMessage(t('page.aiConversationOpened'));
    } else if (draft.ready_to_execute || evaluation.readyToExecute) {
      const hasConfirmation = nextMessages.some((message) => message.message_type === "confirmation");
      if (!hasConfirmation) {
        const confirmationMessage = await addAiActionMessage({
          draftId: draft.id,
          role: "assistant",
          messageType: "confirmation",
          messageText: `${evaluation.confirmationSummary} ${t('page.shouldExecuteNow')}`,
        });
        if (confirmationMessage) nextMessages = [...nextMessages, confirmationMessage];
      }
      setAiConversationMessage(t('page.aiDraftReady'));
    }

    setAiConversationMessages(nextMessages);
  };

  const sendAiConversationAnswer = async () => {
    setAiConversationError(null);
    setAiConversationMessage(null);

    if (!requireOrganization("send AI conversation answer")) {
      setAiConversationError(orgNotLoadedMessage);
      return;
    }

    const draft = getConversationDraft();
    if (!draft) {
      setAiConversationError(t('page.aiSelectDraftFirst'));
      return;
    }

    const answer = aiConversationInput.trim();
    if (!answer) {
      setAiConversationError(t('page.aiTypeAnswerFirst'));
      return;
    }

    const lowerAnswer = answer.toLowerCase();
    const evaluationBeforeAnswer = evaluateAiDraftData(draft.action_type, draft.parsed_data ?? {});
    const isReady = Boolean(draft.ready_to_execute || evaluationBeforeAnswer.readyToExecute);

    await addAiActionMessage({
      draftId: draft.id,
      role: "owner",
      messageType: "answer",
      messageText: answer,
      relatedField: activeMissingField || null,
    });

    if (isReady && /^(yes|confirm|proceed|save it|execute|execute now)$/i.test(lowerAnswer)) {
      await addAiActionMessage({
        draftId: draft.id,
        role: "assistant",
        messageType: "execution",
        messageText: t('page.ownerConfirmedConv'),
      });
      await createAuditLog({
        action: "executed",
        entity_type: "ai_action_draft",
        entity_id: draft.id,
        entity_label: draft.action_type,
        description: t('page.aiDraftExecConfirmed'),
      });
      setAiConversationInput("");
      await executeAiActionDraft(draft);
      await fetchAiActionMessages(draft.id, currentOrganizationId);
      return;
    }

    if (isReady && /^(no|cancel|stop)$/i.test(lowerAnswer)) {
      await updateAiDraftStatus(draft, "cancelled");
      await addAiActionMessage({
        draftId: draft.id,
        role: "assistant",
        messageType: "text",
        messageText: t('page.draftCancelledConv'),
      });
      setAiConversationInput("");
      await fetchAiActionMessages(draft.id, currentOrganizationId);
      return;
    }

    const missingFields =
      getAiDraftMissingFields(draft).length > 0 ? getAiDraftMissingFields(draft) : evaluationBeforeAnswer.missingFields;
    const field = activeMissingField || getNextMissingField(draft.action_type, missingFields);
    if (!field) {
      await addAiActionMessage({
        draftId: draft.id,
        role: "assistant",
        messageType: "confirmation",
        messageText: `${evaluationBeforeAnswer.confirmationSummary} ${t('page.shouldExecuteNow')}`,
      });
      setAiConversationInput("");
      await fetchAiActionMessages(draft.id, currentOrganizationId);
      return;
    }

    const parsedAnswer = parseConversationAnswer(draft, field, answer);
    if (parsedAnswer.parsedValue === null || parsedAnswer.parsedValue === "") {
      await addAiActionMessage({
        draftId: draft.id,
        role: "assistant",
        messageType: "question",
        messageText: t('page.couldNotUnderstand').replace('{question}', aiConversationQuestionText[field] ?? t('page.tryAgain')),
        relatedField: field,
      });
      setAiConversationInput("");
      await fetchAiActionMessages(draft.id, currentOrganizationId);
      return;
    }

    const previousAnswers = draft.follow_up_answers ?? {};
    const parsedData = {
      ...(draft.parsed_data ?? {}),
      [field]: parsedAnswer.parsedValue,
    };
    const evaluation = evaluateAiDraftData(draft.action_type, parsedData);
    const now = new Date().toISOString();
    const updatePayload = {
      parsed_data: evaluation.parsedData,
      missing_fields: evaluation.missingFields,
      confirmation_summary: evaluation.confirmationSummary,
      follow_up_questions: evaluation.followUpQuestions,
      follow_up_answers: {
        ...previousAnswers,
        [field]: parsedAnswer.parsedValue,
      },
      ready_to_execute: evaluation.readyToExecute,
      execution_preview: evaluation.executionPreview,
      related_customer_id: parsedAnswer.related_customer_id ?? evaluation.related_customer_id,
      related_supplier_id: parsedAnswer.related_supplier_id ?? evaluation.related_supplier_id,
      related_product_id: parsedAnswer.related_product_id ?? evaluation.related_product_id,
      status: evaluation.readyToExecute ? "draft" : "needs_info",
      updated_at: now,
      error_message: null,
    };

    const { error } = await supabase
      .from("ai_action_drafts")
      .update(updatePayload)
      .eq("id", draft.id)
      .eq("organization_id", currentOrganizationId);

    if (error) {
      console.error("Supabase AI conversation draft update error:", JSON.stringify(error, null, 2));
      setAiConversationError(t('page.draftAnswerUpdateFailedErr').replace('{error}', JSON.stringify(error, null, 2)));
      return;
    }

    await addAiActionMessage({
      draftId: draft.id,
      role: "system",
      messageType: "answer",
      messageText: t('page.savedAnswer').replace('{field}', field),
      relatedField: field,
      parsedValue: parsedAnswer.parsedValue,
    });
    await createAuditLog({
      action: "updated",
      entity_type: "ai_action_draft",
      entity_id: draft.id,
      entity_label: draft.action_type,
      description: t('page.savedAiConversationAnswer').replace('{field}', field),
      new_values: { [field]: parsedAnswer.parsedValue },
    });

    await fetchAiActionDrafts(currentOrganizationId);
    const refreshedDraft = {
      ...draft,
      ...updatePayload,
    } as AiActionDraft;
    const nextField = getNextMissingField(refreshedDraft.action_type, evaluation.missingFields);
    setActiveMissingField(nextField);
    if (nextField) {
      await ensureAiQuestionMessage(refreshedDraft, nextField);
      setAiConversationMessage(t('page.aiAnswerSaved'));
    } else {
      await addAiActionMessage({
        draftId: draft.id,
        role: "assistant",
        messageType: "confirmation",
        messageText: `${evaluation.confirmationSummary} ${t('page.shouldExecuteNow')}`,
      });
      setAiConversationMessage(t('page.aiDraftComplete'));
    }
    setAiConversationInput("");
    await fetchAiActionMessages(draft.id, currentOrganizationId);
  };

  const executeAiActionDraft = async (draft: AiActionDraft) => {
    setAiAssistantError(null);
    setAiAssistantMessage(null);

    if (!requireOrganization("execute AI action draft")) {
      setAiAssistantError(orgNotLoadedMessage);
      return;
    }

    if (!currentProfile?.id) {
      setAiAssistantError(profileNotLoadedMessage);
      return;
    }

    if (draft.status !== "draft" && draft.status !== "needs_info") {
      setAiAssistantError(t('page.aiOnlyDraftExecutable'));
      return;
    }

    const evaluation = evaluateAiDraftData(draft.action_type, draft.parsed_data ?? {});
    const missingFields = evaluation.missingFields;
    if (missingFields.length > 0) {
      setAiAssistantError(t('page.draftNeedsInfo').replace('{fields}', missingFields.join(", ")));
      return;
    }

    if (!draft.ready_to_execute && !evaluation.readyToExecute) {
      setAiAssistantError(t('page.aiOwnerConfirmFirst'));
      return;
    }

    const parsedData = draft.parsed_data ?? {};
    const now = new Date().toISOString();
    const markDraftFailed = async (message: string, errorDetails?: unknown) => {
      const errorMessage = errorDetails ? JSON.stringify(errorDetails, null, 2) : message;
      await supabase
        .from("ai_action_drafts")
        .update({
          status: "failed",
          error_message: errorMessage,
          updated_at: new Date().toISOString(),
        })
        .eq("id", draft.id)
        .eq("organization_id", currentOrganizationId);
      setAiAssistantError(message);
      await fetchAiActionDrafts(currentOrganizationId);
    };

    if (draft.action_type === "create_expense_draft") {
      const amount = Number(parsedData.amount);
      const expenseTypeValue = safeTextOrNull(parsedData.expense_type);
      if (!Number.isFinite(amount) || amount <= 0 || !expenseTypeValue || !expenseTypes.includes(expenseTypeValue)) {
        setAiAssistantError(t('page.aiExpenseDraftRequirements'));
        return;
      }

      const linkedPurchaseId = normalizeOptionalUuid(parsedData.purchase_transaction_id);
      const expensePayload = {
        organization_id: currentOrganizationId,
        expense_type: expenseTypeValue,
        amount,
        notes: safeTextOrNull(parsedData.notes),
        supplier_id: normalizeOptionalUuid(parsedData.supplier_id),
        customer_id: normalizeOptionalUuid(parsedData.customer_id),
        purchase_transaction_id: linkedPurchaseId,
        sales_transaction_id: normalizeOptionalUuid(parsedData.sales_transaction_id),
      };

      let insertedExpense: { id: string } | null = null;
      try {
        const approval = await requestBrowserCreateApproval(supabase, "expenses.create", expensePayload, draft.id);
        if (approval && "approvalRequestId" in approval) {
          setAiAssistantMessage("Expense sent for approval.");
          return;
        }
        if (approval && "id" in approval) insertedExpense = approval;
        else {
          const { data, error } = await supabase.from("expenses").insert(expensePayload).select("id").single();
          if (error) throw error;
          insertedExpense = data;
        }
      } catch (expenseError) {
        console.error("Supabase AI expense insert error:", JSON.stringify(expenseError, null, 2));
        await markDraftFailed(t('page.failedCreateExpenseDraft'), expenseError);
        return;
      }

      // normalizeOptionalUuid is untyped (returns {} | null), so narrow
      // to string here: at runtime the value is a UUID string or null.
      // G3 Slice A: status flip via PATCH /api/purchases/[id].
      // Non-fatal — a route error only warns, the draft still succeeds.
      // The warning must reach the user: the AI conversation is the
      // visible surface here (setAiAssistantMessage state is never
      // rendered), so a failed flip adds an assistant message to the
      // draft conversation below. The purchase stays "needs review"
      // and the flip can be retried from the purchase history
      // review buttons.
      let expenseStatusFlipFailed = false;
      if (typeof linkedPurchaseId === "string") {
        // G3 Slice A: status flip via PATCH /api/purchases/[id].
        // Non-fatal — a route error only warns, the draft still succeeds.
        const statusResult = await updatePurchaseExpenseReview(linkedPurchaseId, {
          expense_review_status: "expenses_added",
        });

        if (!statusResult.ok) {
          expenseStatusFlipFailed = true;
          console.error("Supabase AI linked purchase expense status update error:", statusResult.error);
        }
      }

      const { error: draftError } = await supabase
        .from("ai_action_drafts")
        .update({
          status: "executed",
          executed_entity_type: "expense",
          executed_entity_id: insertedExpense?.id == null ? null : String(insertedExpense.id),
          executed_at: now,
          owner_confirmed_at: now,
          updated_at: now,
          error_message: null,
        })
        .eq("id", draft.id)
        .eq("organization_id", currentOrganizationId);

      if (draftError) {
        console.error("Supabase AI expense draft update error:", JSON.stringify(draftError, null, 2));
        setAiAssistantError(t('page.expenseCreatedDraftFailed').replace('{error}', JSON.stringify(draftError, null, 2)));
        await fetchExpenses(currentOrganizationId);
        if (linkedPurchaseId) await fetchPurchaseTransactions(currentOrganizationId);
        return;
      }

      await createAuditLog({
        action: "executed",
        entity_type: "ai_action_draft",
        entity_id: draft.id,
        entity_label: draft.action_type,
        description: t('page.executedAiExpense').replace('{value}', expenseTypeValue),
        old_values: { status: draft.status },
        new_values: { status: "executed", executed_entity_type: "expense", executed_entity_id: insertedExpense?.id ?? null },
      });
      setAiAssistantMessage(t('page.aiExpenseExecuted'));
      if (expenseStatusFlipFailed) {
        // Visible warning: the expense was created, but the purchase
        // stays "needs review" — retry the flip from the purchase
        // history review buttons. Same string the expense form uses,
        // so it is already translated in every locale. The callers
        // re-fetch the draft conversation after execution, so this
        // message renders there.
        await addAiActionMessage({
          draftId: draft.id,
          role: "assistant",
          messageType: "text",
          messageText: t('page.expenseSavedBut'),
        });
      }
      await fetchExpenses(currentOrganizationId);
      if (linkedPurchaseId) await fetchPurchaseTransactions(currentOrganizationId);
      await fetchAiActionDrafts(currentOrganizationId);
      return;
    }

    if (draft.action_type === "create_task") {
      const title = String(parsedData.title || draft.command_text).trim();
      const taskPayload = {
        organization_id: currentOrganizationId,
        title,
        task_type: String(parsedData.task_type || "general"),
        priority: "medium",
        status: "pending",
        due_date: null,
        notes: `Created from AI Assistant command: ${draft.command_text}`,
        customer_id: draft.related_customer_id ?? null,
        supplier_id: draft.related_supplier_id ?? null,
        product_id: draft.related_product_id ?? null,
        purchase_transaction_id: null,
        sales_transaction_id: null,
        completed_at: null,
      };

      const { data: insertedTask, error: taskError } = await supabase
        .from("tasks")
        .insert(taskPayload)
        .select("id")
        .single();

      if (taskError) {
        console.error("Supabase AI task insert error:", JSON.stringify(taskError, null, 2));
        await markDraftFailed(t('page.failedCreateTaskDraft'), taskError);
        return;
      }

      const { error: draftError } = await supabase
        .from("ai_action_drafts")
        .update({
          status: "executed",
          executed_entity_type: "task",
          executed_entity_id: insertedTask?.id == null ? null : String(insertedTask.id),
          executed_at: now,
          owner_confirmed_at: now,
          updated_at: now,
          error_message: null,
        })
        .eq("id", draft.id)
        .eq("organization_id", currentOrganizationId);

      if (draftError) {
        console.error("Supabase AI action draft execution update error:", JSON.stringify(draftError, null, 2));
        setAiAssistantError(t('page.taskCreatedDraftFailed').replace('{error}', JSON.stringify(draftError, null, 2)));
        await fetchTasks(currentOrganizationId);
        return;
      }

      await createAuditLog({
        action: "executed",
        entity_type: "ai_action_draft",
        entity_id: draft.id,
        entity_label: draft.action_type,
        description: t('page.executedAiAction').replace('{title}', title),
        old_values: { status: draft.status },
        new_values: { status: "executed", executed_entity_type: "task", executed_entity_id: insertedTask?.id ?? null },
      });
      setAiAssistantMessage(t('page.aiTaskExecuted'));
      await fetchTasks(currentOrganizationId);
      await fetchAiActionDrafts(currentOrganizationId);
      return;
    }

    if (draft.action_type === "create_purchase_draft") {
      const supplierId = String(parsedData.supplier_id ?? "");
      const productId = String(parsedData.product_id ?? "");
      const quantity = Number(parsedData.quantity);
      const purchasePrice = Number(parsedData.purchase_price);
      const sellingPrice = Number(parsedData.selling_price);
      let purchaseTransactionId: string;
      let invoiceNumber: string;
      try {
        const result = await createPurchase({
          supplier_id: supplierId, purchase_date: toDateInputValue(new Date()),
          payment_type: String(parsedData.payment_type || "cash").toLowerCase(),
          notes: t('page.createdFromAiDraft'), request_key: "ai-draft:" + draft.id,
          lines: [{ product_id: productId, quantity, purchase_price: purchasePrice,
            selling_price: Number.isFinite(sellingPrice) ? sellingPrice : null }],
        });
        if ("approvalRequestId" in result) {
          setAiAssistantMessage("Purchase sent for approval.");
          return;
        }
        purchaseTransactionId = result.transaction.id;
        invoiceNumber = result.transaction.invoice_number;
      } catch (error) {
        await markDraftFailed(error instanceof Error ? error.message : t('page.couldNotCreatePurchase'));
        return;
      }

      const { error: draftError } = await supabase
        .from("ai_action_drafts")
        .update({
          status: "executed",
          executed_entity_type: "purchase_invoice",
          executed_entity_id: String(purchaseTransactionId),
          executed_at: now,
          owner_confirmed_at: now,
          updated_at: now,
          error_message: null,
        })
        .eq("id", draft.id)
        .eq("organization_id", currentOrganizationId);

      if (draftError) {
        console.error("Supabase AI purchase draft update error:", JSON.stringify(draftError, null, 2));
        setAiAssistantError(t('page.purchaseCreatedDraftFailed').replace('{error}', JSON.stringify(draftError, null, 2)));
        return;
      }

      await createAuditLog({
        action: "executed",
        entity_type: "ai_action_draft",
        entity_id: draft.id,
        entity_label: draft.action_type,
        description: t('page.executedAiPurchase').replace('{number}', invoiceNumber),
        new_values: { purchase_transaction_id: purchaseTransactionId, invoice_number: invoiceNumber },
      });
      setAiAssistantMessage(t('page.aiPurchaseDraftExecuted').replace('{number}', invoiceNumber));
      await fetchPurchaseTransactions(currentOrganizationId);
      await fetchPurchaseItems();
      await fetchProducts(currentOrganizationId);
      await fetchAiActionDrafts(currentOrganizationId);
      return;
    }

    if (draft.action_type === "create_sale_draft") {
      const customerId = String(parsedData.customer_id ?? "");
      const productId = String(parsedData.product_id ?? "");
      const quantity = Number(parsedData.quantity);
      const sellingPrice = Number(parsedData.selling_price);
      const paymentType = String(parsedData.payment_type ?? "");
      if (paymentType !== "cash") {
        setAiAssistantMessage(t('page.aiCreditSaleLater'));
        return;
      }

      const draftProduct = products.find((p) => String(p.id) === String(productId));
      const availableStock = getAvailableStockForProduct(productId);
      if (
        availableStock < quantity &&
        (!draftProduct || getEffectiveOversellingPolicy(draftProduct) === "block")
      ) {
        await markDraftFailed(t('page.notEnoughStock').replace('{available}', String(availableStock)).replace('{quantity}', String(quantity)));
        return;
      }

      const invoiceNumber = generateAiInvoiceNumber("AI-SALE");
      const saleDate = toDateInputValue(new Date());
      const tx = await supabase
        .from("sales_transactions")
        .insert({
          customer_id: customerId,
          invoice_number: invoiceNumber,
          sale_date: saleDate,
          payment_type: "cash",
          credit_due_date: null,
          credit_limit_snapshot: null,
          credit_days_snapshot: null,
          notes: t('page.createdFromAiDraft'),
          organization_id: currentOrganizationId,
        })
        .select()
        .single();

      if (tx.error) {
        console.error("Supabase AI sales transaction insert error:", JSON.stringify(tx.error, null, 2));
        await markDraftFailed(t('page.aiCreateSalesInvoiceFromDraftFailed'), tx.error);
        return;
      }

      const salesTransactionId = tx.data?.id;
      if (!salesTransactionId) {
        await markDraftFailed(t('page.aiCreateSalesInvoiceFromDraftFailed'));
        return;
      }

      const { error: itemError } = await supabase.from("sales_items").insert({
        sales_transaction_id: salesTransactionId,
        product_id: productId,
        quantity,
        selling_price: sellingPrice,
        purchase_price_snapshot: getLatestPurchasePriceSnapshotForProduct(productId),
        organization_id: currentOrganizationId,
      });

      if (itemError) {
        console.error("Supabase AI sales item insert error:", JSON.stringify(itemError, null, 2));
        await markDraftFailed(t('page.saleInvoiceItemFailed'), itemError);
        return;
      }

      const { error: draftError } = await supabase
        .from("ai_action_drafts")
        .update({
          status: "executed",
          executed_entity_type: "sales_invoice",
          executed_entity_id: String(salesTransactionId),
          executed_at: now,
          owner_confirmed_at: now,
          updated_at: now,
          error_message: null,
        })
        .eq("id", draft.id)
        .eq("organization_id", currentOrganizationId);

      if (draftError) {
        console.error("Supabase AI sale draft update error:", JSON.stringify(draftError, null, 2));
        setAiAssistantError(t('page.saleCreatedDraftFailed').replace('{error}', JSON.stringify(draftError, null, 2)));
        return;
      }

      await createAuditLog({
        action: "executed",
        entity_type: "ai_action_draft",
        entity_id: draft.id,
        entity_label: draft.action_type,
        description: t('page.executedAiSale').replace('{number}', invoiceNumber),
        new_values: { sales_transaction_id: salesTransactionId, invoice_number: invoiceNumber },
      });
      setAiAssistantMessage(t('page.aiSaleDraftExecuted').replace('{number}', invoiceNumber));
      await fetchSalesTransactions(currentOrganizationId);
      await fetchSalesItems();
      await fetchProducts(currentOrganizationId);
      await fetchAiActionDrafts(currentOrganizationId);
      return;
    }

    setAiAssistantError(t('page.aiActionTypeUnsupported'));
  };

  const getSpeechRecognitionConstructor = () => {
    if (typeof window === "undefined") return null;
    const speechWindow = window as TradeOsSpeechWindow;
    return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition ?? null;
  };

  const stopVoiceInput = () => {
    if (speechRecognitionRef.current) {
      speechRecognitionRef.current.onend = null;
      speechRecognitionRef.current.stop();
      speechRecognitionRef.current = null;
    }
    setIsVoiceListening(false);
    setVoiceInputMessage(t('page.aiVoiceInputStopped'));
  };

  const startVoiceInput = () => {
    setVoiceInputError(null);
    setVoiceInputMessage(null);

    const SpeechRecognitionConstructor = getSpeechRecognitionConstructor();
    if (!SpeechRecognitionConstructor) {
      setVoiceInputError(t('page.browserNoSpeech'));
      setIsVoiceListening(false);
      return;
    }

    if (speechRecognitionRef.current) {
      speechRecognitionRef.current.stop();
      speechRecognitionRef.current = null;
    }

    const recognition = new SpeechRecognitionConstructor();
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.onresult = (event) => {
      let transcript = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        transcript += event.results[index][0]?.transcript ?? "";
      }
      const cleanedTranscript = transcript.trim();
      setVoiceTranscriptPreview(cleanedTranscript);
      if (cleanedTranscript) {
        setAiCommandText(cleanedTranscript);
      }
    };
    recognition.onerror = (event) => {
      const errorCode = event.error ?? "unknown";
      setVoiceInputError(t('page.voiceInputErr').replace('{code}', errorCode));
      setVoiceInputMessage(null);
      setIsVoiceListening(false);
    };
    recognition.onend = () => {
      setIsVoiceListening(false);
      setVoiceInputMessage(t('page.aiVoiceInputFinished'));
      speechRecognitionRef.current = null;
    };

    try {
      speechRecognitionRef.current = recognition;
      recognition.start();
      setIsVoiceListening(true);
      setVoiceInputMessage(t('page.voiceListenCommand'));
    } catch (err) {
      speechRecognitionRef.current = null;
      setIsVoiceListening(false);
      setVoiceInputError(err instanceof Error ? err.message : t('page.couldNotStartVoiceInput'));
    }
  };

  const clearVoiceCommand = () => {
    if (speechRecognitionRef.current) {
      speechRecognitionRef.current.onend = null;
      speechRecognitionRef.current.stop();
      speechRecognitionRef.current = null;
    }
    setIsVoiceListening(false);
    setAiCommandText("");
    setVoiceTranscriptPreview("");
    setVoiceInputMessage(null);
    setVoiceInputError(null);
  };

  const stopVoiceAnswerInput = () => {
    if (speechRecognitionRef.current) {
      speechRecognitionRef.current.onend = null;
      speechRecognitionRef.current.stop();
      speechRecognitionRef.current = null;
    }
    setIsVoiceAnswerListening(false);
    setVoiceAnswerMessage(t('page.aiVoiceAnswerStopped'));
  };

  const startVoiceAnswerInput = () => {
    setVoiceAnswerError(null);
    setVoiceAnswerMessage(null);

    const SpeechRecognitionConstructor = getSpeechRecognitionConstructor();
    if (!SpeechRecognitionConstructor) {
      setVoiceAnswerError(t('page.browserNoSpeech'));
      setIsVoiceAnswerListening(false);
      return;
    }

    if (speechRecognitionRef.current) {
      speechRecognitionRef.current.stop();
      speechRecognitionRef.current = null;
    }

    const recognition = new SpeechRecognitionConstructor();
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.onresult = (event) => {
      let transcript = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        transcript += event.results[index][0]?.transcript ?? "";
      }
      const cleanedTranscript = transcript.trim();
      if (cleanedTranscript) {
        setAiConversationInput(cleanedTranscript);
      }
    };
    recognition.onerror = (event) => {
      const errorCode = event.error ?? "unknown";
      setVoiceAnswerError(t('page.voiceAnswerErr').replace('{code}', errorCode));
      setVoiceAnswerMessage(null);
      setIsVoiceAnswerListening(false);
    };
    recognition.onend = () => {
      setIsVoiceAnswerListening(false);
      setVoiceAnswerMessage(t('page.aiVoiceAnswerFinished'));
      speechRecognitionRef.current = null;
    };

    try {
      speechRecognitionRef.current = recognition;
      recognition.start();
      setIsVoiceAnswerListening(true);
      setVoiceAnswerMessage(t('page.voiceListenAnswer'));
    } catch (err) {
      speechRecognitionRef.current = null;
      setIsVoiceAnswerListening(false);
      setVoiceAnswerError(err instanceof Error ? err.message : t('page.couldNotStartVoiceAnswer'));
    }
  };

  const clearVoiceAnswerInput = () => {
    if (speechRecognitionRef.current) {
      speechRecognitionRef.current.onend = null;
      speechRecognitionRef.current.stop();
      speechRecognitionRef.current = null;
    }
    setIsVoiceAnswerListening(false);
    setAiConversationInput("");
    setVoiceAnswerMessage(null);
    setVoiceAnswerError(null);
  };

  const positionToSnapshot = (position: GeolocationPosition, capturedAt = new Date().toISOString()): CurrentLocationSnapshot => ({
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracy: position.coords.accuracy ?? null,
    speed: position.coords.speed ?? null,
    heading: position.coords.heading ?? null,
    altitude: position.coords.altitude ?? null,
    captured_at: capturedAt,
  });

  const saveLocationPoint = async (
    sessionId: string,
    snapshot: CurrentLocationSnapshot,
    options: { force?: boolean } = {}
  ) => {
    if (!currentOrganizationId || !currentProfile?.id || !sessionId) {
      return;
    }

    const capturedAtTime = new Date(snapshot.captured_at).getTime();
    const lastSaved = lastSavedLocationRef.current;
    const distanceFromLastSaved =
      lastSaved && Number.isFinite(lastSaved.latitude) && Number.isFinite(lastSaved.longitude)
        ? calculateDistanceMeters(
            lastSaved.latitude,
            lastSaved.longitude,
            snapshot.latitude,
            snapshot.longitude
          )
        : Number.POSITIVE_INFINITY;
    const enoughTimePassed = !lastSaved || capturedAtTime - lastSaved.capturedAt >= 60000;
    const meaningfulDistance = distanceFromLastSaved >= 50;

    if (!options.force && !enoughTimePassed && !meaningfulDistance) {
      return;
    }

    const payload = {
      dutySessionId: sessionId,
      latitude: snapshot.latitude,
      longitude: snapshot.longitude,
      accuracy: snapshot.accuracy,
      speed: snapshot.speed,
      heading: snapshot.heading,
      altitude: snapshot.altitude,
      capturedAt: snapshot.captured_at,
    };

    // HYBRID Slice 6: the upload goes to the Vercel endpoint
    // (cloudFetch) — the local server has no service key and would 500.
    // A network failure is caught here (this runs fire-and-forget from
    // the watch loop, and awaited at duty start/end): it shows the
    // internet-required message instead of an unhandled rejection, and
    // the point is simply retried on the next watch tick. Queueing
    // failed points for later sync (src/lib/location/offline-queue.ts
    // exists but is unwired) is a follow-up, not this slice.
    let response: Response;
    try {
      response = await cloudFetch("/api/location/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      setLocationTrackingError(
        isNetworkError(err)
          ? t("offline.internetRequired")
          : t('page.locationSaveFailed').replace('{error}', err instanceof Error ? err.message : t('page.unknownError')),
      );
      return;
    }
    const result = await response.json();

    if (!response.ok || !result.ok) {
      if (response.status === 409) {
        stopLocationWatch();
        setActiveDutySession(null);
        activeDutySessionIdRef.current = null;
        setLocationTrackingMessage(t('tracking.dutyEnded'));
        await fetchDutySessions(currentOrganizationId, currentProfile.id);
        return;
      }
      console.error("TradeOS location upload error:", JSON.stringify(result, null, 2));
      setLocationTrackingError(t('page.locationSaveFailed').replace('{error}', result.error ?? t('page.unknownError')));
      return;
    }

    lastSavedLocationRef.current = {
      latitude: snapshot.latitude,
      longitude: snapshot.longitude,
      capturedAt: capturedAtTime,
    };
    setLocationTrackingMessage(t('page.locationUpdatedAt').replace('{time}', formatDateTime(snapshot.captured_at)));
    await fetchLocationPoints(currentOrganizationId);
  };

  const stopLocationWatch = () => {
    if (typeof navigator !== "undefined" && navigator.geolocation && locationWatchIdRef.current !== null) {
      navigator.geolocation.clearWatch(locationWatchIdRef.current);
    }
    locationWatchIdRef.current = null;
    setIsTrackingLocation(false);
  };

  const startLocationWatch = (sessionId: string) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationTrackingError(t('page.browserNoLiveTracking'));
      return;
    }

    activeDutySessionIdRef.current = sessionId;
    if (locationWatchIdRef.current !== null) {
      setIsTrackingLocation(true);
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const snapshot = positionToSnapshot(position);
        setCurrentDutyLocation(snapshot);
        const activeSessionId = activeDutySessionIdRef.current;
        if (activeSessionId) {
          void saveLocationPoint(activeSessionId, snapshot);
        }
      },
      (error) => {
        if (error.code === error.TIMEOUT || error.code === 3) {
          setLocationTrackingMessage(t('tracking.waitingForGps'));
          return;
        }
        setLocationTrackingError(getBrowserLocationErrorMessage(error));
      },
      {
        enableHighAccuracy: true,
        maximumAge: 120000,
        timeout: 30000,
      }
    );

    locationWatchIdRef.current = watchId;
    setIsTrackingLocation(true);
    setLocationTrackingMessage(t('page.liveTrackingOpen'));
  };

  const handleStartDuty = async () => {
    setLocationTrackingError(null);
    setLocationTrackingMessage(null);

    if (!requireOrganization("start duty")) {
      setLocationTrackingError(orgNotLoadedMessage);
      return;
    }

    if (!currentProfile?.id) {
      setLocationTrackingError(staffProfileNotLoadedMessage);
      return;
    }

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationTrackingError(t('tracking.noGeolocation'));
      return;
    }

    try {
      const position = await acquireBrowserLocation();
      const startedAt = new Date().toISOString();
      const snapshot = positionToSnapshot(position, startedAt);

      // HYBRID Slice 6: duty start goes to the Vercel endpoint
      // (cloudFetch). A network failure is caught here — the outer
      // catch would route it through the geolocation error mapper and
      // show the wrong message.
      let response: Response;
      try {
        response = await cloudFetch("/api/location/device-session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "start",
            deviceName: "Aankh web app",
            startLatitude: snapshot.latitude,
            startLongitude: snapshot.longitude,
            startAccuracy: snapshot.accuracy,
          }),
        });
      } catch (err) {
        setLocationTrackingError(
          isNetworkError(err) ? t("offline.internetRequired") : getBrowserLocationErrorMessage(err),
        );
        return;
      }
      const result = await response.json();
      if (!response.ok || !result.ok || !result.dutySessionId) {
        setLocationTrackingError(result.error ?? t('page.couldNotStartDuty'));
        return;
      }

      setCurrentDutyLocation(snapshot);
      activeDutySessionIdRef.current = result.dutySessionId;
      await saveLocationPoint(result.dutySessionId, snapshot, { force: true });
      startLocationWatch(result.dutySessionId);
      await fetchDutySessions(currentOrganizationId, currentProfile.id);
      await createAuditLog({
        action: "created",
        entity_type: "staff_duty",
        entity_id: result.dutySessionId,
        entity_label: currentProfile.display_name ?? currentProfile.email ?? currentProfile.id,
        description: t('page.dutyStartedDesc'),
        new_values: {
          status: "on_duty",
          started_at: result.startedAt ?? startedAt,
          scheduled_end_at: result.scheduledEndAt ?? null,
        },
      });
      setLocationTrackingMessage(
        t('page.dutyStartedMsg').replace('{ending}', result.scheduledEndAt ? t('page.dutyAutoEnd').replace('{time}', formatDateTime(result.scheduledEndAt)) : "")
      );
    } catch (err) {
      setLocationTrackingError(getBrowserLocationErrorMessage(err));
    }
  };

  const handleEndDuty = async () => {
    setLocationTrackingError(null);
    setLocationTrackingMessage(null);

    if (!requireOrganization("end duty")) {
      setLocationTrackingError(orgNotLoadedMessage);
      return;
    }

    if (!currentProfile?.id) {
      setLocationTrackingError(staffProfileNotLoadedMessage);
      return;
    }

    const sessionToEnd = activeDutySession ?? dutySessions.find(
      (session) => session.profile_id === currentProfile.id && session.status === "on_duty"
    );
    if (!sessionToEnd) {
      stopLocationWatch();
      setLocationTrackingMessage(t('page.noDutySession'));
      return;
    }

    let endSnapshot: CurrentLocationSnapshot | null = null;
    try {
      const position = await acquireBrowserLocation();
      endSnapshot = positionToSnapshot(position);
    } catch (err) {
      console.warn("Could not capture final duty location:", err);
    }

    if (endSnapshot) {
      setCurrentDutyLocation(endSnapshot);
      await saveLocationPoint(sessionToEnd.id, endSnapshot, { force: true });
    }

    const endedAt = new Date().toISOString();
    // HYBRID Slice 6: signout goes to the Vercel endpoint (cloudFetch).
    // This call had no try/catch at all, so a network failure threw out
    // of the duty-end flow before the local state was cleared. On a
    // network error show the internet-required message and return early
    // (same as the !ok path) without clearing local duty state.
    let response: Response;
    try {
      response = await cloudFetch("/api/location/device-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "signout" }),
      });
    } catch (err) {
      setLocationTrackingError(
        isNetworkError(err)
          ? t("offline.internetRequired")
          : t('page.couldNotEndDuty'),
      );
      return;
    }
    const result = await response.json();
    if (!response.ok || !result.ok) {
      setLocationTrackingError(result.error ?? t('page.couldNotEndDuty'));
      return;
    }

    stopLocationWatch();
    setActiveDutySession(null);
    activeDutySessionIdRef.current = null;
    await fetchDutySessions(currentOrganizationId, currentProfile.id);
    await fetchLocationPoints(currentOrganizationId);
    await createAuditLog({
      action: "updated",
      entity_type: "staff_duty",
      entity_id: sessionToEnd.id,
      entity_label: currentProfile.display_name ?? currentProfile.email ?? currentProfile.id,
      description: t('page.dutyEndedDesc'),
      old_values: { status: "on_duty" },
      new_values: {
        status: "off_duty",
        ended_at: result.endedAt ?? endedAt,
        ended_reason: result.endedReason ?? "manual_stop",
      },
    });
    setLocationTrackingMessage(t('page.dutyEndedOk'));
  };

  const handleCreateSalesInvoice = async (overrideConfirmed = false, cashReceivedOverride?: string, printMultiple = true) => {
    if (saleSubmitLock.current) return;
    saleSubmitLock.current = true;
    try { await saveSalesInvoice(overrideConfirmed, cashReceivedOverride, printMultiple); }
    finally { saleSubmitLock.current = false; }
  };
  const saveSalesInvoice = async (overrideConfirmed = false, cashReceivedOverride?: string, printMultiple = true) => {
    const effectivePosCashReceived = cashReceivedOverride ?? posCashReceived;
    if (!canUseSalesTool("invoice")) { setSalesError(t('page.salesInvoicePermRequired')); return; }
    if (salesInvoiceLoading) {
      return;
    }

    const pendingScope = currentOrganizationId && currentProfile?.id
      ? `${currentOrganizationId}:${currentProfile.id}`
      : null;
    // Offline, the recovery gate must not run: reconcile can never reach
    // the server while offline, so it would refuse every further offline
    // sale with "Still waiting to sync" and the new basket would never
    // enter the queue (E1 real-PC test 2026-11-15: sale 1 queued, sale 2
    // refused). The queue already preserves order and dedupes by
    // request_id, so the new sale safely queues behind the waiting one
    // and syncs in order when the connection returns. Online, the gate
    // stays: an ambiguous earlier sale is reconciled before a new one.
    // Slice S2: the queue read is async (SQLite over IPC on desktop).
    if (isOwner() && pendingScope && navigator.onLine && (await readPendingAtomicSale(pendingScope))) {
      setSalesInvoiceLoading(true);
      try {
        const recovered = await reconcilePendingAtomicSale(supabase, pendingScope);
        if (recovered.result) {
          const transaction = recovered.result.transaction;
          const invoiceNumber = String(transaction.invoice_number ?? "");
          if (quickSaleMode) {
            const recoveredCustomer = customers.find((c) => String(c.id) === String(transaction.customer_id));
          setLastPOSReceipt(buildAtomicSaleReceipt(recovered.result, {
              scope: pendingScope,
              business: currentOrganization?.name || "Aankh",
              fallbackDate: salesInvoiceDate,
              fallbackPayment: salesPaymentType,
              customerWhatsapp: recoveredCustomer?.whatsapp ?? null,
              customerPhone: recoveredCustomer?.phone ?? null,
            }));
          }
          setSalesError(null);
          setCreditWarning(null);
          setSalesMessage(t('page.earlierSaleConfirmed').replace('{number}', invoiceNumber) + (recovered.result.accountWarning ? " " + t('settings.paAttachWarning') : ""));
          // Speed fix 2026-11-16: refresh only the lists the Sales screen
          // shows — transactions + items (the new card's products summary)
          // + products (stock + overselling check). Payment ledgers and
          // purchase lists refresh on page reload instead of every save.
          fetchSalesTransactions();
          fetchSalesItems();
          fetchProducts();
          return;
        }
        if ((await readPendingSalesQueue(pendingScope)).length > 0) {
          // Only a real, still-unconfirmed queue reaches here; name
          // the actual failure instead of a bare waiting message.
          const reason = recovered.failureReason ?? recovered.rejectedMessages.join(' ');
          setSalesError(reason ? `${t('offline.stillWaiting')} ${reason}` : t('offline.stillWaiting'));
        } else {
          setSalesError(t('page.saleChangedElsewhere'));
        }
        setSalesMessage(null);
        return;
      } catch (err) {
        setSalesError(err instanceof Error ? err.message : t('page.saleRequestUnreconciled'));
        setSalesMessage(null);
        return;
      } finally {
        setSalesInvoiceLoading(false);
      }
    }

    const invoiceLines = enteredInvoiceLines(salesLines);

    if (!currentSaleDraft.valid) {
      // A cash-short draft names the shortfall, so the cashier knows the
      // exact amount to collect instead of a bare "less than the total".
      const firstIssue = currentSaleDraft.issues[0];
      const cashShortfall = firstIssue?.field === "cash_received" ? currentSaleDraft.cashSummary?.shortfall : undefined;
      setSalesError(
        cashShortfall !== undefined && cashShortfall > 0
          ? t('page.cashShort').replace('{amount}', formatBooksMoney(cashShortfall))
          : firstIssue?.message ?? t('page.correctSaleFields'),
      );
      setSalesMessage(null);
      return;
    }

    setCreditWarning(null);

    if (!selectedCustomerIdForSale) {
      setSalesError(t('page.selectCustomer'));
      setSalesMessage(null);
      return;
    }

    if (invoiceLines.length === 0 || invoiceLines.some((line) => !line.product_id)) {
      setSalesError(t('page.addProductLine'));
      setSalesMessage(null);
      return;
    }

    const requestedByProduct = new Map<string, number>();
    for (const line of invoiceLines) {
      if (!line.product_id) continue;
      const product = products.find((p) => String(p.id) === String(line.product_id));
      if (!product || product.is_active === false) { setSalesError(t('page.productUnavailable')); return; }
      const price = Number(line.selling_price);
      const bonus = Number(line.bonus || 0);
      if (line.selling_price.trim() === "" || !Number.isFinite(price) || price <= 0 || !hasAllowedPrecision(line.selling_price, SALE_MONEY_DECIMAL_PLACES) || !Number.isFinite(bonus) || bonus < 0 || !hasAllowedPrecision(line.bonus || "0", SALE_QUANTITY_DECIMAL_PLACES)) { setSalesError(t('page.priceBonusDecimals').replace('{product}', product.name)); return; }
      const quantity = Number(line.quantity);
      if (!hasAllowedPrecision(line.quantity, SALE_QUANTITY_DECIMAL_PLACES)) {
        setSalesError(t('page.qtyThreeDecimals').replace('{product}', product.name));
        setSalesMessage(null);
        return;
      }
      if (!Number.isFinite(quantity) || quantity <= 0) {
        setSalesError(t('page.invalidQtyProduct').replace('{product}', product.name));
        setSalesMessage(null);
        return;
      }
      if (line.unit_mode === "subunit" && !(Number(product.units_per_pack) > 0)) { setSalesError(t('page.configureUnitsPerPack').replace('{product}', product.name)); return; }
      const requestedMain = (requestedByProduct.get(product.id) ?? 0) + quantityToMainUnits(quantity + bonus, line.unit_mode ?? "main", product.units_per_pack);
      requestedByProduct.set(product.id, requestedMain);
      const violation = getOversellingViolationMessage(product, requestedMain, "main");
      if (violation) {
        setSalesError(violation);
        setSalesMessage(null);
        return;
      }
    }

    if (!salesInvoiceDate || Number.isNaN(new Date(`${salesInvoiceDate}T00:00:00`).getTime()) || salesInvoiceDate > toDateInputValue(new Date())) {
      setSalesError(salesInvoiceDate > toDateInputValue(new Date()) ? t('sell.saleDateFuture') : t('page.selectValidSaleDate'));
      setSalesMessage(null);
      return;
    }

    const rawInvoiceDiscount = salesDiscountAmount.trim() === "" ? 0 : Number(salesDiscountAmount);
    if (
      salesDiscountAmount.trim() !== "" &&
      (!Number.isFinite(rawInvoiceDiscount) || rawInvoiceDiscount < 0 || !hasAllowedPrecision(salesDiscountAmount, SALE_MONEY_DECIMAL_PLACES))
    ) {
      setSalesError(
        salesDiscountType === "percent"
          ? t('page.invoiceDiscountPercentValid')
          : t('page.invoiceDiscountAmountValid')
      );
      setSalesMessage(null);
      return;
    }
    if (salesDiscountType === "percent" && rawInvoiceDiscount > 100) {
      setSalesError(t('page.invoiceDiscountMax'));
      setSalesMessage(null);
      return;
    }

    const parsedTaxValue = salesTaxRate.trim() === "" ? 0 : Number(salesTaxRate);
    const parsedTaxRate = salesTaxType === "flat" ? (currentSaleAmounts && currentSaleAmounts.taxableAmount > 0 ? Math.round((parsedTaxValue / currentSaleAmounts.taxableAmount) * 100 * 1000000) / 1000000 : 0) : parsedTaxValue;
    if (salesTaxRate.trim() !== "" && (!Number.isFinite(parsedTaxValue) || parsedTaxRate < 0 || !hasAllowedPrecision(salesTaxRate, SALE_MONEY_DECIMAL_PLACES))) {
      setSalesError(t('page.taxRateValid'));
      setSalesMessage(null);
      return;
    }

    // The saved line discount is always an amount: a percent line is
    // converted to its computed amount here (and in the draft path
    // below), because the database discount column stores amounts.
    const savedLineDiscount = (line: SalesLine): number => {
      const raw = line.discount.trim();
      const isPercent = raw.endsWith("%") || line.discount_type === "percent";
      const value = isPercent ? raw.replace(/%$/, "").trim() : raw;
      if (value === "") return 0;
      return isPercent
        ? calculateSaleLineDiscountAmount({ quantity: line.quantity, sellingPrice: line.selling_price, discount: value, discountType: "percent" })
        : safeNumber(value);
    };
    for (const line of invoiceLines) {
      if (!line.product_id) continue;
      const rawDiscount = line.discount.trim();
      const isPercentDiscount = rawDiscount.endsWith("%") || line.discount_type === "percent";
      const discountValue = isPercentDiscount ? rawDiscount.replace(/%$/, "").trim() : rawDiscount;
      const lineDiscount = discountValue === "" ? 0 : Number(discountValue);
      const discountInvalid = rawDiscount !== "" && (!Number.isFinite(lineDiscount) || lineDiscount < 0 || !hasAllowedPrecision(discountValue, SALE_MONEY_DECIMAL_PLACES) ||
        (isPercentDiscount ? lineDiscount > 100 : lineDiscount > Number(line.quantity) * Number(line.selling_price)));
      if (discountInvalid) {
        setSalesError(isPercentDiscount
          ? t('page.lineDiscountMax')
          : t('page.lineDiscountDecimals'));
        setSalesMessage(null);
        return;
      }
    }

    if (salesPaymentType === "credit") {
      if (!selectedSalesCustomer) {
        setSalesError(t('page.selectValidCustomer'));
        setSalesMessage(null);
        return;
      }

      if (selectedCustomerCreditPolicy === "cash_only") {
        const warning = t('page.customerCashOnly');
        setCreditWarning(warning);
        setSalesError(warning);
        setSalesMessage(null);
        return;
      }

      const policyHasCreditLimit =
        selectedCustomerCreditPolicy === "limit_only" ||
        selectedCustomerCreditPolicy === "limit_and_days";
      const policyHasCreditDays =
        selectedCustomerCreditPolicy === "days_only" ||
        selectedCustomerCreditPolicy === "limit_and_days";
      const isOverCreditLimit =
        policyHasCreditLimit && projectedCustomerBalance > selectedCustomerCreditLimit;
      const hasOverdueCredit = policyHasCreditDays && selectedCustomerOverdueInvoiceCount > 0;

      if (isOverCreditLimit && !selectedCustomerAllowsOverLimit) {
        const warning = `Credit limit exceeded. Current balance: ${formatBooksMoney(
        selectedCustomerOutstandingBalance
        )}. Invoice total: ${formatBooksMoney(
          currentSalesInvoiceTotal ?? 0
        )}. Projected balance: ${formatBooksMoney(
          projectedCustomerBalance
        )}. Credit limit: ${formatBooksMoney(selectedCustomerCreditLimit)}.`;
        setCreditWarning(warning);
        setSalesError(warning);
        setSalesMessage(null);
        return;
      }

      if (hasOverdueCredit && !selectedCustomerAllowsOverdueSales) {
        const warning = `Customer has overdue credit. Overdue invoices: ${selectedCustomerOverdueInvoiceCount}. Overdue amount: ${formatBooksMoney(
          selectedCustomerTotalOverdueAmount
        )}. Oldest overdue due date: ${selectedCustomerOldestOverdueDueDate ?? "Unknown"}.`;
        setCreditWarning(warning);
        setSalesError(warning);
        setSalesMessage(null);
        return;
      }

      const needsOverLimitOverride = isOverCreditLimit && selectedCustomerAllowsOverLimit;
      const needsOverdueOverride = hasOverdueCredit && selectedCustomerAllowsOverdueSales;
      if ((needsOverLimitOverride || needsOverdueOverride) && !overrideConfirmed) {
        setCreditOverrideConfirmation({
          overLimit: needsOverLimitOverride,
          overdue: needsOverdueOverride,
        });
        setCreditWarning(null);
        setSalesError(null);
        setSalesMessage(null);
        return;
      }

      if (
        selectedCustomerCreditPolicy === "days_only" ||
        selectedCustomerCreditPolicy === "limit_and_days" ||
        selectedCustomerHasUsableUnrestrictedCreditDays
      ) {
        const validCreditDays =
          Number.isFinite(selectedCustomerCreditDays) &&
          Number.isInteger(selectedCustomerCreditDays) &&
          selectedCustomerCreditDays >= 0;
        if (!validCreditDays) {
          setSalesError(t('page.creditDaysInvalid'));
          setSalesMessage(null);
          return;
        }

        if (!addDaysToDateInputValue(salesInvoiceDate, selectedCustomerCreditDays)) {
          setSalesError(t('page.creditDueDateFailed'));
          setSalesMessage(null);
          return;
        }
      }
    }

    // Slice 06E: a foreign-currency account needs its native amount +
    // that day's rate before the sale can save (never silently converted).
    const paymentParts = saleSplitRows
      ? saleSplitParts(saleSplitRows, String(roundMoney(currentSalesInvoiceTotal ?? 0)), booksCurrency)
      : null;
    if (saleSplitRows && (!paymentParts || paymentParts.error)) {
      setSalesError(paymentParts?.error ?? "Complete the split amounts for this invoice.");
      setSalesMessage(null);
      return;
    }
    if (!paymentParts && salesPaymentType !== "credit" && (currentSalesInvoiceTotal ?? 0) > 0 && saleAccountError) {
      setSalesError(saleAccountError);
      setSalesMessage(null);
      return;
    }

    setSalesError(null);
    setSalesMessage(null);

    // Partial payment at creation: Credit + amount received now (cash).
    // Recorded as an allocated customer payment after the invoice is
    // confirmed; the rest stays outstanding. Needs a direct online
    // save so the invoice id exists to allocate against.
    const splitCreditAmount = saleSplitRows?.filter(r => r.accountId === "credit").reduce((sum, r) => sum + (Number(r.amount) || 0), 0) ?? 0;
    const splitPaidAmount = saleSplitRows ? roundMoney((currentSalesInvoiceTotal ?? 0) - splitCreditAmount) : 0;
    const partialReceived = salesPaymentType === "credit" && saleSplitRows && splitCreditAmount > 0 ? splitPaidAmount : 0;
    if (salesPaymentType === "credit" && saleSplitRows && splitCreditAmount > 0 && splitPaidAmount > 0) {
      if (!Number.isFinite(partialReceived) || partialReceived <= 0 || partialReceived >= (currentSalesInvoiceTotal ?? 0)) {
        setSalesError(t('page.validAmount'));
        setSalesMessage(null);
        return;
      }
      if (staffSaleGateOutcome === "approval" || (typeof navigator !== "undefined" && !navigator.onLine)) {
        setSalesError(t('sell.partialNeedsOnline'));
        setSalesMessage(null);
        return;
      }
    }

    // Staff creating a sale invoice go through the draft approval
    // pipeline (pending_approval + owner notification) so the owner can
    // approve/reject before it becomes a confirmed invoice — unless the
    // owner has set staff sales to "direct", in which case staff fall
    // through to the normal save path below, exactly like an owner.
    if (staffSaleGateOutcome === "approval" && workspaceAccess?.mode !== "wizard" && !paymentParts) {
      setSalesInvoiceLoading(true);
      try {
        const res = await authorizedFetch("/api/sales/drafts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customerId: selectedCustomerIdForSale,
            saleDate: salesInvoiceDate,
            items: invoiceLines
              .filter((line) => line.product_id)
              .map((line) => ({
                productId: line.product_id,
                quantity: Number(line.quantity),
                unitPrice: Number(line.selling_price),
                unitMode: line.unit_mode ?? "main",
                bonus: Number(line.bonus || 0),
                discount: savedLineDiscount(line),
              })),
            paymentType: salesPaymentType,
            creditDays: salesPaymentType === "credit" ? selectedCustomerCreditDays : undefined,
            // Staff draft carries the sale note too: the drafts API stores
            // it on the order and approveDraft writes it onto the invoice,
            // so a staff sale keeps its note exactly like an owner sale.
            notes: salesNotes.trim() ? salesNotes.trim() : null,
            invoiceDiscount: rawInvoiceDiscount,
            invoiceDiscountType: salesDiscountType,
            taxRate: parsedTaxRate,
            // Card is charged the total (resolveSaleCashReceived): the
            // atomic RPC rejects an explicit 0 tender for card, so a
            // card draft must carry the total, never 0.
            cashReceived: resolveSaleCashReceived(salesPaymentType, effectivePosCashReceived, currentSalesInvoiceTotal ?? 0),
            // Slice 06E: account received into; the draft carries it and
            // approval copies it onto the invoice + tender payment.
            paymentAccountId: salesPaymentType !== "credit" && (currentSalesInvoiceTotal ?? 0) > 0 ? saleAccount?.paymentAccountId ?? null : null,
            accountCurrency: salesPaymentType !== "credit" && (currentSalesInvoiceTotal ?? 0) > 0 ? saleAccount?.accountCurrency ?? null : null,
            accountAmount: salesPaymentType !== "credit" && (currentSalesInvoiceTotal ?? 0) > 0 ? saleAccount?.accountAmount ?? null : null,
            exchangeRate: salesPaymentType !== "credit" && (currentSalesInvoiceTotal ?? 0) > 0 ? saleAccount?.exchangeRate ?? null : null,
          }),
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || t('page.failedCreateDraftSale'));
        setSalesMessage(t('page.soCreatedApproval').replace('{number}', data.draft?.so_number ?? ""));
        if (!quickSaleMode || !keepSaleCustomer) setSelectedCustomerIdForSale(walkInCustomerId.current);
        setSaleScanFocus(value => value + 1);
        setSalesInvoiceNumber("");
        setSalesInvoiceDate(toDateInputValue(new Date()));
        setSalesPaymentType("cash");
        setSalesDiscountAmount("");
        setSalesDiscountType("flat");
        setSalesTaxRate("");
        setSalesNotes("");
        clearCreditOverrideState();
        setSalesLines([]);
        // Phase D: the approved draft completes this tab; load the next.
        completeActiveMiniTab();
        fetchSalesTransactions();
        fetchSalesItems();
        fetchSalesOrderItems();
        fetchSalesOrders();
      } catch (err) {
        // Until the card database update runs, the sales_orders check
        // constraint rejects a card draft: surface a clear explanation
        // instead of the raw constraint error. The draft is never
        // silently re-tendered to cash or credit.
        const message = err instanceof Error ? err.message : t('page.saveSalesInvoiceFailed');
        setSalesError(salesPaymentType === "card" && /payment_type/i.test(message) ? t('sell.cardNotEnabled') : message);
        console.error("Error creating sales invoice:", err);
      } finally {
        setSalesInvoiceLoading(false);
      }
      return;
    }

    setSalesInvoiceLoading(true);

    try {
      if (!requireOrganization("create sales invoice")) {
        setSalesError(orgNotLoadedMessage);
        setSalesInvoiceLoading(false);
        return;
      }
      if (!currentOrganizationId || !currentProfile?.id || !selectedCustomerIdForSale) {
        throw new Error(t('page.orgLoadBeforeSave'));
      }

      const input = {
        customer_id: selectedCustomerIdForSale,
        sale_date: salesInvoiceDate,
        payment_type: salesPaymentType,
        invoice_discount: rawInvoiceDiscount,
        invoice_discount_type: salesDiscountType,
        tax_rate: parsedTaxRate,
        // Card is charged the total (resolveSaleCashReceived): the
        // atomic RPC rejects an explicit 0 tender for card ("Cash
        // received is less than the sale total"), so a card sale must
        // send the total, never 0.
        cash_received: paymentParts ? Number(currentSalesInvoiceTotal) : resolveSaleCashReceived(salesPaymentType, effectivePosCashReceived, currentSalesInvoiceTotal ?? 0),
        // Phase A: the sale note travels with the invoice. The atomic
        // RPC stores it in sales_transactions.notes once the Phase A
        // migration (src/lib/migrations/held_sale_notes_atomic_rpc.sql)
        // has been run; until then the RPC ignores the unknown key and
        // the note still survives hold/resume in the browser.
        notes: salesNotes.trim() ? salesNotes.trim() : null,
        // Slice 06E: account received into (Cash = absent). The RPC
        // ignores these keys; they travel with the queued sale and are
        // attached after confirmation, so an offline sale keeps its
        // account choice and a failed attach only warns.
        ...(paymentParts ? { payment_parts: paymentParts.parts, request_split_review: staffSaleGateOutcome === "approval" && workspaceAccess?.mode !== "wizard" } : {}),
        ...(!paymentParts && salesPaymentType !== "credit" && (currentSalesInvoiceTotal ?? 0) > 0 && saleAccount?.paymentAccountId
          ? {
              payment_account_id: saleAccount.paymentAccountId,
              account_currency: saleAccount.accountCurrency,
              account_amount: saleAccount.accountAmount,
              exchange_rate: saleAccount.exchangeRate,
            }
          : {}),
        credit_override_confirmed: overrideConfirmed,
        lines: invoiceLines.map((line) => ({
          product_id: String(line.product_id),
          quantity: safeNumber(line.quantity),
          selling_price: safeNumber(line.selling_price),
          discount: savedLineDiscount(line),
          bonus: line.bonus?.trim() ? safeNumber(line.bonus) : 0,
          unit_mode: line.unit_mode ?? "main",
        })),
      };
      const scope = `${currentOrganizationId}:${currentProfile.id}`;
      // Only the first save after a mount restore may retry the waiting
      // basket; every other save is a new sale, even if identical.
      const isRestoredRetry = restoredPendingSaleRef.current;
      restoredPendingSaleRef.current = false;
      const saved = await createAtomicSale(supabase, scope, input, { isRetry: isRestoredRetry });
      if ("queued" in saved || "parked" in saved || "approval" in saved) {
        if (paymentParts) { setSaleSplitRows(null); }
        // Offline (or still unconfirmed): the basket is safe in the queue.
        // Show a provisional receipt, clear the form like a confirmed save,
        // and let the queue sync it when the connection returns. No drawer
        // kick here: the drawer opens for live cash sales only.
        // Slice S3 (desktop only): a "parked" sale is the same shape — the
        // server refused it and it now waits in Sync issues with its
        // provisional number — so it gets the same receipt and form
        // clear, but the message names Sync issues instead of "offline".
        const queuedCustomer = customers.find((c) => String(c.id) === String(input.customer_id));
        if (!("approval" in saved)) setLastPOSReceipt(buildOfflineSaleReceipt(input, {
          scope,
          business: currentOrganization?.name || "Aankh",
          pendingLabel: t('offline.pendingLabel'),
          // Slice S2 (desktop only): the SQLite queue allocated a local
          // provisional number (`L-000123`) for this sale — the receipt
          // shows it, clearly marked provisional. Web has none.
          provisionalNumber: saved.attempt.provisionalNumber ?? null,
          customerName: queuedCustomer?.customer_name ?? SEEDED_WALK_IN_CUSTOMER_NAME,
          customerWhatsapp: queuedCustomer?.whatsapp ?? null,
          customerPhone: queuedCustomer?.phone ?? null,
          productById: (id) => products.find((p) => String(p.id) === id),
        }));
        if (saved.confirmedCount > 0) {
          // Speed fix 2026-11-16: refresh only Sales History
          // (transactions + items) + Products; ledgers refresh on reload.
          fetchSalesTransactions();
          fetchSalesItems();
          fetchProducts();
        }
        setSalesError(null);
        setSalesMessage(
          "approval" in saved ? `${saved.approval.orderNumber} was submitted for approval.`
            : "parked" in saved
            ? t('syncIssues.saleParked')
                .replace('{number}', saved.attempt.provisionalNumber ?? t('offline.pendingLabel'))
                .replace('{reason}', saved.reason)
              + (saved.confirmedCount > 0 ? " " + t('offline.syncedCount').replace('{count}', String(saved.confirmedCount)) : "")
            : (paymentParts && !isDesktopApp()
                ? "Connection unavailable. The invoice and all payment lines are saved in this browser, pending sync."
                : isDesktopApp() ? t('offline.savedDesktop') : t('offline.savedOffline'))
              + (saved.confirmedCount > 0 ? " " + t('offline.syncedCount').replace('{count}', String(saved.confirmedCount)) : "")
              + ("queued" in saved && saved.failureReason ? " " + saved.failureReason : "")
              + (saved.rejectedMessages.length > 0 ? " " + saved.rejectedMessages.join(" ") : ""),
        );
        if (!quickSaleMode || !keepSaleCustomer) setSelectedCustomerIdForSale(walkInCustomerId.current);
        setSaleScanFocus(value => value + 1);
        setSalesInvoiceNumber("");
        setSalesInvoiceDate(toDateInputValue(new Date()));
        setSalesPaymentType("cash");
        setPosCashReceived("");
        setSalesNotes("");
        setSalesDiscountAmount("");
        setSalesDiscountType("flat");
        setSalesTaxRate("");
        clearCreditOverrideState();
        setSalesLines([]);
        // Phase D: the queued sale completes this tab; load the next.
        completeActiveMiniTab();
        return;
      }
      const { result, previousPendingConfirmed } = saved;
      const transaction = result.transaction;
      if (paymentParts) { setSaleSplitRows(null); }
      // AI Insight cache sync: the confirmed sale changed this customer's
      // overdue figures — invalidate the stale alerts (regenerate if owner).
      // The queued/parked branch above returns before this line, so an
      // unconfirmed (offline/parked) sale never invalidates: its figures
      // have not reached the server yet. (The RPC result types the id as
      // unknown — narrow it before passing it to the sync helper.)
      const saleCustomerId = typeof transaction.customer_id === "string" ? transaction.customer_id : null;
      refreshAiAlertsAfterSave({ kind: "sale", customerId: saleCustomerId });
      const invoiceNumber = String(transaction.invoice_number ?? "");
      // Instant print (2g): wholesale saves build a receipt exactly like
      // Retail POS — the dialog below auto-opens the preview on save
      // (Phase B: no auto native print, so the tab never wedges).
      const saleCustomer = customers.find((c) => String(c.id) === String(transaction.customer_id));
      if (!paymentParts || printMultiple) setLastPOSReceipt(buildAtomicSaleReceipt(result, {
        scope,
        business: currentOrganization?.name || "Aankh",
        fallbackDate: salesInvoiceDate,
        fallbackPayment: salesPaymentType,
        customerWhatsapp: saleCustomer?.whatsapp ?? null,
        customerPhone: saleCustomer?.phone ?? null,
      }));
      if (previousPendingConfirmed) {
        setSalesMessage(t('page.earlierSaleConfirmed').replace('{number}', invoiceNumber) + (result.accountWarning ? " " + t('settings.paAttachWarning') : ""));
        // Speed fix 2026-11-16: refresh only Sales History
        // (transactions + items) + Products; ledgers refresh on reload.
        fetchSalesTransactions();
        fetchSalesItems();
        fetchProducts();
        // Phase D: the earlier sale was confirmed, so this tab is done.
        completeActiveMiniTab();
        return;
      }

      if (partialReceived > 0 && transaction.id) {
        try {
          await submitPaymentAtomic(supabase, {
            kind: "customer",
            partyId: String(input.customer_id),
            amount: partialReceived,
            paymentDate: salesInvoiceDate,
            paymentMethod: saleSplitRows?.some(r => r.selection?.paymentAccountId) ? "card" : "cash",
            reference: invoiceNumber || null,
            notes: invoiceNumber ? `Invoice ${invoiceNumber}` : null,
            allocations: [{ invoice_id: String(transaction.id), amount: partialReceived }],
            paymentAccountId: saleSplitRows?.find(r => r.selection?.paymentAccountId)?.selection?.paymentAccountId ?? null,
            accountCurrency: saleSplitRows?.find(r => r.selection?.paymentAccountId)?.selection?.accountCurrency ?? null,
            accountAmount: saleSplitRows?.find(r => r.selection?.paymentAccountId)?.selection?.accountAmount ?? null,
            exchangeRate: saleSplitRows?.find(r => r.selection?.paymentAccountId)?.selection?.exchangeRate ?? null,
          }, createPaymentAttemptKey());
          setSaleSplitRows(null);
          fetchCustomerPayments();
          fetchCustomerPaymentAllocations();
        } catch {
          setSalesError(t('sell.partialPaymentFailed'));
        }
      }
      // Cash drawer: a completed cash sale is the primary auto-open
      // event (spec rule A.1). A replayed save is the same sale already
      // confirmed — never a second kick; card/credit never kick.
      if (!result.replayed) {
        const saleDrawerEvent = drawerEventTypeForSale({ paymentType: salesPaymentType });
        if (saleDrawerEvent) {
          void fireDrawerKick({
            eventType: saleDrawerEvent,
            linkedSaleId: transaction.id != null ? String(transaction.id) : null,
            amount: roundMoney(currentSalesInvoiceTotal ?? 0),
          });
        }
      }

      // Keyboard-flow closing line: after a completed cash sale the
      // cashier must be told the change to hand over, in the same
      // message as the save confirmation (drawer kick + receipt
      // auto-open already fire above/below via the existing paths).
      // This runs on the full invoice form too, not just Retail POS
      // (2026-11-16): the wholesale counter needs the same answer.
      const cashChangeMessage = isOwner() && salesPaymentType === "cash"
        ? (() => {
          const summary = buildRetailDrawerSummary({ total: currentSalesInvoiceTotal ?? 0, received: effectivePosCashReceived, currency: getActiveBooksCurrency() });
          return summary.change > 0 ? t('page.changeDue').replace('{amount}', formatBooksMoney(summary.change)) : "";
        })()
        : "";
      setSalesError(null);
      setSalesMessage(t('page.salesInvoiceSaved').replace('{number}', invoiceNumber).replace('{retry}', result.replayed ? t('page.confirmedRetry') : "").replace('{change}', cashChangeMessage) + (result.accountWarning ? " " + t('settings.paAttachWarning') : ""));
      if (!quickSaleMode || !keepSaleCustomer) setSelectedCustomerIdForSale(walkInCustomerId.current);
      setSaleScanFocus(value => value + 1);
      setSalesInvoiceNumber("");
      setSalesInvoiceDate(toDateInputValue(new Date()));
      setSalesPaymentType("cash");
      setPosCashReceived("");
      setSalesNotes("");
      setSalesDiscountAmount("");
      setSalesDiscountType("flat");
      setSalesTaxRate("");
      clearCreditOverrideState();
      setSalesLines([]);
      // Phase D: the saved invoice completes this tab; load the next.
      completeActiveMiniTab();

      // Speed fix 2026-11-16: refresh only the lists the Sales screen
      // shows — transactions + items (the new card's products summary)
      // + products (stock + overselling check). The 5 dropped fetches
      // (purchase items, customer/supplier payments + allocations) feed
      // other sections, which refresh on page reload; firing all 8
      // after every save was the post-save re-render storm (INP 807ms).
      fetchSalesTransactions();
      fetchSalesItems();
      fetchProducts();
    } catch (err) {
      // Until the card database update runs, the atomic-sale RPC rejects
      // payment_type 'card' with "Invalid payment type": surface a clear
      // explanation instead. The sale is never silently re-tendered.
      const message = err instanceof Error ? err.message : t('page.saveSalesInvoiceFailed');
      setSalesError(salesPaymentType === "card" && /invalid payment type/i.test(message) ? t('sell.cardNotEnabled') : message);
      console.error("Error creating sales invoice:", err);
    } finally {
      setSalesInvoiceLoading(false);
    }
  };

  const handleSaveCustomerPayment = async () => {
    if (customerPaymentLoading || customerPaymentSavingRef.current) {
      return;
    }
    if (!selectedCustomerPaymentId) {
      setCustomerPaymentError(t('page.selectCustomer'));
      setCustomerPaymentMessage(null);
      return;
    }
    // Money is rounded to 2 decimals BEFORE validation: the atomic RPC
    // rejects any amount with more than two decimals, so an unrounded
    // value (a typed 10.005, or a 0.1 + 0.2 float artifact) would fail
    // the save instead of saving. Rounding first also makes validation
    // compare exactly the values the RPC receives.
    const paymentAmount = roundMoney(Number(customerPaymentAmount));
    if (!customerPaymentAmount || !Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      setCustomerPaymentError(t('page.validAmount'));
      setCustomerPaymentMessage(null);
      return;
    }
    const collecting = activeSection === "customers";
    if (collecting && (!collectionMethodChosen || !canCollect || bookBusy || editingPayment || customerSplitRows || !collection ||
        !validCollection(customerPaymentAmount, collection.remaining) || !customerPaymentDate ||
        Number(customerPaymentAllocationsByInvoice[collection.id]) !== paymentAmount)) {
      setCustomerPaymentError("Select an unpaid invoice and enter an amount within its remaining balance.");
      return;
    }
    const allocationRows = (collecting && collection
      ? [{ transaction: collection, remainingUnpaidAmount: collection.remaining }]
      : unpaidCreditInvoicesForSelectedPaymentCustomer)
      .map((invoice) => {
        // Rounded like the payment amount, for the same reason: the RPC
        // rejects allocations with more than two decimals, and the
        // total-vs-payment check below must compare the values sent.
        const entered = Number(customerPaymentAllocationsByInvoice[invoice.transaction.id] || 0);
        const allocationAmount = customerSplitRows ? entered : roundMoney(entered);
        return {
          invoice,
          allocationAmount,
        };
      })
      .filter(({ allocationAmount }) => allocationAmount !== 0);
    const invalidNegativeAllocation = allocationRows.some(
      ({ allocationAmount }) => !Number.isFinite(allocationAmount) || allocationAmount < 0
    );
    if (invalidNegativeAllocation) {
      setCustomerPaymentError(t('page.allocationNonNegative'));
      setCustomerPaymentMessage(null);
      return;
    }
    const allocationExceedsInvoice = allocationRows.some(
      ({ invoice, allocationAmount }) => allocationAmount > invoice.remainingUnpaidAmount
    );
    if (allocationExceedsInvoice) {
      setCustomerPaymentError(t('page.allocExceedsBalance'));
      setCustomerPaymentMessage(null);
      return;
    }
    const totalAllocationAmount = allocationRows.reduce(
      (sum, row) => sum + row.allocationAmount,
      0
    );
    if (!customerSplitRows && totalAllocationAmount > paymentAmount) {
      setCustomerPaymentError(t('page.allocationExceeds'));
      setCustomerPaymentMessage(null);
      return;
    }

    const activeCustomerSplit = editingPayment?.kind === "customer" ? null : customerSplitRows;
    if (!activeCustomerSplit && customerPaymentAccountError) {
      setCustomerPaymentError(customerPaymentAccountError);
      setCustomerPaymentMessage(null);
      return;
    }
    // The ref guard is set here, after validation: a second invocation
    // while a save is in flight returns at the entry check above, and a
    // failed validation never leaves the flag set.
    if (customerPaymentSavingRef.current) {
      return;
    }
    customerPaymentSavingRef.current = true;
    setCustomerPaymentError(null);
    setCustomerPaymentMessage(null);
    setCustomerPaymentLoading(true);

    try {
      if (!requireOrganization("create customer payment")) {
        setCustomerPaymentError(orgNotLoadedMessage);
        setCustomerPaymentLoading(false);
        return;
      }

      if (!customerPaymentAttemptKeyRef.current) {
        customerPaymentAttemptKeyRef.current = createPaymentAttemptKey();
      }
      // One atomic RPC call replaces the three separate inserts: the
      // payment, its allocations, the balance change and the audit row
      // commit or roll back together, and the attempt key makes a retry
      // replay instead of duplicating. In edit mode the same call goes
      // through edit_payment_atomic and keeps the payment id.
      const isEditingCustomerPayment = editingPayment?.kind === "customer";
      const customerAllocationsPayload = allocationRows
        .filter((row) => row.allocationAmount > 0)
        .map((row) => ({
          invoice_id: row.invoice.transaction.id,
          amount: row.allocationAmount,
        }));
      const customerPaymentInput = {
        kind: "customer" as const,
        partyId: selectedCustomerPaymentId,
        amount: paymentAmount,
        paymentDate: customerPaymentDate || null,
        paymentMethod: customerPaymentMethod,
        reference: customerPaymentReference.trim() || null,
        notes: customerPaymentNotes || null,
        allocations: customerAllocationsPayload,
        paymentAccountId: customerPaymentAccount?.paymentAccountId ?? null,
        accountCurrency: customerPaymentAccount?.accountCurrency ?? null,
        accountAmount: customerPaymentAccount?.accountAmount ?? null,
        exchangeRate: customerPaymentAccount?.exchangeRate ?? null,
      };
      // Slice S7 — desktop offline (or an RPC that never reaches the
      // server): save the payment on this device instead of failing
      // it. The local row carries the attempt key as its id (the
      // server idempotency key) and gets its provisional PY-number
      // from the store; the silent sync engine drains it through
      // create_payment_atomic when the network returns. The web build
      // keeps the live RPC exactly as-is. Edits are online-only: an
      // edit while offline shows the internet-required message
      // instead of parking an edit (see the branch below).
      const saveCustomerPaymentLocally = async (): Promise<boolean> => {
        if (!isDesktopApp() || !currentOrganizationId || !currentProfile?.id) return false;
        const scope = `${currentOrganizationId}:${currentProfile.id}`;
        try {
          const row = newLocalPaymentRow(customerPaymentInput as unknown as Record<string, unknown>);
          row.id = customerPaymentAttemptKeyRef.current ?? row.id;
          await getLocalPaymentsBackend().upsert(scope, row);
        } catch {
          return false;
        }
        notifyLocalPaymentsChanged();
        return true;
      };
      let customerPaymentSavedOffline = false;
      if (!activeCustomerSplit && !isEditingCustomerPayment && currentOrganizationId && currentProfile?.id) {
        await checkPendingSplitBeforeSinglePayment(supabase, `${currentOrganizationId}:${currentProfile.id}`, "customer");
      }
      if (activeCustomerSplit) {
        if (!currentOrganizationId || !currentProfile?.id) throw new Error(t('page.savePaymentFailed'));
        const parts = prepareSplitPayment(
          customerPaymentAmount, activeCustomerSplit, customerAllocationsPayload, booksCurrency,
        );
        await submitSplitPayment(supabase, `${currentOrganizationId}:${currentProfile.id}`, customerPaymentInput, parts);
        setCustomerSplitRows(null);
      } else if (isEditingCustomerPayment && editingPayment) {
        if (isDesktopApp() && typeof navigator !== "undefined" && !navigator.onLine) {
          setCustomerPaymentError(t('offline.internetRequired'));
          setCustomerPaymentLoading(false);
          return;
        }
        await editPaymentAtomic(supabase, {
          kind: "customer",
          paymentId: editingPayment.id,
          partyId: selectedCustomerPaymentId,
          amount: paymentAmount,
          paymentDate: customerPaymentDate || null,
          paymentMethod: customerPaymentMethod,
          reference: customerPaymentReference.trim() || null,
          notes: customerPaymentNotes || null,
          allocations: customerAllocationsPayload,
          paymentAccountId: customerPaymentAccount?.paymentAccountId ?? null,
          accountCurrency: customerPaymentAccount?.accountCurrency ?? null,
          accountAmount: customerPaymentAccount?.accountAmount ?? null,
          exchangeRate: customerPaymentAccount?.exchangeRate ?? null,
        }, customerPaymentAttemptKeyRef.current);
      } else if (isDesktopApp() && typeof navigator !== "undefined" && !navigator.onLine) {
        customerPaymentSavedOffline = await saveCustomerPaymentLocally();
        if (!customerPaymentSavedOffline) {
          throw new Error(t('page.savePaymentFailed'));
        }
      } else {
        try {
          await submitPaymentAtomic(supabase, customerPaymentInput, customerPaymentAttemptKeyRef.current);
        } catch (caught) {
          // The RPC never reached the server — park it locally on
          // desktop instead of failing the save. A server refusal is
          // a real error and is never parked.
          if (isDesktopApp() && isUncertainPaymentError(caught)) {
            customerPaymentSavedOffline = await saveCustomerPaymentLocally();
            if (!customerPaymentSavedOffline) throw caught;
          } else {
            throw caught;
          }
        }
      }
      customerPaymentAttemptKeyRef.current = null;

      // AI Insight cache sync: the confirmed payment changed this
      // customer's overdue figures. Skipped for an offline-parked
      // payment — its figures have not reached the server yet.
      if (!customerPaymentSavedOffline) {
        refreshAiAlertsAfterSave({ kind: "customer_payment", customerId: selectedCustomerPaymentId });
      }

      if (collecting) { setCollectionMethodChosen(false); setCollectionId(""); book.reload(); }
      setCustomerPaymentMessage(customerPaymentSavedOffline ? t('offline.paymentSavedOffline') : isEditingCustomerPayment ? t('payments.paymentUpdated') : t('page.paymentSaved'));
      if (isEditingCustomerPayment) setEditingPayment(null);
      if (!collecting) setSelectedCustomerPaymentId(null);
      setCustomerPaymentAmount("");
      setCustomerPaymentNotes("");
      setCustomerPaymentReference("");
      setCustomerPaymentDate(toDateInputValue(new Date()));
      // Keep an explicit collection preference for the next receipt. Otherwise
      // the just-confirmed method is now the most recent payment.
      const preferred = profileCustomer?.preferred_payment_method;
      setCustomerPaymentMethod(collecting
        ? preferred === "cash" || preferred === "bank" || preferred === "card" || preferred === "other"
          ? preferred : customerPaymentMethod
        : "cash");
      setCustomerPaymentAllocationsByInvoice({});
      await fetchCustomerPayments(currentOrganizationId);
      await fetchCustomerPaymentAllocations(currentOrganizationId);
      await fetchSalesTransactions(currentOrganizationId);
      if (!customerPaymentSavedOffline) await fetchAuditLogs(currentOrganizationId);
    } catch (err) {
      // A lost response leaves the outcome unknown: keep the attempt key
      // so the next save replays the committed payment. A definitive RPC
      // rejection wrote nothing, so the next save is a fresh attempt.
      if (!isUncertainPaymentError(err)) {
        customerPaymentAttemptKeyRef.current = null;
      }
      setCustomerPaymentError(err instanceof Error ? err.message : t('page.savePaymentFailed'));
      console.error("Error saving customer payment:", err);
    } finally {
      customerPaymentSavingRef.current = false;
      setCustomerPaymentLoading(false);
    }
  };

  const handleSaveSupplierPayment = async () => {
    if (supplierPaymentLoading || supplierPaymentSavingRef.current) {
      return;
    }

    if (!selectedSupplierPaymentId) {
      setSupplierPaymentError(t('page.selectSupplier'));
      setSupplierPaymentMessage(null);
      return;
    }
    // Money is rounded to 2 decimals BEFORE validation, exactly like
    // the customer payment handler: the atomic RPC rejects any amount
    // with more than two decimals, so an unrounded value would fail the
    // save instead of saving.
    const paymentAmount = roundMoney(Number(supplierPaymentAmount));
    if (!supplierPaymentAmount || !Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      setSupplierPaymentError(t('page.validAmount'));
      setSupplierPaymentMessage(null);
      return;
    }
    const allocationRows = unpaidPurchaseInvoicesForSelectedPaymentSupplier
      .map((invoice) => {
        // Rounded like the payment amount, for the same reason: the RPC
        // rejects allocations with more than two decimals, and the
        // total-vs-payment check below must compare the values sent.
        const entered = Number(supplierPaymentAllocationsByInvoice[invoice.transaction.id] || 0);
        const allocationAmount = supplierSplitRows ? entered : roundMoney(entered);
        return {
          invoice,
          allocationAmount,
        };
      })
      .filter(({ allocationAmount }) => allocationAmount !== 0);
    const invalidNegativeAllocation = allocationRows.some(
      ({ allocationAmount }) => !Number.isFinite(allocationAmount) || allocationAmount < 0
    );
    if (invalidNegativeAllocation) {
      setSupplierPaymentError(t('page.allocationNonNegative'));
      setSupplierPaymentMessage(null);
      return;
    }
    const allocationExceedsInvoice = allocationRows.some(
      ({ invoice, allocationAmount }) => allocationAmount > invoice.remainingPayableAmount
    );
    if (allocationExceedsInvoice) {
      setSupplierPaymentError(t('page.allocExceedsPayable'));
      setSupplierPaymentMessage(null);
      return;
    }
    const totalAllocationAmount = allocationRows.reduce(
      (sum, row) => sum + row.allocationAmount,
      0
    );
    if (!supplierSplitRows && totalAllocationAmount > paymentAmount) {
      setSupplierPaymentError(t('page.allocationExceeds'));
      setSupplierPaymentMessage(null);
      return;
    }

    const activeSupplierSplit = editingPayment?.kind === "supplier" ? null : supplierSplitRows;
    if (!activeSupplierSplit && supplierPaymentAccountError) {
      setSupplierPaymentError(supplierPaymentAccountError);
      setSupplierPaymentMessage(null);
      return;
    }
    // The ref guard is set here, after validation: a second invocation
    // while a save is in flight returns at the entry check above, and a
    // failed validation never leaves the flag set.
    if (supplierPaymentSavingRef.current) {
      return;
    }
    supplierPaymentSavingRef.current = true;
    setSupplierPaymentError(null);
    setSupplierPaymentMessage(null);
    setSupplierPaymentLoading(true);

    try {
      if (!requireOrganization("create supplier payment")) {
        setSupplierPaymentError(orgNotLoadedMessage);
        setSupplierPaymentLoading(false);
        return;
      }

      if (!supplierPaymentAttemptKeyRef.current) {
        supplierPaymentAttemptKeyRef.current = createPaymentAttemptKey();
      }
      // One atomic RPC call replaces the three separate inserts: the
      // payment, its allocations, the balance change and the audit row
      // commit or roll back together, and the attempt key makes a retry
      // replay instead of duplicating. In edit mode the same call goes
      // through edit_payment_atomic and keeps the payment id.
      const isEditingSupplierPayment = editingPayment?.kind === "supplier";
      const supplierAllocationsPayload = allocationRows
        .filter((row) => row.allocationAmount > 0)
        .map((row) => ({
          invoice_id: row.invoice.transaction.id,
          amount: row.allocationAmount,
        }));
      const supplierPaymentInput = {
        kind: "supplier" as const,
        partyId: selectedSupplierPaymentId,
        amount: paymentAmount,
        paymentDate: supplierPaymentDate || null,
        paymentMethod: supplierPaymentMethod,
        reference: supplierPaymentReference.trim() || null,
        notes: supplierPaymentNotes || null,
        allocations: supplierAllocationsPayload,
        paymentAccountId: supplierPaymentAccount?.paymentAccountId ?? null,
        accountCurrency: supplierPaymentAccount?.accountCurrency ?? null,
        accountAmount: supplierPaymentAccount?.accountAmount ?? null,
        exchangeRate: supplierPaymentAccount?.exchangeRate ?? null,
      };
      // Slice S7 — desktop offline (or an RPC that never reaches the
      // server): save the payment on this device instead of failing
      // it. Same discipline as the customer payment above: the local
      // row carries the attempt key as its id, and the silent sync
      // engine drains it through create_payment_atomic when the
      // network returns. Edits are online-only.
      const saveSupplierPaymentLocally = async (): Promise<boolean> => {
        if (!isDesktopApp() || !currentOrganizationId || !currentProfile?.id) return false;
        const scope = `${currentOrganizationId}:${currentProfile.id}`;
        try {
          const row = newLocalPaymentRow(supplierPaymentInput as unknown as Record<string, unknown>);
          row.id = supplierPaymentAttemptKeyRef.current ?? row.id;
          await getLocalPaymentsBackend().upsert(scope, row);
        } catch {
          return false;
        }
        notifyLocalPaymentsChanged();
        return true;
      };
      let supplierPaymentSavedOffline = false;
      if (!activeSupplierSplit && !isEditingSupplierPayment && currentOrganizationId && currentProfile?.id) {
        await checkPendingSplitBeforeSinglePayment(supabase, `${currentOrganizationId}:${currentProfile.id}`, "supplier");
      }
      if (activeSupplierSplit) {
        if (!currentOrganizationId || !currentProfile?.id) throw new Error(t('page.savePaymentFailed'));
        const parts = prepareSplitPayment(
          supplierPaymentAmount, activeSupplierSplit, supplierAllocationsPayload, booksCurrency,
        );
        await submitSplitPayment(supabase, `${currentOrganizationId}:${currentProfile.id}`, supplierPaymentInput, parts);
        setSupplierSplitRows(null);
      } else if (isEditingSupplierPayment && editingPayment) {
        if (isDesktopApp() && typeof navigator !== "undefined" && !navigator.onLine) {
          setSupplierPaymentError(t('offline.internetRequired'));
          setSupplierPaymentLoading(false);
          return;
        }
        await editPaymentAtomic(supabase, {
          kind: "supplier",
          paymentId: editingPayment.id,
          partyId: selectedSupplierPaymentId,
          amount: paymentAmount,
          paymentDate: supplierPaymentDate || null,
          paymentMethod: supplierPaymentMethod,
          reference: supplierPaymentReference.trim() || null,
          notes: supplierPaymentNotes || null,
          allocations: supplierAllocationsPayload,
          paymentAccountId: supplierPaymentAccount?.paymentAccountId ?? null,
          accountCurrency: supplierPaymentAccount?.accountCurrency ?? null,
          accountAmount: supplierPaymentAccount?.accountAmount ?? null,
          exchangeRate: supplierPaymentAccount?.exchangeRate ?? null,
        }, supplierPaymentAttemptKeyRef.current);
      } else if (isDesktopApp() && typeof navigator !== "undefined" && !navigator.onLine) {
        supplierPaymentSavedOffline = await saveSupplierPaymentLocally();
        if (!supplierPaymentSavedOffline) {
          throw new Error(t('page.savePaymentFailed'));
        }
      } else {
        try {
          await submitPaymentAtomic(supabase, supplierPaymentInput, supplierPaymentAttemptKeyRef.current);
        } catch (caught) {
          // The RPC never reached the server — park it locally on
          // desktop instead of failing the save. A server refusal is
          // a real error and is never parked.
          if (isDesktopApp() && isUncertainPaymentError(caught)) {
            supplierPaymentSavedOffline = await saveSupplierPaymentLocally();
            if (!supplierPaymentSavedOffline) throw caught;
          } else {
            throw caught;
          }
        }
      }
      supplierPaymentAttemptKeyRef.current = null;

      // AI Insight cache sync: the confirmed payment changed this
      // supplier's payable figures. Skipped for an offline-parked
      // payment — its figures have not reached the server yet.
      if (!supplierPaymentSavedOffline) {
        refreshAiAlertsAfterSave({ kind: "supplier_payment", supplierId: selectedSupplierPaymentId });
      }

      setSupplierPaymentMessage(supplierPaymentSavedOffline ? t('offline.paymentSavedOffline') : isEditingSupplierPayment ? t('payments.paymentUpdated') : t('page.paymentSaved'));
      if (isEditingSupplierPayment) setEditingPayment(null);
      setSelectedSupplierPaymentId(null);
      setSupplierPaymentAmount("");
      setSupplierPaymentNotes("");
      setSupplierPaymentReference("");
      setSupplierPaymentDate(toDateInputValue(new Date()));
      setSupplierPaymentMethod("cash");
      setSupplierPaymentAllocationsByInvoice({});
      await fetchSupplierPayments(currentOrganizationId);
      await fetchSupplierPaymentAllocations(currentOrganizationId);
      if (!supplierPaymentSavedOffline) await fetchAuditLogs(currentOrganizationId);
    } catch (err) {
      // A lost response leaves the outcome unknown: keep the attempt key
      // so the next save replays the committed payment. A definitive RPC
      // rejection wrote nothing, so the next save is a fresh attempt.
      if (!isUncertainPaymentError(err)) {
        supplierPaymentAttemptKeyRef.current = null;
      }
      setSupplierPaymentError(err instanceof Error ? err.message : t('page.savePaymentFailed'));
      console.error("Error saving supplier payment:", err);
    } finally {
      supplierPaymentSavingRef.current = false;
      setSupplierPaymentLoading(false);
    }
  };

  // Edit flows: the payment form doubles as the edit form — prefill it from
  // the history row, save through edit_payment_atomic (same payment id),
  // cancel restores the blank create form. Allocations are set directly
  // (never via the party/amount handlers, which reset them to {}).
  const resetCustomerPaymentForm = () => {
    setSelectedCustomerPaymentId(null);
    setCustomerPaymentAmount("");
    setCustomerPaymentNotes("");
    setCustomerPaymentReference("");
    setCustomerPaymentDate(toDateInputValue(new Date()));
    setCustomerPaymentMethod("cash");
    setCustomerPaymentAllocationsByInvoice({});
    setCustomerSplitRows(null);
    customerPaymentAttemptKeyRef.current = null;
  };

  const resetSupplierPaymentForm = () => {
    setSelectedSupplierPaymentId(null);
    setSupplierPaymentAmount("");
    setSupplierPaymentNotes("");
    setSupplierPaymentReference("");
    setSupplierPaymentDate(toDateInputValue(new Date()));
    setSupplierPaymentMethod("cash");
    setSupplierPaymentAllocationsByInvoice({});
    setSupplierSplitRows(null);
    supplierPaymentAttemptKeyRef.current = null;
  };

  const scrollPaymentFormIntoView = () => {
    document.getElementById("tradeos-main-content")?.scrollTo({ top: 0, behavior: "smooth" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleEditCustomerPayment = (historyItem: (typeof customerPaymentHistory)[number]) => {
    const payment = historyItem.payment;
    const allocations: Record<string, string> = {};
    const originalAllocations: Record<string, number> = {};
    historyItem.allocations.forEach((allocationItem) => {
      const txId = String(allocationItem.transaction?.id ?? allocationItem.allocation.sales_transaction_id ?? "");
      if (!txId) return;
      allocations[txId] = String(allocationItem.amount);
      originalAllocations[txId] = allocationItem.amount;
    });
    // Starting an edit on this kind abandons the other kind's prefilled
    // form, so its Save can never create a duplicate from stale values.
    resetSupplierPaymentForm();
    setSelectedCustomerPaymentId(payment.customer_id);
    setCustomerPaymentAmount(String(payment.amount ?? ""));
    setCustomerPaymentDate(getDateOnly(payment.payment_date) ?? toDateInputValue(new Date()));
    setCustomerPaymentMethod(
      ["cash", "bank", "card", "other"].includes(String(payment.payment_method))
        ? payment.payment_method
        : "cash"
    );
    setCustomerPaymentReference(payment.reference ?? "");
    setCustomerPaymentNotes(payment.notes ?? "");
    setCustomerPaymentAllocationsByInvoice(allocations);
    customerPaymentAttemptKeyRef.current = null;
    const saved = savedPaymentSelection(payment);
    setCustomerSplitRows(null);
    setCustomerPaymentAccount(null);
    setCustomerPaymentAccountError(saved ? t('settings.paAccountChecking') : null);
    setEditingPayment({ kind: "customer", id: String(payment.id), allocations: originalAllocations, saved, pickerKey: crypto.randomUUID() });
    setCustomerPaymentMessage(null);
    setCustomerPaymentError(null);
    scrollPaymentFormIntoView();
  };

  const handleCancelCustomerPaymentEdit = () => {
    setEditingPayment(null);
    resetCustomerPaymentForm();
    setCustomerPaymentMessage(null);
    setCustomerPaymentError(null);
  };

  const handleEditSupplierPayment = (historyItem: (typeof supplierPaymentHistory)[number]) => {
    const payment = historyItem.payment;
    const allocations: Record<string, string> = {};
    const originalAllocations: Record<string, number> = {};
    historyItem.allocations.forEach((allocationItem) => {
      const txId = String(allocationItem.transaction?.id ?? allocationItem.allocation.purchase_transaction_id ?? "");
      if (!txId) return;
      allocations[txId] = String(allocationItem.amount);
      originalAllocations[txId] = allocationItem.amount;
    });
    resetCustomerPaymentForm();
    setSelectedSupplierPaymentId(payment.supplier_id);
    setSupplierPaymentAmount(String(payment.amount ?? ""));
    setSupplierPaymentDate(getDateOnly(payment.payment_date) ?? toDateInputValue(new Date()));
    setSupplierPaymentMethod(
      ["cash", "bank", "card", "other"].includes(String(payment.payment_method))
        ? payment.payment_method
        : "cash"
    );
    setSupplierPaymentReference(payment.reference ?? "");
    setSupplierPaymentNotes(payment.notes ?? "");
    setSupplierPaymentAllocationsByInvoice(allocations);
    supplierPaymentAttemptKeyRef.current = null;
    const saved = savedPaymentSelection(payment);
    setSupplierSplitRows(null);
    setSupplierPaymentAccount(null);
    setSupplierPaymentAccountError(saved ? t('settings.paAccountChecking') : null);
    setEditingPayment({ kind: "supplier", id: String(payment.id), allocations: originalAllocations, saved, pickerKey: crypto.randomUUID() });
    setSupplierPaymentMessage(null);
    setSupplierPaymentError(null);
    scrollPaymentFormIntoView();
  };

  const handleCancelSupplierPaymentEdit = () => {
    setEditingPayment(null);
    resetSupplierPaymentForm();
    setSupplierPaymentMessage(null);
    setSupplierPaymentError(null);
  };

  const handleVoidPayment = (kind: "customer" | "supplier", paymentId: string) => {
    if (voidingPaymentId) {
      return;
    }
    setConfirmDialog({
      title: t('payments.voidPayment'),
      body: t('payments.voidConfirm'),
      confirmLabel: t('payments.voidPayment'),
      onConfirm: () => {
        void applyVoidPayment(kind, paymentId);
      },
    });
  };

  const applyVoidPayment = async (kind: "customer" | "supplier", paymentId: string) => {
    if (voidingPaymentId) {
      return;
    }
    setVoidingPaymentId(paymentId);
    const profileRequest = profileLoadRequestRef.current;
    const setVoidedMessage = () => {
      if (kind === "customer") {
        setCustomerPaymentMessage(t('payments.paymentVoided'));
      } else {
        setSupplierPaymentMessage(t('payments.paymentVoided'));
      }
    };
    const refreshAfterVoid = async (withAudit: boolean) => {
      await fetchCustomerPayments(currentOrganizationId);
      await fetchSupplierPayments(currentOrganizationId);
      await fetchCustomerPaymentAllocations(currentOrganizationId);
      await fetchSupplierPaymentAllocations(currentOrganizationId);
      await fetchSalesTransactions(currentOrganizationId);
      if (withAudit) await fetchAuditLogs(currentOrganizationId);
    };
    try {
      // Slice S7 — desktop: a void of an UNSYNCED local payment never
      // becomes a row — the payment simply leaves the queue, because
      // it never existed server-side. A void of a synced payment is
      // parked locally (action "void") when offline or when the RPC
      // never reaches the server; the silent sync engine drains it
      // through void_payment_atomic when the network returns. The
      // merged payment lists mark the payment voided at once, so the
      // derived balance is restored immediately. The web build keeps
      // the live RPC exactly as-is.
      if (isDesktopApp()) {
        const scope = offlineCacheScope(currentOrganizationId ?? "");
        const localRows = scope ? await getLocalPaymentsBackend().list(scope).catch(() => []) : [];
        const unsyncedPayment = localRows.find(
          (row) => row.action === "pay" && row.id === paymentId,
        );
        if (unsyncedPayment && scope) {
          // The payment never reached the cloud — drop it from the
          // queue. There is nothing to void server-side.
          await getLocalPaymentsBackend().remove(scope, paymentId);
          notifyLocalPaymentsChanged();
          setVoidedMessage();
          await refreshAfterVoid(false);
          return;
        }
        if (isPendingPaymentHistoryId(paymentId)) {
          // A synthetic pending row with no queue row: nothing to void.
          setVoidedMessage();
          await refreshAfterVoid(false);
          return;
        }
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          if (!scope) throw new Error(t('page.savePaymentFailed'));
          await getLocalPaymentsBackend().upsert(scope, newLocalVoidRow({ kind, paymentId, reason: null }));
          notifyLocalPaymentsChanged();
          setVoidedMessage();
          await refreshAfterVoid(false);
          return;
        }
        // Online: try the live void; a network failure parks the void
        // locally instead of failing it.
        try {
          const confirmed = await voidPaymentAtomic(supabase, { kind, paymentId, reason: null }, createPaymentAttemptKey());
          if (profileLoadRequestRef.current === profileRequest) {
            refreshAiAlertsAfterConfirmedVoid(kind, confirmed.payment_id, confirmed.party_id);
          }
        } catch (caught) {
          if (isUncertainPaymentError(caught) && scope) {
            await getLocalPaymentsBackend().upsert(scope, newLocalVoidRow({ kind, paymentId, reason: null }));
            notifyLocalPaymentsChanged();
            setVoidedMessage();
            await refreshAfterVoid(false);
            return;
          }
          throw caught;
        }
        setVoidedMessage();
        await refreshAfterVoid(true);
        return;
      }
      const confirmed = await voidPaymentAtomic(supabase, { kind, paymentId, reason: null }, createPaymentAttemptKey());
      if (profileLoadRequestRef.current === profileRequest) {
        refreshAiAlertsAfterConfirmedVoid(kind, confirmed.payment_id, confirmed.party_id);
      }
      setVoidedMessage();
      await refreshAfterVoid(true);
    } catch (err) {
      if (kind === "customer") {
        setCustomerPaymentError(err instanceof Error ? err.message : t('page.savePaymentFailed'));
      } else {
        setSupplierPaymentError(err instanceof Error ? err.message : t('page.savePaymentFailed'));
      }
      console.error("Error voiding payment:", err);
    } finally {
      setVoidingPaymentId(null);
    }
  };

  const handleCheckBalances = async (kind: "customer" | "supplier") => {
    if (reconcileLoading) {
      return;
    }
    setReconcileLoading(true);
    setReconcileMessage(null);
    try {
      const rows = await reconcileOutstandingBalances(supabase, kind);
      if (kind === "customer") {
        setCustomerReconcileRows(rows);
        setCustomerReconcileChecked(true);
      } else {
        setSupplierReconcileRows(rows);
        setSupplierReconcileChecked(true);
      }
    } catch (err) {
      if (kind === "customer") {
        setCustomerPaymentError(err instanceof Error ? err.message : t('page.savePaymentFailed'));
      } else {
        setSupplierPaymentError(err instanceof Error ? err.message : t('page.savePaymentFailed'));
      }
      console.error("Error checking balances:", err);
    } finally {
      setReconcileLoading(false);
    }
  };

  const handleCorrectBalance = async (kind: "customer" | "supplier", partyId: string) => {
    if (reconcileLoading) {
      return;
    }
    if (!window.confirm(t('payments.correctConfirm'))) {
      return;
    }
    setReconcileLoading(true);
    try {
      const result = await correctOutstandingBalance(
        supabase,
        { kind, partyId, reason: "Balance check" },
        createPaymentAttemptKey()
      );
      if (result.corrected) {
        setReconcileMessage(t('payments.balanceCorrected'));
        await handleCheckBalances(kind);
      }
    } catch (err) {
      if (kind === "customer") {
        setCustomerPaymentError(err instanceof Error ? err.message : t('page.savePaymentFailed'));
      } else {
        setSupplierPaymentError(err instanceof Error ? err.message : t('page.savePaymentFailed'));
      }
      console.error("Error correcting balance:", err);
    } finally {
      setReconcileLoading(false);
    }
  };


  const saveExpense = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (expenseLoading) {
      return;
    }

    if (!requireOrganization("create expense")) {
      setExpenseMessage(orgNotLoadedErrorMessage);
      return;
    }

    if (!expenseType) {
      setExpenseMessage(t('page.errorSelectExpenseType'));
      return;
    }

    const amount = Number(expenseAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setExpenseMessage(t('page.errorAmountPositive'));
      return;
    }
    if (expenseAccountError) {
      setExpenseMessage(expenseAccountError);
      return;
    }

    setExpenseLoading(true);
    setExpenseMessage(null);

    const expensePayload = {
      organization_id: currentOrganizationId,
      expense_type: expenseType,
      amount,
      notes: expenseNotes.trim() || null,
      expense_date: toDateInputValue(new Date()),
      supplier_id: selectedExpenseSupplierId || null,
      customer_id: selectedExpenseCustomerId || null,
      purchase_transaction_id: selectedExpensePurchaseId || null,
      sales_transaction_id: selectedExpenseSaleId || null,
      payment_account_id: expenseAccount?.paymentAccountId ?? null,
      account_currency: expenseAccount?.accountCurrency ?? null,
      account_amount: expenseAccount?.accountAmount ?? null,
      exchange_rate: expenseAccount?.exchangeRate ?? null,
    };
    expenseCreateAttempt.current = browserCreateAttempt(expenseCreateAttempt.current, currentProfile?.id, expensePayload);
    const expenseRequestKey = expenseCreateAttempt.current.key;
    // Desktop offline (or an insert that never reaches the server):
    // save the expense on this device instead of failing it. The
    // silent sync engine drains it through the same direct insert
    // when the network returns. The web build keeps the live insert
    // exactly as-is.
    const saveExpenseLocally = async (): Promise<boolean> => {
      if (!isDesktopApp() || !currentOrganizationId || !currentProfile?.id) return false;
      const scope = `${currentOrganizationId}:${currentProfile.id}`;
      try {
        const row = newLocalExpenseRow(expensePayload as unknown as Record<string, unknown>);
        row.id = expenseRequestKey;
        await getLocalExpensesBackend().upsert(scope, row);
      } catch {
        return false;
      }
      expenseCreateAttempt.current = null;
      notifyLocalExpensesChanged();
      return true;
    };
    const expenseOffline =
      isDesktopApp() && typeof navigator !== "undefined" && !navigator.onLine;
    if (expenseOffline) {
      const savedOffline = await saveExpenseLocally();
      if (savedOffline) {
        setExpenseMessage(t('offline.expenseSavedOffline'));
        setExpenseType("");
        setExpenseAmount("");
        setExpenseNotes("");
        setSelectedExpenseSupplierId("");
        setSelectedExpenseCustomerId("");
        setSelectedExpensePurchaseId("");
        setSelectedExpenseSaleId("");
        await fetchExpenses(currentOrganizationId);
      } else {
        setExpenseMessage(t('page.expenseSaveErr').replace('{error}', t('page.savePaymentFailed')));
      }
      setExpenseLoading(false);
      return;
    }

    let expenseData: { id?: string } | null = null;
    try {
      const approval = await requestBrowserCreateApproval(supabase, "expenses.create", expensePayload, expenseRequestKey);
      if (approval && "approvalRequestId" in approval) {
        expenseCreateAttempt.current = null;
        setExpenseMessage("Expense sent for approval.");
        setExpenseType("");
        setExpenseAmount("");
        setExpenseNotes("");
        setExpenseLoading(false);
        return;
      }
      if (approval && "id" in approval) expenseData = approval;
      else {
        const { data, error } = await supabase.from("expenses").insert({
          ...expensePayload,
          request_key: expenseRequestKey,
        }).select("id").single();
        if (error) throw error;
        expenseData = data;
      }
    } catch (caught) {
      const code = (caught as { code?: unknown } | null)?.code;
      // The insert never reached the server (or the column does not
      // exist yet — the S7 SQL has not run): park it locally on
      // desktop instead of failing the save. A server refusal is a
      // real error and is never parked.
      if (isDesktopApp() && (isNetworkError(caught) || code === "42703")) {
        const savedOffline = await saveExpenseLocally();
        if (savedOffline) {
          setExpenseMessage(t('offline.expenseSavedOffline'));
          setExpenseType("");
          setExpenseAmount("");
          setExpenseNotes("");
          setSelectedExpenseSupplierId("");
          setSelectedExpenseCustomerId("");
          setSelectedExpensePurchaseId("");
          setSelectedExpenseSaleId("");
          await fetchExpenses(currentOrganizationId);
          setExpenseLoading(false);
          return;
        }
      }
      // A unique-violation on the key means the expense is already
      // there (a lost response): select it and treat it as a replay.
      if (code === "23505") {
        const { data: existing } = await supabase
          .from("expenses")
          .select("id")
          .eq("request_key", expenseRequestKey)
          .maybeSingle();
        if (existing && typeof (existing as { id?: unknown }).id === "string") {
          expenseData = existing as { id: string };
        } else {
          setExpenseMessage(t('page.expenseSaveErr').replace('{error}', JSON.stringify(caught, null, 2)));
          setExpenseLoading(false);
          return;
        }
      } else {
        setExpenseMessage(t('page.expenseSaveErr').replace('{error}', JSON.stringify(caught, null, 2)));
        setExpenseLoading(false);
        return;
      }
    }

    expenseCreateAttempt.current = null;
    let statusUpdateWarning: string | null = null;

    if (selectedExpensePurchaseId) {
      // G3 Slice A: status flip via PATCH /api/purchases/[id].
      // Non-fatal — a route error only warns, the expense still saves.
      // (The desktop offline path returns before this point, untouched.)
      const statusResult = await updatePurchaseExpenseReview(selectedExpensePurchaseId, {
        expense_review_status: "expenses_added",
      });

      if (!statusResult.ok) {
        statusUpdateWarning = t('page.expenseSavedBut');
        console.error("Purchase expense status update error:", statusResult.error);
      }
    }

    await fetchExpenses(currentOrganizationId);
    if (selectedExpensePurchaseId && !statusUpdateWarning) {
      await fetchPurchaseTransactions(currentOrganizationId);
    }

    await createAuditLog({
      action: "created",
      entity_type: "expense",
      entity_id: expenseData?.id ?? null,
      entity_label: expenseType,
      description: selectedExpensePurchaseId
        ? t('page.createdLinkedExpense').replace('{type}', expenseType)
        : t('page.createdExpense').replace('{type}', expenseType),
      new_values: {
        expense_type: expenseType,
        amount,
        notes: expenseNotes.trim() || null,
        supplier_id: selectedExpenseSupplierId || null,
        customer_id: selectedExpenseCustomerId || null,
        purchase_transaction_id: selectedExpensePurchaseId || null,
        sales_transaction_id: selectedExpenseSaleId || null,
      },
    });

    // AI Insight cache sync: the confirmed expense changed today's
    // expense total. The saved payload's date is always today, and it
    // is the day the generator keys the `expense_day` alert by (the
    // stored id is the deterministic UUID derived from that day, see
    // `dayKeyedAlertEntityId` — never the raw date string, which the
    // UUID column rejects and which would poison the whole batch
    // insert). (The offline-parked paths return before this line, so
    // an unconfirmed expense never invalidates.)
    refreshAiAlertsAfterSave({ kind: "expense", expenseDay: expensePayload.expense_date });
    setExpenseMessage(statusUpdateWarning ?? t('page.expenseSavedOk'));
    setExpenseType("");
    setExpenseAmount("");
    setExpenseNotes("");
    setSelectedExpenseSupplierId("");
    setSelectedExpenseCustomerId("");
    setSelectedExpensePurchaseId("");
    setSelectedExpenseSaleId("");
    setExpenseLoading(false);
  };

  const handleAddPurchaseExpense = (purchaseId: string, supplierId: string) => {
    setActiveSection("expenses");
    setSelectedExpensePurchaseId(purchaseId);
    setSelectedExpenseSupplierId(supplierId);
    setSelectedExpenseCustomerId("");
    setSelectedExpenseSaleId("");
    setExpenseType((currentType) => currentType || "Purchase Transport");
    setMobileMenuOpen(false);

    window.setTimeout(() => {
      document.getElementById("expense-management")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
      const expenseSection = document.getElementById("expense-management");
      const firstExpenseInput = expenseSection?.querySelector("select, input");
      if (firstExpenseInput instanceof HTMLElement) {
        firstExpenseInput.focus();
      }
    }, 0);
  };

  const updatePurchaseExpenseStatus = async (
    purchaseId: string,
    status: "no_additional_expense" | "review_later" | "expenses_added"
  ) => {
    setPurchaseExpenseStatusMessage(null);

    if (!requireOrganization("update purchase expense review")) {
      setPurchaseExpenseStatusMessage(orgNotLoadedMessage);
      return;
    }

    const updateData = { expense_review_status: status };

    // G3 Slice A: status flip via PATCH /api/purchases/[id]. Fatal —
    // a route error surfaces to the user and nothing changes. The
    // route also writes the audit entry now (action "reviewed"), so
    // the client no longer logs it here — one entry per flip.
    const statusResult = await updatePurchaseExpenseReview(purchaseId, updateData);

    if (!statusResult.ok) {
      setPurchaseExpenseStatusMessage(t('page.expenseReviewFailedErr').replace('{error}', statusResult.error ?? t('page.unknownError')));
      return;
    }

    await fetchPurchaseTransactions(currentOrganizationId);
    setNewPurchaseExpenseReminder(null);
    setPurchaseExpenseStatusMessage(
      status === "no_additional_expense"
        ? t('page.purchaseNoExpense')
        : status === "expenses_added"
          ? t('buy.expensesAdded')
          : t('page.purchaseExpenseLater')
    );
  };

  const fetchCategories = async (organizationId?: string | null) => {
    setCategoriesLoading(true);
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setCategories([]);
      setCategoriesLoading(false);
      return;
    }

    await readDashboardSource("categories", orgId, async () => {
      const { data, error } = await supabase
        .from("categories")
        .select("id, name, parent_category_id, overselling_policy")
        .eq("organization_id", orgId)
        .order("name", { ascending: true });
      if (error) throw error;
      return data ?? [];
    }, setCategories, (error) => console.error("Supabase fetch categories error:", error));
    setCategoriesLoading(false);
  };

  // Phase E1: the offline cache is scoped exactly like the sale queue
  // (org + profile), so one cashier never sees another's catalogue.
  // Slice S1: when the live profile is absent (offline cold start), the
  // cached profile scopes the cache exactly the same way — the restore
  // sets the live profile a moment later, but the catalogue loaders run
  // before that state lands.
  const offlineCacheScope = (orgId: string): string | null => {
    const profileId =
      currentProfile?.id ?? (isDesktopApp() ? readIdentityCache()?.profileId ?? null : null);
    return profileId ? `${orgId}:${profileId}` : null;
  };

  const fetchProducts = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setProducts([]);
      return;
    }

    // Loading/failed/empty states are published by the read tracker; no local
    // boolean here, so a late response from a previous account or request can
    // neither commit rows nor flip the loading flag (the tracker ignores it).
    await readDashboardSource(
      "products",
      orgId,
      async () => {
        const scope = offlineCacheScope(orgId);
        const loadCached = async (): Promise<Product[] | null> => {
          if (!scope) return null;
          const cached = await loadOfflineProducts<Product>(scope);
          if (cached.rows.length === 0) return null;
          setProductsFromCache(cached.savedAt);
          return cached.rows;
        };
        // Slice S4 — desktop reads the SQLite product mirror first: it
        // is the desktop read path (the IndexedDB cache stays as the
        // fallback when the store is unavailable, and the web build
        // never touches the mirror).
        const loadMirror = async (): Promise<Product[] | null> => {
          if (!scope || !isDesktopApp()) return null;
          const mirror = await loadHistoryMirror<Product>("product", scope);
          if (mirror.rows.length === 0) return null;
          setProductsFromCache(mirror.savedAt);
          return mirror.rows;
        };
        // Skip the network round-trip entirely while offline: the live
        // fetch would hang until it times out, and the cache is the only
        // catalogue the cashier can use.
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          const mirrored = await loadMirror();
          if (mirrored) return mirrored;
          const cached = await loadCached();
          if (cached) return cached;
          throw new Error("Offline and no cached products");
        }
        try {
          const { data, error } = await allPages((from, to) => supabase
            .from("products")
            .select("id, name, brand_id, category_id, unit_type, subunit_type, units_per_pack, sku, barcode, last_purchase_price, default_purchase_price, default_selling_price, minimum_stock_level, reorder_level, track_batch, track_expiry, current_stock, overselling_policy, is_active, created_at, updated_at")
            .eq("organization_id", orgId)
            .order("name", { ascending: true }).order("id", { ascending: true }).range(from, to));
          if (error) throw error;
          const rows = data ?? [];
          setProductsFromCache(null);
          if (scope) void saveOfflineProducts(scope, rows);
          // Slice S4: the same successful fetch refreshes the desktop
          // product mirror (the inventory snapshot offline).
          if (scope && isDesktopApp()) void saveHistoryMirror("product", scope, rows);
          return rows;
        } catch (caught) {
          // Live fetch failed (flappy network, server error): fall back
          // to the cached catalogue instead of an empty product list.
          const mirrored = await loadMirror();
          if (mirrored) return mirrored;
          const cached = await loadCached();
          if (cached) return cached;
          throw caught;
        }
      },
      setProducts,
      (error) => console.error("Supabase fetch products error:", error),
    );
  };

  // Retry targets the currently authorized organization only; if the account or
  // organization changed since the failure, the tracker's scope check ignores
  // the read instead of loading another organization's catalog.
  const retryProductsLoad = () => {
    void fetchProducts(currentOrganizationId);
  };

  const retryCustomersLoad = () => {
    void fetchCustomers(currentOrganizationId);
  };

  const fetchCustomers = async (organizationId?: string | null, role = currentProfile?.role) => {
    setCustomersLoading(true);
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setCustomers([]);
      setCustomersLoading(false);
      return;
    }

    await readDashboardSource(
      "customers",
      orgId,
      async () => {
        if (role !== "owner") {
          const response = await cloudFetch("/api/customers");
          const data = await response.json();
          if (!response.ok || !Array.isArray(data.customers)) throw new Error("Could not load assigned customers.");
          setCustomersFromCache(null);
          return data.customers as Customer[];
        }
        const scope = offlineCacheScope(orgId);
        const loadCached = async (): Promise<Customer[] | null> => {
          if (!scope) return null;
          const cached = await loadOfflineCustomers<Customer>(scope);
          if (cached.rows.length === 0) return null;
          setCustomersFromCache(cached.savedAt);
          return cached.rows;
        };
        // Slice S4/S5 — desktop reads the SQLite customer mirror when
        // the network is gone (or the live fetch fails), exactly like
        // the product catalogue does. The web build keeps its
        // live-only fetch: the mirror backend is null there, so
        // loadMirror always returns null and the live path runs
        // unchanged.
        const loadMirror = async (): Promise<Customer[] | null> => {
          if (!scope || !isDesktopApp()) return null;
          const mirror = await loadHistoryMirror<Customer>("customer", scope);
          if (mirror.rows.length === 0) return null;
          setCustomersFromCache(mirror.savedAt);
          return mirror.rows;
        };
        // Slice S5 — an offline-created / offline-edited customer
        // lives in the local store until it syncs; the list shows it
        // now (the local row wins per id, creates appended), so the
        // cashier can sell to it before it reaches the cloud.
        // Slice 5 (HYBRID) — the Walk-in seed is merged as a FALLBACK,
        // never an override: when the server list already holds the
        // Walk-in row, that row wins (see walk-in-customer.ts).
        const mergeLocal = async (rows: Customer[]): Promise<Customer[]> => {
          if (!scope || !isDesktopApp()) return rows;
          try {
            const localRows = await getLocalCustomersBackend().list(scope);
            return mergeLocalCustomersWithWalkInSeed(rows, localRows, orgId);
          } catch {
            return rows;
          }
        };
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          const mirrored = await loadMirror();
          if (mirrored) return mergeLocal(mirrored);
          const cached = await loadCached();
          if (cached) return mergeLocal(cached);
          throw new Error("Offline and no cached customers");
        }
        try {
          const { data, error } = await allPages((from, to) => supabase
            .from("customers")
            .select(
              "id, customer_name, shop_name, organization_name, contact_person, phone, whatsapp, city, area, address, shipping_address, customer_type, credit_policy, credit_limit, credit_days, allow_over_limit, allow_overdue_sales, preferred_payment_method, is_active, notes, assigned_salesman_id, assigned_territory_id"
            )
            .eq("organization_id", orgId)
            .order("customer_name", { ascending: true }).order("id", { ascending: true }).range(from, to));
          if (error) throw error;
          const rows = data ?? [];
          setCustomersFromCache(null);
          if (scope) void saveOfflineCustomers(scope, rows);
          if (scope && isDesktopApp()) void saveHistoryMirror("customer", scope, rows);
          return mergeLocal(rows);
        } catch (caught) {
          const mirrored = await loadMirror();
          if (mirrored) return mergeLocal(mirrored);
          const cached = await loadCached();
          if (cached) return mergeLocal(cached);
          throw caught;
        }
      },
      setCustomers,
      (error) => console.error("Supabase fetch customers error:", error),
    );

    setCustomersLoading(false);
  };

  const fetchSuppliers = async (organizationId?: string | null) => {
    setSuppliersLoading(true);
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setSuppliers([]);
      setSuppliersLoading(false);
      return;
    }

    await readDashboardSource(
      "suppliers",
      orgId,
      async () => {
        // Slice S6 — desktop reads the SQLite suppliers mirror when
        // the network is gone (or the live fetch fails): the suppliers
        // list and the purchase form's supplier picker both need the
        // rows offline. The web build keeps its live-only fetch. An
        // offline-created / offline-edited supplier lives in the
        // local store until it syncs; the list shows it now (the
        // local row wins per id, creates appended), so the cashier
        // can buy from it before it reaches the cloud.
        const scope = offlineCacheScope(orgId);
        const loadMirror = async (): Promise<any[] | null> => {
          if (!scope || !isDesktopApp()) return null;
          const mirror = await loadHistoryMirror<any>("supplier", scope);
          if (mirror.rows.length === 0) return null;
          return mirror.rows;
        };
        const mergeLocal = async (rows: any[]): Promise<any[]> => {
          if (!scope || !isDesktopApp()) return rows;
          try {
            const localRows = await getLocalSuppliersBackend().list(scope);
            return mergeLocalSuppliers(rows, localRows);
          } catch {
            return rows;
          }
        };
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          const mirrored = await loadMirror();
          if (mirrored) return mergeLocal(mirrored);
          throw new Error("Offline and no cached suppliers");
        }
        try {
          const { data, error } = await supabase
            .from("suppliers")
            .select("id, supplier_name, contact_person, phone, whatsapp, city, area, notes, credit_limit, credit_days, credit_policy, preferred_payment_method, allow_over_limit, allow_overdue_sales, last_purchase_date, deleted_at, is_active")
            .eq("organization_id", orgId)
            .order("supplier_name", { ascending: true });
          if (error) throw error;
          const rows = data ?? [];
          if (scope && isDesktopApp()) void saveHistoryMirror("supplier", scope, rows);
          return mergeLocal(rows);
        } catch (caught) {
          const mirrored = await loadMirror();
          if (mirrored) return mergeLocal(mirrored);
          throw caught;
        }
      },
      setSuppliers,
      (error) => console.error("Supabase fetch suppliers error:", error),
    );

    setSuppliersLoading(false);
  };

  const fetchPurchaseTransactions = async (organizationId?: string | null) => {
    setPurchaseLoading(true);
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setPurchaseTransactions([]);
      setPurchaseLoading(false);
      return;
    }

    await readDashboardSource(
      "purchase-transactions",
      orgId,
      async () => {
        // Slice S6 — desktop reads the SQLite purchase-transaction
        // mirror when the network is gone (or the live fetch fails),
        // the same pattern as S4's sales-history mirror. The web
        // build keeps its live-only fetch. The select carries
        // request_key so the history merge can dedupe a pending
        // purchase against its confirmed row after sync.
        const scope = offlineCacheScope(orgId);
        const loadMirror = async (): Promise<any[] | null> => {
          if (!scope || !isDesktopApp()) return null;
          const mirror = await loadHistoryMirror<any>("purchase_transaction", scope);
          if (mirror.rows.length === 0) return null;
          setPurchaseHistoryFromCache(mirror.savedAt);
          return mirror.rows;
        };
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          const mirrored = await loadMirror();
          if (mirrored) return mirrored;
          throw new Error("Offline and no cached purchase transactions");
        }
        try {
          const readPurchases = (splitColumn: string) => supabase
            .from("purchase_transactions")
            .select("id, supplier_id, invoice_number, created_at, purchase_date, payment_type, expense_review_status, expense_reviewed_at, total_amount, request_key" + splitColumn)
            .eq("organization_id", orgId)
            .order("created_at", { ascending: false });
          // Older databases can lack either optional column.
          let columns = ["split_tender", "credit_due_date"];
          let { data, error } = await readPurchases(", " + columns.join(", "));
          while (error?.code === "42703") {
            const missing = columns.find(column => error?.message.includes(column));
            if (!missing) break;
            columns = columns.filter(column => column !== missing);
            ({ data, error } = await readPurchases(columns.length ? ", " + columns.join(", ") : ""));
          }
          if (error) throw error;
          const rows = (data ?? []) as unknown as PurchaseTransaction[];
          if (scope && isDesktopApp()) void saveHistoryMirror("purchase_transaction", scope, rows);
          setPurchaseHistoryFromCache(null);
          return rows;
        } catch (caught) {
          const mirrored = await loadMirror();
          if (mirrored) return mirrored;
          throw caught;
        }
      },
      setPurchaseTransactions,
      (error) => console.error("Supabase fetch purchase transactions error:", error),
    );

    setPurchaseLoading(false);
  };

  const fetchPurchaseOrders = async (organizationId?: string | null) => {
    setPurchaseOrdersLoading(true);
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setPurchaseOrders([]);
      setPurchaseOrdersLoading(false);
      return;
    }

    const { data, error } = await supabase
      .from("purchase_orders")
      .select("id, organization_id, po_number, supplier_id, order_date, expected_date, notes, status, created_by_profile_id, created_at, updated_at")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false });

    setPurchaseOrdersLoading(false);

    if (error) {
      console.error("Supabase fetch purchase orders error:", error);
      return;
    }

    setPurchaseOrders(data ?? []);
  };

  const fetchPurchaseOrderItems = async (
    organizationId?: string | null,
    orderIds?: string[]
  ) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setPurchaseOrderItems([]);
      return;
    }

    let ids = orderIds;
    if (!ids || ids.length === 0) {
      if (orderIds !== undefined) {
        setPurchaseOrderItems([]);
        return;
      }
      const { data: poRows, error: poError } = await supabase
        .from("purchase_orders")
        .select("id")
        .eq("organization_id", orgId);
      if (poError) {
        console.error("Supabase fetch purchase order ids error:", poError);
        return;
      }
      ids = (poRows ?? []).map((row) => row.id);
    }

    if (ids.length === 0) {
      setPurchaseOrderItems([]);
      return;
    }

    const { data, error } = await supabase
      .from("purchase_order_items")
      .select("id, purchase_order_id, product_id, quantity_ordered, quantity_received, unit_price, unit_mode, batch_number, expiry_date, created_at")
      .in("purchase_order_id", ids)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("Supabase fetch purchase order items error:", error);
      return;
    }

    setPurchaseOrderItems(data ?? []);
  };

  const fetchPurchaseReturns = async (organizationId?: string | null) => {
    setPurchaseReturnsLoading(true);
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setPurchaseReturns([]);
      setPurchaseReturnsLoading(false);
      return;
    }

    // Slice S7 — desktop reads the SQLite purchase-returns mirror
    // when the network is gone (or the live fetch fails), and merges
    // the pending (unsynced) purchase returns from the local store
    // into the list, so a return saved offline shows at once. A
    // synced row's `request_key` drops its pending twin, so one
    // return never renders twice. The mirror always stores server
    // rows only. The web build keeps its live-only fetch.
    const scope = offlineCacheScope(orgId);
    const loadMirror = async (): Promise<PurchaseReturn[] | null> => {
      if (!scope || !isDesktopApp()) return null;
      const mirror = await loadHistoryMirror<PurchaseReturn>("purchase_return", scope);
      if (mirror.rows.length === 0) return null;
      return mirror.rows;
    };
    const mergeLocal = async (rows: PurchaseReturn[]): Promise<PurchaseReturn[]> => {
      if (!scope || !isDesktopApp()) return rows;
      try {
        const localRows = await getLocalReturnsBackend().list(scope);
        return mergePendingPurchaseReturns(rows, [], localRows, t("offline.pendingLabel")).returns;
      } catch {
        return rows;
      }
    };
    await readDashboardSource("purchase-returns", orgId, async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const mirrored = await loadMirror();
        if (mirrored) return mergeLocal(mirrored);
        throw new Error("Offline and no cached purchase returns");
      }

      const { data, error } = await supabase
        .from("purchase_returns")
        .select("id, organization_id, return_number, supplier_id, purchase_transaction_id, return_date, reason, status, created_by_profile_id, created_at, updated_at, request_key")
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false });

      if (error) {
        const mirrored = await loadMirror();
        if (mirrored) return mergeLocal(mirrored);
        throw error;
      }

      const rows = data ?? [];
      if (scope && isDesktopApp()) void saveHistoryMirror("purchase_return", scope, rows);
      return mergeLocal(rows);
    }, setPurchaseReturns, (error) => console.error("Supabase fetch purchase returns error:", error));
    setPurchaseReturnsLoading(false);
  };

  const fetchPurchaseReturnItems = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setPurchaseReturnItems([]);
      return;
    }

    // Slice S7 — desktop reads the SQLite purchase-return-items
    // mirror on desktop and merges the pending (unsynced) purchase
    // return lines into the list. A synced return's `request_key`
    // drops its pending twin. The mirror always stores server rows
    // only. The web build keeps its live-only fetch.
    const scope = offlineCacheScope(orgId);
    const loadMirror = async (): Promise<PurchaseReturnItem[] | null> => {
      if (!scope || !isDesktopApp()) return null;
      const mirror = await loadHistoryMirror<PurchaseReturnItem>("purchase_return_item", scope);
      if (mirror.rows.length === 0) return null;
      return mirror.rows;
    };
    const mergeLocalItems = async (
      rows: PurchaseReturnItem[],
      syncedRequestKeys: ReadonlySet<string>,
    ): Promise<PurchaseReturnItem[]> => {
      if (!scope || !isDesktopApp()) return rows;
      try {
        const localRows = await getLocalReturnsBackend().list(scope);
        return mergePendingPurchaseReturnItems(rows, syncedRequestKeys, localRows);
      } catch {
        return rows;
      }
    };
    await readDashboardSource("purchase-return-items", orgId, async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const mirrored = await loadMirror();
        if (mirrored) return mergeLocalItems(mirrored, new Set());
        throw new Error("Offline and no cached purchase return items");
      }

      const { data: returnRows, error: returnsError } = await supabase
        .from("purchase_returns")
        .select("id, request_key")
        .eq("organization_id", orgId);
      if (returnsError) {
        const mirrored = await loadMirror();
        if (mirrored) return mergeLocalItems(mirrored, new Set());
        throw returnsError;
      }
      const ids = (returnRows ?? []).map((row) => row.id);
      const syncedRequestKeys = new Set(
        (returnRows ?? [])
          .map((row) => (typeof row.request_key === "string" ? row.request_key : ""))
          .filter((key) => key.length > 0),
      );
      if (ids.length === 0) return mergeLocalItems([], syncedRequestKeys);

      const { data, error } = await supabase
        .from("purchase_return_items")
        .select("id, purchase_return_id, product_id, quantity, unit_price, unit_mode, batch_number, expiry_date, created_at")
        .in("purchase_return_id", ids)
        .order("created_at", { ascending: true });

      if (error) {
        const mirrored = await loadMirror();
        if (mirrored) return mergeLocalItems(mirrored, syncedRequestKeys);
        throw error;
      }

      const rows = data ?? [];
      if (scope && isDesktopApp()) void saveHistoryMirror("purchase_return_item", scope, rows);
      return mergeLocalItems(rows, syncedRequestKeys);
    }, setPurchaseReturnItems, (error) => console.error("Supabase fetch purchase return items error:", error));
  };

  const fetchSalesOrders = async (organizationId?: string | null, actor = currentProfile) => {
    setSalesOrdersLoading(true);
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setSalesOrders([]);
      setSalesOrdersLoading(false);
      return;
    }

    const readOrders = (splitColumn: string) => {
      let query = supabase.from("sales_orders")
        .select("id, organization_id, so_number, customer_id, order_date, expected_date, notes, status, payment_type, credit_days, invoice_discount, invoice_discount_type, tax_rate, cash_received, created_by_profile_id, created_at, updated_at" + splitColumn)
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false });
      if (actor?.role !== "owner") query = query.eq("created_by_profile_id", actor?.id ?? currentUser?.id ?? "00000000-0000-0000-0000-000000000000");
      return query;
    };
    await readDashboardSource(
      "sales-orders",
      orgId,
      async () => {
        let { data, error } = await readOrders(", split_tender");
        if (error?.code === "42703" && error.message.includes("split_tender")) {
          ({ data, error } = await readOrders(""));
        }
        if (error) throw error;
        return (data ?? []) as unknown as SalesOrder[];
      },
      (rows) => {
        setSalesOrdersError(null);
        setSalesOrders(rows);
      },
      (error) => {
        console.error("Supabase fetch sales orders error:", error);
        setSalesOrdersError(t('page.salesOrdersLoadFailed').replace('{error}', error instanceof Error ? error.message : t('page.unknownReadError')));
      },
    );
    setSalesOrdersLoading(false);

  };

  const fetchSalesOrderItems = async (
    organizationId?: string | null,
    orderIds?: string[]
  ) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setSalesOrderItems([]);
      return;
    }

    let ids = orderIds;
    if (!ids || ids.length === 0) {
      if (orderIds !== undefined) {
        setSalesOrderItems([]);
        return;
      }
      const { data: soRows, error: soError } = await supabase
        .from("sales_orders")
        .select("id")
        .eq("organization_id", orgId);
      if (soError) {
        console.error("Supabase fetch sales order ids error:", soError);
        setSalesOrdersError(t('page.salesOrderItemsLoadFailed').replace('{error}', soError.message));
        return;
      }
      ids = (soRows ?? []).map((row) => row.id);
    }

    if (ids.length === 0) {
      setSalesOrderItems([]);
      return;
    }

    const { data, error } = await supabase
      .from("sales_order_items")
      .select("id, sales_order_id, product_id, quantity_ordered, quantity_delivered, unit_price, discount, unit_mode, created_at")
      .in("sales_order_id", ids)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("Supabase fetch sales order items error:", error);
      setSalesOrdersError(t('page.salesOrderItemsLoadFailed').replace('{error}', error.message));
      return;
    }

    setSalesOrdersError(null);
    setSalesOrderItems(data ?? []);
  };

  const fetchSalesReturns = async (organizationId?: string | null) => {
    setSalesReturnsLoading(true);
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setSalesReturns([]);
      setSalesReturnsLoading(false);
      return;
    }

    // Slice S5 — desktop reads the SQLite sales-returns mirror when
    // the network is gone (or the live fetch fails): the offline
    // credit-balance derivation needs the returns rows. The web build
    // keeps its live-only fetch.
    // Slice S7 — desktop merges the pending (unsynced) sales returns
    // from the local store into the list, so a return saved offline
    // flips the sale's history badge to Returned and drops the
    // customer's derived outstanding at once. A synced row's
    // `request_key` drops its pending twin, so one return never
    // renders twice. The mirror always stores server rows only —
    // never the merged list — or a pending row would duplicate on
    // the next mirror load.
    const scope = offlineCacheScope(orgId);
    const loadMirror = async (): Promise<SalesReturn[] | null> => {
      if (!scope || !isDesktopApp()) return null;
      const mirror = await loadHistoryMirror<SalesReturn>("sales_return", scope);
      if (mirror.rows.length === 0) return null;
      noteLedgerMirror("sales_return", mirror.savedAt, true);
      return mirror.rows;
    };
    const mergeLocal = async (rows: SalesReturn[]): Promise<SalesReturn[]> => {
      if (!scope || !isDesktopApp()) return rows;
      try {
        const localRows = await getLocalReturnsBackend().list(scope);
        return mergePendingSalesReturns(rows, [], localRows, t("offline.pendingLabel")).returns;
      } catch {
        return rows;
      }
    };
    await readDashboardSource("sales-returns", orgId, async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const mirrored = await loadMirror();
        if (mirrored) return mergeLocal(mirrored);
        throw new Error("Offline and no cached sales returns");
      }

      const { data, error } = await supabase
        .from("sales_returns")
        .select("*")
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false });

      if (error) {
        const mirrored = await loadMirror();
        if (mirrored) return mergeLocal(mirrored);
        throw error;
      }

      const rows = data ?? [];
      if (scope && isDesktopApp()) void saveHistoryMirror("sales_return", scope, rows);
      noteLedgerMirror("sales_return", null, false);
      return mergeLocal(rows);
    }, setSalesReturns, (error) => console.error("Supabase fetch sales returns error:", error));
    setSalesReturnsLoading(false);
  };

  const fetchSalesReturnItems = async (organizationId?: string | null) => {
    const orgId = organizationId ?? currentOrganizationId;
    if (!orgId) {
      setSalesReturnItems([]);
      return;
    }

    // Slice S5 — desktop reads the SQLite sales-return-items mirror on desktop.
    // The offline credit-balance derivation needs the return lines.
    // Slice S7 — desktop merges the pending (unsynced) sales return
    // lines into the list on the full-fetch path, so the history badge
    // math reads them. A synced return's `request_key` drops its
    // pending twin. The mirror always stores server rows only.
    const scope = offlineCacheScope(orgId);
    const loadMirror = async (): Promise<SalesReturnItem[] | null> => {
      if (!scope || !isDesktopApp()) return null;
      const mirror = await loadHistoryMirror<SalesReturnItem>("sales_return_item", scope);
      if (mirror.rows.length === 0) return null;
      noteLedgerMirror("sales_return_item", mirror.savedAt, true);
      return mirror.rows;
    };
    const mergeLocalItems = async (
      rows: SalesReturnItem[],
      syncedRequestKeys: ReadonlySet<string>,
    ): Promise<SalesReturnItem[]> => {
      if (!scope || !isDesktopApp()) return rows;
      try {
        const localRows = await getLocalReturnsBackend().list(scope);
        return mergePendingSalesReturnItems(rows, syncedRequestKeys, localRows);
      } catch {
        return rows;
      }
    };
    await readDashboardSource("sales-return-items", orgId, async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const mirrored = await loadMirror();
        if (mirrored) return mergeLocalItems(mirrored, new Set());
        throw new Error("Offline and no cached sales return items");
      }

      const { data: returnRows, error: returnsError } = await supabase
        .from("sales_returns")
        .select("id, request_key")
        .eq("organization_id", orgId);
      if (returnsError) {
        const mirrored = await loadMirror();
        if (mirrored) return mergeLocalItems(mirrored, new Set());
        throw returnsError;
      }
      const ids = (returnRows ?? []).map((row) => row.id);
      const syncedRequestKeys = new Set(
        (returnRows ?? [])
          .map((row) => (typeof row.request_key === "string" ? row.request_key : ""))
          .filter((key) => key.length > 0),
      );
      if (ids.length === 0) return mergeLocalItems([], syncedRequestKeys);

      const { data, error } = await supabase
        .from("sales_return_items")
        .select("*")
        .in("sales_return_id", ids)
        .order("created_at", { ascending: true });

      if (error) {
        const mirrored = await loadMirror();
        if (mirrored) return mergeLocalItems(mirrored, syncedRequestKeys);
        throw error;
      }

      const rows = data ?? [];
      if (scope && isDesktopApp()) void saveHistoryMirror("sales_return_item", scope, rows);
      noteLedgerMirror("sales_return_item", null, false);
      return mergeLocalItems(rows, syncedRequestKeys);
    }, setSalesReturnItems, (error) => console.error("Supabase fetch sales return items error:", error));
  };

  // Purchase & Sales items + Sales transactions (for dashboard & history)
  const [purchaseItems, setPurchaseItems] = useState<any[]>([]);
  const [salesItems, setSalesItems] = useState<any[]>([]);

  // Per-product sold-frequency (total quantity sold across the already-loaded
  // sales history) for the invoice-line product search: inside a rank tier
  // the most-sold product comes first, so the most expected product is on
  // top. Built once per salesItems change (O(n) once, O(1) lookup per
  // keystroke) — no new fetch, no per-keystroke work.
  const salesProductFrequency = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of salesItems) {
      const productId = String(item?.product_id ?? "");
      if (!productId) continue;
      map.set(productId, (map.get(productId) ?? 0) + (Number(item?.quantity) || 0));
    }
    return map;
  }, [salesItems]);
  const invoiceProductFrequency = useCallback(
    (product: { id: string; label: string }) => salesProductFrequency.get(product.id) ?? 0,
    [salesProductFrequency],
  );

  // Purchase Management (Phase 1) — orders + returns
  const [purchaseTab, setPurchaseTab] = useState<"invoice" | "orders" | "returns">("invoice");
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState("");

  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [purchaseOrdersLoading, setPurchaseOrdersLoading] = useState(false);
  const [purchaseOrderItems, setPurchaseOrderItems] = useState<PurchaseOrderItem[]>([]);
  const [poSupplierId, setPoSupplierId] = useState("");
  const [poOrderDate, setPoOrderDate] = useState(toDateInputValue(new Date()));
  const [poExpectedDate, setPoExpectedDate] = useState("");
  const [poNotes, setPoNotes] = useState("");
  const [poLines, setPoLines] = useState<PurchaseLine[]>([]);
  const [poMessage, setPoMessage] = useState<string | null>(null);
  const [poError, setPoError] = useState<string | null>(null);
  const [poLoading, setPoLoading] = useState(false);

  const [receivePoId, setReceivePoId] = useState<string | null>(null);
  const [receiveLines, setReceiveLines] = useState<{
    itemId: string;
    productId: number;
    quantityOrdered: number;
    quantityReceived: number;
    receiveQuantity: string;
    unitPrice: string;
    unitMode: "main" | "subunit";
    batchNumber: string;
    expiryDate: string;
  }[]>([]);
  const [receiveLoading, setReceiveLoading] = useState(false);
  const [receiveMessage, setReceiveMessage] = useState<string | null>(null);
  const [receiveError, setReceiveError] = useState<string | null>(null);
  // Cash vs credit (2026-11-25): same payment-type choice as the
  // purchase form — a received PO is a purchase, so it must not
  // hardcode "cash" either.
  const [receivePaymentType, setReceivePaymentType] = useState<"cash" | "credit">(PURCHASE_PAYMENT_TYPE_DEFAULT);

  const [purchaseReturns, setPurchaseReturns] = useState<PurchaseReturn[]>([]);
  const [purchaseReturnsLoading, setPurchaseReturnsLoading] = useState(false);
  const [purchaseReturnItems, setPurchaseReturnItems] = useState<PurchaseReturnItem[]>([]);
  const [returnSupplierId, setReturnSupplierId] = useState("");
  const [returnDate, setReturnDate] = useState(toDateInputValue(new Date()));
  const [returnReason, setReturnReason] = useState("");
  const [returnPurchaseTransactionId, setReturnPurchaseTransactionId] = useState("");
  const [returnLines, setReturnLines] = useState<PurchaseLine[]>([]);
  const [returnMessage, setReturnMessage] = useState<string | null>(null);
  const [returnError, setReturnError] = useState<string | null>(null);
  const [returnLoading, setReturnLoading] = useState(false);

  // Purchase list search / filter / sort state
  const [purchaseInvoiceFilters, setPurchaseInvoiceFilters] = useState<PurchaseListFilters>(
    DEFAULT_PURCHASE_LIST_FILTERS
  );
  const [purchaseOrderFilters, setPurchaseOrderFilters] = useState<PurchaseListFilters>(
    DEFAULT_PURCHASE_LIST_FILTERS
  );
  const [purchaseReturnFilters, setPurchaseReturnFilters] = useState<PurchaseListFilters>(
    DEFAULT_PURCHASE_LIST_FILTERS
  );
  const [purchaseInvoicePaymentFilter, setPurchaseInvoicePaymentFilter] = useState("all");

  const [salesTransactions, setSalesTransactions] = useState<SalesTransaction[]>([]);
  const [salesLoading, setSalesLoading] = useState(false);

  // Payments
  const [customerPayments, setCustomerPayments] = useState<any[]>([]);
  const [customerPaymentAllocations, setCustomerPaymentAllocations] = useState<any[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<any[]>([]);
  const [supplierPaymentAllocations, setSupplierPaymentAllocations] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [expenseType, setExpenseType] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseAccount, setExpenseAccount] = useState<PostingSelection | null>(null);
  const [expenseAccountError, setExpenseAccountError] = useState<string | null>(null);
  const [expenseNotes, setExpenseNotes] = useState("");
  const [selectedExpenseSupplierId, setSelectedExpenseSupplierId] = useState("");
  const [selectedExpenseCustomerId, setSelectedExpenseCustomerId] = useState("");
  const [selectedExpensePurchaseId, setSelectedExpensePurchaseId] = useState("");
  const [selectedExpenseSaleId, setSelectedExpenseSaleId] = useState("");
  const [expenseLoading, setExpenseLoading] = useState(false);
  const [expenseMessage, setExpenseMessage] = useState<string | null>(null);

  const [fsmReloadKey, setFsmReloadKey] = useState(0);

  const [selectedCustomerPaymentId, setSelectedCustomerPaymentId] = useState<string | null>(null);
  const [customerPaymentAmount, setCustomerPaymentAmount] = useState("");
  const [customerPaymentNotes, setCustomerPaymentNotes] = useState("");
  const [customerPaymentDate, setCustomerPaymentDate] = useState(toDateInputValue(new Date()));
  const [collectionMethodChosen, setCollectionMethodChosen] = useState(false);
  const [customerPaymentMethod, setCustomerPaymentMethod] = useState<"cash" | "bank" | "card" | "other">("cash");
  const [customerPaymentReference, setCustomerPaymentReference] = useState("");
  const [customerPaymentAccount, setCustomerPaymentAccount] = useState<PostingSelection | null>(null);
  const [customerPaymentAccountError, setCustomerPaymentAccountError] = useState<string | null>(null);
  // Slice 06E: account a cash/card sale was received into / a paid-at-entry
  // purchase was paid from (null = Cash), plus split-tender rows for the
  // customer/supplier payment forms (null = single-account default).
  const [saleAccount, setSaleAccount] = useState<PostingSelection | null>(null);
  const [saleAccountId, setSaleAccountId] = useState("");
  const [saleAccountError, setSaleAccountError] = useState<string | null>(null);
  const [purchaseAccount, setPurchaseAccount] = useState<PostingSelection | null>(null);
  const [purchaseAccountError, setPurchaseAccountError] = useState<string | null>(null);
  const [customerSplitRows, setCustomerSplitRows] = useState<SplitRow[] | null>(null);
  const [supplierSplitRows, setSupplierSplitRows] = useState<SplitRow[] | null>(null);
  const [saleSplitRows, setSaleSplitRows] = useState<SplitRow[] | null>(null);
  const [purchaseMultiplePayment, setPurchaseMultiplePayment] = useState(false);
  const salePartsRef = useRef<{ parts: InvoicePaymentPart[]; error: string | null } | null>(null);
  const purchasePartsRef = useRef<{ parts: InvoicePaymentPart[]; error: string | null } | null>(null);

  const updateSaleParts = useCallback((parts: InvoicePaymentPart[], error: string | null) => {
    salePartsRef.current = { parts, error };
  }, []);
  const updatePurchaseParts = useCallback((parts: InvoicePaymentPart[], error: string | null) => {
    purchasePartsRef.current = { parts, error };
  }, []);
  const [customerPaymentLoading, setCustomerPaymentLoading] = useState(false);
  const [customerPaymentMessage, setCustomerPaymentMessage] = useState<string | null>(null);
  const [customerPaymentError, setCustomerPaymentError] = useState<string | null>(null);
  // Attempt key for the in-flight customer payment: generated once per save
  // attempt, kept while the outcome is uncertain (lost response) so a retry
  // replays instead of duplicating, cleared on success or a definitive
  // rejection so the next save is a fresh attempt.
  const customerPaymentAttemptKeyRef = useRef<string | null>(null);
  // Synchronous in-flight flag for the customer payment save: the
  // customerPaymentLoading state above can be stale until React
  // re-renders, so a second click before the re-render would pass the
  // state guard — the ref blocks that entry outright. Set after
  // validation (a failed validation never leaves it set) and cleared in
  // the handler's finally, on every exit path.
  const customerPaymentSavingRef = useRef(false);
  const [customerPaymentAllocationsByInvoice, setCustomerPaymentAllocationsByInvoice] =
    useState<Record<string, string>>({});

  const [selectedSupplierPaymentId, setSelectedSupplierPaymentId] = useState<string | null>(null);
  const [supplierPaymentAmount, setSupplierPaymentAmount] = useState("");
  const [supplierPaymentNotes, setSupplierPaymentNotes] = useState("");
  const [supplierPaymentDate, setSupplierPaymentDate] = useState(toDateInputValue(new Date()));
  const [supplierPaymentMethod, setSupplierPaymentMethod] = useState<"cash" | "bank" | "card" | "other">("cash");
  const [supplierPaymentAccount, setSupplierPaymentAccount] = useState<PostingSelection | null>(null);
  const [supplierPaymentAccountError, setSupplierPaymentAccountError] = useState<string | null>(null);
  const [supplierPaymentReference, setSupplierPaymentReference] = useState("");
  const [supplierPaymentLoading, setSupplierPaymentLoading] = useState(false);
  const [supplierPaymentMessage, setSupplierPaymentMessage] = useState<string | null>(null);
  const [supplierPaymentError, setSupplierPaymentError] = useState<string | null>(null);
  // Same attempt-key contract as the customer payment form.
  const supplierPaymentAttemptKeyRef = useRef<string | null>(null);
  // Same synchronous in-flight flag as the customer payment form.
  const supplierPaymentSavingRef = useRef(false);
  const [supplierPaymentAllocationsByInvoice, setSupplierPaymentAllocationsByInvoice] =
    useState<Record<string, string>>({});
  // Void + balance-check state, shared by the customer and supplier
  // payment sections: voiding is one RPC call per payment, and the
  // reconciliation list is fetched on demand per kind.
  const [voidingPaymentId, setVoidingPaymentId] = useState<string | null>(null);
  // Cancel state, shared by the sales and purchase return sections:
  // cancelling is one RPC call per return (same guard as voiding).
  const [cancellingReturnId, setCancellingReturnId] = useState<string | null>(null);
  // Payment being edited in the section form (same payment id, same form):
  // `allocations` are the payment's STORED allocations keyed by invoice id.
  // The edit panel must keep headroom for them — the edit RPC self-excludes
  // the payment's own allocations, so the UI headroom adds them back to the
  // invoice remaining (see the unpaid-invoice derivations below).
  const [editingPayment, setEditingPayment] = useState<{
    kind: "customer" | "supplier";
    id: string;
    saved?: ReturnType<typeof savedPaymentSelection>;
    pickerKey: string;
    allocations: Record<string, number>;
  } | null>(null);
  const [customerReconcileRows, setCustomerReconcileRows] = useState<ReconcileRow[]>([]);
  const [supplierReconcileRows, setSupplierReconcileRows] = useState<ReconcileRow[]>([]);
  const [customerReconcileChecked, setCustomerReconcileChecked] = useState(false);
  const [supplierReconcileChecked, setSupplierReconcileChecked] = useState(false);
  const [reconcileLoading, setReconcileLoading] = useState(false);
  const [reconcileMessage, setReconcileMessage] = useState<string | null>(null);
  const currentMonthRange = getMonthRange();
  const [selectedSupplierLedgerId, setSelectedSupplierLedgerId] = useState<string>("");
  const [supplierLedgerStartDate, setSupplierLedgerStartDate] = useState(currentMonthRange.start);
  const [supplierLedgerEndDate, setSupplierLedgerEndDate] = useState(currentMonthRange.end);
  const [supplierLedgerDateError, setSupplierLedgerDateError] = useState<string | null>(null);

  const [selectedCustomerIdForSale, setSelectedCustomerIdForSale] = useState<string | null>(null);
  const [salesInvoiceNumber, setSalesInvoiceNumber] = useState("");
  const [salesInvoiceDate, setSalesInvoiceDate] = useState(toDateInputValue(new Date()));
  const [salesPaymentType, setSalesPaymentType] = useState<"cash" | "card" | "credit">("cash");
  // Phase D (user-visit UX): mini-tabs — 2–4 concurrent invoices. Each
  // tab holds a whole counter sale in browser storage; the live sale
  // above is always the active tab's sale, snapshotted back into its
  // slot on every change, so switching tabs can never mix data.
  const [miniTabs, setMiniTabs] = useState<MiniTab[]>([]);
  const [activeMiniTabId, setActiveMiniTabId] = useState<string | null>(null);
  const miniTabsRestoredScope = useRef<string | null>(null);
  const miniTabsRef = useRef<MiniTab[]>([]);
  miniTabsRef.current = miniTabs;
  const activeMiniTabIdRef = useRef<string | null>(null);
  activeMiniTabIdRef.current = activeMiniTabId;
  // Phase C (user-visit UX): quick-add customer dialog state. The dialog
  // itself lives in QuickAddCustomerDialog; the handler below posts the
  // four fields and auto-selects the new customer in this sale.
  const [quickAddCustomerOpen, setQuickAddCustomerOpen] = useState(false);
  const [quickAddCustomerBusy, setQuickAddCustomerBusy] = useState(false);
  const [quickAddCustomerError, setQuickAddCustomerError] = useState<string | null>(null);
  const [posCashReceived, setPosCashReceived] = useState("");
  // Sale notes (Phase A): typed in the POS payment bar, held with the
  // sale, saved with the invoice (AtomicSaleInput.notes) and printed on
  // its receipt. Empty string = no note; trimmed at save time.
  const [salesNotes, setSalesNotes] = useState("");
  const [salesDiscountAmount, setSalesDiscountAmount] = useState("");
  const [salesDiscountType, setSalesDiscountType] = useState<"flat" | "percent">("flat");
  const [salesTaxRate, setSalesTaxRate] = useState("");
  const [salesTaxType, setSalesTaxType] = useState<"flat" | "percent">("percent");
  const [wholesaleMode, setWholesaleMode] = useState(false);
  const [customerPaymentSearch, setCustomerPaymentSearch] = useState("");
  const [salesHistorySearch, setSalesHistorySearch] = useState("");
  const [salesHistoryDateFrom, setSalesHistoryDateFrom] = useState("");
  const [salesHistoryDateTo, setSalesHistoryDateTo] = useState("");
  const [salesHistoryProductSearch, setSalesHistoryProductSearch] = useState("");
  const [salesHistoryPaymentFilter, setSalesHistoryPaymentFilter] = useState("all");
  const [creditWarning, setCreditWarning] = useState<string | null>(null);
  const [creditOverrideConfirmation, setCreditOverrideConfirmation] = useState<{
    overLimit: boolean;
    overdue: boolean;
  } | null>(null);
  interface SalesLine {
    product_id: string | null;
    quantity: string;
    selling_price: string;
    discount: string;
    discount_type?: "flat" | "percent";
    bonus?: string;
    unit_mode?: UnitMode;
    batch_number?: string;
    expiry_date?: string;
  }
  interface RecentCustomerPrice {
    product_id: string;
    last_selling_price: number;
    unit_mode: UnitMode;
    last_sold_at: string;
  }
  const [salesLines, setSalesLines] = useState<SalesLine[]>([]);
  // Names of products scanned or added in this session, keyed by id.
  // RetailPOS resolves line names from the products prop alone, so a
  // line whose product dropped out of a stale list used to render
  // "Product unavailable" even though the product was just scanned.
  // This map is the fallback for both the POS and the detailed form.
  const [scannedProductNames, setScannedProductNames] = useState<Record<string, string>>({});
  const [quickSaleMode, setQuickSaleMode] = useState(true);
  const [lastPOSReceipt, setLastPOSReceipt] = useState<Receipt | null>(null);
  const [posReceiptAutoPrint, setPosReceiptAutoPrint] = useState(false);
  const [pendingSalesCount, setPendingSalesCount] = useState(0);
  const [pendingSalesNotices, setPendingSalesNotices] = useState<string[]>([]);
  // Slice S3 — owner-only Sync issues (desktop build): sales the server
  // refused, parked with their payload instead of dropped. The web build
  // keeps its queue notices; this list only renders on desktop.
  const [syncIssues, setSyncIssues] = useState<SyncIssue[]>([]);
  const [retryingSyncIssueId, setRetryingSyncIssueId] = useState<string | null>(null);
  // Phase E1 offline mode: true while the browser reports no network.
  // The sale form reads this (not the queue) so the cashier sees the
  // offline state even before any sale is queued.
  const [isOnline, setIsOnline] = useState(() => typeof navigator !== "undefined" ? navigator.onLine : true);
  // ISO savedAt of the cached catalogue currently shown, or null when the
  // rows on screen came from a live fetch. The banner names the cache time
  // so the cashier knows the list may be older than the server.
  const [productsFromCache, setProductsFromCache] = useState<string | null>(null);
  const [customersFromCache, setCustomersFromCache] = useState<string | null>(null);
  // Slice S4 — ISO savedAt of the sales-history mirror currently shown,
  // or null when the history rows came from a live fetch. The history
  // panel names the mirror time the same way the catalogue banner does.
  const [salesHistoryFromCache, setSalesHistoryFromCache] = useState<string | null>(null);
  // Slice S6 — the same, for the purchase-history mirror. Null when
  // the purchase rows came from a live fetch.
  const [purchaseHistoryFromCache, setPurchaseHistoryFromCache] = useState<string | null>(null);
  // Slice S5 — per-kind ledger-mirror provenance for the offline
  // credit-balance label. A kind records its mirror's saved time when
  // the balance inputs were read from the mirror, and drops out when a
  // live fetch succeeds — so the "Balance as of {time}" label shows
  // only while the derivation actually read mirrored rows, with the
  // oldest input's time (the derivation is only as fresh as its
  // stalest input). Never a guessed number.
  const [ledgerMirrorInfo, setLedgerMirrorInfo] = useState<Record<string, { savedAt: string; fromMirror: boolean }>>({});
  const noteLedgerMirror = useCallback((kind: string, savedAt: string | null, fromMirror: boolean) => {
    setLedgerMirrorInfo((current) => {
      if (!savedAt && !fromMirror) {
        const next = { ...current };
        delete next[kind];
        return next;
      }
      return { ...current, [kind]: { savedAt: savedAt ?? new Date().toISOString(), fromMirror } };
    });
  }, []);
  const ledgerFromMirror = Object.values(ledgerMirrorInfo).some((info) => info.fromMirror);
  const ledgerMirrorSavedAt = Object.values(ledgerMirrorInfo).reduce<string | null>((oldest, info) => {
    if (!oldest) return info.savedAt;
    return new Date(info.savedAt).getTime() < new Date(oldest).getTime() ? info.savedAt : oldest;
  }, null);
  // Slice S4 — the pending (unsynced) sales for the history display.
  // Refreshed with the queue count; the merge into the history lists is
  // desktop-gated, so the web build never shows a pending row here.
  const [pendingHistorySales, setPendingHistorySales] = useState<PendingSale[]>([]);
  // True only while the form holds a basket restored from the queue (mount
  // restore). The save handler reads and clears it, so only the first save
  // after a restore can count as that basket's retry.
  const restoredPendingSaleRef = useRef(false);
  const [pendingSyncing, setPendingSyncing] = useState(false);
  const [pendingSyncNote, setPendingSyncNote] = useState<string | null>(null);
  const [pendingSyncError, setPendingSyncError] = useState<string | null>(null);
  const syncProfileId = currentProfile?.id;

  const pendingSalesRefreshSeq = useRef(0);
  const refreshPendingSales = useCallback(async () => {
    if (!currentOrganizationId || !syncProfileId) return;
    const scope = `${currentOrganizationId}:${syncProfileId}`;
    // Sequence guard (Umair 2026-12-29): every sale is queued first,
    // then removed on confirm, and both steps fire a refresh. Without
    // ordering, the pre-confirm refresh (count 1) could resolve after
    // the post-confirm one (count 0) and leave a stale "1 sale(s)
    // waiting to sync" box on a fully synced online sale. Only the
    // latest refresh may write the count.
    const seq = ++pendingSalesRefreshSeq.current;
    // Slice S2: the queue read is async (SQLite over IPC on desktop).
    // A failed read counts as empty — the drain effect re-checks.
    // Slice S4: the full queue rows feed the history merge (pending
    // sales show with their provisional number), not just the count.
    try {
      const queue = await readPendingSalesQueue(scope);
      if (seq !== pendingSalesRefreshSeq.current) return;
      setPendingSalesCount(queue.length);
      setPendingHistorySales(queue);
    } catch {
      if (seq !== pendingSalesRefreshSeq.current) return;
      setPendingSalesCount(0);
      setPendingHistorySales([]);
    }
    setPendingSalesNotices(readQueueNotices(scope));
  }, [currentOrganizationId, syncProfileId]);

  // Slice S6 — the pending (unsynced) purchases for the history
  // display. Mirrors refreshPendingSales: the merge into the purchase
  // history lists is desktop-gated, so the web build never shows a
  // pending row here.
  const [pendingHistoryPurchases, setPendingHistoryPurchases] = useState<LocalPurchaseRow[]>([]);
  const refreshPendingPurchases = useCallback(async () => {
    if (!currentOrganizationId || !syncProfileId) return;
    const scope = `${currentOrganizationId}:${syncProfileId}`;
    try {
      setPendingHistoryPurchases(await getLocalPurchasesBackend().list(scope));
    } catch {
      setPendingHistoryPurchases([]);
    }
  }, [currentOrganizationId, syncProfileId]);

  // Slice S3: refresh the owner-only Sync issues list (open issues
  // only; silent provisional-link rows stay hidden until they fail).
  const refreshSyncIssues = useCallback(async () => {
    if (!currentOrganizationId || !syncProfileId) return;
    const scope = `${currentOrganizationId}:${syncProfileId}`;
    try {
      setSyncIssues(openSyncIssues(await getSyncIssuesBackend().list(scope)));
    } catch {
      setSyncIssues([]);
    }
  }, [currentOrganizationId, syncProfileId]);

  useEffect(() => {
    if (!currentOrganizationId || !currentProfile?.id) return;
    void refreshSyncIssues();
    const handleIssuesChanged = () => void refreshSyncIssues();
    window.addEventListener(SYNC_ISSUES_CHANGED_EVENT, handleIssuesChanged);
    return () => {
      window.removeEventListener(SYNC_ISSUES_CHANGED_EVENT, handleIssuesChanged);
    };
  }, [refreshSyncIssues, currentOrganizationId, currentProfile?.id]);

  // Slice S3: owner Retry / Discard for one parked sale. Retry re-queues
  // the sale with its ORIGINAL idempotency key and drains — the drain
  // status-checks first, so an already-confirmed sale replays instead
  // of double-posting. Discard only marks the row discarded.
  // Slice S5: a customer issue retries by re-applying the parked copy
  // with a fresh timestamp (the owner's explicit decision that this
  // copy wins) and refreshes the customer list on success.
  // Slice S6: a supplier issue does the same for the supplier list; a
  // purchase issue re-queues the parked purchase with its original
  // key and refreshes the purchase history + products on success
  // (a synced purchase raises stock).
  const handleRetrySyncIssue = useCallback(async (issue: SyncIssue) => {
    if (!currentOrganizationId || !currentProfile?.id) return;
    const scope = `${currentOrganizationId}:${currentProfile.id}`;
    setRetryingSyncIssueId(issue.id);
    try {
      const profileRequest = profileLoadRequestRef.current;
      const outcome = await retrySyncIssue(supabase, scope, issue.id, (row, serverId) => {
        const kind = row.input.kind;
        if (profileLoadRequestRef.current === profileRequest && row.action === "void" && serverId && (kind === "customer" || kind === "supplier")) {
          refreshAiAlertsAfterConfirmedVoid(kind, serverId);
        }
      });
      if (outcome.confirmed) {
        if (outcome.kind === "customer") {
          setSalesMessage(t('syncIssues.customerRetryConfirmed'));
          fetchCustomers();
        } else if (outcome.kind === "supplier") {
          setSalesMessage(t('syncIssues.supplierRetryConfirmed'));
          fetchSuppliers();
        } else if (outcome.kind === "purchase") {
          setSalesMessage(t('syncIssues.purchaseRetryConfirmed'));
          fetchPurchaseTransactions();
          fetchPurchaseItems();
          fetchProducts();
          await refreshPendingPurchases();
        } else if (outcome.kind === "return") {
          setSalesMessage(t('syncIssues.returnRetryConfirmed'));
          fetchSalesReturns();
          fetchSalesReturnItems();
          fetchPurchaseReturns();
          fetchPurchaseReturnItems();
          fetchSalesTransactions();
        } else if (outcome.kind === "payment") {
          setSalesMessage(t('syncIssues.paymentRetryConfirmed'));
          fetchCustomerPayments();
          fetchSupplierPayments();
          fetchCustomerPaymentAllocations();
          fetchSupplierPaymentAllocations();
          fetchSalesTransactions();
        } else if (outcome.kind === "expense") {
          setSalesMessage(t('syncIssues.expenseRetryConfirmed'));
          fetchExpenses(currentOrganizationId);
        } else {
          setSalesMessage(t('syncIssues.retryConfirmed'));
          fetchSalesTransactions();
          fetchSalesItems();
          fetchProducts();
        }
      } else if (outcome.notRetryable) {
        setSalesError(t('syncIssues.notRetryable'));
      } else if (outcome.reason) {
        setSalesError(outcome.reason);
      }
      await refreshSyncIssues();
      await refreshPendingSales();
      await refreshPendingPurchases();
    } finally {
      setRetryingSyncIssueId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentOrganizationId, currentProfile?.id, refreshSyncIssues, refreshPendingSales, refreshPendingPurchases]);

  const handleDiscardSyncIssue = useCallback(async (issue: SyncIssue) => {
    if (!currentOrganizationId || !syncProfileId) return;
    const scope = `${currentOrganizationId}:${syncProfileId}`;
    try {
      await getSyncIssuesBackend().setStatus(scope, issue.id, "discarded");
    } catch {
      /* A failed discard leaves the row open — the panel still shows it. */
    }
    await refreshSyncIssues();
  }, [currentOrganizationId, syncProfileId, refreshSyncIssues]);

  useEffect(() => {
    if (!currentOrganizationId || !currentProfile?.id) return;
    const scope = `${currentOrganizationId}:${currentProfile.id}`;
    void refreshPendingSales();
    // Slice S6 — the pending purchases for the history merge, the
    // same as the pending sales above.
    void refreshPendingPurchases();
    // Slice S3 — silent sync engine (customers first, then sales):
    // launch run + `online` event + 5-minute timer + debounced run
    // after a save. The engine never throws; a failed run stays local
    // and the next trigger retries. The web build keeps the same drain
    // behaviour — only the trigger wiring moved here from the inline
    // effect below.
    const engine = startSilentSyncEngine({
      supabase,
      getScope: () => (currentOrganizationId && currentProfile?.id ? `${currentOrganizationId}:${currentProfile.id}` : null),
      // Slice S5 — the customer drain runs first (design §4 order); a
      // confirmed customer refreshes the list so the sale form can use
      // it at once.
      onCustomersDrained: (customersDrained) => {
        if (customersDrained.confirmedCount > 0) {
          void fetchCustomers();
        }
      },
      onDrained: (drained) => {
        if (drained.confirmedCount > 0) {
          // Sync visibility (2026-11-15): the cashier must see that the
          // waiting sales actually synced — the queue clearing silently
          // looked like the sales had vanished.
          setSalesMessage(t('offline.syncedCount').replace('{count}', String(drained.confirmedCount)));
          fetchSalesTransactions();
          fetchSalesItems();
          fetchProducts();
          fetchCustomerPayments();
          fetchCustomerPaymentAllocations();
        }
        void refreshPendingSales();
      },
      // Slice S6 — the supplier drain runs first (design §4 order
      // step 1); a confirmed supplier refreshes the list so the
      // purchase form can use it at once.
      onSuppliersDrained: (suppliersDrained) => {
        if (suppliersDrained.confirmedCount > 0) {
          void fetchSuppliers();
        }
      },
      // Slice S6 — the purchase drain runs last (design §4 order
      // step 5); a confirmed purchase refreshes the history and the
      // products (a synced purchase raises stock).
      onPurchasesDrained: (purchasesDrained) => {
        if (purchasesDrained.confirmedCount > 0) {
          fetchPurchaseTransactions();
          fetchPurchaseItems();
          fetchProducts();
          // Slice S7 — the S6 expense-review gap: an offline purchase
          // gets its reminder now that its server id exists. Only the
          // first confirmed purchase without a linked expense (server
          // or still-pending local) raises the reminder, the same as
          // the online save; one at a time keeps the prompt honest.
          const linkedPurchaseIds = new Set(
            (expenses as Array<{ purchase_transaction_id?: unknown }>)
              .map((row) => row.purchase_transaction_id)
              .filter((id): id is string => typeof id === "string"),
          );
          void (async () => {
            const scope = currentOrganizationId && currentProfile?.id
              ? `${currentOrganizationId}:${currentProfile.id}`
              : null;
            const pendingExpenseLinks = scope
              ? await getLocalExpensesBackend().list(scope).catch(() => [])
              : [];
            for (const link of pendingExpenseLinks) {
              const linked = (link.input as { purchase_transaction_id?: unknown } | null)?.purchase_transaction_id;
              if (typeof linked === "string") linkedPurchaseIds.add(linked);
            }
            const unreviewed = purchasesDrained.confirmed.find(
              (purchase) => !linkedPurchaseIds.has(purchase.serverId),
            );
            if (unreviewed && unreviewed.invoiceNumber && unreviewed.supplierId) {
              setNewPurchaseExpenseReminder({
                id: unreviewed.serverId,
                invoiceNumber: unreviewed.invoiceNumber,
                supplierId: unreviewed.supplierId,
              });
              setPurchaseExpenseStatusMessage(null);
            }
          })();
        }
        void refreshPendingPurchases();
      },
      // Slice S7 — returns drain after sales (design §4 order step
      // 3); a confirmed return refreshes the returns lists and the
      // sales history (the Returned badge follows the state).
      onReturnsDrained: (returnsDrained) => {
        if (returnsDrained.confirmedCount > 0) {
          fetchSalesReturns();
          fetchSalesReturnItems();
          fetchPurchaseReturns();
          fetchPurchaseReturnItems();
          fetchSalesTransactions();
        }
      },
      // Slice S7 — payments drain after sales returns (design §4
      // order step 4); a confirmed payment or void refreshes the
      // payment lists so the derived balances follow at once.
      onPaymentsDrained: (paymentsDrained) => {
        for (const { action, serverId, kind } of paymentsDrained.confirmed) {
          if (action === "void" && kind && serverId) {
            refreshAiAlertsAfterConfirmedVoid(kind, serverId);
          }
        }
        if (paymentsDrained.confirmedCount > 0) {
          fetchCustomerPayments();
          fetchSupplierPayments();
          fetchCustomerPaymentAllocations();
          fetchSupplierPaymentAllocations();
          fetchSalesTransactions();
        }
      },
      // Slice S7 — expenses drain last (design §4 order step 6).
      onExpensesDrained: (expensesDrained) => {
        if (expensesDrained.confirmedCount > 0) {
          fetchExpenses(currentOrganizationId);
          fetchPurchaseTransactions();
        }
      },
    });
    const handleQueueChanged = () => void refreshPendingSales();
    window.addEventListener(QUEUE_CHANGED_EVENT, handleQueueChanged);
    // Slice S6 — a local purchase / supplier save (or a sync drain
    // that removed one) refreshes the pending-purchase display.
    const handleLocalPurchasesChanged = () => void refreshPendingPurchases();
    window.addEventListener(LOCAL_PURCHASES_CHANGED_EVENT, handleLocalPurchasesChanged);
    const handleLocalSuppliersChanged = () => void fetchSuppliers();
    window.addEventListener(LOCAL_SUPPLIERS_CHANGED_EVENT, handleLocalSuppliersChanged);
    return () => {
      engine.stop();
      window.removeEventListener(QUEUE_CHANGED_EVENT, handleQueueChanged);
      window.removeEventListener(LOCAL_PURCHASES_CHANGED_EVENT, handleLocalPurchasesChanged);
      window.removeEventListener(LOCAL_SUPPLIERS_CHANGED_EVENT, handleLocalSuppliersChanged);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshPendingSales, currentOrganizationId, currentProfile?.id]);

  // Slice S8 — desktop Backup (Export / Restore). Owner-only,
  // desktop only: the Settings section itself is owner-gated
  // and the buttons render only in the desktop shell. The desktop
  // Backup menu items call these same handlers, so the gate lives
  // here — the main process cannot know the signed-in role. Results
  // land on the Settings message states, the same as a settings save.
  const handleExportBackup = async (): Promise<void> => {
    if (!isDesktopApp() || !isOwner() || backupBusy) return;
    setBackupBusy(true);
    setBusinessSettingsError(null);
    try {
      const result = await exportDesktopBackup();
      if (result.ok && result.path) {
        showSettingsToast("success", t('backup.exported').replace('{path}', result.path));
      } else if (!result.cancelled) {
        setBusinessSettingsError(
          result.error === "store-unavailable" ? t('backup.storeUnavailable') : t('backup.exportFailed'),
        );
      }
    } catch {
      setBusinessSettingsError(t('backup.exportFailed'));
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreBackup = async (allowLegacy?: boolean): Promise<void> => {
    if (!isDesktopApp() || !isOwner() || backupBusy) return;
    setBackupBusy(true);
    setBusinessSettingsError(null);
    setBackupLegacyPending(false);
    try {
      const result = await restoreDesktopBackup(allowLegacy);
      if (result.ok) {
        showSettingsToast("success", t('backup.restored'));
      } else if (!result.cancelled) {
        // Sunday small fix — a legacy (unstamped) backup is not an
        // error: show the warning and offer the explicit confirm.
        if (result.error === "legacy-backup") {
          setBackupLegacyPending(true);
          showSettingsToast("success", t('backup.legacyRestore'));
        } else {
          setBusinessSettingsError(
            result.error === "scope-mismatch"
              ? t('backup.scopeMismatch')
              : result.error === "invalid-file"
                ? t('backup.invalidFile')
                : result.error === "store-unavailable"
                  ? t('backup.storeUnavailable')
                  : t('backup.restoreFailed'),
          );
        }
      }
    } catch {
      setBusinessSettingsError(t('backup.restoreFailed'));
    } finally {
      setBackupBusy(false);
    }
  };

  // Slice S8 — the desktop Backup menu (Export / Restore) arrives
  // from the main process. The handlers above are plain functions
  // (recreated each render), so the subscription holds a ref to the
  // latest pair and is registered once.
  const backupMenuHandlersRef = useRef({ onExport: handleExportBackup, onRestore: handleRestoreBackup });
  useEffect(() => {
    backupMenuHandlersRef.current = { onExport: handleExportBackup, onRestore: handleRestoreBackup };
  });
  useEffect(() => {
    if (!isDesktopApp()) return;
    const bridge = desktopBackupBridge();
    if (!bridge) return;
    const offExport = bridge.onMenuExportBackup(() => void backupMenuHandlersRef.current.onExport());
    const offRestore = bridge.onMenuRestoreBackup(() => void backupMenuHandlersRef.current.onRestore());
    return () => {
      offExport();
      offRestore();
    };
  }, []);

  // Phase E1: track the browser's online state for the offline banner.
  useEffect(() => {
    const update = () => setIsOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  // Phase E1: when the network returns, refresh the catalogue so a cached
  // copy is replaced by live rows (and the cached banner clears). The
  // drain effect above already syncs queued sales on "online"; this
  // covers the no-queue case, where nothing else would refetch.
  const wasOnlineRef = useRef(isOnline);
  // Slice S1: true while the app runs on a cached identity (offline cold
  // start). On the next online transition the live auth path re-validates
  // (provision + live profile load) and this flag clears.
  const offlineIdentityRestoredRef = useRef(false);
  useEffect(() => {
    if (isOnline && !wasOnlineRef.current) {
      void fetchProducts(currentOrganizationId);
      void fetchCustomers(currentOrganizationId);
      // Slice S6 — the same, for suppliers and purchases: a cached
      // copy is replaced by live rows (and the cached banner clears).
      void fetchSuppliers(currentOrganizationId);
      void fetchPurchaseTransactions(currentOrganizationId);
      void fetchPurchaseItems(currentOrganizationId);
      // Slice S1: re-validate live now that the network is back — the
      // re-run provisions the workspace and reloads the profile live,
      // which refreshes the identity cache.
      if (offlineIdentityRestoredRef.current) {
        offlineIdentityRestoredRef.current = false;
        void checkAuthUser();
      }
    }
    wasOnlineRef.current = isOnline;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, currentOrganizationId]);
  // Pre-sale receipt setup: the POS screen's Customize receipt button opens
  // the template customizer over a sample receipt (no sale needed). The
  // saved template is picked up by the next sale's receipt dialog, which
  // loads it fresh on open.
  const [showPosReceiptCustomizer, setShowPosReceiptCustomizer] = useState(false);
  const samplePosReceipt: Receipt = {
    scope: "sample",
    business: currentOrganization?.name ?? "Your Business",
    number: "S-100000",
    // Fixed sample date: template previews use static sample data, never a
    // live clock call during render.
    date: "29-Oct-2026",
    customer: "Walk-in customer",
    lineSubtotal: 300,
    lineDiscount: 0,
    subtotal: 300,
    invoiceDiscount: 0,
    tax: 0,
    taxRate: 0,
    total: 300,
    received: 500,
    change: 200,
    payment: "cash",
    lines: [
      { name: "Sample Product A", quantity: "2", unit: "Pcs", price: "100", discount: "0" },
      { name: "Sample Product B", quantity: "1", unit: "Pcs", price: "100", discount: "0" },
    ],
  };
  const saleSubmitLock = useRef(false);
  const walkInCustomerId = useRef<string | null>(null);
  const [walkInBusy, setWalkInBusy] = useState(false);
  const [walkInFailed, setWalkInFailed] = useState(false);
  const [walkInAttempt, setWalkInAttempt] = useState(0);
  const [keepSaleCustomer, setKeepSaleCustomer] = useState(false);
  const [saleScanUnit, setSaleScanUnit] = useState<UnitMode>("subunit");
  const [saleScanFocus, setSaleScanFocus] = useState(0);
  // 2b: first-scan routing — bumping this focuses the detailed customer
  // picker instead of the scanned line's unit/quantity. Only the first
  // scan of a fresh (lineless) detailed invoice takes this path.
  const [saleCustomerFocus, setSaleCustomerFocus] = useState(0);
  // 2b fix: the customer picker's input, for synchronous focus from the
  // detailed barcode box's afterScan hook (see below). The focusSignal
  // effect alone lost the race with the box's own refocus after a scan.
  const saleCustomerInputRef = useRef<HTMLInputElement>(null);
  // 2b fix: refreshed by the detailed box's onScan on every accepted
  // scan — true only when the last accepted box scan was a first-scan
  // add (or merge) that must route focus to Customer. Deliberately NOT
  // cleared by afterScan: a duplicate trigger (auto-detect + Enter) must
  // re-apply the same routing instead of yanking focus back to the box.
  const detailScanCustomerFocusRef = useRef(false);
  // 2b: provisional next invoice number for the detailed header display
  // only (max S-number in the loaded sales history + 1). The server
  // still assigns the real number at save, so a stale preview here is
  // harmless display text, never a reservation.
  const nextInvoicePreview = useNextInvoicePreview(salesTransactions);
  // Bumped when a receipt dialog closes, so the POS barcode box erases
  // for the next sale (next-sale reset, 2026-10-26).
  const [saleBarcodeClearSignal, setSaleBarcodeClearSignal] = useState(0);
  // BUG 1: one scan choke point for BOTH sales surfaces. Every channel —
  // the POS barcode box, the POS wedge capture, Enter in either
  // find-product box, the invoice form's barcode box and its line selects —
  // submits through this submitter: exact-match-or-error, dedupe across
  // channels inside a short window, and a rejected code leaves no marker
  // behind (see src/lib/invoices/scan-submit.ts). Accepted scans merge on
  // the product alone via addScannedLine.
  const scanSubmitter = useRef<ScanSubmitter | null>(null);
  // Detailed-form scan loop (2026-10-26): after a scan adds (or merges) a
  // line, focus lands on that line's quantity field, mirroring RetailPOS —
  // so the next scan can arrive while the cashier is still editing a line.
  // Unit-first scan focus (2026-10-27): a two-unit product stops at its
  // Sell As select (which pops open on keyboard focus); a one-unit
  // product skips it and lands on Quantity directly.
  const [detailFocusFor, setDetailFocusFor] = useState<{ kind: "quantity" | "unit"; index: number } | null>(null);
  // Line index a scanned product lands on, following addScannedLine's
  // semantics exactly: an existing line merges, otherwise an empty line
  // is filled, otherwise a new line is appended.
  const detailScanFocusIndex = (productId: string): number => {
    const existing = salesLines.findIndex(line => String(line.product_id) === productId);
    if (existing >= 0) return existing;
    const empty = salesLines.findIndex(line => !line.product_id && !line.quantity && !line.selling_price && !line.discount && !line.bonus);
    return empty >= 0 ? empty : salesLines.length;
  };
  const detailScanFocusTarget = (productId: string): { kind: "quantity" | "unit"; index: number } => {
    const index = detailScanFocusIndex(productId);
    const product = products.find(item => String(item.id) === productId);
    return { kind: product && hasSubunit(product) ? "unit" : "quantity", index };
  };
  // Sell As picker auto-open, mirroring RetailPOS's select pattern:
  // keyboard focus pops the list open; the flag lets Enter advance to
  // Quantity after a no-change commit instead of reopening.
  const saleUnitPickerOpenRef = useRef(false);
  const openSaleUnitPicker = (event: { currentTarget: HTMLSelectElement }) => {
    if (!wasLastInputKeyboard()) return;
    try {
      (event.currentTarget as HTMLSelectElement & { showPicker?: () => void }).showPicker?.();
      saleUnitPickerOpenRef.current = true;
    } catch { /* Popup already open, or no showPicker — ignore. */ }
  };
  const clearSaleUnitPickerOpen = () => { saleUnitPickerOpenRef.current = false; };
  const handleSaleUnitPickerKeyDown = (index: number, event: ReactKeyboardEvent<HTMLSelectElement>) => {
    if (event.key === "Escape") { const wasOpen = saleUnitPickerOpenRef.current; saleUnitPickerOpenRef.current = false; if (wasOpen) event.stopPropagation(); return; }
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    if (!saleUn…62152 tokens truncated…ound">
                            {t('payments.referenceLabel')}: {historyItem.payment.reference}
                          </div>
                        )}
                      </div>
                      <div>
                        <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('buy.totalPayment')}</div>
                        <div>{formatBooksMoney(historyItem.paymentAmount)}</div>
                      </div>
                      <div>
                        <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('buy.explicitlyAllocated')}</div>
                        <div>{formatBooksMoney(historyItem.explicitlyAllocatedAmount)}</div>
                      </div>
                      <div>
                        <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('buy.unallocated')}</div>
                        <div>{formatBooksMoney(historyItem.unallocatedAmount)}</div>
                      </div>
                    </div>

                    {historyItem.payment.notes && (
                      <p className="mt-2 text-sm text-muted-foreground">{t('buy.notesPrefix')} {historyItem.payment.notes}</p>
                    )}
                    {historyItem.payment.edited_at && (
                      <span className="mt-2 inline-block rounded bg-primary/10 px-2 py-0.5 text-xs text-primary">
                        {t('payments.updated')} {getDateOnly(historyItem.payment.edited_at) ?? ""}
                      </span>
                    )}
                    {historyItem.payment.voided_at ? (
                      <span className="mt-2 inline-block rounded bg-muted/40 px-2 py-0.5 text-xs text-muted-foreground">
                        {t('payments.voided')}
                      </span>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleEditSupplierPayment(historyItem)}
                          disabled={supplierPaymentLoading || voidingPaymentId === historyItem.payment.id}
                          className="min-h-11 rounded border border-primary/40 px-3 py-2 text-xs text-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {t('payments.editPayment')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleVoidPayment("supplier", historyItem.payment.id)}
                          disabled={voidingPaymentId === historyItem.payment.id}
                          className="min-h-11 rounded border border-destructive/40 px-3 py-2 text-xs text-destructive hover:bg-destructive/5 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {t('payments.voidPayment')}
                        </button>
                      </div>
                    )}

                    {historyItem.allocationExceedsPayment && (
                      <p className="mt-2 rounded border border-destructive/20 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                        {t('buy.allocationExceeds')}
                      </p>
                    )}

                    {historyItem.allocations.length > 0 && (
                      <div className="mt-3 rounded border border-border bg-muted/30 p-4">
                        <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground/80">
                          {t('buy.allocations')}
                        </div>
                        <ul className="space-y-1">
                          {historyItem.allocations.map((allocationItem) => (
                            <li
                              key={allocationItem.allocation.id}
                              className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <span>
                                {t('buy.purchaseInvoicePrefix')} {allocationItem.transaction?.invoice_number ?? t('sell.unknown')}
                              </span>
                              <span>{formatBooksMoney(allocationItem.amount)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="mt-6 border-t border-border pt-4">
            <h3 className="mb-2 text-lg font-semibold text-foreground">{t('payments.reconcileTitle')}</h3>
            <p className="mb-3 text-xs text-muted-foreground/80">{t('payments.reconcileHint')}</p>
            <button
              type="button"
              onClick={() => handleCheckBalances("supplier")}
              disabled={reconcileLoading}
              className="min-h-11 rounded border border-primary px-3 py-2 text-sm text-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t('payments.checkBalances')}
            </button>
            {reconcileMessage && <p className="mt-2 text-sm text-success">{reconcileMessage}</p>}
            {supplierReconcileChecked && supplierReconcileRows.length === 0 && (
              <p className="mt-3 text-sm text-muted-foreground">{t('payments.noDrift')}</p>
            )}
            {supplierReconcileRows.length > 0 && (
              <ul className="mt-3 space-y-3">
                {supplierReconcileRows.map((row) => (
                  <li key={row.party_id} className="flex flex-col gap-2 rounded border border-border bg-card p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="font-medium text-foreground">{row.party_name}</div>
                      <div className="tabular-nums text-muted-foreground">
                        {t('payments.storedBalance')}: {formatBooksMoney(row.stored_balance)} · {t('payments.derivedBalance')}: {formatBooksMoney(row.derived_balance)} · {t('payments.drift')}: {formatBooksMoney(row.drift)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCorrectBalance("supplier", row.party_id)}
                      disabled={reconcileLoading}
                      className="min-h-11 rounded border border-primary px-3 py-2 text-sm text-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {t('payments.correctBalance')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
        )}

        {((activeSectionAllowed && activeSection === "supplier-ledger") || (activeSection === "suppliers" && supplierTab === "ledger" && !profileSupplier && canAccessSection("supplier-ledger"))) && !selectedSupplierLedgerId && (
          <section className="workspace-section space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-3xl font-bold">{t('buy.supplierLedger')}</h1>
              <button className={profileControl} onClick={handleExportSupplierBalancesCsv}>{t('buy.exportBalancesCsv')}</button>
            </div>
            <div className="flex flex-wrap gap-2">
              {[true, false].map(owing => (
                <button key={String(owing)} aria-pressed={owingSuppliersOnly === owing}
                  className={profileControl + " aria-pressed:ring-2 aria-pressed:ring-payable"}
                  onClick={() => setOwingSuppliersOnly(owing)}>{owing ? "To pay" : "All suppliers"}</button>
              ))}
            </div>
            {dashboardMetricReadStates.payables === "failed" ? (
              <p role="alert">Could not load supplier balances. <button className={profileControl} onClick={retryFailedDashboardReads}>Retry</button></p>
            ) : !dashboardMetricReadStates.payables.startsWith("successful") ? (
              <p role="status">Loading supplier balances…</p>
            ) : !supplierCards.length ? <p role="status">{owingSuppliersOnly ? "No outstanding suppliers." : t('buy.noSuppliers')}</p> : (
            <ul className="grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
              {supplierCards.map(p => (
                <LedgerCard key={p.supplierId} supplier name={p.supplierName} amount={p.remainingPayable}
                  open={() => {
                    applySupplierLedgerAllTime();
                    openSupplierProfile(p.supplierId, "ledger");
                    handleSectionChange("supplier-ledger");
                  }}>
                  {p.overduePayable > 0 && <strong className="text-overdue">Overdue {formatBooksMoney(p.overduePayable)}</strong>}
                  <span>{t('buy.totalPurchases')} · {formatBooksMoney(p.totalPurchases)}</span>
                  <span>{t('buy.totalPayments')} · {formatBooksMoney(p.paymentsMade)}</span>
                </LedgerCard>
              ))}
            </ul>
            )}
          </section>
        )}
        {activeSection === "suppliers" && profileSupplier && supplierTab === "ledger" && supplierDetailHeader}
        {((activeSectionAllowed && activeSection === "supplier-ledger") || (activeSection === "suppliers" && supplierTab === "ledger" && canAccessSection("supplier-ledger"))) && !!selectedSupplierLedgerId && (
        <section className="workspace-section trading-screen">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-2 [overflow-wrap:anywhere]">
              <button className={profileControl} onClick={() => setSelectedSupplierLedgerId("")}>← Suppliers</button>
              <h2 className="text-2xl font-extrabold">{selectedSupplierBalance?.supplierName}</h2>
              {selectedSupplierBalance && <p className={selectedSupplierBalance.remainingPayable > 0 ? "text-payable" : "text-settled"}>
                <strong className="text-xl tabular-nums">{selectedSupplierBalance.remainingPayable > 0 ? "To pay" : "Settled"} · {formatBooksMoney(selectedSupplierBalance.remainingPayable)}</strong> (all time)
              </p>}
              {canAccessSection("supplier-payments") && <button className={profileControl} onClick={() => {
                if (!editingPayment && !supplierPaymentAmount && !supplierSplitRows) handleSupplierPaymentSupplierChange(selectedSupplierLedgerId);
                handleSectionChange("supplier-payments");
              }}>Supplier payments</button>}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportSupplierBalancesCsv}
                className="min-h-11 rounded border border-primary px-3 py-2 text-sm text-primary hover:bg-primary/5"
              >
                {t('buy.exportBalancesCsv')}
              </button>
              <button
                type="button"
                onClick={handlePrintSupplierLedger}
                disabled={!selectedSupplierLedgerId}
                className="min-h-11 rounded border border-primary px-3 py-2 text-sm text-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground"
              >
                {t('buy.printSupplierLedger')}
              </button>
            </div>
          </div>
          <p className="mb-4 text-xs text-muted-foreground/80">
            {t('buy.allocateHint')}
          </p>

          <div className="trading-entry grid gap-4 sm:grid-cols-3">
            <label className="flex flex-col gap-2 text-sm text-foreground/80">
              <span>{t('buy.supplier')}</span>
              <select
                value={selectedSupplierLedgerId}
                onChange={(e) => setSelectedSupplierLedgerId(e.target.value)}
                className="min-h-11 rounded border border-input px-2 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">{t('buy.selectSupplier')}</option>
                {suppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>{supplier.supplier_name}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-2 text-sm text-foreground/80">
              <span>{t('buy.startDate')}</span>
              <input
                type="date"
                value={supplierLedgerStartDate}
                onChange={(e) => handleSupplierLedgerStartDateChange(e.target.value)}
                className="min-h-11 rounded border border-input px-2 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>

            <label className="flex flex-col gap-2 text-sm text-foreground/80">
              <span>{t('buy.endDate')}</span>
              <input
                type="date"
                value={supplierLedgerEndDate}
                onChange={(e) => handleSupplierLedgerEndDateChange(e.target.value)}
                className="min-h-11 rounded border border-input px-2 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => applySupplierLedgerMonthRange(0)}
              className="min-h-11 rounded border border-border px-3 py-2 text-sm text-foreground/80 hover:bg-card"
            >
              {t('buy.thisMonth')}
            </button>
            <button
              type="button"
              onClick={() => applySupplierLedgerMonthRange(-1)}
              className="min-h-11 rounded border border-border px-3 py-2 text-sm text-foreground/80 hover:bg-card"
            >
              {t('buy.lastMonth')}
            </button>
            <button
              type="button"
              onClick={applySupplierLedgerAllTime}
              className="min-h-11 rounded border border-border px-3 py-2 text-sm text-foreground/80 hover:bg-card"
            >
              {t('buy.allTime')}
            </button>
          </div>

          {supplierLedgerDateError && (
            <p className="mt-2 text-sm text-destructive">{supplierLedgerDateError}</p>
          )}

          {!selectedSupplierLedgerId ? (
            <p className="mt-4 text-sm text-muted-foreground">{t('buy.selectSupplierToView')}</p>
          ) : (
            <div className="mt-4 space-y-4">
              <div className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-5">
                <div className="workspace-panel rounded-xl border border-border bg-card p-4">
                  <div className="text-muted-foreground/80">{t('buy.totalPurchases')}</div>
                  <div className="font-medium tabular-nums text-foreground">{formatBooksMoney(supplierLedgerTotalPurchases)}
                  </div>
                </div>
                <div className="workspace-panel rounded-xl border border-border bg-card p-4">
                  <div className="text-muted-foreground/80">{t('buy.totalPayments')}</div>
                  <div className="font-medium tabular-nums text-foreground">{formatBooksMoney(supplierLedgerTotalPayments)}
                  </div>
                </div>
                <div className="workspace-panel rounded-xl border border-border bg-card p-4">
                  <div className="text-muted-foreground/80">{t('buy.totalReturns')}</div>
                  <div className="font-medium tabular-nums text-foreground">{formatBooksMoney(supplierLedgerTotalReturns)}
                  </div>
                </div>
                <div className="workspace-panel rounded-xl border border-border bg-card p-4">
                  <div className="text-muted-foreground/80">{t('buy.currentLedgerBalance')}</div>
                  <div className="font-semibold tabular-nums text-foreground">{supplierLedgerCurrentBalance < 0 && !supplierLedgerStartDate && !supplierLedgerEndDate && <span className="text-advance">Advance · </span>}{formatBooksMoney(supplierLedgerCurrentBalance)}
                  </div>
                </div>
                <div className="workspace-panel rounded-xl border border-border bg-card p-4">
                  <div className="text-muted-foreground/80">{t('buy.unallocatedPayments')}</div>
                  <div className="font-medium tabular-nums text-foreground">{formatBooksMoney(supplierLedgerUnallocatedPayments)}
                  </div>
                </div>
              </div>

              <div className="space-y-3 lg:hidden">
                <article className="workspace-panel rounded-xl border border-border bg-card p-4">
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-medium text-foreground">{t('inventory.openingBalance')}</p>
                    <p className="font-medium tabular-nums text-foreground">{formatBooksMoney(supplierLedgerOpeningBalance)}</p>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{t('buy.openingBalanceNote')}</p>
                  <dl className="mt-2 space-y-1 text-sm text-muted-foreground">
                    <div className="flex justify-between gap-3"><dt>{t('buy.debit')}</dt><dd className="tabular-nums text-foreground/80">{formatBooksMoney(0)}</dd></div>
                    <div className="flex justify-between gap-3"><dt>{t('buy.credit')}</dt><dd className="tabular-nums text-foreground/80">{formatBooksMoney(0)}</dd></div>
                  </dl>
                </article>
                {supplierLedgerEntries.map((entry) => (
                  <article key={entry.id} className="workspace-panel rounded-xl border border-border bg-card p-4">
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-medium text-foreground">{entry.reference}</p>
                      <p className="font-medium tabular-nums text-foreground">{formatBooksMoney(entry.runningBalance)}</p>
                    </div>
                    <dl className="mt-2 space-y-1 text-sm text-muted-foreground">
                      <div className="flex justify-between gap-3"><dt>{t('sell.dateLabel')}</dt><dd className="text-foreground/80">{entry.date ?? "-"}</dd></div>
                      <div className="flex justify-between gap-3"><dt>{t('sell.notesLabel')}</dt><dd className="text-foreground/80">{entry.notes || "-"}</dd></div>
                      <div className="flex justify-between gap-3"><dt>{t('buy.debit')}</dt><dd className="tabular-nums text-foreground/80">{formatBooksMoney(entry.debit)}</dd></div>
                      <div className="flex justify-between gap-3"><dt>{t('buy.credit')}</dt><dd className="tabular-nums text-foreground/80">{formatBooksMoney(entry.credit)}</dd></div>
                    </dl>
                  </article>
                ))}
              </div>
              <div className="hidden overflow-x-auto rounded border border-border bg-card lg:block">
                <table className="min-w-full divide-y divide-border text-sm tabular-nums">
                  <thead className="bg-muted/30 text-left text-xs uppercase tracking-wide text-muted-foreground/80">
                    <tr>
                      <th className="px-3 py-2">{t('sell.dateLabel')}</th>
                      <th className="px-3 py-2">{t('buy.reference')}</th>
                      <th className="px-3 py-2">{t('sell.notesLabel')}</th>
                      <th className="px-3 py-2">{t('buy.debit')}</th>
                      <th className="px-3 py-2">{t('buy.credit')}</th>
                      <th className="px-3 py-2">{t('buy.runningBalance')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    <tr>
                      <td className="px-3 py-2">-</td>
                      <td className="px-3 py-2 font-medium text-foreground">{t('inventory.openingBalance')}</td>
                      <td className="px-3 py-2">{t('buy.openingBalanceNote')}</td>
                      <td className="px-3 py-2">{formatBooksMoney(0)}</td>
                      <td className="px-3 py-2">{formatBooksMoney(0)}</td>
                      <td className="px-3 py-2 font-medium text-foreground">{formatBooksMoney(supplierLedgerOpeningBalance)}</td>
                    </tr>
                    {supplierLedgerEntries.length === 0 ? (
                      <tr>
                        <td className="px-3 py-3 text-muted-foreground" colSpan={6}>
                          {t('buy.noLedgerEntries')}
                        </td>
                      </tr>
                    ) : (
                      supplierLedgerEntries.map((entry) => (
                        <tr key={entry.id}>
                          <td className="px-3 py-2">{entry.date ?? "-"}</td>
                          <td className="px-3 py-2 font-medium text-foreground">{entry.reference}</td>
                          <td className="px-3 py-2">{entry.notes || "-"}</td>
                          <td className="px-3 py-2">{formatBooksMoney(entry.debit)}</td>
                          <td className="px-3 py-2">{formatBooksMoney(entry.credit)}</td>
                          <td className="px-3 py-2 font-medium text-foreground">
                            {formatBooksMoney(entry.runningBalance)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
        )}

        {activeSectionAllowed && activeSection === "expenses" && (
        <section id="expense-management" className="workspace-section trading-screen">
          <h2 className="mb-4 text-xl font-medium text-foreground">{t('expenses.title')}</h2>
          <form onSubmit={saveExpense} className="trading-entry space-y-4" {...entryNavigationHandlers}>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('expenses.type')}</span>
                <select
                  value={expenseType}
                  onChange={(e) => setExpenseType(e.target.value)}
                  required
                  className="rounded border border-border px-2 py-2"
                >
                  <option value="">{t('expenses.selectType')}</option>
                  {expenseTypes.map((type) => (
                    <option key={type} value={type}>{expenseTypeLabelMap[type] ?? type}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('money.amount')}</span>
                <input
                  type="number"
                  value={expenseAmount}
                  onChange={(e) => setExpenseAmount(e.target.value)}
                  min="0.01"
                  step="0.01"
                  required
                  className="rounded border border-border px-2 py-2"
                />
              </label>
              <PaymentAccountSelect request={cloudFetch} booksCurrency={booksCurrency} booksAmount={expenseAmount}
                label={t('settings.paPaidFromAccount')}
                onChange={(sel, err) => { setExpenseAccount(sel); setExpenseAccountError(err); }} />
            </div>

            <label className="flex flex-col gap-2 text-sm text-foreground/80">
              <span>{t('sell.notesLabel')}</span>
              <textarea
                value={expenseNotes}
                onChange={(e) => setExpenseNotes(e.target.value)}
                rows={3}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey) {
                    e.preventDefault();
                    focusNextEntryField(e.currentTarget);
                  }
                }}
                className="rounded border border-border px-2 py-2"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('buy.supplier')}</span>
                <select
                  value={selectedExpenseSupplierId}
                  onChange={(e) => setSelectedExpenseSupplierId(e.target.value)}
                  className="rounded border border-border px-2 py-2"
                >
                  <option value="">{t('expenses.noSupplier')}</option>
                  {activeSuppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>{supplier.supplier_name}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('sell.customer')}</span>
                <select
                  value={selectedExpenseCustomerId}
                  onChange={(e) => setSelectedExpenseCustomerId(e.target.value)}
                  className="rounded border border-border px-2 py-2"
                >
                  <option value="">{t('expenses.noCustomer')}</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>{customer.customer_name}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('expenses.purchaseInvoice')}</span>
                <select
                  value={selectedExpensePurchaseId}
                  onChange={(e) => setSelectedExpensePurchaseId(e.target.value)}
                  className="rounded border border-border px-2 py-2"
                >
                  <option value="">{t('expenses.noPurchaseInvoice')}</option>
                  {purchaseTransactions.map((transaction) => (
                    <option key={transaction.id} value={transaction.id}>{transaction.invoice_number}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('expenses.salesInvoice')}</span>
                <select
                  value={selectedExpenseSaleId}
                  onChange={(e) => setSelectedExpenseSaleId(e.target.value)}
                  className="rounded border border-border px-2 py-2"
                >
                  <option value="">{t('expenses.noSalesInvoice')}</option>
                  {salesTransactions.map((transaction) => (
                    <option key={transaction.id} value={transaction.id}>{transaction.invoice_number}</option>
                  ))}
                </select>
              </label>
            </div>

            <button
              type="submit"
              data-entry-add
              disabled={expenseLoading}
              className="rounded bg-primary px-4 py-2 text-primary-foreground hover:bg-primary-hover disabled:bg-primary/30"
            >
              {expenseLoading ? t('common.saving') : t('expenses.save')}
            </button>

            {expenseMessage && (
              <p
                className={`text-sm ${
                  expenseMessage.startsWith(t('page.errorPrefix'))
                    ? "text-destructive"
                    : expenseMessage.startsWith(t('page.expenseSavedButPrefix'))
                      ? "text-warning-text"
                      : "text-success"
                }`}
              >
                {expenseMessage}
              </p>
            )}
          </form>

          <div className="mt-6">
            <h3 className="mb-3 text-lg font-medium text-foreground">{t('expenses.recent')}</h3>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('expenses.noneYet')}</p>
            ) : (
              <ul className="space-y-2">
                {expenses.map((expense) => {
                  const supplier = suppliers.find((s) => s.id === expense.supplier_id);
                  const customer = customers.find((c) => c.id === expense.customer_id);
                  const purchaseTransaction = purchaseTransactions.find(
                    (transaction) => transaction.id === expense.purchase_transaction_id
                  );
                  const salesTransaction = salesTransactions.find(
                    (transaction) => transaction.id === expense.sales_transaction_id
                  );
                  const expenseDate = expense.created_at
                    ? new Date(expense.created_at).toLocaleDateString()
                    : t('expenses.noDate');
                  const formattedAmount = formatBooksMoney(Number(expense.amount || 0));

                  return (
                    <li key={expense.id} className="trading-record border border-border bg-card text-sm text-foreground/80">
                      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <div className="font-medium text-foreground">{expense.expense_type}</div>
                          <div className="text-xs text-muted-foreground/80">{t('money.date')}: {expenseDate}</div>
                        </div>
                        <div className="font-medium text-foreground">{formattedAmount}</div>
                      </div>
                      {expense.notes && <div className="mt-2">{t('sell.notesLabel')}: {expense.notes}</div>}
                      <div className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                        {expense.supplier_id && <div>{t('buy.supplier')}: {supplier?.supplier_name ?? t('sell.unknown')}</div>}
                        {expense.customer_id && <div>{t('sell.customer')}: {customer?.customer_name ?? t('sell.unknown')}</div>}
                        {expense.purchase_transaction_id && (
                          <div>{t('expenses.purchaseInvoice')}: {purchaseTransaction?.invoice_number ?? t('sell.unknown')}</div>
                        )}
                        {expense.sales_transaction_id && (
                          <div>{t('expenses.salesInvoice')}: {salesTransaction?.invoice_number ?? t('sell.unknown')}</div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
        )}

        {activeSectionAllowed && activeSection === "customer-credit" && (
        <section className="workspace-section trading-screen sales-credit-workspace">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-2xl font-semibold text-foreground">{t('credit.title')}</h2>
            {isOwner() && (
              <ImportExportSection
                entityKey="customer_credit"
                entityLabel={t('credit.entityLabel')}
                supabase={supabase}
                organizationId={currentOrganizationId}
                actorProfileId={currentProfile?.id ?? null}
                createAuditLog={createAuditLog}
                onImported={() => { fetchCustomers(); }}
              />
            )}
          </div>
          {(isOwner() ? customersReadStatus === "failed" : employeeCredit?.key === employeeCreditKey && employeeCredit?.rows === null) ? (
            <button type="button" className="workspace-button-secondary" onClick={isOwner() ? retryCustomersLoad : () => setCreditReload(value => value + 1)}>{t('dashboard.retry')}</button>
          ) : (isOwner() ? customersReadStatus === "loading" || customersReadStatus === "not-loaded" : employeeCredit?.key !== employeeCreditKey) ? (
            <p role="status" className="text-sm text-muted-foreground">{t('salesman.gate.loading')}</p>
          ) : (isOwner() ? receivablesStats : employeeCredit?.rows ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('credit.noCustomers')}</p>
          ) : (
            <CatalogTable label={t('credit.title')} columns={[t('sell.customer'), t('credit.creditSales'), t('credit.paymentsApplied'), t('credit.returns'), t('credit.outstanding')]}>
              {(isOwner() ? receivablesStats : employeeCredit?.rows ?? []).map((r) => (
                <tr key={r.customerId}>
                  <td>
                    <div className="font-medium text-foreground">{r.customerName}</div>
                    {r.shopName && <div className="text-xs text-muted-foreground">{r.shopName}</div>}
                  </td>
                  <td className="whitespace-nowrap tabular-nums">{formatBooksMoney(r.totalSales)}</td>
                  <td className="whitespace-nowrap tabular-nums">{formatBooksMoney(r.paymentsReceived)}</td>
                  <td className="whitespace-nowrap tabular-nums">{formatBooksMoney(r.returnsCredited)}</td>
                  <td className="whitespace-nowrap font-semibold tabular-nums text-warning-text">{formatBooksMoney(r.outstanding)}</td>
                </tr>
              ))}
            </CatalogTable>
          )}
        </section>
        )}

        {((activeSectionAllowed && activeSection === "supplier-ledger") || (activeSection === "suppliers" && supplierTab === "ledger" && !profileSupplier && canAccessSection("supplier-ledger"))) && !!selectedSupplierLedgerId && (
        <section className="workspace-section trading-screen">
          <h2 className="mb-4 text-2xl font-semibold text-foreground">{t('buy.payablesDashboard')}</h2>
          {suppliers.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('buy.noSuppliers')}</p>
          ) : (
            <CatalogTable label={t('buy.payablesDashboard')} columns={[t('buy.supplier'), t('buy.totalPurchases'), t('buy.paymentsWord'), t('buy.remainingPayable')]}>
              {payablesStats.map((p) => (
                <tr key={p.supplierId}>
                  <td className="font-medium">{p.supplierName}</td>
                  <td className="whitespace-nowrap tabular-nums">{formatBooksMoney(p.totalPurchases)}</td>
                  <td className="whitespace-nowrap tabular-nums">{formatBooksMoney(p.paymentsMade)}</td>
                  <td className="whitespace-nowrap font-semibold tabular-nums text-warning-text">{formatBooksMoney(p.remainingPayable)}</td>
                </tr>
              ))}
            </CatalogTable>
          )}
        </section>
        )}

        {activeSectionAllowed && activeSection === "categories" && (
        <section className="workspace-section catalog-screen">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-2xl font-semibold text-foreground">{t('categories.title')}</h2>
            {canImportExport && (
              <ImportExportSection
                entityKey="categories"
                entityLabel={t('categories.entityLabel')}
                supabase={supabase}
                organizationId={currentOrganizationId}
                actorProfileId={currentProfile?.id ?? null}
                createAuditLog={createAuditLog}
                onImported={() => fetchCategories()}
              />
            )}
          </div>
          <div className="workspace-form grid items-end gap-4 sm:grid-cols-2 xl:grid-cols-[1.2fr_1fr_1fr_auto]" {...entryNavigationHandlers}>
            <label className="flex flex-col gap-2 text-sm text-foreground/80">
              <span>{t('categories.name')}</span>
              <input
                type="text"
                value={categoryNameState}
                onChange={(e) => setCategoryName(e.target.value)}
                className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-2 text-sm text-foreground/80">
              <span>{t('categories.parent')}</span>
              <select
                value={parentCategoryId ?? ""}
                onChange={(e) => setParentCategoryId(e.target.value === "" ? null : e.target.value)}
                className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
              >
                <option value="">{t('common.none')}</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-2 text-sm text-foreground/80">
              <span>{t('categories.oversellingPolicy')}</span>
              <select
                value={categoryOversellingPolicy}
                onChange={(e) => setCategoryOversellingPolicy(e.target.value)}
                className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
              >
                <option value="inherit">{t('categories.inheritOrg')}</option>
                <option value="allow">{t('categories.allowOverselling')}</option>
                <option value="block">{t('categories.blockOverselling')}</option>
              </select>
            </label>

            <button
              type="button"
              data-entry-add
              onClick={()=>void handleAddCategory()}
              disabled={categoriesLoading}
              className="w-full rounded bg-primary px-4 py-2 text-primary-foreground transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-primary/30"
            >
              {t('categories.add')}
            </button>
          </div>

          {categoryMessage && <p className="mt-4 text-sm text-success">{categoryMessage}</p>}
          {categoryError && <p className="mt-4 text-sm text-destructive">{categoryError}</p>}

          <div className="mt-6">
            <h3 className="mb-3 text-lg font-medium text-foreground">{t('categories.existing')}</h3>
            {categoriesLoading ? (
              <p className="text-sm text-muted-foreground">{t('categories.loading')}</p>
            ) : categories.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('categories.noneFound')}</p>
            ) : (
              <ul className="catalog-named-grid">
                {categories.map((category) => {
                  const parentCategory = categories.find((c) => c.id === category.parent_category_id);
                  return (
                    <li
                      key={category.id}
                      className="catalog-named-card flex flex-col gap-4"
                    >
                      <CatalogIdentity title={category.name} icon={<CatalogCategoryIcon className="size-5" />}>
                        {parentCategory && (
                          <p>{t('categories.parentPrefix')}: {parentCategory.name}</p>
                        )}
                        <p>
                          {t('categories.oversellingPrefix')}: {category.overselling_policy === "block" ? t('categories.blocked') : category.overselling_policy === "allow" ? t('categories.allowed') : t('categories.inherit')}
                        </p>
                      </CatalogIdentity>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`${t('categories.oversellingPolicy')}: ${category.name}`}
                          value={category.overselling_policy ?? "inherit"}
                          onChange={(e) => handleCategoryPolicyChange(category.id, e.target.value)}
                          className="rounded border border-border px-2 py-1 text-sm focus:border-ring focus:outline-none"
                        >
                          <option value="inherit">{t('categories.inherit')}</option>
                          <option value="allow">{t('categories.allow')}</option>
                          <option value="block">{t('categories.block')}</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleDeleteCategory(category.id)}
                          className="workspace-button-secondary text-destructive hover:bg-destructive/5"
                        >
                          {t('common.delete')}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
        )}

        {activeSectionAllowed && activeSection === "products" && (
        <div className="workspace-flow catalog-screen">
        {currentProfile?.role === "owner" && <SetupReview entity="products" onSaved={() => { void fetchProducts(); }} />}
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-2xl font-semibold text-foreground">
            {t('stock.products')}
          </h2>
          <div className="flex items-center gap-2">
            {canImportExport && (
              <ImportExportSection
                entityKey="products"
                entityLabel="Products"
                supabase={supabase}
                organizationId={currentOrganizationId}
                actorProfileId={currentProfile?.id ?? null}
                createAuditLog={createAuditLog}
                onImported={() => { fetchProducts(); fetchInventoryTransactions(); fetchCategories(); fetchBrands(); }}
              />
            )}
            {editingProductId && (
              <button
                type="button"
                onClick={resetProductForm}
                className="rounded border border-border px-3 py-1.5 text-sm text-foreground/80 hover:bg-muted"
              >
                {t('products.cancelEdit')}
              </button>
            )}
          </div>
        </div>

        {message && <p className="mb-4 text-sm text-success">{message}</p>}
        {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

        {(productsReadStatus === "successful-populated" || productsReadStatus === "successful-empty") && (
          <dl className="catalog-summary mb-4 grid grid-cols-3 gap-3">
            <div className="aankh-card rounded-xl border border-border bg-card p-3 sm:p-4">
              <dt className="text-xs text-muted-foreground">{t('stock.products')}</dt>
              <dd className="mt-2 text-xl font-semibold tabular-nums">{products.length}</dd>
            </div>
            <div className="aankh-card rounded-xl border border-border bg-card p-3 sm:p-4">
              <dt className="text-xs text-muted-foreground">{t('products.active')}</dt>
              <dd className="mt-2 text-xl font-semibold tabular-nums">{products.filter(product => product.is_active !== false).length}</dd>
            </div>
            <div className="aankh-card rounded-xl border border-border bg-card p-3 sm:p-4">
              <dt className="text-xs text-muted-foreground">{t('products.inactive')}</dt>
              <dd className="mt-2 text-xl font-semibold tabular-nums">{products.filter(product => product.is_active === false).length}</dd>
            </div>
          </dl>
        )}

<details className="workspace-form" open={Boolean(editingProductId) || productEditorOpen} onToggle={event => setProductEditorOpen(event.currentTarget.open)}><summary className="cursor-pointer rounded-lg text-sm font-semibold text-primary">{editingProductId ? t('products.editProduct') : t('stock.addProduct')}</summary>
<form onSubmit={handleSubmit} className="mt-5 space-y-4" onKeyDown={handleProductFormKeyDown}>
          <div>
            <label className="mb-1 block text-sm font-medium text-foreground/80">
              {t('products.name')}
            </label>
            <input
              ref={productNameRef}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground/80">
                {t('products.brand')}
              </label>
              <select
                ref={productBrandRef}
                value={selectedBrandId ?? ""}
                onFocus={openProductSelectPicker} onBlur={clearProductPickerOpen}
                onChange={(e) => { setSelectedBrandId(e.target.value === "" ? null : e.target.value); advanceProductWalkAfterSelect(e); }}
                className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
              >
                <option value="">{t('common.none')}</option>
                {brands.map((brand) => (
                  <option key={brand.id} value={String(brand.id)}>
                    {brand.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-foreground/80">
                {t('stock.category')}
              </label>
              <select
                ref={productCategoryRef}
                value={selectedCategoryId ?? ""}
                onFocus={openProductSelectPicker} onBlur={clearProductPickerOpen}
                onChange={(e) => { setSelectedCategoryId(e.target.value === "" ? null : e.target.value); advanceProductWalkAfterSelect(e); }}
                className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
              >
                <option value="">{t('common.none')}</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground/80">
                {t('products.sku')}
              </label>
              <input
                ref={productSkuRef}
                type="text"
                value={productSku}
                onChange={(e) => setProductSku(e.target.value)}
                className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
              />
            </div>

            <BarcodeInput label={t('products.barcode')} value={productBarcode} onChange={setProductBarcode} onScan={setProductBarcode} afterScan={handleProductBarcodeScanned} focusSignal={productBarcodeFocusSignal} autoFocus />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground/80">
                {t('products.unitType')}
              </label>
              <input
                ref={productUnitTypeRef}
                type="text"
                value={unitType}
                onChange={(e) => setUnitType(e.target.value)}
                required
                className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-foreground/80">
                {t('products.subunitType')}
              </label>
              <input
                ref={productSubunitTypeRef}
                type="text"
                value={subunitType}
                onChange={(e) => setSubunitType(e.target.value)}
                placeholder={t('products.subunitPlaceholder')}
                className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-foreground/80">
                {t('products.unitsPerPack')}
              </label>
              <input
                ref={productUnitsPerPackRef}
                type="number"
                min={1}
                step={1}
                value={unitsPerPack}
                onChange={(e) => setUnitsPerPack(e.target.value)}
                className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground/80">
                {t('products.purchasePrice')}
              </label>
              <input
                ref={productLastPurchaseRef}
                type="number"
                min={0}
                step="0.01"
                value={productLastPurchasePrice}
                onChange={(e) => setProductLastPurchasePrice(e.target.value)}
                className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-foreground/80">
                {t('products.defaultPurchasePrice')}
              </label>
              <input
                ref={productDefaultPurchaseRef}
                type="number"
                min={0}
                step="0.01"
                value={productDefaultPurchasePrice}
                onChange={(e) => setProductDefaultPurchasePrice(e.target.value)}
                className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-foreground/80">
                {t('products.sellingPrice')}
              </label>
              <input
                ref={productSellingRef}
                type="number"
                min={0}
                step="0.01"
                value={productSellingPrice}
                onChange={(e) => setProductSellingPrice(e.target.value)}
                className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
              />
              {Number(productSellingPrice) > 0 && Number(unitsPerPack) > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t('page.piecePriceHint').replace('{price}', formatBooksMoney(subunitPriceFromMain(Number(productSellingPrice), Number(unitsPerPack)))).replace('{selling}', String(productSellingPrice)).replace('{pack}', String(unitsPerPack))}
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground/80">
                {t('products.minimumStockLevel')}
              </label>
              <input
                ref={productMinStockRef}
                type="number"
                min={0}
                step="0.01"
                value={minimumStockLevel}
                onChange={(e) => setMinimumStockLevel(e.target.value)}
                className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-foreground/80">
                {t('products.reorderLevel')}
              </label>
              <input
                ref={productReorderRef}
                type="number"
                min={0}
                step="0.01"
                value={reorderLevel}
                onChange={(e) => setReorderLevel(e.target.value)}
                className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
              />
            </div>
          </div>

          {!editingProductId && (
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground/80">
                {t('products.currentStock')}
              </label>
              <input
                ref={productCurrentStockRef}
                type="number"
                min={0}
                step="0.01"
                value={productCurrentStock}
                disabled={workspaceAccess?.mode === "wizard" && !canManageInventory}
                onChange={(e) => setProductCurrentStock(e.target.value)}
                className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Optional — stock already on hand at creation, counted in main units. Saved as an opening stock entry so the ledger agrees.
              </p>
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <label className="flex items-center gap-2 text-sm text-foreground/80">
              <input
                ref={productTrackBatchRef}
                type="checkbox"
                checked={trackBatch}
                onChange={(e) => setTrackBatch(e.target.checked)}
                className="h-4 w-4 rounded border-border text-primary focus:ring-blue-500"
              />
              {t('products.trackBatch')}
            </label>

            <label className="flex items-center gap-2 text-sm text-foreground/80">
              <input
                ref={productTrackExpiryRef}
                type="checkbox"
                checked={trackExpiry}
                onChange={(e) => setTrackExpiry(e.target.checked)}
                className="h-4 w-4 rounded border-border text-primary focus:ring-blue-500"
              />
              {t('products.trackExpiry')}
            </label>

            <label className="flex items-center gap-2 text-sm text-foreground/80">
              <input
                ref={productActiveRef}
                type="checkbox"
                checked={productIsActive}
                onChange={(e) => setProductIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-border text-primary focus:ring-blue-500"
              />
              {t('products.active')}
            </label>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-foreground/80">
              {t('products.oversellingPolicy')}
            </label>
            <select
              ref={productOversellingRef}
              value={productOversellingPolicy}
              onFocus={openProductSelectPicker} onBlur={clearProductPickerOpen}
              onChange={(e) => { setProductOversellingPolicy(e.target.value); advanceProductWalkAfterSelect(e); }}
              className="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
            >
              <option value="inherit">{t('products.oversellingInherit')}</option>
              <option value="allow">{t('products.oversellingAllow')}</option>
              <option value="block">{t('products.oversellingBlock')}</option>
            </select>
          </div>

          <button
            ref={productSaveRef}
            type="submit"
            disabled={loading}
            className="w-full rounded bg-primary px-4 py-2 text-white transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-primary/30"
          >
            {loading ? t('products.saving') : editingProductId ? t('products.updateProduct') : t('products.saveProduct')}
          </button>
        </form>
</details>

        {productToView && (
          <section className="workspace-section">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xl font-medium text-foreground">{t('products.detailsTitle')}</h2>
              <button
                type="button"
                onClick={() => setProductToView(null)}
                className="rounded border border-border px-3 py-1.5 text-sm text-foreground/80 hover:bg-muted"
              >
                {t('common.close')}
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.detailsName')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.name}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('sell.statusLabel')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.is_active === false ? t('products.inactive') : t('products.active')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.brand')}</div>
                <div className="text-sm font-medium text-foreground">{brands.find((b) => b.id === productToView.brand_id)?.name ?? t('common.none')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('stock.category')}</div>
                <div className="text-sm font-medium text-foreground">{categories.find((c) => c.id === productToView.category_id)?.name ?? t('common.none')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.unitType')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.unit_type ?? t('common.none')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.subunitType')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.subunit_type ?? t('common.none')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.unitsPerPack')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.units_per_pack ?? t('common.none')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.sku')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.sku ?? t('common.none')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('stock.barcode')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.barcode ?? t('common.none')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.purchasePrice')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.last_purchase_price != null ? formatBooksMoney(Number(productToView.last_purchase_price)) : t('common.none')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.defaultPurchasePrice')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.default_purchase_price != null ? formatBooksMoney(Number(productToView.default_purchase_price)) : t('common.none')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.sellingPrice')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.default_selling_price != null ? formatBooksMoney(Number(productToView.default_selling_price)) : t('common.none')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.availableStock')}</div>
                <div className="text-sm font-medium tabular-nums text-foreground">{formatAvailableStock(getAvailableStockForProduct(productToView.id))}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.minimumStockLevel')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.minimum_stock_level ?? t('common.none')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.reorderLevel')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.reorder_level ?? 0}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.trackBatch')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.track_batch ? t('common.yes') : t('common.no')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.trackExpiry')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.track_expiry ? t('common.yes') : t('common.no')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.oversellingPolicy')}</div>
                <div className="text-sm font-medium text-foreground">
                  {productToView.overselling_policy === "block"
                    ? t('products.oversellingBlocked')
                    : productToView.overselling_policy === "allow"
                      ? t('products.oversellingAllowed')
                      : getEffectiveOversellingPolicy(productToView) === "block"
                        ? t('products.oversellingInheritEffectiveBlocked')
                        : t('products.oversellingInheritEffectiveAllowed')}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.creationDate')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.created_at ? formatDateTime(productToView.created_at) : t('products.unknown')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground/80">{t('products.lastUpdate')}</div>
                <div className="text-sm font-medium text-foreground">{productToView.updated_at ? formatDateTime(productToView.updated_at) : t('products.unknown')}</div>
              </div>
              {(() => {
                const latestPurchaseItem = [...purchaseItems]
                  .filter((item) => String(item.product_id) === String(productToView.id))
                  .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))[0];
                return (
                  <>
                    <div>
                      <div className="text-xs text-muted-foreground/80">{t('products.latestBatchNumber')}</div>
                      <div className="text-sm font-medium text-foreground">{latestPurchaseItem?.batch_number ?? t('common.none')}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground/80">{t('products.latestExpiryDate')}</div>
                      <div className="text-sm font-medium text-foreground">{latestPurchaseItem?.expiry_date ? formatDate(String(latestPurchaseItem.expiry_date)) : t('common.none')}</div>
                    </div>
                  </>
                );
              })()}
            </div>
          </section>
        )}

<section className="workspace-section"><details><summary className="cursor-pointer text-sm font-semibold">{t('products.insightsTitle')}</summary><div className="mt-4">
          {(() => {
            const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
            const now = Date.now();
            const txDateById = new Map<string, string | null>();
            for (const tx of salesTransactions) {
              txDateById.set(String(tx.id), tx.sale_date ?? tx.created_at ?? null);
            }
            const soldQty30dById = new Map<string, number>();
            for (const item of salesItems) {
              if (item.status === "cancelled") continue;
              const created = txDateById.get(String(item.sales_transaction_id));
              if (created && now - new Date(created).getTime() > THIRTY_DAYS) continue;
              soldQty30dById.set(
                item.product_id,
                (soldQty30dById.get(item.product_id) ?? 0) + Number(item.quantity || 0)
              );
            }
            const rows = activeProducts
              .map((product) => {
                const stock = getAvailableStockForProduct(product.id);
                const reorderLevel = safeNumber(product.reorder_level ?? product.minimum_stock_level ?? 0);
                const sold30 = soldQty30dById.get(product.id) ?? 0;
                const daily = sold30 / 30;
                // Velocity survives ONLY as this days-left coverage figure
                // (shown in its own column); the health status comes from
                // the ONE shared classifier (M1 decision 2), and the
                // coverage figure from the ONE shared estimatedDaysLeftFor.
                const daysLeft = estimatedDaysLeftFor(stock, daily);
                const status = productInsightsStatusFor(stock, reorderLevel);
                const purchasePrice = safeNumber(product.last_purchase_price ?? product.default_purchase_price ?? 0);
                const sellPrice = safeNumber(product.default_selling_price ?? 0);
                const margin = sellPrice > 0 ? sellPrice - purchasePrice : 0;
                const marginPct = sellPrice > 0 ? (margin / sellPrice) * 100 : 0;
                return {
                  product,
                  stock,
                  reorderLevel,
                  sold30,
                  daysLeft,
                  status,
                  margin,
                  marginPct,
                  sellPrice,
                  purchasePrice,
                };
              })
              .sort((a, b) => {
                const order = ["Out of Stock", "Reorder Needed", "No Reorder Level", "Healthy"];
                return order.indexOf(a.status) - order.indexOf(b.status);
              });
            const outOfStockCount = rows.filter((r) => r.status === "Out of Stock").length;
            const reorderNeededCount = rows.filter((r) => r.status === "Reorder Needed").length;
            const missingLevelCount = rows.filter((r) => r.status === "No Reorder Level").length;
            const topAlerts = rows.filter((r) => r.status !== "Healthy").slice(0, 50);
            // A margin is only meaningful when a purchase price is known;
            // with no recorded cost the margin would read a misleading 100%.
            const highMargin = [...rows]
              .filter((r) => r.sellPrice > 0 && r.purchasePrice > 0)
              .sort((a, b) => b.marginPct - a.marginPct)
              .slice(0, 5);
            return (
              <>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-medium text-foreground">{t('products.insightsTitle')}</h2>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <span className="rounded bg-card px-2 py-1 text-foreground/80">
                      {t('products.chipOutOfStock')}: <b className={outOfStockCount > 0 ? "text-destructive" : ""}>{outOfStockCount}</b>
                    </span>
                    <span className="rounded bg-card px-2 py-1 text-foreground/80">
                      {t('products.chipReorderNeeded')}: <b className={reorderNeededCount > 0 ? "text-warning-text" : ""}>{reorderNeededCount}</b>
                    </span>
                    <span className="rounded bg-card px-2 py-1 text-foreground/80">
                      {t('inventory.missingReorderLevel')}: <b className={missingLevelCount > 0 ? "text-warning-text" : ""}>{missingLevelCount}</b>
                    </span>
                    <span className="rounded bg-card px-2 py-1 text-foreground/80">{t('stock.healthy')}: {rows.filter((r) => r.status === "Healthy").length}</span>
                  </div>
                </div>

                {topAlerts.length > 0 && (
                  <div className="mb-5">
                    <h3 className="mb-2 text-sm font-medium text-foreground/80">{t('products.reorderAlerts')}</h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground/80">
                            <th className="py-2 pr-3 font-medium">{t('sell.product')}</th>
                            <th className="py-2 pr-3 font-medium">{t('sell.statusLabel')}</th>
                            <th className="py-2 pr-3 font-medium">{t('products.stock')}</th>
                            <th className="py-2 pr-3 font-medium">{t('products.sold30d')}</th>
                            <th className="py-2 font-medium">{t('products.daysLeft')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {topAlerts.map((r) => (
                            <tr key={r.product.id} className="border-b border-border/60">
                              <td className="py-2 pr-3 text-foreground">{r.product.name}</td>
                              <td className="py-2 pr-3">
                                <span
                                  className={
                                    r.status === "Out of Stock"
                                      ? "text-destructive"
                                      : "text-warning-text"
                                  }
                                >
                                  {r.status === "Out of Stock" ? t('stock.outOfStock') : r.status === "Reorder Needed" ? t('products.statusReorderNeeded') : r.status === "No Reorder Level" ? t('inventory.missingReorderLevel') : t('stock.healthy')}
                                </span>
                              </td>
                              <td className="py-2 pr-3 text-foreground/80">{formatStockQty(r.stock)}</td>
                              <td className="py-2 pr-3 text-foreground/80">{formatStockQty(r.sold30)}</td>
                              <td className="py-2 text-foreground/80">
                                {r.daysLeft === null ? "—" : Math.max(0, Math.round(r.daysLeft))}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {highMargin.length > 0 && (
                  <div>
                    <h3 className="mb-2 text-sm font-medium text-foreground/80">{t('products.highestMargin')}</h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground/80">
                            <th className="py-2 pr-3 font-medium">{t('sell.product')}</th>
                            <th className="py-2 pr-3 font-medium">{t('products.sellingPrice')}</th>
                            <th className="py-2 pr-3 font-medium">{t('products.unitMargin')}</th>
                            <th className="py-2 font-medium">{t('products.marginPct')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {highMargin.map((r) => (
                            <tr key={r.product.id} className="border-b border-border/60">
                              <td className="py-2 pr-3 text-foreground">{r.product.name}</td>
                              <td className="py-2 pr-3 text-foreground/80">{formatBooksMoney(r.sellPrice)}</td>
                              <td className="py-2 pr-3 text-foreground/80">{formatBooksMoney(r.margin)}</td>
                              <td className="py-2 text-success">{r.marginPct.toFixed(1)}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </div></details></section>

<RecordHistoryPanel key={`catalog:${searchScopeKey}`} title={t('products.existingTitle')} openLabel={t('products.existingTitle')} count={filteredProducts.length} defaultOpen filterKey={productSearch} filters={
<div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 ref={productsListHeadingRef} tabIndex={-1} className="sr-only focus:not-sr-only">{t('products.existingTitle')}</h2>
            <div className="flex items-center gap-2">
              <SearchSuggestField
                key={searchScopeKey}
                label={t('products.searchLabel')}
                placeholder={t('products.searchPlaceholder')}
                value={productSearch}
                onChange={setProductSearch}
                items={productSuggestionData.items}
                rankedFields={productSuggestionData.rankFields}
                selectedId={selectedProductId}
                onSelectItem={(selection) => setSelectedProductId(selection?.id ?? null)}
                onViewAll={() => productsListHeadingRef.current?.focus()}
                status={
                  productsReadStatus === "failed"
                    ? "error"
                    : productsReadStatus === "loading" || productsReadStatus === "not-loaded"
                      ? "loading"
                      : "ready"
                }
                inputClassName="w-full rounded border border-border px-3 py-2 focus:border-ring focus:outline-none"
                className="relative min-w-0 w-full sm:w-72"
              />
              {productSearch && (
                <button
                  type="button"
                  onClick={() => { setProductSearch(""); setSelectedProductId(null); }}
                  className="rounded border border-border px-3 py-2 text-sm text-foreground/80 hover:bg-muted"
                >
                  {t('common.clear')}
                </button>
              )}
            </div>
          </div>
}>
{(start, end) => <>
{(productsReadStatus === "successful-populated" || productsReadStatus === "failed") && filteredProducts.length > 0 ? (
            <>
              {productsReadStatus === "failed" && (
                <div className="mb-3">
                  <ProductCatalogErrorBanner onRetry={retryProductsLoad} hasStaleData={products.length > 0} />
                </div>
              )}
              <CatalogTable label={t('products.existingTitle')} columns={[t('products.name'), t('products.sku'), t('stock.category'), t('products.sellingPrice'), t('products.stock'), t('sell.statusLabel'), t('tasks.colActions')]}>
              {filteredProducts.slice(start, end).map((product) => {
                const brand = brands.find((b) => b.id === product.brand_id);
                const category = categories.find((c) => c.id === product.category_id);
                return (
                  <tr key={product.id}>
                    <td className="min-w-52">
                      <CatalogIdentity icon={<CatalogPackageIcon className="size-5" />} title={<>
                        {highlightSearchMatches(product.name, productSearch).map((segment, index) =>
                          segment.match ? (
                            <mark key={index} className="rounded-sm bg-primary/10 px-px text-inherit">
                              {segment.text}
                            </mark>
                          ) : (
                            <span key={index}>{segment.text}</span>
                          ),
                        )}
                      </>}>
                        <p>{t('products.brand')}: {brand?.name ?? t('common.none')}</p>
                        <p>{t('products.unitType')}: {product.unit_type ?? t('common.none')}</p>
                        {product.barcode && <p>{t('stock.barcode')}: {product.barcode}</p>}
                      </CatalogIdentity>
                    </td>
                    <td>{product.sku ?? "—"}</td>
                    <td>{category?.name ?? t('common.none')}</td>
                    <td className="whitespace-nowrap tabular-nums">{product.default_selling_price == null ? "—" : formatBooksMoney(Number(product.default_selling_price))}</td>
                    <td className="whitespace-nowrap font-semibold tabular-nums">{getAvailableStockForProduct(product.id)}</td>
                    <td>
                      <span className={`catalog-badge ${product.is_active === false ? "bg-muted text-muted-foreground" : "bg-success-light text-success"}`}>
                        {product.is_active === false ? t('products.inactive') : t('products.active')}
                      </span>
                      <div className="mt-2 min-w-24 space-y-1 text-xs text-muted-foreground">
                        <p>{t('products.trackBatch')}: {product.track_batch ? t('common.yes') : t('common.no')}</p>
                        <p>{t('products.trackExpiry')}: {product.track_expiry ? t('common.yes') : t('common.no')}</p>
                        <p>{t('products.reorderLevel')}: {product.reorder_level ?? 0}</p>
                      </div>
                    </td>
                    <td><div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setProductToView(product)}
                        className="workspace-button-secondary"
                      >
                        {t('products.view')}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEditProduct(product)}
                        className="workspace-button-secondary"
                      >
                        {t('common.edit')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleArchiveProduct(product.id)}
                        disabled={product.is_active === false || archivingProductId === product.id}
                        className="workspace-button-secondary text-destructive hover:bg-destructive/5"
                      >
                        {archivingProductId === product.id ? t('products.archiving') : t('products.archive')}
                      </button>
                    </div></td>
                  </tr>
                );
              })}
              </CatalogTable>
            </>
          ) : (
            <ProductCatalogState
              status={productsReadStatus}
              searchQuery={productSearch}
              matchCount={filteredProducts.length}
              hasProducts={products.length > 0}
              onRetry={retryProductsLoad}
            />
          )}
</>}
</RecordHistoryPanel>
        </div>
        )}

        {activeSectionAllowed && activeSection === "customers" && (
          <section className="workspace-section operations-screen">
            <div hidden={!!profileCustomer || addingCustomer || !!customerEditingId}>
            <CustomerDirectory
              status={directoryStatus} setStatus={setDirectoryStatus}
              key={searchScopeKey}
              title={t("customers.title")}
              book={book}
              busy={bookBusy}
              currency={booksCurrency}
              customers={filteredCustomers}
              archived={showArchived}
              open={handleViewCustomerHistory}
              toggle={() => {
                setShowArchived(!showArchived);
                setCustomerSearch("");
                setSelectedCustomerId(null);
              }}
              add={() => {
                handleCancelCustomerEdit();
                setAddingCustomer(true);
              }}
              tools={
                canImportExport && (
                  <ImportExportSection
                    entityKey="customers"
                    entityLabel={t("customers.title")}
                    supabase={supabase}
                    organizationId={currentOrganizationId}
                    actorProfileId={currentProfile?.id ?? null}
                    createAuditLog={createAuditLog}
                    onImported={() => fetchCustomers()}
                  />
                )
              }
              notices={
                <>
                  {archiveNotice && archiveNotice.org === currentOrganizationId && (
                    <div
                      role={archiveNotice.failed ? "alert" : "status"}
                      className="fixed inset-x-4 bottom-6 z-50 mx-auto flex max-w-lg items-center justify-between gap-3 rounded border border-border bg-card p-4 shadow-xl"
                    >
                      <span className={archiveNotice.failed ? "text-destructive" : "text-success"}>{archiveNotice.text}</span>
                      <button
                        type="button"
                        className="min-h-11 min-w-11"
                        aria-label={t("common.close")}
                        onClick={() => setArchiveNotice(null)}
                      >
                        ×
                      </button>
                    </div>
                  )}
                  {customerMessage && (
                    <p role="status" className="text-sm text-success">
                      {customerMessage}
                    </p>
                  )}
                  {customersReadStatus === "failed" && (
                    <CustomerCatalogErrorBanner onRetry={retryCustomersLoad} hasStaleData={customers.length > 0} />
                  )}
                </>
              }
              search={
                <>
                  <label className="mb-2 block text-sm font-medium text-foreground/80">{t("customers.searchLabel")}</label>
                  <SearchSuggestField
                    key={searchScopeKey}
                    label={t("customers.searchFieldLabel")}
                    placeholder={t("customers.searchPlaceholder")}
                    value={customerSearch}
                    onChange={setCustomerSearch}
                    items={customerSectionSuggestionData.items}
                    rankedFields={customerSectionSuggestionData.rankFields}
                    selectedId={selectedCustomerId}
                    onSelectItem={(selection) => setSelectedCustomerId(selection?.id ?? null)}
                    onViewAll={() => customersListHeadingRef.current?.focus()}
                    status={
                      customers.length > 0
                        ? "ready"
                        : customersReadStatus === "failed"
                          ? "error"
                          : customersReadStatus === "loading" || customersReadStatus === "not-loaded"
                            ? "loading"
                            : "ready"
                    }
                  />
                  <h2 ref={customersListHeadingRef} className="sr-only" tabIndex={-1}>
                    Customer profiles
                  </h2>
                </>
              }
              empty={
                showArchived && !customerSearch ? (
                  <p>No archived customers.</p>
                ) : (
                  <CustomerCatalogState
                    status={customersReadStatus}
                    searchQuery={customerSearch}
                    matchCount={filteredCustomers.length}
                    hasCustomers={customers.length > 0}
                    onRetry={retryCustomersLoad}
                  />
                )
              }
            />
            </div>
            {(addingCustomer || customerEditingId) && (
              <section className="space-y-4">
                <button className={profileControl} disabled={customersLoading} onClick={handleCancelCustomerEdit}>
                  ← Back to {customerEditingId ? "customer" : "Customers"}
                </button>
                <h1 className="text-3xl font-semibold">{customerEditingId ? t("customers.editCustomer") : "Add customer"}</h1>
                {customerError && (
                  <p role="alert" className="mb-3 text-sm text-destructive">
                    {customerError}
                  </p>
                )}
                <div className={`space-y-6 ${profileSupplier || (!addingSupplier && !supplierEditingId) ? "hidden" : ""}`} {...entryNavigationHandlers}>
                  {customerEditingId && (
                    <p className="rounded border border-primary/20 bg-primary/5 px-3 py-2 text-sm text-primary/90">
                      {t("customers.editingNotice")}
                    </p>
                  )}
                  <label className="flex flex-col gap-2 text-sm text-foreground/80">
                    <span>{t("customers.customerName")}</span>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      required
                      className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </label>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="flex flex-col gap-2 text-sm text-foreground/80">
                      <span>{t("customers.shopName")}</span>
                      <input
                        type="text"
                        value={shopName}
                        onChange={(e) => setShopName(e.target.value)}
                        className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </label>
                    <label className="flex flex-col gap-2 text-sm text-foreground/80">
                      <span>{t("customers.organizationName")}</span>
                      <input
                        type="text"
                        value={customerOrganizationName}
                        onChange={(e) => setCustomerOrganizationName(e.target.value)}
                        className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </label>
                    <label className="flex flex-col gap-2 text-sm text-foreground/80">
                      <span>{t("customers.contactPerson")}</span>
                      <input
                        type="text"
                        value={customerContactPerson}
                        onChange={(e) => setCustomerContactPerson(e.target.value)}
                        className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </label>
                    <PhoneWithCode label={t("customers.phone")} value={phone} onChange={setPhone} />
                    <PhoneWithCode label={t("customers.whatsapp")} value={whatsapp} onChange={setWhatsapp} />
                    <label className="flex flex-col gap-2 text-sm text-foreground/80">
                      <span>{t("customers.city")}</span>
                      <input
                        type="text"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </label>
                    <label className="flex flex-col gap-2 text-sm text-foreground/80">
                      <span>{t("customers.area")}</span>
                      <input
                        type="text"
                        value={area}
                        onChange={(e) => setArea(e.target.value)}
                        className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </label>

                    <label className="flex flex-col gap-2 text-sm text-foreground/80">
                      <span>{t("customers.customerType")}</span>
                      <input
                        type="text"
                        list="customer-type-options"
                        value={customerType}
                        onChange={(e) => setCustomerType(e.target.value)}
                        className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                      <datalist id="customer-type-options">
                        <option value="Retailer" />
                        <option value="Wholesaler" />
                        <option value="Distributor" />
                        <option value="Institutional" />
                      </datalist>
                    </label>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="flex flex-col gap-2 text-sm text-foreground/80">
                      <span>{t("customers.completeAddress")}</span>
                      <textarea
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        rows={3}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey) {
                            e.preventDefault();
                            focusNextEntryField(e.currentTarget);
                          }
                        }}
                        className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </label>
                    <label className="flex flex-col gap-2 text-sm text-foreground/80">
                      <span>{t("customers.shippingAddress")}</span>
                      <textarea
                        value={shippingAddress}
                        onChange={(e) => setShippingAddress(e.target.value)}
                        rows={3}
                        placeholder={t("customers.shippingAddressPlaceholder")}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !e.metaKey && !e.altKey) {
                            e.preventDefault();
                            focusNextEntryField(e.currentTarget);
                          }
                        }}
                        className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </label>
                  </div>
                  <div className="space-y-3 rounded border border-border p-3">
                    <div>
                      <p className="text-sm font-medium text-foreground">Exact shop location (optional)</p>
                      <p className="text-xs text-muted-foreground">Stand at the shop and capture this device&apos;s location, or pick the shop on the map. Saved customers then appear automatically as pins when you build a route.</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={captureCustomerCurrentLocation} disabled={customerLocationBusy}
                        className="min-h-11 rounded border border-input bg-card px-3 text-sm font-medium text-foreground disabled:opacity-50">
                        {customerLocationBusy ? "Finding location..." : "Use my current location"}
                      </button>
                      <button type="button" onClick={() => setCustomerMapOpen((open) => !open)}
                        className="min-h-11 rounded border border-input bg-card px-3 text-sm font-medium text-foreground">
                        {customerMapOpen ? "Hide map" : "Pick on map"}
                      </button>
                      {(customerLatitude || customerLongitude) && (
                        <button type="button" onClick={() => { setCustomerLatitude(""); setCustomerLongitude(""); setCustomerLocationNote(null); }}
                          className="min-h-11 rounded px-3 text-sm text-destructive">
                          Clear location
                        </button>
                      )}
                    </div>
                    {customerMapOpen && (
                      <BusinessLocationMapPicker
                        latitude={customerLatitude}
                        longitude={customerLongitude}
                        onSelect={(selection) => {
                          setCustomerLatitude(selection.latitude.toFixed(6));
                          setCustomerLongitude(selection.longitude.toFixed(6));
                          if (selection.address && !address.trim()) setAddress(selection.address);
                          if (selection.city && !city.trim()) setCity(selection.city);
                          setCustomerLocationNote("Exact location picked on the map. It will be saved with the customer.");
                        }}
                      />
                    )}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="flex flex-col gap-2 text-sm text-foreground/80"><span>Latitude</span><input type="text" inputMode="decimal" value={customerLatitude} onChange={(e) => setCustomerLatitude(e.target.value)} placeholder="e.g. 31.520400" className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" /></label>
                      <label className="flex flex-col gap-2 text-sm text-foreground/80"><span>Longitude</span><input type="text" inputMode="decimal" value={customerLongitude} onChange={(e) => setCustomerLongitude(e.target.value)} placeholder="e.g. 74.358700" className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" /></label>
                    </div>
                    {customerLocationNote && <p role="status" className="text-xs text-muted-foreground">{customerLocationNote}</p>}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="flex flex-col gap-2 text-sm text-foreground/80">
                      <span>{t("customers.creditPolicy")}</span>
                      <select
                        value={creditPolicy}
                        onChange={(e) => handleCreditPolicyChange(e.target.value)}
                        className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="cash_only">{t("customers.creditCashOnlyOption")}</option>
                        <option value="limit_only">{t("customers.policyLimitOnly")}</option>
                        <option value="days_only">{t("customers.policyDaysOnly")}</option>
                        <option value="limit_and_days">{t("customers.policyLimitAndDays")}</option>
                        <option value="unrestricted">{t("customers.policyUnrestricted")}</option>
                      </select>
                    </label>
                  </div>

                  {(policyUsesCreditLimit(creditPolicy) || policyUsesCreditDays(creditPolicy)) && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      {policyUsesCreditLimit(creditPolicy) && (
                        <label className="flex flex-col gap-2 text-sm text-foreground/80">
                          <span>{t("customers.creditLimit")}</span>
                          <input
                            type="number"
                            value={creditLimit}
                            onChange={(e) => setCreditLimit(e.target.value)}
                            min="0"
                            step="0.01"
                            required
                            className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </label>
                      )}

                      {policyUsesCreditDays(creditPolicy) && (
                        <label className="flex flex-col gap-2 text-sm text-foreground/80">
                          <span>{t("customers.creditDays")}</span>
                          <input
                            type="number"
                            value={creditDays}
                            onChange={(e) => setCreditDays(e.target.value)}
                            min="0"
                            step="1"
                            required
                            className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </label>
                      )}
                    </div>
                  )}

                  {(policyUsesCreditLimit(creditPolicy) || policyUsesCreditDays(creditPolicy)) && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {policyUsesCreditLimit(creditPolicy) && (
                        <label className="flex items-center gap-2 text-sm text-foreground/80">
                          <input
                            type="checkbox"
                            checked={allowOverLimit}
                            onChange={(e) => setAllowOverLimit(e.target.checked)}
                            className="h-4 w-4 rounded border-border"
                          />
                          <span>{t("customers.allowOverLimit")}</span>
                        </label>
                      )}

                      {policyUsesCreditDays(creditPolicy) && (
                        <label className="flex items-center gap-2 text-sm text-foreground/80">
                          <input
                            type="checkbox"
                            checked={allowOverdueSales}
                            onChange={(e) => setAllowOverdueSales(e.target.checked)}
                            className="h-4 w-4 rounded border-border"
                          />
                          <span>{t("customers.allowOverdue")}</span>
                        </label>
                      )}
                    </div>
                  )}

                  <label className="flex min-w-0 flex-col gap-2 text-sm">
                    Default payment method
                    <select className="min-h-11 rounded border border-input px-3" value={customerDefault} onChange={e => setCustomerDefault(e.target.value)}>
                      <option value="">Automatic (last payment, then Cash)</option>
                      <option value="cash">{t("money.cash")}</option>
                      <option value="bank">{t("money.bank")}</option>
                      <option value="card">{t("money.card")}</option>
                      <option value="other">{t("money.cheque")}</option>
                      {customerDefault === "credit" && <option value="credit">Credit sales · Automatic collection</option>}
                    </select>
                  </label>
                  <label className="flex flex-col gap-2 text-sm text-foreground/80">
                    <span>{t("sell.notesOptional")}</span>
                    <input
                      type="text"
                      value={customerNotes}
                      onChange={(e) => setCustomerNotes(e.target.value)}
                      className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </label>

                  <button
                    type="button"
                    data-entry-add
                    onClick={handleAddCustomer}
                    disabled={customersLoading}
                    className="w-full rounded bg-primary px-4 py-2 text-white transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-primary/30"
                  >
                    {customersLoading ? t("sell.saving") : customerEditingId ? t("customers.updateCustomer") : t("customers.saveCustomer")}
                  </button>

                  <button type="button" className={profileControl} onClick={handleCancelCustomerEdit} disabled={customersLoading}>
                    Cancel
                  </button>
                </div>
              </section>
            )}
            {profileCustomer &&
              !customerEditingId &&
              !addingCustomer &&
              (() => {
                const customer = profileCustomer;
                const isWalk = customer.customer_name === WALK_IN_CUSTOMER_NAME;
                const archived = customer.is_active === false;
                const account = bookBusy ? undefined : book.accounts.get(customer.id);
                const outstanding = account?.outstanding ?? 0;
                const remindText = fillWhatsAppTemplate(t("share.reminderText"), {
                  customer: customer.customer_name,
                  shop: currentOrganization?.name || "Aankh",
                  amount: formatBooksMoney(outstanding),
                });
                const remindLink = outstanding > 0 ? firstWhatsAppLink(customer.whatsapp, customer.phone, remindText) : null;
                const remindContactNotInternational =
                  outstanding > 0 &&
                  !remindLink &&
                  Boolean(customer.whatsapp || customer.phone) &&
                  !parseWhatsAppNumber(customer.whatsapp) &&
                  !parseWhatsAppNumber(customer.phone);
                return (
                    <div className="responsive-content min-w-0">
                      {archiveNotice?.failed && archiveNotice.org === currentOrganizationId && (
                        <p role="alert" className="mb-3 text-destructive">{archiveNotice.text}</p>
                      )}
                      <CustomerHistory
                        key={customer.id}
                        {...historyProps}
                        customer={customer}
                        onBack={closeCustomerProfile}
                        actions={
                          <>
                            {canManageCustomers && !archived && !isWalk && (
                              <>
                                <button
                                  type="button"
                                  className={profileControl}
                                  disabled={!!changingCustomer || customerPaymentLoading}
                                  onClick={() => handleStartCustomerEdit(customer.id)}
                                >
                                  {t("common.edit")}
                                </button>
                                <button
                                  type="button"
                                  className={profileControl}
                                  disabled={!!changingCustomer || !account || customerPaymentLoading}
                                  onClick={() => changeCustomerStatus(customer.id, false)}
                                >
                                  {changingCustomer ? t("common.loading") : t("products.archive")}
                                </button>
                              </>
                            )}
                            {!archived && remindLink && (
                              <a className={profileControl} href={remindLink} target="_blank" rel="noreferrer">
                                {t("share.remind")}
                              </a>
                            )}
                            {!archived && remindContactNotInternational && (
                              <span className="text-sm text-body">{t("share.internationalHint")}</span>
                            )}
                          </>
                        }
                        overview={
                          <div className="space-y-3 rounded-xl border border-border p-4 text-sm">
                            {(() => {
                              const customerTxIds = new Set(
                                salesTransactions.filter((tx) => String(tx.customer_id) === String(customer.id)).map((tx) => String(tx.id)),
                              );
                              const byProduct = new Map<string, { qty: number; last: string | null; dateNum: number }>();
                              for (const item of salesItems) {
                                if (!customerTxIds.has(String(item.sales_transaction_id))) continue;
                                const tx = salesTransactions.find((t) => String(t.id) === String(item.sales_transaction_id));
                                if (tx?.status === "cancelled") continue;
                                const px = String(item.product_id ?? "");
                                if (!px) continue;
                                const entry = byProduct.get(px) ?? { qty: 0, last: null, dateNum: 0 };
                                entry.qty += Number(item.quantity || 0);
                                const itemDate = tx?.sale_date ?? tx?.created_at ?? "";
                                if (itemDate) {
                                  const num = new Date(itemDate).getTime();
                                  if (num > entry.dateNum) {
                                    entry.dateNum = num;
                                    entry.last = itemDate;
                                  }
                                }
                                byProduct.set(px, entry);
                              }
                              const top = [...byProduct.entries()].sort((a, b) => b[1].qty - a[1].qty).slice(0, 4);
                              if (top.length === 0) return null;
                              return (
                                <div className="pt-1 text-xs text-muted-foreground/80">
                                  <div className="mb-1 font-medium text-foreground/90">{t("customers.reorderPattern")}</div>
                                  <ul className="space-y-0.5">
                                    {top.map(([productId, info]) => {
                                      const product = products.find((p) => String(p.id) === String(productId));
                                      return (
                                        <li key={productId} className="flex flex-wrap gap-1">
                                          <span className="w-44 truncate">
                                            {product?.name ?? t("customers.productFallback").replace("{id}", String(productId))}
                                          </span>
                                          <span>{t("customers.qtyTotal").replace("{qty}", String(info.qty))}</span>
                                          {info.last && (
                                            <span className="text-muted-foreground/60">
                                              {t("customers.lastPrefix")} {info.last.slice(0, 10)}
                                            </span>
                                          )}
                                        </li>
                                      );
                                    })}
                                  </ul>
                                </div>
                              );
                            })()}
                            <div className="flex flex-wrap gap-2 text-xs">
                              {customer.allow_over_limit && (
                                <span className="rounded bg-warning/10 px-2 py-1 text-warning-text">{t("customers.aboveLimitAllowed")}</span>
                              )}
                              {customer.allow_overdue_sales && (
                                <span className="rounded bg-warning/10 px-2 py-1 text-warning-text">{t("customers.overdueAllowed")}</span>
                              )}
                            </div>
                            {salesReturns.filter((r) => String(r.customer_id) === String(customer.id)).length > 0 && (
                              <div className="pt-1 text-xs text-muted-foreground/80">
                                <div className="mb-1 font-medium text-foreground/90">{t('refund.returnsRefunds')}</div>
                                <ul className="space-y-0.5">
                                  {salesReturns.filter((r) => String(r.customer_id) === String(customer.id)).slice(0, 10).map((r) => {
                                    const lineTotal = salesReturnItems.filter((i) => String(i.sales_return_id) === String(r.id))
                                      .reduce((sum, i) => sum + Math.max(0, safeNumber(i.quantity) * safeNumber(i.unit_price) - safeNumber(i.discount)), 0);
                                    const inv = salesTransactions.find((tx) => String(tx.id) === String(r.sales_transaction_id))?.invoice_number;
                                    return <li key={r.id}>{r.return_number}{inv ? ` ↔ ${inv}` : ""}: {formatBooksMoney(r.refund_amount != null ? safeNumber(r.refund_amount) : lineTotal)} · {refundMethodLabel(r.refund_method)}{r.refund_status ? ` · ${r.refund_status}` : ""}{(r.refund_date ?? r.return_date) ? ` · ${formatDate(r.refund_date ?? r.return_date)}` : ""}{r.status === "cancelled" ? " · cancelled" : ""}</li>;
                                  })}
                                </ul>
                              </div>
                            )}
                            {customer.notes && (
                              <div className="text-xs text-muted-foreground/80">
                                {t("customers.notesPrefix")} {customer.notes}
                              </div>
                            )}
                          </div>
                        }
                        recordPayment={
                          canCollect && !archived ? (cancel) => (
                            <fieldset
                              disabled={customerPaymentLoading || customer.id !== selectedCustomerPaymentId || bookBusy}
                              onKeyDown={(event) => {
                                const target = event.target as HTMLElement;
                                const fields = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-payment-field]'));
                                const index = fields.indexOf(target);
                                if (index < 0) return;
                                if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                                  event.preventDefault();
                                  fields[(index + (event.key === 'ArrowRight' ? 1 : fields.length - 1)) % fields.length]?.focus();
                                } else if (event.key === 'Enter' && (target.dataset.paymentField === 'reference' || target.dataset.paymentField === 'note')) {
                                  event.preventDefault();
                                  (event.currentTarget.querySelector<HTMLButtonElement>('[data-payment-action="save"]') ?? event.currentTarget.querySelector<HTMLButtonElement>('[data-payment-action="cancel"]'))?.focus();
                                } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                                  event.preventDefault();
                                }
                              }}
                              className="grid min-w-0 gap-4 [&_input]:min-w-0 [&_input]:max-w-full [&_select]:max-w-full rounded border border-border bg-card p-4 sm:grid-cols-2"
                            >
                              <legend className="font-semibold">Record payment · {booksCurrency}</legend>
                              <label className="grid min-w-0 gap-1">
                                Customer
                                <input
                                  className="min-h-11 min-w-0 rounded border border-input bg-muted px-2"
                                  readOnly
                                  value={customer.customer_name}
                                />
                              </label>
                              <label className="grid min-w-0 gap-1">
                                Payable invoice · Remaining
                                <select
                                  data-payment-field="invoice"
                                  className="min-h-11 min-w-0 rounded border border-input"
                                  value={collection?.id ?? ""}
                                  onChange={(e) => chooseInvoice(e.target.value)}
                                >
                                  <option value="">
                                    {selectedCustomerPaymentId && !collectionRows.length ? "No unpaid invoices" : "Choose invoice"}
                                  </option>
                                  {collectionRows.map((row) => (
                                    <option key={row.id} value={row.id}>
                                      {row.invoice_number} · {formatBooksMoney(row.remaining)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="grid min-w-0 gap-1">
                                Amount ({booksCurrency})
                                <input
                                  data-payment-field="amount"
                                  className="min-h-11 min-w-0 rounded border border-input px-2"
                                  type="number"
                                  min="0.01"
                                  step="0.01"
                                  max={collection?.remaining}
                                  value={customerPaymentAmount}
                                  onChange={(e) => {
                                    setCustomerPaymentAmount(e.target.value);
                                    setCustomerPaymentAllocationsByInvoice({ [collectionId]: e.target.value });
                                  }}
                                />
                                {collection && !validCollection(customerPaymentAmount, collection.remaining) && (
                                  <span className="text-sm text-body">Enter 0.01 to {formatBooksMoney(collection.remaining)}</span>
                                )}
                              </label>
                              <label className="flex flex-col gap-1 text-xs text-foreground/80">
                                <span>{t("payments.paymentDate")}</span>
                                <input
                                  data-payment-field="date"
                                  type="date"
                                  data-entry-skip
                                  value={customerPaymentDate}
                                  onChange={(e) => setCustomerPaymentDate(e.target.value)}
                                  className="min-h-11 rounded border border-input px-2 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                />
                              </label>

                              <label className="flex flex-col gap-1 text-xs text-foreground/80">
                                <span>Payment method &amp; received account</span>
                                <select
                                  data-payment-field="method-account"
                                  required value={collectionMethodChosen ? customerPaymentMethod : ""}
                                  onChange={(e) => {
                                    setCustomerPaymentMethod(e.target.value as typeof customerPaymentMethod);
                                    setCollectionMethodChosen(true);
                                  }}
                                  className="min-h-11 rounded border border-input px-2 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <option value="" disabled>Choose payment method</option>
                                  <option value="cash">{t("money.cash")}</option>
                                  <option value="bank">{t("money.bank")}</option>
                                  <option value="card">{t("money.card")}</option>
                                  <option value="other">{t("money.cheque")}</option>
                                </select>
                              </label>
                              <PaymentAccountSelect
                                request={cloudFetch}
                                booksCurrency={booksCurrency}
                                booksAmount={customerPaymentAmount}
                                onChange={(sel, err) => {
                                  setCustomerPaymentAccount(sel);
                                  setCustomerPaymentAccountError(err);
                                }}
                              />

                              <label className="grid min-w-0 gap-1">
                                Reference
                                <input
                                  data-payment-field="reference"
                                  className="min-h-11 rounded border border-input px-2"
                                  value={customerPaymentReference}
                                  onChange={(e) => setCustomerPaymentReference(e.target.value)}
                                />
                              </label>
                              <label className="grid min-w-0 gap-1">
                                Note
                                <input
                                  data-payment-field="note"
                                  className="min-h-11 rounded border border-input px-2"
                                  value={customerPaymentNotes}
                                  onChange={(e) => setCustomerPaymentNotes(e.target.value)}
                                />
                              </label>
                              <div className="grid grid-cols-2 gap-3 sm:col-span-2">
                              <button type="button" data-payment-action="cancel" className="min-h-11 rounded border border-input"
                                onClick={() => { handleCancelCustomerPaymentEdit(); cancel(); }}>
                                Cancel
                              </button>
                              <button
                                data-payment-action="save"
                                className="min-h-11 rounded bg-primary text-primary-foreground disabled:opacity-50"
                                type="button"
                                onClick={handleSaveCustomerPayment}
                                disabled={
                                  !collectionMethodChosen || !collection ||
                                  !validCollection(customerPaymentAmount, collection.remaining) ||
                                  !customerPaymentDate ||
                                  !!customerPaymentAccountError ||
                                  customerPaymentLoading
                                }
                              >
                                Save payment
                              </button>
                              </div>
                              {customerPaymentError && <p role="alert">{customerPaymentError}</p>}
                              {customerPaymentMessage && <p role="status">{customerPaymentMessage}</p>}
                            </fieldset>
                          ) : undefined
                        }
                      />
                    </div>
                );
              })()}
          </section>
        )}

        {activeSection === "suppliers" && (!profileSupplier || supplierTab === "overview" || supplierTab === "expenses") && (canAccessSection("suppliers") || canAccessSection("purchases") || canAccessSection("supplier-payments") || canAccessSection("supplier-ledger")) && (
        <section className="workspace-section">
          {profileSupplier ? supplierDetailHeader : (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-semibold text-foreground">{supplierEditingId ? t('suppliers.editSupplier') : t('suppliers.section')}</h2>
            <button type="button" className="min-h-11 rounded bg-primary px-4 py-2 text-sm text-white" onClick={() => setAddingSupplier((v) => !v)}>{addingSupplier ? t('common.close') : t('suppliers.newSupplier')}</button>
          </div>)}
          {!profileSupplier && (
          <div className="mb-5 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {([
              [t('suppliers.totalPayable'), suppliersSummary.totalPayable],
              [t('suppliers.overdue'), suppliersSummary.overdue],
              [t('suppliers.dueIn7Days'), suppliersSummary.dueIn7Days],
              [t('suppliers.advances'), suppliersSummary.advances],
            ] as const).map(([label, value]) => (
              <div key={label} className="workspace-panel rounded-xl border border-border bg-card p-4">
                <div className="text-muted-foreground/80">{label}</div>
                <div className="font-semibold tabular-nums text-foreground">{formatBooksMoney(value)}</div>
              </div>
            ))}
          </div>)}
          {!profileSupplier && (employeeReimbursementPending > 0 || transporterInvoicedPayable > 0) && (
            <p className="mb-5 text-sm text-foreground/80">
              {employeeReimbursementPending > 0 && <>Employee reimbursement pending: <strong>{formatBooksMoney(employeeReimbursementPending)}</strong>. </>}
              {transporterInvoicedPayable > 0 && <>Transporter invoiced payable: <strong>{formatBooksMoney(transporterInvoicedPayable)}</strong>.</>}
            </p>
          )}
          <details className="mb-5 rounded-lg border border-border p-4"><summary className="cursor-pointer font-medium">{t('suppliers.viewImportedHistory')}</summary><div className="mt-3"><HistoricalRecords organizationId={currentOrganizationId} partyType="supplier" /></div></details>
          <div className="space-y-6" {...entryNavigationHandlers}>
            <label className="flex flex-col gap-2 text-sm text-foreground/80">
              <span>{t('suppliers.supplierName')}</span>
              <input
                type="text"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                required
                className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('customers.contactPerson')}</span>
                <input
                  type="text"
                  value={contactPerson}
                  onChange={(e) => setContactPerson(e.target.value)}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('customers.phone')}</span>
                <input
                  type="text"
                  value={supplierPhone}
                  onChange={(e) => setSupplierPhone(e.target.value)}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('customers.whatsapp')}</span>
                <input
                  type="text"
                  value={supplierWhatsapp}
                  onChange={(e) => setSupplierWhatsapp(e.target.value)}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('customers.city')}</span>
                <input
                  type="text"
                  value={supplierCity}
                  onChange={(e) => setSupplierCity(e.target.value)}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
            </div>

            <label className="flex flex-col gap-2 text-sm text-foreground/80">
              <span>{t('suppliers.areaLabel')}</span>
              <input
                type="text"
                value={supplierArea}
                onChange={(e) => setSupplierArea(e.target.value)}
                className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>

            {/* Credit numbers are text inputs, not number inputs: a number
                input swallows non-numeric keystrokes ("abc") so the credit
                guard in handleSaveSupplier never sees them; inputMode keeps
                the numeric keyboard on mobile. */}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('suppliers.creditLimitLabel')}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={supplierCreditLimit}
                  onChange={(e) => setSupplierCreditLimit(e.target.value)}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('suppliers.creditDaysLabel')}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={supplierCreditDays}
                  onChange={(e) => setSupplierCreditDays(e.target.value)}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('suppliers.creditPolicyLabel')}</span>
                <select
                  value={supplierCreditPolicy}
                  onChange={(e) => setSupplierCreditPolicy(e.target.value)}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">{t('common.none')}</option>
                  <option value="cash_only">{t('page.creditCashOnly')}</option>
                  <option value="unrestricted">{t('page.creditUnrestricted')}</option>
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('suppliers.preferredPaymentLabel')}</span>
                <select
                  value={supplierPreferredPaymentMethod}
                  onChange={(e) => setSupplierPreferredPaymentMethod(e.target.value)}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">{t('common.none')}</option>
                  <option value="cash">{t('money.cash')}</option>
                  <option value="bank">{t('money.bank')}</option>
                  <option value="card">{t('money.card')}</option>
                  <option value="cheque">{t('money.cheque')}</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-4">
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-foreground/80">
                <input
                  type="checkbox"
                  checked={supplierAllowOverLimit}
                  onChange={(e) => setSupplierAllowOverLimit(e.target.checked)}
                  className="size-4"
                />
                {t('suppliers.allowOverLimitLabel')}
              </label>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-foreground/80">
                <input
                  type="checkbox"
                  checked={supplierAllowOverdueSales}
                  onChange={(e) => setSupplierAllowOverdueSales(e.target.checked)}
                  className="size-4"
                />
                {t('suppliers.allowOverdueSalesLabel')}
              </label>
            </div>

            <label className="flex flex-col gap-2 text-sm text-foreground/80">
              <span>{t('sell.notesLabel')}</span>
              <textarea
                value={supplierNotes}
                onChange={(e) => setSupplierNotes(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey) {
                    e.preventDefault();
                    focusNextEntryField(e.currentTarget);
                  }
                }}
                className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                rows={3}
              />
            </label>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleSaveSupplier}
                disabled={suppliersLoading}
                data-entry-add
                className="min-h-11 flex-1 rounded bg-primary px-4 py-2 text-white transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-primary/30"
              >
                {supplierEditingId ? t('suppliers.updateSupplier') : t('suppliers.saveSupplier')}
              </button>
              {supplierEditingId && (
                <button
                  type="button"
                  onClick={handleCancelSupplierEdit}
                  disabled={suppliersLoading}
                  className="min-h-11 rounded border border-border px-4 py-2 text-foreground/80 transition hover:bg-muted/30"
                >
                  {t('common.cancel')}
                </button>
              )}
            </div>
          </div>

          {supplierMessage && <p className="mt-4 text-sm text-success">{supplierMessage}</p>}
          {supplierError && <p className="mt-4 text-sm text-destructive">{supplierError}</p>}

          <div className={`mt-6 space-y-4 ${profileSupplier ? "hidden" : ""}`}>
            <div>
              <label className="mb-2 block text-sm font-medium text-foreground/80">{t('suppliers.searchLabel')}</label>
              <input
                type="text"
                value={supplierSearch}
                onChange={(e) => setSupplierSearch(e.target.value)}
                placeholder={t('suppliers.searchPlaceholder')}
                className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div>
              <div className="mb-3 flex flex-wrap items-center gap-4">
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-foreground/80">
                  <input
                    type="checkbox"
                    checked={showArchivedSuppliers}
                    onChange={(e) => setShowArchivedSuppliers(e.target.checked)}
                    className="size-4"
                  />
                  {t('suppliers.showArchived')}
                </label>
                <button
                  type="button"
                  onClick={() => setShowSupplierRecycleBin((value) => !value)}
                  className="min-h-11 rounded border border-border px-3 py-1 text-sm text-foreground/80 hover:bg-muted/30"
                >
                  {showSupplierRecycleBin
                    ? t('suppliers.hideRecycleBin')
                    : `${t('suppliers.showRecycleBin')} (${binnedSuppliers.length})`}
                </button>
              </div>
              {showSupplierRecycleBin ? (
                <>
                  <h3 className="mb-3 text-lg font-semibold text-foreground">{t('suppliers.recycleBinTitle')}</h3>
                  {binnedSuppliers.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('suppliers.noBinnedSuppliers')}</p>
                  ) : (
                    <ul className="space-y-3">
                      {binnedSuppliers.map((supplier) => {
                        const daysLeft = supplierBinDaysLeft(supplier.deleted_at);
                        return (
                          <li
                            key={supplier.id}
                            className="flex flex-col gap-2 rounded border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="space-y-1 text-sm text-foreground/80">
                              <div className="font-medium text-foreground">{supplier.supplier_name}</div>
                              <div>{t('suppliers.deletedPrefix')} {supplier.deleted_at ? formatDate(supplier.deleted_at) : t('common.none')}</div>
                              <div>
                                {daysLeft > 0
                                  ? t('suppliers.daysLeft').replace('{days}', String(daysLeft))
                                  : t('suppliers.readyForPermanentDelete')}
                              </div>
                            </div>
                            <div className="flex shrink-0 flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => void handleRestoreSupplier(supplier.id)}
                                disabled={suppliersLoading}
                                className="min-h-11 rounded bg-primary px-3 py-1 text-sm text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:bg-primary/30"
                              >
                                {t('common.restore')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePermanentDeleteSupplier(supplier)}
                                disabled={suppliersLoading}
                                className="min-h-11 rounded bg-destructive px-3 py-1 text-sm text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:bg-destructive/30"
                              >
                                {t('suppliers.deletePermanently')}
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </>
              ) : (
                <>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold text-foreground">{t('suppliers.existingSuppliers')}</h3>
                    <button
                      type="button"
                      onClick={handleExportSuppliersCsv}
                      disabled={filteredSuppliers.length === 0}
                      className="min-h-11 rounded border border-primary px-3 py-2 text-sm text-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground"
                    >
                      {t('suppliers.exportCsv')}
                    </button>
                  </div>
                  {suppliersLoading ? (
                    <p className="text-sm text-muted-foreground">{t('suppliers.loadingSuppliers')}</p>
                  ) : filteredSuppliers.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('suppliers.noSuppliersFound')}</p>
                  ) : (
                    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {filteredSuppliers.map((supplier) => (
                        <li
                          key={supplier.id}
                          onClick={() => openSupplierProfile(supplier.id)}
                          className="flex cursor-pointer flex-col gap-2 rounded border border-border bg-card p-4 hover:border-primary"
                        >
                          <div className="space-y-1 text-sm text-foreground/80">
                            <div className="font-medium text-foreground">
                              {supplier.supplier_name}
                              {supplier.is_active === false && (
                                <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">{t('common.archived')}</span>
                              )}
                            </div>
                            <div>{t('suppliers.contactPrefix')} {supplier.contact_person ?? t('common.none')}</div>
                            <div>{t('customers.phonePrefix')} {supplier.phone ?? t('common.none')}</div>
                            <div>{t('customers.cityPrefix')} {supplier.city ?? t('common.none')}</div>
                            <div>{t('suppliers.areaLabel')}: {supplier.area ?? t('common.none')}</div>
                            <div>{t('suppliers.outstandingPrefix')} {formatBooksMoney(payablesRemainingBySupplierId[supplier.id] ?? 0)}</div>
                            <div>{t('suppliers.lastPurchasePrefix')} {supplier.last_purchase_date ? formatDate(supplier.last_purchase_date) : t('common.none')}</div>
                            <div>{t('suppliers.creditPrefix')} {supplierCreditSummary(supplier, t)}</div>
                            <div>{supplierOverLimitSummary(supplier, t)}</div>
                            {(payablesRemainingBySupplierId[supplier.id] ?? 0) > 0 ? <div className="font-medium text-warning">⚠ {t('suppliers.payablePending')}: {formatBooksMoney(payablesRemainingBySupplierId[supplier.id] ?? 0)}</div> : <div className="text-success">{t('suppliers.noPayablePending')}</div>}
                          </div>
                          <div className="flex shrink-0 flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => handleEditSupplier(supplier)}
                              className="min-h-11 rounded border border-primary px-3 py-1 text-sm text-primary hover:bg-primary/5"
                            >
                              {t('common.edit')}
                            </button>
                            {supplier.is_active === false ? (
                              <button
                                type="button"
                                onClick={() => void handleRestoreSupplier(supplier.id)}
                                disabled={suppliersLoading}
                                className="min-h-11 rounded bg-primary px-3 py-1 text-sm text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:bg-primary/30"
                              >
                                {t('common.restore')}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleArchiveSupplier(supplier)}
                                disabled={suppliersLoading}
                                className="min-h-11 rounded bg-destructive px-3 py-1 text-sm text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:bg-destructive/30"
                              >
                                {t('products.archive')}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteSupplierToBin(supplier)}
                              disabled={suppliersLoading}
                              className="min-h-11 rounded border border-border px-3 py-1 text-sm text-destructive hover:bg-muted/30 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {t('common.delete')}
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          </div>
        </section>
        )}

        {activeSection === "suppliers" && profileSupplier && supplierTab === "purchases" && supplierDetailHeader}
        {((activeSectionAllowed && activeSection === "purchases") || (activeSection === "suppliers" && supplierTab === "purchases" && canAccessSection("purchases"))) && (
        <div className="workspace-flow trading-screen">
        <div className="workspace-tabs">
          <button
            type="button"
            aria-pressed={purchaseTab === "invoice"}
            onClick={() => setPurchaseTab("invoice")}
            className={`min-h-11 rounded px-4 py-2 text-sm font-medium ${
              purchaseTab === "invoice"
                ? "bg-primary"
                : "border border-border bg-card text-foreground/80 hover:bg-muted/30"
            }`}
          >
            {t('buy.tabInvoice')}
          </button>
          <button
            type="button"
            aria-pressed={purchaseTab === "orders"}
            onClick={() => setPurchaseTab("orders")}
            className={`min-h-11 rounded px-4 py-2 text-sm font-medium ${
              purchaseTab === "orders"
                ? "bg-primary"
                : "border border-border bg-card text-foreground/80 hover:bg-muted/30"
            }`}
          >
            {t('buy.tabOrders')}
          </button>
          <button
            type="button"
            aria-pressed={purchaseTab === "returns"}
            onClick={() => setPurchaseTab("returns")}
            className={`min-h-11 rounded px-4 py-2 text-sm font-medium ${
              purchaseTab === "returns"
                ? "bg-primary"
                : "border border-border bg-card text-foreground/80 hover:bg-muted/30"
            }`}
          >
            {t('buy.tabReturns')}
          </button>
        </div>

        {purchaseTab === "invoice" && (
        <>
        <section className="workspace-section document-composer">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-2xl font-semibold text-foreground">{t('buy.tabInvoice')}</h2>
            {canImportExport && (
              <ImportExportSection
                entityKey="purchases"
                entityLabel={t('buy.purchases')}
                supabase={supabase}
                organizationId={currentOrganizationId}
                actorProfileId={currentProfile?.id ?? null}
                createAuditLog={createAuditLog}
                onImported={() => { fetchPurchaseTransactions(); fetchProducts(); }}
              />
            )}
          </div>
          <div className="space-y-6" {...entryNavigationHandlers}>
            <div className="document-details grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('buy.supplier')}</span>
                <select
                  value={selectedSupplierId ?? ""}
                  onChange={(e) => setSelectedSupplierId(e.target.value === "" ? null : e.target.value)}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">{t('buy.selectSupplier')}</option>
                  {activeSuppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.supplier_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('buy.supplierInvoiceNumber')}</span>
                <input
                  type="text"
                  value={supplierInvoiceNumber}
                  onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
                  placeholder={t('buy.supplierInvoicePlaceholder')}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <span className="text-xs text-muted-foreground/80">
                  {t('buy.invoiceNumberNote')}
                </span>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('sell.paymentType')}</span>
                <select
                  value={purchasePaymentType}
                  onChange={(e) => setPurchasePaymentType(e.target.value as "cash" | "credit")}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {PURCHASE_PAYMENT_TYPE_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option === "cash" ? t('sell.paymentCash') : t('sell.paymentCredit')}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-muted-foreground/80">
                  {purchasePaymentType === "credit"
                    ? t('buy.paymentTypeCreditHint')
                    : t('buy.paymentTypeCashHint')}
                </span>
              </label>
              {purchasePaymentType !== "credit" && <label className="flex min-h-11 items-center gap-2">
                <input className="size-5 focus-visible:ring-2 focus-visible:ring-ring" type="checkbox" checked={purchaseMultiplePayment}
                  onChange={event => { purchasePartsRef.current = null; setPurchaseMultiplePayment(event.target.checked); }} />
                Multiple payment
              </label>}
              {purchasePaymentType !== "credit" && (purchaseMultiplePayment ? (
                <InvoiceMultiplePayment key={`${currentOrganizationId}:${currentProfile?.id}`} scope={`${currentOrganizationId}:${currentProfile?.id}`}
                  request={cloudFetch} currency={booksCurrency}
                  total={String(roundMoney(purchaseLines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.purchase_price) || 0), 0)))}
                  onChange={updatePurchaseParts} onSave={() => void handleCreatePurchaseInvoice()}
                  onPrint={() => void handleCreatePurchaseInvoice(true)} busy={invoiceLoading} />
              ) : (
                <PaymentAccountSelect request={cloudFetch} booksCurrency={booksCurrency}
                  label={t('settings.paPaidFromAccount')}
                  booksAmount={String(purchaseLines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.purchase_price) || 0), 0))}
                  onChange={(sel, err) => { setPurchaseAccount(sel); setPurchaseAccountError(err); }} />
              ))}
            </div>

            <div className="document-lines">
              <h3 className="mb-3 text-lg font-semibold text-foreground">{t('sell.productLines')}</h3>
              <p className="mb-3 text-sm text-muted-foreground">{t('sell.productLinesHint')}</p>

              {purchaseLines.length === 0 ? (
                <p className="document-empty mb-4 text-sm">{t('sell.noProductLines')}</p>
              ) : (
                <InvoiceLineNavigation onAddLine={handleAddPurchaseLine}>
                  {purchaseLines.map((line, index) => {
                    const lineProduct = line.product_id
                      ? activeProducts.find((p) => String(p.id) === String(line.product_id))
                      : null;
                    return (
                    <div key={index} data-invoice-line className="document-line workspace-panel rounded-xl border border-border bg-card p-4 tabular-nums">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-sm font-medium text-foreground/80">{t('sell.line')} {index + 1}</span>
                        <button
                          type="button"
                          onClick={() => handleRemovePurchaseLine(index)}
                          className="min-h-11 px-2 text-xs text-destructive hover:text-destructive/90"
                        >
                          {t('sell.remove')}
                        </button>
                      </div>

                      <div className="grid gap-4 text-sm tabular-nums sm:grid-cols-4">
                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('sell.product')}</span>
                          <select
                            required
                            value={line.product_id ?? ""}
                            onChange={(e) =>
                              handlePurchaseLineChange(index, "product_id", e.target.value === "" ? null : e.target.value)
                            }
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <option value="">{t('sell.selectProduct')}</option>
                            {activeProducts.map((product) => (
                              <option key={product.id} value={product.id}>
                                {product.name}{product.brand_id ? ` — ${brands.find(brand => brand.id === product.brand_id)?.name ?? ""}` : ""}{product.sku ? ` (${product.sku})` : ""}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('sell.orderBuyAs')}</span>
                          <select
                            value={line.unit_mode ?? "main"}
                            onChange={(e) =>
                              handlePurchaseLineChange(index, "unit_mode", e.target.value === "subunit" ? "subunit" : "main")
                            }
                            disabled={!lineProduct || !hasSubunit(lineProduct)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <option value="main">
                              {lineProduct ? unitLabelFor(lineProduct, "main") : t('sell.mainUnit')}
                            </option>
                            {lineProduct && hasSubunit(lineProduct) && (
                              <option value="subunit">
                                {unitLabelFor(lineProduct, "subunit")}
                              </option>
                            )}
                          </select>
                        </label>

                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('sell.quantity')} ({lineProduct ? unitLabelFor(lineProduct, line.unit_mode ?? "main") : t('sell.units')})</span>
                          <input
                            type="number"
                            required min="0.000001" step="any"
                            value={line.quantity}
                            onChange={(e) => handlePurchaseLineChange(index, "quantity", e.target.value)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </label>

                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('sell.pricePer')} {lineProduct ? unitLabelFor(lineProduct, line.unit_mode ?? "main") : t('sell.unit')}</span>
                          <input
                            type="number"
                            required min="0" step="any"
                            value={line.purchase_price}
                            onChange={(e) => handlePurchaseLineChange(index, "purchase_price", e.target.value)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </label>
                      </div>

                      <div className="mt-2 grid gap-2 sm:grid-cols-3">
                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('products.sellingPrice')}</span>
                          <input
                            type="number"
                            value={line.selling_price}
                            onChange={(e) => handlePurchaseLineChange(index, "selling_price", e.target.value)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </label>

                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('buy.batchNumber')}</span>
                          <input
                            type="text"
                            value={line.batch_number}
                            onChange={(e) => handlePurchaseLineChange(index, "batch_number", e.target.value)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </label>

                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('buy.expiryDate')}</span>
                          <input
                            type="date"
                            value={line.expiry_date}
                            onChange={(e) => handlePurchaseLineChange(index, "expiry_date", e.target.value)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </label>
                      </div>
                    </div>
                    );
                  })}
                </InvoiceLineNavigation>
              )}

              <button
                type="button"
                data-entry-add onClick={handleAddPurchaseLine}
                className="mb-4 min-h-11 rounded border border-primary px-4 py-2 text-sm text-primary transition hover:bg-primary/5"
              >
                {t('sell.addProductLine')}
              </button>
            </div>

            <div className="mb-4 rounded border border-border p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">{t('purchase.invoiceExpenses')}</h3>
                <button type="button" className="min-h-11 rounded border border-primary px-3 py-1 text-sm text-primary"
                  onClick={() => setPurchaseExpenseLines((rows) => [...rows, { expense_type: "Purchase Transport", amount: "", notes: "", payee_type: "transporter_paid", payment_account_id: null }])}>{t('purchase.addExpense')}</button>
              </div>
              <p className="mb-2 text-xs text-foreground/70">{t('purchase.landedNote')}</p>
              {purchaseExpenseLines.map((row, i) => (
                <div key={i} className="mb-2 grid gap-2 sm:grid-cols-4">
                  <select aria-label="Expense type" value={row.expense_type} className="min-h-11 rounded border border-input px-2 py-1"
                    onChange={(e) => setPurchaseExpenseLines((rows) => rows.map((r, j) => j === i ? { ...r, expense_type: e.target.value } : r))}>
                    {["Purchase Transport", "Fuel", "Loading/Unloading", "Vehicle Rent", "Other"].map((type) => <option key={type} value={type}>{type}</option>)}
                  </select>
                  <input aria-label="Expense amount" type="number" min="0" step="any" placeholder="Amount" value={row.amount}
                    className="min-h-11 rounded border border-input px-2 py-1"
                    onChange={(e) => setPurchaseExpenseLines((rows) => rows.map((r, j) => j === i ? { ...r, amount: e.target.value } : r))} />
                  <input aria-label="Expense notes" type="text" placeholder="Notes (optional)" value={row.notes}
                    className="min-h-11 rounded border border-input px-2 py-1"
                    onChange={(e) => setPurchaseExpenseLines((rows) => rows.map((r, j) => j === i ? { ...r, notes: e.target.value } : r))} />
                  <button type="button" className="min-h-11 rounded border border-destructive px-3 py-1 text-sm text-destructive"
                    onClick={() => setPurchaseExpenseLines((rows) => rows.filter((_, j) => j !== i))}>Remove</button>
                  <select aria-label="Who is this expense payable to" value={row.payee_type} className="min-h-11 rounded border border-input px-2 py-1 sm:col-span-2"
                    onChange={(e) => setPurchaseExpenseLines((rows) => rows.map((r, j) => j === i ? { ...r, payee_type: e.target.value } : r))}>
                    <option value="transporter_paid">Transporter paid (cash / account)</option>
                    <option value="supplier_billed">Supplier billed (add to supplier payable)</option>
                    <option value="employee_paid">Employee paid (reimburse employee)</option>
                    <option value="transporter_invoiced">Transporter invoiced separately (payable)</option>
                  </select>
                  {row.payee_type === "transporter_paid" && (
                    <div className="sm:col-span-2">
                      <PaymentAccountSelect request={cloudFetch} booksCurrency={booksCurrency}
                        booksAmount={row.amount} selectedId={row.payment_account_id ?? undefined}
                        onUserSelect={(id) => setPurchaseExpenseLines((rows) => rows.map((r, j) => j === i ? { ...r, payment_account_id: id || null } : r))}
                        onChange={() => undefined} />
                    </div>
                  )}
                </div>
              ))}
              {purchaseExpenseLines.some((e) => Number(e.amount) > 0) && (() => {
                const expenseTotal = purchaseExpenseLines.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
                const supplierTotal = enteredInvoiceLines(purchaseLines).reduce((sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.purchase_price) || 0), 0);
                return <p className="text-sm">Supplier total: <strong>{formatBooksMoney(supplierTotal)}</strong> · Expenses: <strong>{formatBooksMoney(expenseTotal)}</strong> · Landed total: <strong>{formatBooksMoney(supplierTotal + expenseTotal)}</strong></p>;
              })()}
            </div>
            <button
              type="button"
              onClick={() => void handleCreatePurchaseInvoice()}
              disabled={invoiceLoading}
              className="document-save w-full rounded-lg px-4 py-2 transition disabled:cursor-not-allowed"
            >
              {invoiceLoading ? t('buy.creating') : t('buy.saveInvoice')}
            </button>
          </div>

          {invoiceMessage && <p className="mt-4 text-sm text-success">{invoiceMessage}</p>}
          {invoiceError && <p className="mt-4 text-sm text-destructive">{invoiceError}</p>}
          {newPurchaseExpenseReminder && (
            <div className="mt-4 rounded border border-warning/20 bg-warning/5 p-4">
              <p className="text-sm font-medium text-warning-text/80">
                {t('buy.expenseReminderQuestion')}
              </p>
              <p className="mt-1 text-xs text-warning-text">
                {t('buy.invoicePrefix')} {newPurchaseExpenseReminder.invoiceNumber}
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() =>
                    handleAddPurchaseExpense(
                      newPurchaseExpenseReminder.id,
                      newPurchaseExpenseReminder.supplierId
                    )
                  }
                  className="min-h-11 rounded bg-primary px-3 py-2 text-sm text-white hover:bg-primary/90"
                >
                  {t('buy.addPurchaseExpense')}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updatePurchaseExpenseStatus(
                      newPurchaseExpenseReminder.id,
                      "no_additional_expense"
                    )
                  }
                  className="min-h-11 rounded border border-border bg-card px-3 py-2 text-sm text-foreground/80 hover:bg-muted/30"
                >
                  {t('buy.noAdditionalExpense')}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updatePurchaseExpenseStatus(newPurchaseExpenseReminder.id, "review_later")
                  }
                  className="min-h-11 rounded border border-border bg-card px-3 py-2 text-sm text-foreground/80 hover:bg-muted/30"
                >
                  {t('buy.reviewLater')}
                </button>
              </div>
            </div>
          )}
          {purchaseExpenseStatusMessage && (
            <p className="mt-4 text-sm text-success">{purchaseExpenseStatusMessage}</p>
          )}
        </section>

        <section className="workspace-section">
          <h2 className="mb-4 text-2xl font-semibold text-foreground">{t('buy.history')}</h2>
          {purchaseLoading ? (
            <p className="text-sm text-muted-foreground">{t('buy.loadingHistory')}</p>
          ) : purchaseHistoryTransactions.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('buy.noInvoicesFound')}</p>
          ) : (
            <>
              {/* Slice S6 — the mirror's saved time, the same way the
                  sales history names its mirror (page.tsx ~22214). */}
              {purchaseHistoryFromCache && (
                <p className="mb-2 text-xs text-muted-foreground">{t('offline.purchaseHistoryFromCache').replace("{time}", new Date(purchaseHistoryFromCache).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))}</p>
              )}
              {renderPurchaseListFilterBar(
                purchaseInvoiceFilters,
                setPurchaseInvoiceFilters,
                PURCHASE_INVOICE_STATUS_OPTIONS,
                filteredPurchaseTransactions.length,
                {
                  value: purchaseInvoicePaymentFilter,
                  onChange: setPurchaseInvoicePaymentFilter,
                }
              )}
              {filteredPurchaseTransactions.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t('buy.noInvoicesMatch')}
                </p>
              ) : (
            <ul className="space-y-3">
              {filteredPurchaseTransactions.map((transaction) => {
                const supplier = suppliers.find((s) => s.id === transaction.supplier_id);
                const date = new Date(transaction.created_at).toLocaleDateString();
                const expenseReviewStatus = transaction.expense_review_status ?? "pending";
                const expenseReviewLabel =
                  expenseReviewStatus === "expenses_added"
                    ? t('buy.expensesAdded')
                    : expenseReviewStatus === "no_additional_expense"
                      ? t('buy.noAdditionalExpense')
                      : expenseReviewStatus === "review_later"
                        ? t('buy.reviewLater')
                        : t('buy.expenseReviewPending');
                const lineItems = purchaseHistoryItems.filter(
                  (item) => item.purchase_transaction_id === transaction.id
                );
                const linkedPurchaseExpenses = expenses.filter(
                  (expense) => expense.purchase_transaction_id === transaction.id
                );
                const purchaseValue = lineItems.reduce(
                  (sum, item) =>
                    sum + Number(item.quantity || 0) * Number(item.purchase_price || 0),
                  0
                );
                const linkedExpenseTotal = linkedPurchaseExpenses.reduce(
                  (sum, expense) => sum + Number(expense.amount || 0),
                  0
                );
                const landedInvoiceCost = purchaseValue + linkedExpenseTotal;
                const totalPurchasedQuantity = lineItems.reduce(
                  (sum, item) => sum + Number(item.quantity || 0),
                  0
                );
                const distinctProductIds = Array.from(
                  new Set(lineItems.map((item) => String(item.product_id ?? "")))
                ).filter(Boolean);
                const distinctUnitTypes = Array.from(
                  new Set(
                    lineItems
                      .map((item) => {
                        const product = products.find(
                          (p) => String(p.id) === String(item.product_id)
                        );
                        return product?.unit_type ?? null;
                      })
                      .filter(Boolean)
                  )
                );
                const quantityUnitLabel =
                  distinctUnitTypes.length === 1 ? distinctUnitTypes[0] : t('sell.units');
                const averageLandedCost =
                  totalPurchasedQuantity > 0 ? landedInvoiceCost / totalPurchasedQuantity : null;
                const averageLandedCostLabel =
                  distinctProductIds.length === 1
                    ? `${t('buy.averageLandedCostPer')} ${quantityUnitLabel}`
                    : t('buy.blendedAverage');
                const supplierPaymentSummary =
                  supplierPaymentAllocationByPurchaseTransaction[transaction.id];
                const purchasePaymentTotal =
                  supplierPaymentSummary?.purchaseTotal ?? purchaseValue;
                const purchasePaidAmount = supplierPaymentSummary?.paidAmount ?? 0;
                const purchaseRemainingPayable =
                  supplierPaymentSummary?.remainingPayableAmount ?? purchasePaymentTotal;
                const rawPurchasePaymentStatus = getPurchaseTransactionPaymentStatus(transaction);
                const purchasePaymentStatus =
                  rawPurchasePaymentStatus === "paid"
                    ? t('money.paid')
                    : rawPurchasePaymentStatus === "partially_paid"
                      ? t('buy.statusPartial')
                      : rawPurchasePaymentStatus === "returned"
                        ? t('buy.returnedLabel')
                        : t('buy.statusUnpaid');

                return (
                  <li
                    key={transaction.id}
                    className="workspace-panel rounded-xl border border-border bg-card p-4 tabular-nums text-sm text-foreground/80"
                  >
                    <div className="mb-3 grid gap-4 text-sm tabular-nums sm:grid-cols-4">
                      <div>
                        <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('buy.invoiceLabel')}</div>
                        <div className="font-medium text-foreground">
                          {transaction.invoice_number}
                          {/* Slice S6 — a pending (unsynced) purchase
                              carries its provisional LP-number and this
                              chip, the same marker as the sales history
                              (page.tsx ~22245). It is not a confirmed
                              invoice yet. */}
                          {isPendingPurchaseHistoryId(transaction.id) && (
                            <span className="ml-2 rounded bg-warning/10 px-2 py-1 text-xs font-semibold text-warning">{t('offline.pendingSale')}</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('buy.supplier')}</div>
                        <div>{supplier?.supplier_name ?? t('sell.unknown')}</div>
                      </div>
                      <div>
                        <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('sell.dateLabel')}</div>
                        <div className="text-muted-foreground/80">{date}</div>
                      </div>
                      <div>
                        <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('buy.expenseReview')}</div>
                        <span className="inline-flex rounded bg-warning/10 px-2 py-1 text-xs font-medium text-warning-text">
                          {expenseReviewLabel}
                        </span>
                      </div>
                    </div>

                    {lineItems.length > 0 && (
                      <div className="mb-3 truncate text-xs text-muted-foreground">
                        {formatProductsSummary(
                          lineItems.map((item) => ({
                            name: products.find((p) => String(p.id) === String(item.product_id))?.name ?? t('sell.unknown'),
                            quantity: safeNumber(item.quantity),
                            rate: safeNumber(item.purchase_price),
                          })),
                          formatBooksMoney
                        )}
                      </div>
                    )}

                    <div className="mb-3 rounded border border-success/10 bg-success/5 p-4">
                      <h3 className="mb-2 text-sm font-medium text-success/90">{t('buy.paymentSummary')}</h3>
                      <div className="grid gap-2 text-xs text-success/90 sm:grid-cols-2 lg:grid-cols-4">
                        <div>
                          <div className="uppercase tracking-wide text-success">{t('buy.purchaseTotal')}</div>
                          <div className="font-medium tabular-nums">{formatBooksMoney(purchasePaymentTotal)}</div>
                        </div>
                        <div>
                          <div className="uppercase tracking-wide text-success">{t('buy.paidAmount')}</div>
                          <div className="font-medium tabular-nums">{formatBooksMoney(purchasePaidAmount)}</div>
                        </div>
                        <div>
                          <div className="uppercase tracking-wide text-success">{t('buy.remainingPayable')}</div>
                          <div className="font-medium tabular-nums">{formatBooksMoney(Math.max(0, purchaseRemainingPayable))}</div>
                        </div>
                        <div>
                          <div className="uppercase tracking-wide text-success">{t('buy.paymentStatus')}</div>
                          <div className="font-medium"><span className={`rounded px-2 py-1 text-xs font-semibold ${paymentStatusBadgeClass(rawPurchasePaymentStatus === "paid" ? "paid" : rawPurchasePaymentStatus === "partially_paid" ? "partial" : rawPurchasePaymentStatus === "returned" ? "returned" : "unpaid")}`}>{purchasePaymentStatus}</span></div>
                        </div>
                      </div>
                    </div>

                    <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                      <InvoicePaymentBreakdown value={(transaction as { split_tender?: unknown }).split_tender} />
                      <button
                        type="button"
                        onClick={() => handlePrintPurchaseInvoice(transaction)}
                        className="rounded border border-primary px-3 py-2 text-xs text-primary hover:bg-primary/5"
                      >
                        {t('buy.printPurchase')}
                      </button>
                      {(expenseReviewStatus === "pending" || expenseReviewStatus === "review_later") && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleAddPurchaseExpense(transaction.id, transaction.supplier_id)}
                            className="min-h-11 rounded bg-primary px-3 py-2 text-xs text-white hover:bg-primary/90"
                          >
                            {t('buy.addPurchaseExpense')}
                          </button>
                          <button
                            type="button"
                            onClick={() => updatePurchaseExpenseStatus(transaction.id, "no_additional_expense")}
                            className="min-h-11 rounded border border-border px-3 py-2 text-xs text-foreground/80 hover:bg-muted/30"
                          >
                            {t('buy.noAdditionalExpense')}
                          </button>
                          {linkedPurchaseExpenses.length > 0 && (
                            <button
                              type="button"
                              onClick={() => updatePurchaseExpenseStatus(transaction.id, "expenses_added")}
                              className="min-h-11 rounded bg-primary px-3 py-2 text-xs text-white hover:bg-primary/90"
                            >
                              {t('buy.expensesAdded')}
                            </button>
                          )}
                        </>
                      )}
                      {expenseReviewStatus === "expenses_added" && (
                        <button
                          type="button"
                          onClick={() => handleAddPurchaseExpense(transaction.id, transaction.supplier_id)}
                          className="min-h-11 rounded bg-primary px-3 py-2 text-xs text-white hover:bg-primary/90"
                        >
                          {t('buy.addAnotherExpense')}
                        </button>
                      )}
                      {expenseReviewStatus === "no_additional_expense" && (
                        <button
                          type="button"
                          onClick={() => handleAddPurchaseExpense(transaction.id, transaction.supplier_id)}
                          className="min-h-11 rounded bg-primary px-3 py-2 text-xs text-white hover:bg-primary/90"
                        >
                          {t('buy.addExpense')}
                        </button>
                      )}
                    </div>

                    <div className="mb-3 rounded border border-primary/10 bg-primary/5 p-4">
                      <h3 className="mb-2 text-sm font-medium text-primary/90">{t('buy.costSummary')}</h3>
                      <div className="grid gap-4 text-xs tabular-nums text-primary/90 sm:grid-cols-2 lg:grid-cols-5">
                        <div>
                          <div className="uppercase tracking-wide text-primary">{t('buy.purchaseValue')}</div>
                          <div className="font-medium tabular-nums">{formatBooksMoney(purchaseValue)}</div>
                        </div>
                        <div>
                          <div className="uppercase tracking-wide text-primary">{t('buy.linkedExpenses')}</div>
                          <div className="font-medium tabular-nums">{formatBooksMoney(linkedExpenseTotal)}</div>
                        </div>
                        <div>
                          <div className="uppercase tracking-wide text-primary">{t('buy.landedInvoiceCost')}</div>
                          <div className="font-semibold tabular-nums">{formatBooksMoney(landedInvoiceCost)}</div>
                        </div>
                        <div>
                          <div className="uppercase tracking-wide text-primary">{t('buy.totalPurchasedQuantity')}</div>
                          <div className="font-medium">
                            {totalPurchasedQuantity} {quantityUnitLabel}
                          </div>
                        </div>
                        <div>
                          <div className="uppercase tracking-wide text-primary">{averageLandedCostLabel}</div>
                          <div className="font-medium">
                            {averageLandedCost === null ? "-" : formatBooksMoney(averageLandedCost)}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mb-3 rounded border border-border bg-muted/30 p-4">
                      <h3 className="mb-2 text-sm font-medium text-foreground">{t('buy.linkedPurchaseExpenses')}</h3>
                      {linkedPurchaseExpenses.length === 0 ? (
                        <p className="text-xs text-muted-foreground/80">{t('buy.noLinkedExpenses')}</p>
                      ) : (
                        <ul className="space-y-2">
                          {linkedPurchaseExpenses.map((expense) => {
                            const expenseDate = expense.created_at
                              ? new Date(expense.created_at).toLocaleDateString()
                              : t('buy.noDate');
                            return (
                              <li
                                key={expense.id}
                                className="rounded border border-border bg-card px-3 py-2 text-xs text-foreground/80"
                              >
                                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                                  <div>
                                    <div className="font-medium text-foreground">{expense.expense_type}</div>
                                    <div className="text-muted-foreground/80">{t('buy.datePrefix')} {expenseDate}</div>
                                  </div>
                                  <div className="font-medium text-foreground">
                                    {formatBooksMoney(Number(expense.amount || 0))}
                                  </div>
                                </div>
                                {expense.notes && <div className="mt-1">{t('buy.notesPrefix')} {expense.notes}</div>}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>

                    {lineItems.length === 0 ? (
                      <div className="rounded border border-border bg-muted/30 p-4 text-xs text-muted-foreground/80">
                        {t('buy.noLinesRecorded')}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {lineItems.map((item, index) => {
                          const product = products.find((p) => String(p.id) === String(item.product_id));
                          const lineTotal = Number(item.quantity || 0) * Number(item.purchase_price || 0);
                          return (
                            <div
                              key={item.id ?? index}
                              className="rounded border border-border bg-muted/30 p-4"
                            >
                              <div className="grid gap-2 sm:grid-cols-2">
                                <div>
                                  <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('sell.product')}</div>
                                  <div className="font-medium text-foreground">{product?.name ?? t('sell.unknown')}</div>
                                </div>
                                <div>
                                  <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('sell.quantity')}</div>
                                  <div>{formatQuantity(item.quantity)}</div>
                                </div>
                              </div>
                              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                                <div>
                                  <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('products.purchasePrice')}</div>
                                  <div>{item.purchase_price}</div>
                                </div>
                                <div>
                                  <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('products.sellingPrice')}</div>
                                  <div>{item.selling_price ?? "-"}</div>
                                </div>
                                <div>
                                  <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('buy.lineTotal')}</div>
                                  <div>{lineTotal}</div>
                                </div>
                              </div>
                              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                <div>
                                  <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('buy.batchNumber')}</div>
                                  <div>{item.batch_number ?? "-"}</div>
                                </div>
                                <div>
                                  <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('buy.expiryDate')}</div>
                                  <div>{item.expiry_date ?? "-"}</div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
              )}
            </>
          )}
        </section>
        </>
        )}

        {purchaseTab === "orders" && (
        <>
        <section className="workspace-section document-composer">
          <h2 className="mb-4 text-2xl font-semibold text-foreground">{t('buy.createOrder')}</h2>
          <div className="space-y-6">
            <div className="document-details grid gap-4 sm:grid-cols-3">
              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('buy.supplier')}</span>
                <select
                  value={poSupplierId}
                  onChange={(e) => setPoSupplierId(e.target.value)}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">{t('buy.selectSupplier')}</option>
                  {activeSuppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.supplier_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('sell.orderDate')}</span>
                <input
                  type="date"
                  value={poOrderDate}
                  onChange={(e) => setPoOrderDate(e.target.value)}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('sell.expectedDateOptional')}</span>
                <input
                  type="date"
                  value={poExpectedDate}
                  onChange={(e) => setPoExpectedDate(e.target.value)}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
            </div>

            <label className="flex flex-col gap-2 text-sm text-foreground/80">
              <span>{t('sell.notesOptional')}</span>
              <textarea
                value={poNotes}
                onChange={(e) => setPoNotes(e.target.value)}
                rows={2}
                className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>

            <div className="document-lines">
              <h3 className="mb-3 text-lg font-semibold text-foreground">{t('sell.productLines')}</h3>
              <p className="mb-3 text-sm text-muted-foreground">{t('sell.productLinesHint')}</p>

              {poLines.length === 0 ? (
                <p className="document-empty mb-4 text-sm">{t('sell.noProductLines')}</p>
              ) : (
                <div className="mb-4 space-y-3">
                  {poLines.map((line, index) => {
                    const lineProduct = line.product_id
                      ? activeProducts.find((p) => String(p.id) === String(line.product_id))
                      : null;
                    return (
                    <div key={index} className="document-line workspace-panel rounded-xl border border-border bg-card p-4 tabular-nums">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-sm font-medium text-foreground/80">{t('sell.line')} {index + 1}</span>
                        <button
                          type="button"
                          onClick={() => handleRemovePoLine(index)}
                          className="min-h-11 px-2 text-xs text-destructive hover:text-destructive/90"
                        >
                          {t('sell.remove')}
                        </button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-6">
                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('sell.product')}</span>
                          <select
                            value={line.product_id ?? ""}
                            onChange={(e) =>
                              handlePoLineChange(index, "product_id", e.target.value === "" ? null : e.target.value)
                            }
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <option value="">{t('sell.selectProduct')}</option>
                            {activeProducts.map((product) => (
                              <option key={product.id} value={product.id}>
                                {product.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('sell.orderBuyAs')}</span>
                          <select
                            value={line.unit_mode ?? "main"}
                            onChange={(e) =>
                              handlePoLineChange(index, "unit_mode", e.target.value === "subunit" ? "subunit" : "main")
                            }
                            disabled={!lineProduct || !hasSubunit(lineProduct)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <option value="main">
                              {lineProduct ? unitLabelFor(lineProduct, "main") : t('sell.mainUnit')}
                            </option>
                            {lineProduct && hasSubunit(lineProduct) && (
                              <option value="subunit">
                                {unitLabelFor(lineProduct, "subunit")}
                              </option>
                            )}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('sell.quantity')} ({lineProduct ? unitLabelFor(lineProduct, line.unit_mode ?? "main") : t('sell.units')})</span>
                          <input
                            type="number"
                            min="0"
                            value={line.quantity}
                            onChange={(e) => handlePoLineChange(index, "quantity", e.target.value)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('sell.pricePer')} {lineProduct ? unitLabelFor(lineProduct, line.unit_mode ?? "main") : t('sell.unit')}</span>
                          <input
                            type="number"
                            min="0"
                            value={line.purchase_price}
                            onChange={(e) => handlePoLineChange(index, "purchase_price", e.target.value)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('buy.batchNumber')}</span>
                          <input
                            type="text"
                            value={line.batch_number}
                            onChange={(e) => handlePoLineChange(index, "batch_number", e.target.value)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('sell.expiryDateOptional')}</span>
                          <input
                            type="date"
                            value={line.expiry_date}
                            onChange={(e) => handlePoLineChange(index, "expiry_date", e.target.value)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </label>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                onClick={handleAddPoLine}
                className="mb-4 min-h-11 rounded border border-primary px-4 py-2 text-sm text-primary transition hover:bg-primary/5"
              >
                {t('sell.addProductLine')}
              </button>
            </div>

            <button
              type="button"
              onClick={handleCreatePurchaseOrder}
              disabled={poLoading}
              className="document-save w-full rounded-lg px-4 py-2 transition disabled:cursor-not-allowed"
            >
              {poLoading ? t('buy.creating') : t('buy.saveOrder')}
            </button>
          </div>

          {poMessage && <p className="mt-4 text-sm text-success">{poMessage}</p>}
          {poError && <p className="mt-4 text-sm text-destructive">{poError}</p>}
        </section>

        <section className="workspace-section">
          <h2 className="mb-4 text-2xl font-semibold text-foreground">{t('buy.tabOrders')}</h2>
          {purchaseOrdersLoading ? (
            <p className="text-sm text-muted-foreground">{t('buy.loadingOrders')}</p>
          ) : purchaseOrders.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('buy.noOrdersFound')}</p>
          ) : (
            <>
              {renderPurchaseListFilterBar(
                purchaseOrderFilters,
                setPurchaseOrderFilters,
                PURCHASE_ORDER_STATUS_OPTIONS,
                filteredPurchaseOrders.length
              )}
              {(() => {
                const active = filteredPurchaseOrders.filter((po) => po.status === "ordered" || po.status === "partial");
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                const overdue = active.filter((po) => {
                  if (!po.expected_date) return false;
                  const d = new Date(po.expected_date);
                  return !isNaN(d.getTime()) && d < today;
                });
                if (active.length === 0) return null;
                return (
                  <div className="mb-4 flex flex-wrap gap-2 text-xs">
                    <span className="rounded bg-card px-2 py-1 text-foreground/80">
                      {t('buy.openOrders')} <b>{active.length}</b>
                    </span>
                    <span className="rounded bg-card px-2 py-1 text-foreground/80">
                      {t('buy.expectedDelivery')} <b>{active.filter((po) => po.expected_date).length}</b>
                    </span>
                    <span className="rounded bg-card px-2 py-1 text-foreground/80">
                      {t('sell.statusOverdue')}:{" "}
                      <b className={overdue.length > 0 ? "text-destructive" : ""}>{overdue.length}</b>
                    </span>
                    <span className="rounded bg-card px-2 py-1 text-foreground/80">
                      {t('buy.receivedFully')} <b>{filteredPurchaseOrders.filter((po) => po.status === "received").length}</b>
                    </span>
                  </div>
                );
              })()}
              {filteredPurchaseOrders.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t('buy.noOrdersMatch')}
                </p>
              ) : (
            <ul className="space-y-3">
              {filteredPurchaseOrders.map((po) => {
                const supplier = suppliers.find((s) => s.id === po.supplier_id);
                const lineItems = purchaseOrderItems.filter((item) => item.purchase_order_id === po.id);
                const received = lineItems.reduce(
                  (sum, item) => sum + safeNumber(item.quantity_received),
                  0
                );
                const ordered = lineItems.reduce(
                  (sum, item) => sum + safeNumber(item.quantity_ordered),
                  0
                );
                return (
                  <li key={po.id} className="workspace-panel rounded-xl border border-border bg-card p-4 tabular-nums">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground">{po.po_number}</span>
                          <span
                            className={`rounded px-2 py-0.5 text-xs ${
                              po.status === "received"
                                ? "bg-success/10 text-success"
                                : po.status === "partial"
                                  ? "bg-primary/10 text-primary"
                                  : po.status === "cancelled"
                                    ? "bg-destructive/10 text-destructive"
                                    : "bg-muted text-muted-foreground"
                            }`}
                          >
                            {po.status === "ordered"
                              ? t('buy.statusOrdered')
                              : po.status === "partial"
                                ? t('buy.statusPartiallyReceived')
                                : po.status === "received"
                                  ? t('buy.statusReceived')
                                  : po.status === "cancelled"
                                    ? t('buy.statusCancelled')
                                    : (po.status as string).charAt(0).toUpperCase() + (po.status as string).slice(1)}
                          </span>
                        </div>
                        <div className="text-xs text-muted-foreground/80">
                          {t('buy.supplierPrefix')} {supplier?.supplier_name ?? t('sell.unknown')} · {t('buy.orderedLabel')}{" "}
                          {formatDate(po.order_date ?? po.created_at)}
                          {po.expected_date ? ` · ${t('sell.expectedLabel')} ${formatDate(po.expected_date)}` : ""}
                        </div>
                        <div className="text-xs text-muted-foreground/80">
                          {t('buy.linesReceived')
                            .replace('{lines}', String(lineItems.length))
                            .replace('{received}', String(received))
                            .replace('{ordered}', String(ordered))}
                        </div>
                        {(() => {
                          const pct = ordered > 0 ? Math.min(100, Math.round((received / ordered) * 100)) : (po.status === "received" ? 100 : 0);
                          const isOverdue =
                            po.status !== "cancelled" &&
                            po.status !== "received" &&
                            received < ordered &&
                            po.expected_date &&
                            (() => {
                              const d = new Date(po.expected_date!);
                              return isNaN(d.getTime()) || d.getTime() < Date.now() - 24 * 60 * 60 * 1000;
                            })();
                          return (
                            <div className="mt-2">
                              <div className="flex items-center gap-2">
                                <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                                  <div
                                    className={`h-2 rounded-full ${
                                      po.status === "cancelled"
                                        ? "bg-destructive"
                                        : received >= ordered
                                          ? "bg-success"
                                          : pct > 0
                                            ? "bg-primary"
                                            : "bg-muted-foreground/30"
                                    }`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <span className="shrink-0 text-xs text-foreground/80">{pct}%</span>
                                {isOverdue && (
                                  <span className="shrink-0 rounded bg-destructive/10 px-1.5 py-0.5 text-[11px] font-medium text-destructive">
                                    {t('sell.statusOverdue')}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })()}
                        {lineItems.length > 0 && (
                          <div className="mt-2 space-y-0.5">
                            {lineItems.map((item) => {
                              const product = products.find((p) => String(p.id) === String(item.product_id));
                              const itemPct = item.quantity_ordered > 0
                                ? Math.min(100, Math.round((safeNumber(item.quantity_received) / item.quantity_ordered) * 100))
                                : 0;
                              return (
                                <div key={item.id} className="flex items-center gap-2 text-[11px] text-muted-foreground/80">
                                  <span className="w-40 truncate">{product?.name ?? `${t('sell.product')} ${item.product_id}`}</span>
                                  <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                                    <div
                                      className={`h-1.5 rounded-full ${itemPct >= 100 ? "bg-success" : itemPct > 0 ? "bg-primary" : "bg-muted-foreground/30"}`}
                                      style={{ width: `${itemPct}%` }}
                                    />
                                  </div>
                                  <span>
                                    {formatQuantity(item.quantity_received)}/{formatQuantity(item.quantity_ordered)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                        {po.notes && <div className="text-xs text-muted-foreground/80">{t('buy.notesPrefix')} {po.notes}</div>}
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        {(po.status === "ordered" || po.status === "partial") && (
                          <button
                            type="button"
                            onClick={() => handleStartReceive(po.id)}
                            className="rounded bg-success px-3 py-1.5 text-sm text-white transition hover:bg-success/90"
                          >
                            {t('buy.receive')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handlePrintPurchaseOrder(po.id)}
                          className="rounded border border-primary px-3 py-1.5 text-sm text-primary hover:bg-primary/5"
                        >
                          {t('sell.print')}
                        </button>
                        {(po.status === "ordered" || po.status === "partial") && (
                          <button
                            type="button"
                            onClick={() => handleCancelPurchaseOrder(po.id)}
                            className="rounded border border-destructive px-3 py-1.5 text-sm text-destructive hover:bg-destructive/5"
                          >
                            {t('common.cancel')}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
              )}
            </>
          )}
        </section>

        {receivePoId && (() => {
          const po = purchaseOrders.find((item) => item.id === receivePoId);
          const supplier = suppliers.find((s) => s.id === po?.supplier_id);
          return (
            <section id="purchase-order-receive" className="mt-8 rounded border border-success/20 bg-success/5 p-6">
              <h2 className="mb-1 text-lg font-semibold text-foreground">
                {t('buy.receiveOrderTitle')} {po?.po_number ?? ""}
              </h2>
              <p className="mb-4 text-sm text-muted-foreground">
                {t('buy.receiveHint')} {supplier?.supplier_name ?? t('sell.unknown')}.
              </p>

              {receiveMessage && <p className="mb-4 text-sm text-success">{receiveMessage}</p>}
              {receiveError && <p className="mb-4 text-sm text-destructive">{receiveError}</p>}

              {receiveLines.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('buy.noLinesOnOrder')}</p>
              ) : (
                <div className="space-y-3">
                  {receiveLines.map((line) => {
                    const product = products.find((p) => String(p.id) === String(line.productId));
                    const remaining = Math.max(line.quantityOrdered - line.quantityReceived, 0);
                    return (
                      <div key={line.itemId} className="workspace-panel rounded-xl border border-border bg-card p-4 tabular-nums">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-medium text-foreground">{product?.name ?? t('sell.unknownProduct')}</span>
                          <span className="text-xs text-muted-foreground/80">
                            {t('buy.receiveLineMeta')
                              .replace('{ordered}', String(line.quantityOrdered))
                              .replace('{unit}', product ? unitLabelFor(product, line.unitMode) : "")
                              .replace('{received}', String(line.quantityReceived))
                              .replace('{remaining}', String(remaining))}
                          </span>
                        </div>
                        <div className="grid gap-4 text-sm tabular-nums sm:grid-cols-4">
                          <label className="flex flex-col gap-1 text-xs text-foreground/80">
                            <span>{t('buy.receiveQuantity')} ({product ? unitLabelFor(product, line.unitMode) : t('sell.units')})</span>
                            <input
                              type="number"
                              min="0"
                              max={remaining}
                              value={line.receiveQuantity}
                              onChange={(e) => handleReceiveLineChange(line.itemId, "receiveQuantity", e.target.value)}
                              className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                          </label>
                          <label className="flex flex-col gap-1 text-xs text-foreground/80">
                            <span>{t('buy.unitPrice')}</span>
                            <input
                              type="number"
                              min="0"
                              value={line.unitPrice}
                              onChange={(e) => handleReceiveLineChange(line.itemId, "unitPrice", e.target.value)}
                              className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                          </label>
                          <label className="flex flex-col gap-1 text-xs text-foreground/80">
                            <span>{t('buy.batchNumber')}</span>
                            <input
                              type="text"
                              value={line.batchNumber}
                              onChange={(e) => handleReceiveLineChange(line.itemId, "batchNumber", e.target.value)}
                              className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                          </label>
                          <label className="flex flex-col gap-1 text-xs text-foreground/80">
                            <span>{t('buy.expiryDate')}</span>
                            <input
                              type="date"
                              value={line.expiryDate}
                              onChange={(e) => handleReceiveLineChange(line.itemId, "expiryDate", e.target.value)}
                              className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="mt-4 max-w-xs">
                <label className="flex flex-col gap-2 text-sm text-foreground/80">
                  <span>{t('sell.paymentType')}</span>
                  <select
                    value={receivePaymentType}
                    onChange={(e) => setReceivePaymentType(e.target.value as "cash" | "credit")}
                    className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {PURCHASE_PAYMENT_TYPE_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option === "cash" ? t('sell.paymentCash') : t('sell.paymentCredit')}
                      </option>
                    ))}
                  </select>
                  <span className="text-xs text-muted-foreground/80">
                    {receivePaymentType === "credit"
                      ? t('buy.paymentTypeCreditHint')
                      : t('buy.paymentTypeCashHint')}
                  </span>
                </label>
              </div>

              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleConfirmReceive}
                  disabled={receiveLoading}
                  className="min-h-11 rounded bg-success px-4 py-2 text-white transition hover:bg-success/90 disabled:cursor-not-allowed disabled:bg-success/30"
                >
                  {receiveLoading ? t('buy.receiving') : t('buy.confirmReceive')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReceivePoId(null);
                    setReceiveLines([]);
                    setReceivePaymentType(PURCHASE_PAYMENT_TYPE_DEFAULT);
                    setReceiveMessage(null);
                    setReceiveError(null);
                  }}
                  disabled={receiveLoading}
                  className="min-h-11 rounded border border-border px-4 py-2 text-foreground/80 hover:bg-muted/30"
                >
                  {t('common.close')}
                </button>
              </div>
            </section>
          );
        })()}
        </>
        )}

        {purchaseTab === "returns" && (
        <>
        <section className="workspace-section">
          <h2 className="mb-4 text-2xl font-semibold text-foreground">{t('buy.createReturn')}</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            {t('buy.returnIntro')}
          </p>
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('buy.supplier')}</span>
                <select
                  value={returnSupplierId}
                  onChange={(e) => setReturnSupplierId(e.target.value)}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">{t('buy.selectSupplier')}</option>
                  {activeSuppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.supplier_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('sell.returnDate')}</span>
                <input
                  type="date"
                  value={returnDate}
                  onChange={(e) => setReturnDate(e.target.value)}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('buy.linkedInvoiceOptional')}</span>
                <select
                  value={returnPurchaseTransactionId}
                  onChange={(e) => handlePurchaseReturnInvoiceChange(e.target.value)}
                  className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">{t('common.none')}</option>
                  {purchaseTransactions.map((transaction) => (
                    <option key={transaction.id} value={transaction.id}>
                      {transaction.invoice_number}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-2 text-sm text-foreground/80">
              <span>{t('sell.reasonOptional')}</span>
              <textarea
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                rows={2}
                className="w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>

            <div className="border-t pt-4">
              <h3 className="mb-3 text-lg font-semibold text-foreground">{t('sell.productLines')}</h3>
              <p className="mb-3 text-sm text-muted-foreground">{t('sell.productLinesHint')}</p>

              {returnLines.length === 0 ? (
                <p className="mb-4 text-sm text-muted-foreground/80">{t('sell.noProductLines')}</p>
              ) : (
                <div className="mb-4 space-y-3">
                  {returnLines.map((line, index) => {
                    const lineProduct = line.product_id
                      ? products.find((p) => String(p.id) === String(line.product_id))
                      : null;
                    return (
                    <div key={index} className="workspace-panel rounded-xl border border-border bg-card p-4 tabular-nums">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-sm font-medium text-foreground/80">{t('sell.line')} {index + 1}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveReturnLine(index)}
                          className="min-h-11 px-2 text-xs text-destructive hover:text-destructive/90"
                        >
                          {t('sell.remove')}
                        </button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-6">
                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('sell.product')}</span>
                          <select
                            value={line.product_id ?? ""}
                            onChange={(e) =>
                              handleReturnLineChange(index, "product_id", e.target.value === "" ? null : e.target.value)
                            }
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <option value="">{t('sell.selectProduct')}</option>
                            {activeProducts.map((product) => (
                              <option key={product.id} value={product.id}>
                                {product.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('sell.returnAs')}</span>
                          <select
                            value={line.unit_mode ?? "main"}
                            onChange={(e) => handleReturnLineChange(index, "unit_mode", e.target.value === "subunit" ? "subunit" : "main")}
                            disabled={!lineProduct || !hasSubunit(lineProduct)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <option value="main">
                              {lineProduct ? unitLabelFor(lineProduct, "main") : t('sell.mainUnit')}
                            </option>
                            {lineProduct && hasSubunit(lineProduct) && (
                              <option value="subunit">
                                {unitLabelFor(lineProduct, "subunit")}
                              </option>
                            )}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('sell.quantity')} ({lineProduct ? unitLabelFor(lineProduct, line.unit_mode ?? "main") : t('sell.units')})</span>
                          <input
                            type="number"
                            min="0"
                            value={line.quantity}
                            onChange={(e) => handleReturnLineChange(index, "quantity", e.target.value)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('sell.pricePer')} {lineProduct ? unitLabelFor(lineProduct, line.unit_mode ?? "main") : t('sell.unit')}</span>
                          <input
                            type="number"
                            min="0"
                            value={line.purchase_price}
                            onChange={(e) => handleReturnLineChange(index, "purchase_price", e.target.value)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('buy.batchNumber')}</span>
                          <input
                            type="text"
                            value={line.batch_number}
                            onChange={(e) => handleReturnLineChange(index, "batch_number", e.target.value)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-foreground/80">
                          <span>{t('sell.expiryDateOptional')}</span>
                          <input
                            type="date"
                            value={line.expiry_date}
                            onChange={(e) => handleReturnLineChange(index, "expiry_date", e.target.value)}
                            className="min-h-11 rounded border border-input px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </label>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                onClick={handleAddReturnLine}
                className="mb-4 min-h-11 rounded border border-primary px-4 py-2 text-sm text-primary transition hover:bg-primary/5"
              >
                {t('sell.addProductLine')}
              </button>
            </div>

            <button
              type="button"
              onClick={handleCreatePurchaseReturn}
              disabled={returnLoading}
              className="w-full min-h-11 rounded bg-success px-4 py-2 text-white transition hover:bg-success/90 disabled:cursor-not-allowed disabled:bg-success/30"
            >
              {returnLoading ? t('sell.saving') : t('buy.saveReturn')}
            </button>
          </div>

          {returnMessage && <p className="mt-4 text-sm text-success">{returnMessage}</p>}
          {returnError && <p className="mt-4 text-sm text-destructive">{returnError}</p>}
        </section>

        <section className="workspace-section">
          <h2 className="mb-4 text-2xl font-semibold text-foreground">{t('buy.returnHistory')}</h2>
          {purchaseReturnsLoading ? (
            <p className="text-sm text-muted-foreground">{t('buy.loadingReturns')}</p>
          ) : purchaseReturns.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('buy.noReturnsFound')}</p>
          ) : (
            <>
              {renderPurchaseListFilterBar(
                purchaseReturnFilters,
                setPurchaseReturnFilters,
                PURCHASE_RETURN_STATUS_OPTIONS,
                filteredPurchaseReturns.length
              )}
              {filteredPurchaseReturns.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t('buy.noReturnsMatch')}
                </p>
              ) : (
            <ul className="space-y-3">
              {filteredPurchaseReturns.map((purchaseReturn) => {
                const supplier = suppliers.find((s) => s.id === purchaseReturn.supplier_id);
                const lineItems = purchaseReturnItems.filter(
                  (item) => item.purchase_return_id === purchaseReturn.id
                );
                const totalQuantity = lineItems.reduce(
                  (sum, item) => sum + safeNumber(item.quantity),
                  0
                );
                const totalValue = lineItems.reduce(
                  (sum, item) => sum + safeNumber(item.quantity) * safeNumber(item.unit_price),
                  0
                );
                return (
                  <li key={purchaseReturn.id} className="workspace-panel rounded-xl border border-border bg-card p-4 tabular-nums">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground">{purchaseReturn.return_number}</span>
                          <span
                            className={`rounded px-2 py-0.5 text-xs ${
                              purchaseReturn.status === "confirmed"
                                ? "bg-success/10 text-success"
                                : "bg-destructive/10 text-destructive"
                            }`}
                          >
                            {purchaseReturn.status === "confirmed"
                              ? t('buy.statusConfirmed')
                              : purchaseReturn.status === "cancelled"
                                ? t('buy.statusCancelled')
                                : (purchaseReturn.status as string).charAt(0).toUpperCase() + (purchaseReturn.status as string).slice(1)}
                          </span>
                        </div>
                        <div className="text-xs text-muted-foreground/80">
                          {t('buy.supplierPrefix')} {supplier?.supplier_name ?? t('sell.unknown')} · {t('buy.returnedLabel')}{" "}
                          {formatDate(purchaseReturn.return_date ?? purchaseReturn.created_at)}
                        </div>
                        <div className="text-xs text-muted-foreground/80">
                          {lineItems.length} {t('sell.line').toLowerCase()}(s) · {totalQuantity} {t('sell.units')} · {formatBooksMoney(totalValue)}
                        </div>
                        {purchaseReturn.reason && (
                          <div className="text-xs text-muted-foreground/80">{t('sell.reasonLabel')}: {purchaseReturn.reason}</div>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handlePrintPurchaseReturn(purchaseReturn.id)}
                          className="rounded border border-primary px-3 py-1.5 text-sm text-primary hover:bg-primary/5"
                        >
                          {t('sell.print')}
                        </button>
                        {purchaseReturn.status === "confirmed" && (
                          <button
                            type="button"
                            onClick={() => handleCancelPurchaseReturn(purchaseReturn.id)}
                            className="rounded border border-destructive px-3 py-1.5 text-sm text-destructive hover:bg-destructive/5"
                          >
                            {t('page.cancelReturn')}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
              )}
            </>
          )}
        </section>
        </>
        )}
        </div>)}
        {activeSectionAllowed && activeSection === "staff-permissions" && (
        <section className="workspace-section operations-screen">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-2xl font-semibold text-foreground">{t('staff.title')}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t('staff.subtitle')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canImportExport && (
                <ImportExportSection
                  entityKey="staff"
                  entityLabel={t('staff.entityLabel')}
                  supabase={supabase}
                  organizationId={currentOrganizationId}
                  actorProfileId={currentProfile?.id ?? null}
                  createAuditLog={createAuditLog}
                  onImported={() => fetchStaffProfilesAndPermissions(currentOrganizationId)}
                />
              )}
              <button
                type="button"
                onClick={handleDeleteInactiveStaff}
                className="rounded border border-destructive bg-destructive/5 px-3 py-2 text-sm text-destructive hover:bg-destructive/10"
              >
                {t('staff.deleteInactive')}
              </button>
              <button
                type="button"
                onClick={() => fetchStaffProfilesAndPermissions(currentOrganizationId)}
                className="rounded border border-border bg-card px-3 py-2 text-sm text-foreground/80 hover:bg-muted/30"
              >
                {t('staff.refresh')}
              </button>
            </div>
          </div>

          <div className="mb-5 rounded border border-primary/20 bg-primary/5 p-4 text-sm text-primary">
            {t('staff.signInNote')}
          </div>

          {staffPermissionMessage && <p className="mb-4 text-sm text-success">{staffPermissionMessage}</p>}
          {staffPermissionError && <p className="mb-4 whitespace-pre-wrap text-sm text-destructive">{staffPermissionError}</p>}

          <div className="workspace-panel rounded-xl border border-border bg-card p-4">
            <h3 className="mb-3 text-lg font-medium text-foreground">{t('staff.profiles')}</h3>
            {staffProfiles.filter((profile) => profile.role !== "owner").length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('staff.noneFound')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-sm">
                  <thead className="bg-muted/30 text-left text-xs uppercase tracking-wide text-muted-foreground/80">
                    <tr>
                      <th className="px-3 py-2">{t('staff.colStaff')}</th>
                      <th className="px-3 py-2">{t('staff.colRole')}</th>
                      <th className="px-3 py-2">{t('staff.colActive')}</th>
                      <th className="px-3 py-2">{t('staff.colPermissionSummary')}</th>
                      <th className="px-3 py-2">{t('staff.colActions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {staffProfiles.filter((profile) => profile.role !== "owner").map((profile) => {
                      const draft = staffProfileDrafts[profile.id] ?? {
                        display_name: profile.display_name ?? "",
                        role: profile.role ?? "staff",
                        is_active: profile.is_active !== false,
                      };
                      const profilePermissions = staffPermissions.find(
                        (permission) => permission.profile_id === profile.id
                      );
                      const grantedSectionLabels = (profilePermissions?.granted_sections ?? [])
                        .flatMap((sectionId) => {
                          const grantLabel = labelForGrantKey(sectionId);
                          if (grantLabel === null) return [];
                          if (grantLabel) return [grantLabel];
                          return [navigationLabel(sectionId, navigationItems.find((item) => item.id === sectionId)?.label ?? sectionId, language)];
                        });
                      const permissionSummary = grantedSectionLabels;

                      return (
                        <tr key={profile.id}>
                          <td className="min-w-[220px] px-3 py-3">
                            <input
                              type="text"
                              value={draft.display_name}
                              onChange={(e) => updateStaffProfileDraft(profile.id, "display_name", e.target.value)}
                              placeholder={t('staff.displayName')}
                              className="w-full rounded border border-border px-3 py-2"
                            />
                            <div className="mt-1 text-xs text-muted-foreground/80">
                              {profile.login_id ? (
                                <span className="font-medium text-primary/80">{t('staff.profileId')}: {profile.login_id}</span>
                              ) : (
                                profile.email ?? t('staff.noEmail')
                              )}
                            </div>
                            {currentProfile?.id === profile.id && (
                              <div className="mt-1 text-xs font-medium text-primary">{t('staff.currentUser')}</div>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <select
                              value={draft.role}
                              onChange={(e) => updateStaffProfileDraft(profile.id, "role", e.target.value)}
                              className="rounded border border-border px-3 py-2"
                            >
                              {assignableRoles.map((role) => (
                                <option key={role.id} value={role.id}>{role.name}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-3 py-3">
                            <label className="inline-flex items-center gap-2 text-sm">
                              <input
                                type="checkbox"
                                checked={draft.is_active}
                                onChange={(e) => updateStaffProfileDraft(profile.id, "is_active", e.target.checked)}
                              />
                              <span>{draft.is_active ? t('staff.active') : t('staff.inactive')}</span>
                            </label>
                          </td>
                          <td className="min-w-[260px] px-3 py-3 text-xs text-muted-foreground">
                            {permissionSummary.length > 0 ? (
                              <span>{permissionSummary.join(", ")}</span>
                            ) : (
                              <span>{t('staff.noPermissions')}</span>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex flex-col gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedStaffProfileId(profile.id)}
                                className="rounded border border-primary px-3 py-2 text-xs text-primary hover:bg-primary/5"
                              >
                                {t('staff.editPermissions')}
                              </button>
                              <button
                                type="button"
                                onClick={() => saveStaffProfile(profile.id)}
                                className="rounded bg-primary px-3 py-2 text-xs text-white hover:bg-primary/90"
                              >
                                {t('staff.saveProfile')}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="mt-5 rounded border border-border bg-card p-4">
            <h3 className="mb-3 text-lg font-medium text-foreground">{t('staff.permissions')}</h3>
            <label className="flex max-w-xl flex-col gap-2 text-sm text-foreground/80">
              <span>{t('staff.selectStaffMember')}</span>
              <select
                value={selectedStaffProfileId}
                onChange={(e) => setSelectedStaffProfileId(e.target.value)}
                className="rounded border border-border px-3 py-2"
              >
                <option value="">{t('staff.selectStaff')}</option>
                {staffProfiles.filter((profile) => profile.role !== "owner").map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.display_name || profile.login_id || profile.email || profile.id}
                  </option>
                ))}
              </select>
            </label>
            {(() => {
              const selectedProfile = staffProfiles.find((profile) => profile.id === selectedStaffProfileId);
              // Payment action toggles, grouped per kind. An action is only
              // effective with its section ticked (the gate needs section +
              // boolean); the Supplier Ledger section counts as the supplier
              // section, matching the gate.
              const paymentActionGroups: Array<{
                label: string;
                sectionOn: boolean;
                keys: StaffPaymentActionKey[];
              }> = [
                {
                  label: navigationLabel("customer-payments", "Customer Payments", language),
                  sectionOn: staffSectionDraft.includes("customer-payments"),
                  keys: [
                    "can_create_customer_payments",
                    "can_edit_customer_payments",
                    "can_void_customer_payments",
                  ],
                },
                {
                  label: navigationLabel("supplier-payments", "Supplier Payments", language),
                  sectionOn:
                    staffSectionDraft.includes("supplier-payments") ||
                    staffSectionDraft.includes("supplier-ledger"),
                  keys: [
                    "can_create_supplier_payments",
                    "can_edit_supplier_payments",
                    "can_void_supplier_payments",
                  ],
                },
              ];
              const paymentActionLabel: Record<StaffPaymentActionKey, string> = {
                can_create_customer_payments: t('staff.paymentActionCreate'),
                can_edit_customer_payments: t('common.edit'),
                can_void_customer_payments: t('staff.paymentActionVoid'),
                can_create_supplier_payments: t('staff.paymentActionCreate'),
                can_edit_supplier_payments: t('common.edit'),
                can_void_supplier_payments: t('staff.paymentActionVoid'),
              };
              const showPaymentActions = paymentActionGroups.some((group) => group.sectionOn);

              if (!selectedProfile || selectedProfile.role === "owner") {
                return <p className="mt-4 text-sm text-muted-foreground">{t('staff.selectToEdit')}</p>;
              }

              // Dirty-guard (S2.0): Save stays disabled until the draft
              // actually differs from the saved row, so an unchanged row
              // can never be silently rewritten (legacy booleans included).
              const savedPermission = staffPermissions.find(
                (permission) => permission.profile_id === selectedProfile.id
              );
              const normalizeSections = (sections: string[]) =>
                [...new Set(configureSalesTools(sections.filter(Boolean)))].filter(
                  (id) => sections.includes("sales") || !id.startsWith("sales:")
                );
              const draftSections = normalizeSections(staffSectionDraft);
              const savedSections = normalizeSections(savedPermission?.granted_sections ?? []);
              const sectionsDirty =
                draftSections.length !== savedSections.length ||
                draftSections.some((id) => !savedSections.includes(id));
              const paymentDirty = staffPaymentActionKeys.some(
                (key) => staffPaymentActionsDraft[key] !== (savedPermission?.[key] ?? false)
              );
              const permissionsDirty = sectionsDirty || paymentDirty;

              return (
                <div className="mt-4">
                  <div className="mb-4 rounded border border-border bg-muted/30 p-4 text-sm text-foreground/80">
                    <p className="font-medium text-foreground">{t('staff.sections')}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t('staff.sectionsHint')}
                    </p>
                  </div>

                  <EffectiveAccess
                    role={selectedProfile.role}
                    grantedSections={staffPermissions.find((permission) => permission.profile_id === selectedProfile.id)?.granted_sections ?? []}
                    legacy={(staffPermissions.find((permission) => permission.profile_id === selectedProfile.id) as unknown as Record<string, unknown> | undefined) ?? null}
                    canCreateSales={staffPermissions.find((permission) => permission.profile_id === selectedProfile.id)?.can_create_sales}
                  />
                  <div className="grid gap-4 lg:grid-cols-2">
                    {sectionPermissionGroups.map((group) => {
                      const checkedCount = group.sections.filter((section) =>
                        staffSectionDraft.includes(section.id)
                      ).length;
                      const groupAllChecked = checkedCount === group.sections.length;
                      const groupSomeChecked = checkedCount > 0 && !groupAllChecked;
                      return (
                        <div key={group.group} className="rounded border border-border bg-muted/30 p-3">
                          <label className="flex items-center gap-2 border-b border-border pb-2 text-sm font-medium text-foreground">
                            <input
                              type="checkbox"
                              checked={groupAllChecked}
                              ref={(el) => {
                                if (el) el.indeterminate = groupSomeChecked;
                              }}
                              onChange={(e) => {
                                setStaffSectionDraft((current) => {
                                  const withoutGroup = current.filter(
                                    (id) => !group.sections.some((section) => section.id === id)
                                  );
                                  return e.target.checked
                                    ? [...withoutGroup, ...group.sections.map((section) => section.id)]
                                    : withoutGroup;
                                });
                              }}
                              className="accent-primary"
                            />
                            <span>{group.group}</span>
                            <span className="ml-auto text-xs text-muted-foreground">
                              {checkedCount}/{group.sections.length}
                            </span>
                          </label>
                          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                            {group.sections.map((section) => (
                              <label key={section.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm text-foreground/80 hover:bg-muted/50">
                                <input
                                  type="checkbox"
                                  checked={staffSectionDraft.includes(section.id)}
                                  onChange={(e) =>
                                    setStaffSectionDraft((current) =>
                                      e.target.checked
                                        ? [...current, section.id]
                                        : current.filter((id) => id !== section.id)
                                    )
                                  }
                                  className="accent-primary"
                                />
                                <span>{section.label}</span>
                              </label>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {staffSectionDraft.includes("sales") && <fieldset className="mt-4 rounded border border-border p-4">
                    <legend className="px-2 font-medium">{t('staff.salesAccess')}</legend>
                    <p className="mb-3 text-sm text-muted-foreground">{t('staff.salesAccessHint')}</p>
                    <div className="grid gap-3 sm:grid-cols-2">{salesTools.map(tool => <label key={tool.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={configureSalesTools(staffSectionDraft).includes(`sales:${tool.id}`)} onChange={event => setStaffSectionDraft(current => {
                        const grants = configureSalesTools(current).filter(id => id !== `sales:${tool.id}`);
                        return event.target.checked ? [...grants, `sales:${tool.id}`] : grants;
                      })} />{tool.label}
                    </label>)}</div>
                  </fieldset>}

                  {showPaymentActions && <fieldset className="mt-4 rounded border border-border p-4">
                    <legend className="px-2 font-medium">{t('staff.paymentActions')}</legend>
                    <p className="mb-3 text-sm text-muted-foreground">{t('staff.paymentActionsHint')}</p>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {paymentActionGroups.map((group) => (
                        <div key={group.label} className="rounded border border-border bg-muted/30 p-3">
                          <p className="mb-2 text-sm font-medium text-foreground">{group.label}</p>
                          {group.keys.map((key) => (
                            <label key={key} className="flex min-h-11 items-center gap-2 rounded px-2 py-1.5 text-sm text-foreground/80 hover:bg-muted/50">
                              <input
                                type="checkbox"
                                checked={group.sectionOn && staffPaymentActionsDraft[key]}
                                disabled={!group.sectionOn}
                                onChange={(e) =>
                                  setStaffPaymentActionsDraft((current) => ({ ...current, [key]: e.target.checked }))
                                }
                                className="accent-primary"
                              />
                              <span>{paymentActionLabel[key]}</span>
                            </label>
                          ))}
                        </div>
                      ))}
                    </div>
                  </fieldset>}

                  <button
                    type="button"
                    onClick={saveStaffPermissions}
                    disabled={!permissionsDirty}
                    className="mt-4 rounded bg-primary px-4 py-2 text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {t('staff.savePermissions')}
                  </button>
                </div>
              );
            })()}
          </div>
        </section>
        )}

        {activeSectionAllowed && activeSection === "market-intelligence" && (
        <section className="workspace-section report-screen">
          <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-2xl font-semibold text-foreground">{t('mi.title')}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {t('mi.subtitle')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                fetchMarketNewsSources(currentOrganizationId);
                fetchMarketIntelligenceItems(currentOrganizationId);
                fetchMarketImportQueueItems(currentOrganizationId);
                fetchMarketAiAnalyses(currentOrganizationId);
              }}
              className="rounded border border-border bg-card px-3 py-2 text-sm text-foreground/80 hover:bg-muted/30"
            >{t('page.jsxRefreshMarketData')}</button>
          </div>

          <div className="mb-5 rounded border border-warning/20 bg-warning/5 p-4 text-sm text-warning-text/90">
            This is an owner-reviewed advisory dashboard. Aankh does not fetch live news or scrape websites automatically.
            AI analysis can be wrong. Use it as advisory support, not automatic decision-making.
          </div>

          {marketIntelligenceMessage && (
            <p className="mb-4 rounded border border-success/20 bg-success/5 px-3 py-2 text-sm text-success">
              {marketIntelligenceMessage}
            </p>
          )}
          {marketIntelligenceError && (
            <p className="mb-4 whitespace-pre-wrap rounded border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive/90">
              {marketIntelligenceError}
            </p>
          )}
          {marketAiAnalysisMessage && (
            <p className="mb-4 rounded border border-success/20 bg-success/5 px-3 py-2 text-sm text-success">
              {marketAiAnalysisMessage}
            </p>
          )}
          {marketAiAnalysisError && (
            <p className="mb-4 whitespace-pre-wrap rounded border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive/90">
              {marketAiAnalysisError}
            </p>
          )}

          <div className="report-card rounded-xl border border-border bg-card p-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <h3 className="text-lg font-semibold text-foreground">{t('mi.summary')}</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Professional advisory output for executive summary, business impact, risk, opportunity, owner actions, and health impact.
                </p>
              </div>
              <div className="report-card rounded-xl border border-border bg-card p-3 text-sm text-warning-text">
                <div className="font-medium">{t('mi.highRiskAlerts')}</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">{marketV2Summary.highRisk}</div>
              </div>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded border border-success/20 bg-card p-3">
                <div className="text-sm text-success">{t('mi.activeItems')}</div>
                <div className="mt-1 text-2xl font-semibold text-success/90">{marketIntelligenceSummary.active}</div>
              </div>
              <div className="rounded border border-success/20 bg-card p-3">
                <div className="text-sm text-success">{t('page.jsxHighCritical')}</div>
                <div className="mt-1 text-2xl font-semibold text-success/90">{marketIntelligenceSummary.highCritical}</div>
              </div>
              <div className="rounded border border-success/20 bg-card p-3">
                <div className="text-sm text-success">{t('mi.highOpportunityAlerts')}</div>
                <div className="mt-1 text-2xl font-semibold text-success/90">{marketV2Summary.highOpportunity}</div>
              </div>
              <div className="rounded border border-success/20 bg-card p-3">
                <div className="text-sm text-success">{t('mi.itemsRequiringAttention')}</div>
                <div className="mt-1 text-2xl font-semibold text-success/90">{marketV2Summary.requiringAttention}</div>
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {marketIntelligenceTabOptions.map((tab) => (
              <button
                key={tab.value}
                type="button"
                aria-pressed={marketIntelligenceTab === tab.value}
                onClick={() => setMarketIntelligenceTab(tab.value)}
                className={`rounded-full border px-3 py-1.5 text-sm ${
                  marketIntelligenceTab === tab.value
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground/80 hover:bg-muted/30"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="mt-4 grid gap-2 lg:grid-cols-6">
            <input
              type="search"
              value={marketIntelligenceSearch}
              onChange={(e) => setMarketIntelligenceSearch(e.target.value)}
              placeholder={t('page.searchAdvisory')}
              className="rounded border border-border px-3 py-2 text-sm"
            />
            <select value={marketIntelligenceRiskFilter} onChange={(e) => setMarketIntelligenceRiskFilter(e.target.value)} className="rounded border border-border px-3 py-2 text-sm">
              <option value="all">{t('page.jsxAllRiskLevels')}</option>
              <option value="70">{t('page.jsxRisk70')}</option>
              <option value="50">{t('page.jsxRisk50')}</option>
            </select>
            <select value={marketIntelligenceOpportunityFilter} onChange={(e) => setMarketIntelligenceOpportunityFilter(e.target.value)} className="rounded border border-border px-3 py-2 text-sm">
              <option value="all">{t('page.jsxAllOppLevels')}</option>
              <option value="70">{t('page.jsxOpp70')}</option>
              <option value="50">{t('page.jsxOpp50')}</option>
            </select>
            <select value={marketIntelligenceUrgencyFilter} onChange={(e) => setMarketIntelligenceUrgencyFilter(e.target.value)} className="rounded border border-border px-3 py-2 text-sm">
              <option value="all">{t('page.filterAllUrgencies')}</option>
              {marketUrgencyOptions.map((option) => (
                <option key={option} value={option}>{urgencyLabelByValue[option] ?? option}</option>
              ))}
            </select>
            <select value={marketIntelligenceAreaFilter} onChange={(e) => setMarketIntelligenceAreaFilter(e.target.value)} className="rounded border border-border px-3 py-2 text-sm">
              <option value="all">{t('page.filterAllAreas')}</option>
              {marketBusinessAreaOptions.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
            <select value={marketIntelligenceSourceFilter} onChange={(e) => setMarketIntelligenceSourceFilter(e.target.value)} className="rounded border border-border px-3 py-2 text-sm">
              <option value="all">{t('page.jsxAllSources')}</option>
              {marketSourceOptions.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </div>

          <div className="mt-5 rounded border border-primary/20 bg-card p-4">
            <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <h3 className="text-lg font-medium text-foreground">{t('mi.importQueue')}</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Paste market news links, supplier updates, policy notes, or raw market observations here. Review them before converting into intelligence items.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs sm:min-w-[260px]">
                <div className="rounded border border-primary/20 bg-primary/5 p-2">
                  <div className="text-primary">{t('page.jsxPending')}</div>
                  <div className="text-lg font-semibold text-primary/90">{marketImportQueueSummary.pending}</div>
                </div>
                <div className="rounded border border-primary/20 bg-primary/5 p-2">
                  <div className="text-primary">{t('page.jsxReviewing')}</div>
                  <div className="text-lg font-semibold text-primary/90">{marketImportQueueSummary.reviewing}</div>
                </div>
              </div>
            </div>
            <div className="mt-3 rounded border border-warning/20 bg-warning/5 px-3 py-2 text-sm text-warning-text/90">
              This queue is owner-controlled. Aankh does not fetch websites, scrape pages, or save intelligence items automatically.
            </div>

            {marketImportQueueMessage && (
              <p className="mt-3 rounded border border-success/20 bg-success/5 px-3 py-2 text-sm text-success">
                {marketImportQueueMessage}
              </p>
            )}
            {marketImportQueueError && (
              <p className="mt-3 whitespace-pre-wrap rounded border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive/90">
                {marketImportQueueError}
              </p>
            )}

            <form onSubmit={createMarketImportQueueItem} className="mt-4 rounded border border-border bg-muted/30 p-4">
              <h4 className="text-base font-medium text-foreground">{t('page.jsxAddImportQueueItem')}</h4>
              <div className="mt-3 flex flex-wrap gap-2">
                {marketImportQueueExampleChips.map((example) => (
                  <button
                    key={example.raw_title}
                    type="button"
                    onClick={() => fillMarketImportExample(example)}
                    className="rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-xs text-primary hover:bg-primary/10"
                  >
                    {example.raw_title}
                  </button>
                ))}
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxSourceName')}</span>
                  <input value={marketImportSourceName} onChange={(e) => setMarketImportSourceName(e.target.value)} className="rounded border border-border px-3 py-2" />
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxSourceUrl')}</span>
                  <input value={marketImportSourceUrl} onChange={(e) => setMarketImportSourceUrl(e.target.value)} className="rounded border border-border px-3 py-2" />
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxRawTitle')}</span>
                  <input value={marketImportRawTitle} onChange={(e) => setMarketImportRawTitle(e.target.value)} className="rounded border border-border px-3 py-2" />
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxSuggestedMarketCategory')}</span>
                  <select value={marketImportSuggestedCategory} onChange={(e) => setMarketImportSuggestedCategory(e.target.value)} className="rounded border border-border px-3 py-2">
                    <option value="">{t('page.marketNotSuggested')}</option>
                    {marketCategoryOptionsT.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80 sm:col-span-2">
                  <span>{t('page.jsxRawSummary')}</span>
                  <textarea value={marketImportRawSummary} onChange={(e) => setMarketImportRawSummary(e.target.value)} rows={2} className="rounded border border-border px-3 py-2" />
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80 sm:col-span-2">
                  <span>{t('page.jsxRawTextNotes')}</span>
                  <textarea value={marketImportRawText} onChange={(e) => setMarketImportRawText(e.target.value)} rows={3} className="rounded border border-border px-3 py-2" />
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxSuggestedImpactDirection')}</span>
                  <select value={marketImportSuggestedImpactDirection} onChange={(e) => setMarketImportSuggestedImpactDirection(e.target.value)} className="rounded border border-border px-3 py-2">
                    <option value="">{t('page.marketNotSuggested')}</option>
                    {marketImpactDirectionOptionsT.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxSuggestedImpactLevel')}</span>
                  <select value={marketImportSuggestedImpactLevel} onChange={(e) => setMarketImportSuggestedImpactLevel(e.target.value)} className="rounded border border-border px-3 py-2">
                    <option value="">{t('page.marketNotSuggested')}</option>
                    {marketImpactLevelOptionsT.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxSuggestedConfidence')}</span>
                  <select value={marketImportSuggestedConfidenceLevel} onChange={(e) => setMarketImportSuggestedConfidenceLevel(e.target.value)} className="rounded border border-border px-3 py-2">
                    <option value="">{t('page.marketNotSuggested')}</option>
                    {marketConfidenceOptionsT.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxSuggestedAffectedArea')}</span>
                  <select value={marketImportSuggestedAffectedArea} onChange={(e) => setMarketImportSuggestedAffectedArea(e.target.value)} className="rounded border border-border px-3 py-2">
                    <option value="">{t('page.marketNotSuggested')}</option>
                    {marketAffectedAreaOptions.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80 sm:col-span-2">
                  <span>{t('page.jsxSuggestedAction')}</span>
                  <textarea value={marketImportSuggestedAction} onChange={(e) => setMarketImportSuggestedAction(e.target.value)} rows={2} className="rounded border border-border px-3 py-2" />
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80 sm:col-span-2">
                  <span>{t('page.jsxInternalNotes')}</span>
                  <textarea value={marketImportNotes} onChange={(e) => setMarketImportNotes(e.target.value)} rows={2} className="rounded border border-border px-3 py-2" />
                </label>
              </div>
              <button type="submit" className="mt-4 rounded bg-primary px-4 py-2 text-sm text-white hover:bg-primary/90">{t('page.jsxAddToImportQueue')}</button>
            </form>

            <div className="mt-5 rounded border border-border bg-muted/30 p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                <div>
                  <h4 className="text-base font-medium text-foreground">{t('page.jsxQueuedImports')}</h4>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t('page.showingQueued').replace('{shown}', String(filteredMarketImportQueueItems.length)).replace('{total}', String(marketImportQueueItems.length))}
                  </p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:min-w-[420px]">
                  <input
                    type="search"
                    value={marketImportQueueSearch}
                    onChange={(e) => setMarketImportQueueSearch(e.target.value)}
                    placeholder={t('page.searchQueue')}
                    className="rounded border border-border px-3 py-2 text-sm"
                  />
                  <select value={marketImportQueueStatusFilter} onChange={(e) => setMarketImportQueueStatusFilter(e.target.value)} className="rounded border border-border px-3 py-2 text-sm">
                    <option value="all">{t('page.jsxAllStatuses')}</option>
                    <option value="pending">{t('page.jsxPending')}</option>
                    <option value="reviewing">{t('page.jsxReviewing')}</option>
                    <option value="converted">{t('page.jsxConverted')}</option>
                    <option value="ignored">{t('page.jsxIgnored')}</option>
                  </select>
                </div>
              </div>
              <div className="mt-4 space-y-3">
                {filteredMarketImportQueueItems.length === 0 ? (
                  <p className="rounded border border-border bg-card px-3 py-3 text-sm text-muted-foreground">{t('page.jsxNoQueueMatch')}</p>
                ) : (
                  filteredMarketImportQueueItems.map((item) => (
                    <div key={item.id} className="workspace-panel rounded-xl border border-border bg-card p-4">
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                        <div>
                          <div className="flex flex-wrap gap-2">
                            <span className="rounded bg-primary/10 px-2 py-1 text-xs font-medium text-primary">
                              {item.review_status}
                            </span>
                            {item.suggested_market_category && (
                              <span className="rounded bg-muted px-2 py-1 text-xs font-medium text-foreground/80">
                                {getMarketLabel(marketCategoryOptionsT, item.suggested_market_category)}
                              </span>
                            )}
                            {item.suggested_impact_direction && (
                              <span className="rounded bg-warning/10 px-2 py-1 text-xs font-medium text-warning-text">
                                {getMarketLabel(marketImpactDirectionOptionsT, item.suggested_impact_direction)}
                              </span>
                            )}
                          </div>
                          <h5 className="mt-2 text-sm font-semibold text-foreground">{item.raw_title || t('page.untitledImport')}</h5>
                          <div className="mt-1 text-xs text-muted-foreground">
                            {t('page.lblSource')} {item.source_name || t('page.manualNote')} · Created: {formatDateTime(item.created_at)}
                          </div>
                          {item.source_url && <div className="mt-1 break-all text-xs text-primary">{item.source_url}</div>}
                          {item.raw_summary && <p className="mt-2 text-sm text-foreground/80">{item.raw_summary}</p>}
                          {item.raw_text && (
                            <p className="mt-2 text-xs text-muted-foreground">
                              {item.raw_text.length > 220 ? `${item.raw_text.slice(0, 220)}...` : item.raw_text}
                            </p>
                          )}
                          <div className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
                            <div>{t('page.impactLabel')} {getMarketLabel(marketImpactLevelOptionsT, item.suggested_impact_level)}</div>
                            <div>{t('page.confidenceLabel')} {getMarketLabel(marketConfidenceOptionsT, item.suggested_confidence_level)}</div>
                            <div>{t('page.lblAffectedArea')} {getMarketLabel(marketAffectedAreaOptions, item.suggested_affected_area)}</div>
                            <div>{t('page.lblConvertedItem')} {item.converted_intelligence_item_id ?? "-"}</div>
                            <div>{t('page.lblReviewed')} {formatDateTime(item.reviewed_at)}</div>
                            <div>{t('page.lblUpdated')} {formatDateTime(item.updated_at)}</div>
                          </div>
                          {item.suggested_action && (
                            <div className="mt-2 rounded border border-success/20 bg-success/5 px-3 py-2 text-sm text-success/80">
                              {t('page.lblSuggestedAction')} {item.suggested_action}
                            </div>
                          )}
                          {item.notes && <div className="mt-2 text-xs text-muted-foreground">{t('buy.notesPrefix')} {item.notes}</div>}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => analyzeMarketImportQueueItem(item)}
                            disabled={marketAiAnalysisLoadingId === `queue-${item.id}` || item.review_status === "converted"}
                            className="rounded border border-primary bg-card px-3 py-2 text-xs text-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground"
                          >
                            {marketAiAnalysisLoadingId === `queue-${item.id}` ? "Analyzing..." : t('page.analyzeWithAi')}
                          </button>
                          <button
                            type="button"
                            onClick={() => updateMarketImportQueueStatus(item, "reviewing")}
                            disabled={item.review_status === "reviewing" || item.review_status === "converted"}
                            className="rounded border border-primary bg-card px-3 py-2 text-xs text-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground"
                          >{t('page.jsxMarkReviewing')}</button>
                          <button
                            type="button"
                            onClick={() => updateMarketImportQueueStatus(item, "ignored")}
                            disabled={item.review_status === "ignored" || item.review_status === "converted"}
                            className="rounded border border-muted-foreground bg-card px-3 py-2 text-xs text-foreground/80 hover:bg-muted disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground"
                          >{t('page.jsxIgnore')}</button>
                          <button
                            type="button"
                            onClick={() => updateMarketImportQueueStatus(item, "pending")}
                            disabled={item.review_status === "pending" || item.review_status === "converted"}
                            className="rounded border border-warning bg-card px-3 py-2 text-xs text-warning-text hover:bg-warning/5 disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground"
                          >{t('page.jsxReopenPending')}</button>
                          <button
                            type="button"
                            onClick={() => convertMarketImportQueueItem(item)}
                            disabled={item.review_status === "converted"}
                            className="rounded bg-success px-3 py-2 text-xs text-white hover:bg-success/90 disabled:cursor-not-allowed disabled:bg-muted"
                          >{t('page.jsxConvertItem')}</button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="mt-5 rounded border border-primary/20 bg-card p-4">
            <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <h3 className="text-lg font-medium text-foreground">{t('page.jsxAiAnalysisReviews')}</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  AI analysis is advisory. Owner should review before taking action.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs sm:min-w-[300px]">
                <div className="rounded border border-primary/20 bg-primary/5 p-2">
                  <div className="text-primary">{t('page.jsxDraft')}</div>
                  <div className="text-lg font-semibold text-primary/90">{marketAiAnalysisSummary.draft}</div>
                </div>
                <div className="rounded border border-primary/20 bg-primary/5 p-2">
                  <div className="text-primary">{t('page.jsxHigh')}</div>
                  <div className="text-lg font-semibold text-primary/90">{marketAiAnalysisSummary.high}</div>
                </div>
                <div className="rounded border border-primary/20 bg-primary/5 p-2">
                  <div className="text-primary">{t('page.jsxCritical')}</div>
                  <div className="text-lg font-semibold text-primary/90">{marketAiAnalysisSummary.critical}</div>
                </div>
              </div>
            </div>
            <div className="mt-3 rounded border border-warning/20 bg-warning/5 px-3 py-2 text-sm text-warning-text/90">
              AI analysis can be wrong. Use it as advisory support, not automatic decision-making.
            </div>
            <div className="mt-4 space-y-3">
              {marketAiAnalyses.length === 0 ? (
                <p className="rounded border border-border bg-muted/30 px-3 py-3 text-sm text-muted-foreground">
                  No AI analyses created yet. Use Analyze with AI on an import queue item or market intelligence item.
                </p>
              ) : (
                marketAiAnalyses.map((analysis) => (
                  <div key={analysis.id} className="rounded border border-primary/10 bg-primary/5 p-4">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div>
                        <div className="flex flex-wrap gap-2">
                          <span className="rounded bg-primary px-2 py-1 text-xs font-medium text-white">
                            {analysis.review_status}
                          </span>
                          <span className="rounded bg-card px-2 py-1 text-xs font-medium text-primary">
                            {getMarketLabel(marketCategoryOptionsT, analysis.ai_market_category)}
                          </span>
                          <span className="rounded bg-warning/10 px-2 py-1 text-xs font-medium text-warning-text">
                            {getMarketLabel(marketImpactDirectionOptionsT, analysis.ai_impact_direction)}
                          </span>
                          <span className="rounded bg-primary/10 px-2 py-1 text-xs font-medium text-primary">
                            {getMarketLabel(marketImpactLevelOptionsT, analysis.ai_impact_level)}
                          </span>
                        </div>
                        <h4 className="mt-2 text-base font-semibold text-foreground">
                          {analysis.input_title || analysis.ai_summary || t('page.aiMarketAnalysisFallback')}
                        </h4>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {t('page.lblSource')} {analysis.input_source_name || t('page.manualNote')} - Created: {formatDateTime(analysis.created_at)}
                        </div>
                        {analysis.input_source_url && <div className="mt-1 break-all text-xs text-primary">{analysis.input_source_url}</div>}
                        {analysis.ai_summary && <p className="mt-2 text-sm text-foreground">{analysis.ai_summary}</p>}
                        {analysis.ai_reasoning && (
                          <div className="mt-2 rounded border border-primary/10 bg-card px-3 py-2 text-sm text-foreground/80">
                            {t('page.reasoningLabel')} {analysis.ai_reasoning}
                          </div>
                        )}
                        <div className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
                          {analysis.ai_confidence_level && (
                            <div>{t('page.confidenceLabel')} {getMarketLabel(marketConfidenceOptionsT, analysis.ai_confidence_level)}</div>
                          )}
                          <div>{t('page.lblAffectedArea')} {getMarketLabel(marketAffectedAreaOptions, analysis.ai_affected_area)}</div>
                          <div>{t('page.lblReviewed')} {formatDateTime(analysis.reviewed_at)}</div>
                          <div>{t('page.lblImportQueue')} {analysis.market_import_queue_id ?? "-"}</div>
                          <div>{t('page.lblMarketItem')} {analysis.market_intelligence_item_id ?? "-"}</div>
                          <div>{t('page.lblConvertedItem')} {analysis.converted_intelligence_item_id ?? "-"}</div>
                        </div>
                        {analysis.ai_suggested_action && (
                          <div className="mt-2 rounded border border-success/20 bg-success/5 px-3 py-2 text-sm text-success/80">
                            {t('page.lblSuggestedAction')} {analysis.ai_suggested_action}
                          </div>
                        )}
                        {analysis.ai_risks && <div className="mt-2 text-xs text-destructive">{t('page.risksLabel')} {analysis.ai_risks}</div>}
                        {analysis.ai_owner_questions && <div className="mt-1 text-xs text-foreground/80">{t('page.ownerQuestionsLabel')} {analysis.ai_owner_questions}</div>}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => convertMarketAiAnalysisToIntelligenceItem(analysis)}
                          disabled={analysis.review_status === "converted"}
                          className="rounded bg-success px-3 py-2 text-xs text-white hover:bg-success/90 disabled:cursor-not-allowed disabled:bg-muted"
                        >{t('page.jsxUseAsIntelligenceItem')}</button>
                        <button
                          type="button"
                          onClick={() => updateMarketAiAnalysisStatus(analysis, "reviewed")}
                          disabled={analysis.review_status === "reviewed" || analysis.review_status === "converted"}
                          className="rounded border border-ring bg-card px-3 py-2 text-xs text-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground"
                        >{t('page.jsxMarkReviewed')}</button>
                        <button
                          type="button"
                          onClick={() => updateMarketAiAnalysisStatus(analysis, "ignored")}
                          disabled={analysis.review_status === "ignored" || analysis.review_status === "converted"}
                          className="rounded border border-muted-foreground bg-card px-3 py-2 text-xs text-foreground/80 hover:bg-muted disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground"
                        >{t('page.jsxIgnore')}</button>
                        <button
                          type="button"
                          onClick={() => updateMarketAiAnalysisStatus(analysis, "draft")}
                          disabled={analysis.review_status === "draft" || analysis.review_status === "converted"}
                          className="rounded border border-primary bg-card px-3 py-2 text-xs text-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground"
                        >{t('page.jsxReopenDraft')}</button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-[2fr_1fr]">
            <form id="market-intelligence-item-form" onSubmit={createMarketIntelligenceItem} className="workspace-panel rounded-xl border border-border bg-card p-4">
              <h3 className="text-lg font-medium text-foreground">{t('page.jsxAddIntelligenceItem')}</h3>
              {selectedAiAnalysisId && (
                <p className="mt-2 rounded border border-primary/20 bg-primary/5 px-3 py-2 text-sm text-primary">
                  This form is prefilled from an AI analysis. Review details before saving.
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                {marketIntelligenceExampleChips.map((example) => (
                  <button
                    key={example.title}
                    type="button"
                    onClick={() => fillMarketExample(example)}
                    className="rounded-full border border-success/20 bg-success/5 px-3 py-1 text-xs text-success/90 hover:bg-success/10"
                  >
                    {example.title}
                  </button>
                ))}
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxTitleHdr')}</span>
                  <input value={marketTitle} onChange={(e) => setMarketTitle(e.target.value)} className="rounded border border-border px-3 py-2" required />
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxSourceName')}</span>
                  <input value={marketSourceName} onChange={(e) => setMarketSourceName(e.target.value)} className="rounded border border-border px-3 py-2" />
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80 sm:col-span-2">
                  <span>{t('page.jsxSummary')}</span>
                  <textarea value={marketSummary} onChange={(e) => setMarketSummary(e.target.value)} rows={3} className="rounded border border-border px-3 py-2" />
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxSourceUrl')}</span>
                  <input value={marketSourceUrl} onChange={(e) => setMarketSourceUrl(e.target.value)} className="rounded border border-border px-3 py-2" />
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxMarketCategory')}</span>
                  <select value={marketCategory} onChange={(e) => setMarketCategory(e.target.value)} className="rounded border border-border px-3 py-2" required>
                    <option value="">{t('page.jsxSelectCategory')}</option>
                    {marketCategoryOptionsT.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxRelatedProductCategory')}</span>
                  <select value={marketRelatedProductCategory} onChange={(e) => setMarketRelatedProductCategory(e.target.value)} className="rounded border border-border px-3 py-2">
                    <option value="">{t('page.jsxNone')}</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.name}>{category.name}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxRelatedProduct')}</span>
                  <select value={marketRelatedProductId} onChange={(e) => setMarketRelatedProductId(e.target.value)} className="rounded border border-border px-3 py-2">
                    <option value="">{t('page.jsxNone')}</option>
                    {activeProducts.map((product) => (
                      <option key={product.id} value={product.id}>{product.name}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxImpactDirection')}</span>
                  <select value={marketImpactDirection} onChange={(e) => setMarketImpactDirection(e.target.value)} className="rounded border border-border px-3 py-2" required>
                    <option value="">{t('page.jsxSelectDirection')}</option>
                    {marketImpactDirectionOptionsT.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxImpactLevel')}</span>
                  <select value={marketImpactLevel} onChange={(e) => setMarketImpactLevel(e.target.value)} className="rounded border border-border px-3 py-2" required>
                    <option value="">{t('page.jsxSelectLevel')}</option>
                    {marketImpactLevelOptionsT.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxConfidenceLevel')}</span>
                  <select value={marketConfidenceLevel} onChange={(e) => setMarketConfidenceLevel(e.target.value)} className="rounded border border-border px-3 py-2" required>
                    <option value="">{t('page.jsxSelectConfidence')}</option>
                    {marketConfidenceOptionsT.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxAffectedArea')}</span>
                  <select value={marketAffectedArea} onChange={(e) => setMarketAffectedArea(e.target.value)} className="rounded border border-border px-3 py-2" required>
                    <option value="">{t('page.jsxSelectArea')}</option>
                    {marketAffectedAreaOptions.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxNewsDate')}</span>
                  <input type="date" value={marketNewsDate} onChange={(e) => setMarketNewsDate(e.target.value)} className="rounded border border-border px-3 py-2" />
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxStatusHdr')}</span>
                  <select value={marketStatus} onChange={(e) => setMarketStatus(e.target.value)} className="rounded border border-border px-3 py-2">
                    {marketIntelligenceStatusOptionsT.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-foreground/80 sm:col-span-2">
                  <span>{t('page.jsxSuggestedAction')}</span>
                  <textarea value={marketSuggestedAction} onChange={(e) => setMarketSuggestedAction(e.target.value)} rows={2} className="rounded border border-border px-3 py-2" />
                </label>
              </div>
              <button type="submit" className="mt-4 rounded bg-success px-4 py-2 text-sm text-white hover:bg-success/90">{t('page.jsxSaveIntelligenceItem')}</button>
            </form>

            <div className="space-y-5">
              <form onSubmit={createMarketNewsSource} className="workspace-panel rounded-xl border border-border bg-card p-4">
                <h3 className="text-lg font-medium text-foreground">{t('page.jsxAddNewsSource')}</h3>
                <div className="mt-4 space-y-3">
                  <label className="flex flex-col gap-1 text-sm text-foreground/80">
                    <span>{t('page.jsxSourceName')}</span>
                    <input value={marketNewsSourceName} onChange={(e) => setMarketNewsSourceName(e.target.value)} className="rounded border border-border px-3 py-2" required />
                  </label>
                  <label className="flex flex-col gap-1 text-sm text-foreground/80">
                    <span>{t('page.jsxSourceType')}</span>
                    <input value={marketNewsSourceType} onChange={(e) => setMarketNewsSourceType(e.target.value)} placeholder="newspaper, government, market, supplier" className="rounded border border-border px-3 py-2" required />
                  </label>
                  <label className="flex flex-col gap-1 text-sm text-foreground/80">
                    <span>{t('page.jsxSourceUrl')}</span>
                    <input value={marketNewsSourceUrl} onChange={(e) => setMarketNewsSourceUrl(e.target.value)} className="rounded border border-border px-3 py-2" />
                  </label>
                  <label className="flex flex-col gap-1 text-sm text-foreground/80">
                    <span>{t('page.jsxCountry')}</span>
                    <input value={marketNewsSourceCountry} onChange={(e) => setMarketNewsSourceCountry(e.target.value)} className="rounded border border-border px-3 py-2" />
                  </label>
                  <label className="flex items-center gap-2 text-sm text-foreground/80">
                    <input type="checkbox" checked={marketNewsSourceIsActive} onChange={(e) => setMarketNewsSourceIsActive(e.target.checked)} />
                    {t('page.jsxActive')}
                  </label>
                </div>
                <button type="submit" className="mt-4 rounded bg-foreground px-4 py-2 text-sm text-white hover:bg-foreground/80">{t('page.jsxSaveNewsSource')}</button>
              </form>

              <div className="workspace-panel rounded-xl border border-border bg-card p-4">
                <h3 className="text-lg font-medium text-foreground">{t('page.jsxNewsSources')}</h3>
                <div className="mt-3 space-y-2">
                  {marketNewsSources.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('page.jsxNoManualSources')}</p>
                  ) : (
                    marketNewsSources.map((source) => (
                      <div key={source.id} className="rounded border border-border bg-muted/30 p-3 text-sm">
                        <div className="font-medium text-foreground">{source.source_name}</div>
                        <div className="text-muted-foreground">{source.source_type} · {source.country ?? "Pakistan"} · {source.is_active ? "Active" : "Inactive"}</div>
                        {source.source_url && <div className="break-all text-xs text-primary">{source.source_url}</div>}
                        <button
                          type="button"
                          onClick={() => deleteMarketNewsSource(source)}
                          className="mt-2 rounded border border-destructive/30 bg-card px-2 py-1 text-xs text-destructive hover:bg-destructive/5"
                        >{t('page.jsxDeleteSource')}</button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5 rounded border border-border bg-card p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h3 className="text-lg font-medium text-foreground">{t('page.jsxIntelligenceFeed')}</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t('page.showingAdvisory').replace('{shown}', String(filteredMarketAdvisoryItems.length)).replace('{total}', String(marketAdvisoryItems.length))}
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              {filteredMarketAdvisoryItems.length === 0 ? (
                <p className="rounded border border-border bg-muted/30 px-3 py-3 text-sm text-muted-foreground">
                  No market intelligence items match the current filters.
                </p>
              ) : (
                filteredMarketAdvisoryItems.map((advisory) => {
                  const item = advisory.item;
                  const relatedProduct = products.find((product) => String(product.id) === String(item.related_product_id));
                  return (
                    <div key={item.id} className="rounded border border-border bg-muted/30 p-4">
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                        <div className="flex-1">
                          <div className="flex flex-wrap gap-2">
                            <span className="rounded bg-foreground px-2 py-1 text-xs font-medium text-white">
                              {getMarketLabel(marketCategoryOptionsT, item.market_category)}
                            </span>
                            <span className="rounded bg-warning/10 px-2 py-1 text-xs font-medium text-warning-text">
                              {urgencyLabelByValue[advisory.urgency] ?? advisory.urgency}
                            </span>
                            <span className="rounded bg-destructive/10 px-2 py-1 text-xs font-medium text-destructive">
                              {t('page.riskLabel')} {advisory.riskScore}
                            </span>
                            <span className="rounded bg-success/10 px-2 py-1 text-xs font-medium text-success">
                              {t('page.lblOpportunity')} {advisory.opportunityScore}
                            </span>
                            <span className="rounded bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">
                              {advisory.businessHealthImpact}
                            </span>
                          </div>
                          <h4 className="mt-2 text-base font-semibold text-foreground">{item.title}</h4>
                          {advisory.executiveSummary && (
                            <div className="mt-3 rounded border border-slate-200 bg-card p-3">
                              <div className="text-xs uppercase tracking-wide text-slate-500">{t('page.jsxExecutiveSummary')}</div>
                              <p className="mt-1 text-sm text-foreground/80">{advisory.executiveSummary}</p>
                            </div>
                          )}
                          <div className="mt-3 grid gap-3 lg:grid-cols-2">
                            <div className="rounded border border-border bg-card p-3">
                              <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('page.jsxBusinessImpact')}</div>
                              <p className="mt-1 text-sm text-foreground/80">{advisory.businessImpact}</p>
                            </div>
                            <div className="rounded border border-border bg-card p-3">
                              <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('page.jsxWhyThisMatters')}</div>
                              <p className="mt-1 text-sm text-foreground/80">{advisory.whyItMatters}</p>
                            </div>
                          </div>
                          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                            <div className="rounded border border-border bg-card p-3">
                              <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('page.jsxRiskScore')}</div>
                              <div className="mt-1 text-lg font-semibold text-foreground">{advisory.riskScore}</div>
                            </div>
                            <div className="rounded border border-border bg-card p-3">
                              <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('page.jsxOpportunityScore')}</div>
                              <div className="mt-1 text-lg font-semibold text-foreground">{advisory.opportunityScore}</div>
                            </div>
                            {advisory.confidence && (
                              <div className="rounded border border-border bg-card p-3">
                                <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('page.jsxConfidenceHdr')}</div>
                                <div className="mt-1 text-lg font-semibold text-foreground">{advisory.confidence}</div>
                              </div>
                            )}
                            <div className="rounded border border-border bg-card p-3">
                              <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('page.urgencyLabel')}</div>
                              <div className="mt-1 text-lg font-semibold text-foreground">{urgencyLabelByValue[advisory.urgency] ?? advisory.urgency}</div>
                            </div>
                          </div>
                          <div className="mt-3 grid gap-3 lg:grid-cols-2">
                            <div className="rounded border border-border bg-card p-3">
                              <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('page.jsxAffectedBusinessAreas')}</div>
                              <div className="mt-2 flex flex-wrap gap-2">
                                {advisory.affectedBusinessAreas.map((area) => (
                                  <span key={area} className="rounded border border-border bg-muted/30 px-2 py-1 text-xs text-foreground/80">{area}</span>
                                ))}
                              </div>
                            </div>
                            <div className="rounded border border-border bg-card p-3">
                              <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('page.jsxAffectedProductsCategories')}</div>
                              <div className="mt-2 flex flex-wrap gap-2">
                                {advisory.affectedProducts.map((product) => (
                                  <span key={product} className="rounded border border-success/20 bg-success/5 px-2 py-1 text-xs text-success/90">{product}</span>
                                ))}
                                {advisory.affectedCategories.map((category) => (
                                  <span key={category} className="rounded border border-primary/20 bg-primary/5 px-2 py-1 text-xs text-primary">{category}</span>
                                ))}
                              </div>
                            </div>
                          </div>
                          <div className="mt-3 grid gap-3 lg:grid-cols-2">
                            <div className="rounded border border-destructive/10 bg-destructive/5 p-3">
                              <div className="text-xs uppercase tracking-wide text-destructive">{t('page.jsxThreatDetection')}</div>
                              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-destructive/90">
                                {advisory.threatDetection.length > 0 ? (
                                  advisory.threatDetection.map((threat) => <li key={threat}>{threat}</li>)
                                ) : (
                                  <li>{t('page.jsxNoDirectThreatSignals')}</li>
                                )}
                              </ul>
                            </div>
                            <div className="rounded border border-success/10 bg-success/5 p-3">
                              <div className="text-xs uppercase tracking-wide text-success">{t('page.jsxOpportunityDetection')}</div>
                              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-success/90">
                                {advisory.opportunityDetection.length > 0 ? (
                                  advisory.opportunityDetection.map((opportunity) => <li key={opportunity}>{opportunity}</li>)
                                ) : (
                                  <li>{t('page.jsxNoClearOppSignals')}</li>
                                )}
                              </ul>
                            </div>
                          </div>
                          <div className="mt-3 rounded border border-border bg-card p-3">
                            <div className="text-xs uppercase tracking-wide text-muted-foreground/80">{t('page.jsxSuggestedOwnerActions')}</div>
                            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-foreground/80">
                              {advisory.suggestedOwnerActions.map((action) => (
                                <li key={action}>{action}</li>
                              ))}
                            </ul>
                          </div>
                          <div className="mt-3 rounded border border-slate-200 bg-slate-50 p-3">
                            <div className="text-xs uppercase tracking-wide text-slate-600">{t('page.jsxBusinessHealthImpact')}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-2">
                              <span className="rounded bg-card px-2 py-1 text-sm font-medium text-slate-800">{advisory.businessHealthImpact}</span>
                              <span className="text-sm text-slate-700">{advisory.businessHealthReason}</span>
                            </div>
                          </div>
                          <div className="mt-3 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                            Future versions will combine Business Intelligence, Inventory, Sales, Purchases, Customer demand, and Supplier history to generate personalized recommendations.
                          </div>
                          <div className="mt-3 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
                            <div>{t('page.lblSource')} {item.source_name || t('page.manualNote')}</div>
                            <div>{t('page.lblRelatedProduct')} {relatedProduct?.name ?? item.related_product_category ?? "-"}</div>
                            <div>{t('page.newsDateLabel')} {formatDate(item.news_date)}</div>
                            <div>{t('page.createdLabel')} {formatDateTime(item.created_at)}</div>
                            <div>{t('page.statusLabel')} {getMarketLabel(marketIntelligenceStatusOptionsT, item.status)}</div>
                            <div>{t('page.impactLabel')} {getMarketLabel(marketImpactDirectionOptionsT, item.impact_direction)}</div>
                          </div>
                          {item.source_url && <div className="mt-1 break-all text-xs text-primary">{item.source_url}</div>}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => analyzeMarketIntelligenceItem(item)}
                            disabled={marketAiAnalysisLoadingId === `item-${item.id}`}
                            className="rounded border border-primary bg-card px-3 py-2 text-xs text-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground"
                          >
                            {marketAiAnalysisLoadingId === `item-${item.id}` ? "Analyzing..." : t('page.analyzeWithAi')}
                          </button>
                          <button
                            type="button"
                            onClick={() => updateMarketIntelligenceStatus(item, "watching")}
                            disabled={item.status === "watching"}
                            className="rounded border border-warning bg-card px-3 py-2 text-xs text-warning-text hover:bg-warning/5 disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground"
                          >{t('page.jsxMarkWatching')}</button>
                          <button
                            type="button"
                            onClick={() => updateMarketIntelligenceStatus(item, "archived")}
                            disabled={item.status === "archived"}
                            className="rounded border border-muted-foreground bg-card px-3 py-2 text-xs text-foreground/80 hover:bg-muted disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground"
                          >{t('page.jsxArchive')}</button>
                          <button
                            type="button"
                            onClick={() => updateMarketIntelligenceStatus(item, "active")}
                            disabled={item.status === "active"}
                            className="rounded border border-success bg-card px-3 py-2 text-xs text-success hover:bg-success/5 disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground"
                          >{t('page.jsxReactivate')}</button>
                          <button
                            type="button"
                            onClick={() => deleteMarketIntelligenceItem(item)}
                            className="rounded border border-destructive bg-card px-3 py-2 text-xs text-destructive hover:bg-destructive/5"
                          >
                            {t('common.delete')}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>
        )}

{activeSectionAllowed && (activeSection === "ai-voice-operator" || activeSection === "ai-analytics" || activeSection === "ai-business-query" || activeSection === "ai-assistant") && (
        <>
        {activeSection === "ai-analytics" && isOwner() && (
          <section className="workspace-section report-screen">
            <h2>{t('ai.suggested.alertsLabel')}</h2>
            {activeAiAlerts.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('page.noActiveAlerts')}</p>
            ) : (
              <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {activeAiAlerts.map((alert) => (
                  <li key={alert.id} className="report-card rounded-xl border border-border bg-card p-4">
                    <h3 className="font-semibold text-foreground [overflow-wrap:anywhere]">{alert.title}</h3>
                    <p className="mt-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">{alert.summary}</p>
                    {alert.recommended_action && <p className="mt-2 text-sm text-foreground [overflow-wrap:anywhere]">{alert.recommended_action}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        <AiPage kind={activeSection === "ai-analytics" ? null : activeSection === "ai-voice-operator" ? "voice" : activeSection === "ai-business-query" ? "query" : "assistant"}>
        <section className={`flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm ${activeSection === "ai-analytics" ? "report-screen h-full" : "ai-panel"}`}>
          {aiSectionKind(activeSection) === "voice" ? (
            <AiVoiceOperator
              isListening={isAiVoiceListening}
              isSpeaking={isAiVoiceSpeaking}
              isLoading={aiVoiceOperatorLoading}
              transcriptPreview={aiVoiceTranscriptPreview}
              input={aiVoiceInput}
              onInputChange={setAiVoiceInput}
              inputRef={aiVoiceInputRef}
              operatorMessage={aiVoiceOperatorMessage}
              operatorError={aiVoiceOperatorError}
              handsFreeMessage={aiVoiceHandsFreeMessage}
              handsFreeError={aiVoiceHandsFreeError}
              autoSpeak={aiVoiceAutoSpeak}
              onAutoSpeakChange={setAiVoiceAutoSpeak}
              autoSendEnabled={aiVoiceAutoSendEnabled}
              onAutoSendEnabledChange={setAiVoiceAutoSendEnabled}
              autoSendTimerActive={aiVoiceAutoSendTimerActive}
              pendingAutoSendText={aiVoicePendingAutoSendText}
              language={aiVoiceLanguage}
              onLanguageChange={setAiVoiceLanguage}
              sessions={aiVoiceSessions}
              selectedSessionId={selectedAiVoiceSessionId}
              onSelectSession={handleSelectAiVoiceSession}
              messages={aiVoiceMessages}
              actionMessage={aiVoiceActionConversationMessage}
              actionError={aiVoiceActionConversationError}
              awaitingConfirmation={aiVoiceAwaitingConfirmation}
              onStartListening={startAiVoiceListening}
              onStopListening={stopAiVoiceListening}
              onSend={sendToAiVoiceOperator}
              onStopReply={stopAiVoiceOperatorReply}
              onCancelAutoSend={() => cancelAiVoiceAutoSend(t('page.autoSendCancelled'))}
              onEditBeforeSend={editAiVoiceBeforeSending}
              onRefreshHistory={handleRefreshAiVoiceHistory}
            />
          ) : activeSection === "ai-business-query" && isOwner() ? (
            <AiQueryPanel
              question={aiBusinessQuestion}
              onQuestion={setAiBusinessQuestion}
              onAsk={() => void askAiBusinessQuestion()}
              busy={aiBusinessQueryLoading}
              result={aiQueryScope === `${currentOrganizationId}:${currentProfile?.id}` ? aiBusinessQueryResult : null}
              metrics={aiQueryMetrics}
              period={aiBusinessDateRange?.label}
              error={aiBusinessQueryError}
              notice={aiBusinessQueryMessage}
            />
          ) : (
            <AIAssistant onChat={onBrainChat} brainAvailable={brainReady} workspaceLayout={activeSection !== "ai-analytics"} />
          )}
        </section>
        </AiPage>
        </>
        )}



        {activeSectionAllowed && activeSection === "staff-duty" && (
        <section className="workspace-section operations-screen">
          <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-2xl font-semibold text-foreground">{t('sections.staffDuty')}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {t('sections.staffDutyHint')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                fetchDutySessions(currentOrganizationId, currentProfile?.id);
                fetchLocationPoints(currentOrganizationId);
              }}
              className="rounded border border-border bg-card px-3 py-2 text-sm text-foreground/80 hover:bg-muted/30"
            >{t('page.jsxRefreshDutyData')}</button>
          </div>

          <div className="mb-5 rounded border border-warning/20 bg-warning/5 p-4 text-sm text-warning-text/90">
            Location tracking works while the app is open/active. True background tracking may require a native mobile app later.
          </div>

          {locationTrackingMessage && (
            <p className="mb-4 rounded border border-success/20 bg-success/5 px-3 py-2 text-sm text-success">
              {locationTrackingMessage}
            </p>
          )}
          {locationTrackingError && (
            <p className="mb-4 whitespace-pre-wrap rounded border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive/90">
              {locationTrackingError}
            </p>
          )}

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="workspace-panel rounded-xl border border-border bg-card p-4">
              <div className="text-sm text-muted-foreground/80">{t('page.jsxCurrentDutyStatus')}</div>
              <div className={`mt-2 text-2xl font-semibold ${activeDutySession ? "text-success" : "text-foreground"}`}>
                {activeDutySession ? t('page.dutyOn') : t('page.dutyOff')}
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                {isTrackingLocation ? t('page.trackingActive') : t('page.trackingInactive')}
              </p>
              {activeDutySession?.scheduled_end_at && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t('page.lblAutoCutoff')} {formatDateTime(activeDutySession.scheduled_end_at)}
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleStartDuty}
                  className="rounded bg-success px-4 py-2 text-sm text-white hover:bg-success/90 disabled:cursor-not-allowed disabled:bg-muted"
                >
                  {activeDutySession ? t('page.resumeTracking') : t('page.startDutyBtn')}
                </button>
                <button
                  type="button"
                  onClick={handleEndDuty}
                  disabled={!activeDutySession}
                  className="rounded bg-destructive px-4 py-2 text-sm text-white hover:bg-destructive/90 disabled:cursor-not-allowed disabled:bg-muted"
                >{t('page.jsxEndDuty')}</button>
              </div>
            </div>

            <div className="workspace-panel rounded-xl border border-border bg-card p-4">
              <div className="text-sm text-muted-foreground/80">{t('page.jsxLastLocationUpdate')}</div>
              <div className="mt-2 text-lg font-semibold text-foreground">
                {latestOwnLocation ? formatDateTime(latestOwnLocation.captured_at) : t('page.noLocationYet')}
              </div>
              <div className="mt-3 space-y-1 text-sm text-foreground/80">
                <div>{t('page.lblLatitude')} {latestOwnLocation ? formatCoordinate(latestOwnLocation.latitude) : "-"}</div>
                <div>{t('page.lblLongitude')} {latestOwnLocation ? formatCoordinate(latestOwnLocation.longitude) : "-"}</div>
                <div>{t('page.lblAccuracy')} {latestOwnLocation?.accuracy ? `${Math.round(latestOwnLocation.accuracy)} m` : "-"}</div>
              </div>
            </div>

            <div className="rounded border border-primary/20 bg-primary/5 p-4">
              <div className="text-sm font-medium text-primary/90">{t('page.jsxBrowserPermission')}</div>
              <p className="mt-2 text-sm text-primary">
                Your browser will ask for location permission when duty starts. Allow location access and keep Aankh open for live updates.
              </p>
            </div>
          </div>

          {isOwner() && (
            <div className="mt-6 rounded border border-border bg-card p-4">
              <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-lg font-medium text-foreground">{t('page.jsxOwnerStaffLocationMonitor')}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{t('page.jsxMonitorDutySessions')}</p>
                </div>
                <label className="flex flex-col gap-1 text-sm text-foreground/80">
                  <span>{t('page.jsxSelectStaff')}</span>
                  <select
                    value={selectedStaffForLocation}
                    onChange={(e) => setSelectedStaffForLocation(e.target.value)}
                    className="rounded border border-border px-3 py-2"
                  >
                    <option value="">{t('page.jsxCurrentUser')}</option>
                    {staffProfiles.map((profile) => (
                      <option key={profile.id} value={profile.id}>
                        {profile.display_name || profile.email || profile.id}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded border border-border bg-muted/30 p-3">
                  <div className="text-sm text-muted-foreground/80">{t('page.jsxOnDutyStaff')}</div>
                  <div className="mt-1 text-2xl font-semibold text-foreground">{ownerOnDutyCount}</div>
                </div>
                <div className="rounded border border-border bg-muted/30 p-3">
                  <div className="text-sm text-muted-foreground/80">{t('page.jsxOffDutySessions')}</div>
                  <div className="mt-1 text-2xl font-semibold text-foreground">{ownerRecentOffDutyCount}</div>
                </div>
                <div className="rounded border border-border bg-muted/30 p-3">
                  <div className="text-sm text-muted-foreground/80">{t('page.jsxLastOrgUpdate')}</div>
                  <div className="mt-1 text-sm font-semibold text-foreground">
                    {visibleLocationPoints[0] ? formatDateTime(visibleLocationPoints[0].captured_at) : t('page.noPointsYet')}
                  </div>
                </div>
              </div>

              <div className="mt-5 overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-sm">
                  <thead className="bg-muted/30 text-left text-xs uppercase tracking-wide text-muted-foreground/80">
                    <tr>
                      <th className="px-3 py-2">{t('page.jsxStaff')}</th>
                      <th className="px-3 py-2">{t('page.jsxRole')}</th>
                      <th className="px-3 py-2">{t('page.jsxStatusHdr')}</th>
                      <th className="px-3 py-2">{t('page.jsxLatestLocation')}</th>
                      <th className="px-3 py-2">{t('page.jsxLastUpdate')}</th>
                      <th className="px-3 py-2">{t('page.jsxAccuracy')}</th>
                      <th className="px-3 py-2">{t('page.jsxLatestSessionStart')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {staffProfiles.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-3 py-4 text-muted-foreground">{t('page.jsxNoStaffLoaded')}</td>
                      </tr>
                    ) : (
                      staffProfiles.map((profile) => {
                        const latestPoint = latestLocationByProfile[profile.id];
                        const latestSession = dutySessions.find((session) => session.profile_id === profile.id);
                        const isOnDuty = onDutyProfileIds.has(profile.id);
                        return (
                          <tr key={profile.id}>
                            <td className="px-3 py-3">
                              <button
                                type="button"
                                onClick={() => setSelectedStaffForLocation(profile.id)}
                                className="text-left font-medium text-primary hover:underline"
                              >
                                {profile.display_name || profile.email || profile.id}
                              </button>
                              <div className="text-xs text-muted-foreground/80">{profile.email ?? t('staff.noEmail')}</div>
                            </td>
                            <td className="px-3 py-3">{profile.role ?? "staff"}</td>
                            <td className="px-3 py-3">
                              <span className={`rounded px-2 py-1 text-xs font-medium ${
                                isOnDuty ? "bg-success/10 text-success" : "bg-muted text-foreground/80"
                              }`}>
                                {isOnDuty ? t('page.dutyOn') : t('page.dutyOff')}
                              </span>
                            </td>
                            <td className="px-3 py-3">
                              {latestPoint ? `${formatCoordinate(latestPoint.latitude)}, ${formatCoordinate(latestPoint.longitude)}` : "-"}
                            </td>
                            <td className="px-3 py-3">{latestPoint ? formatDateTime(latestPoint.captured_at) : "-"}</td>
                            <td className="px-3 py-3">{latestPoint?.accuracy ? `${Math.round(latestPoint.accuracy)} m` : "-"}</td>
                            <td className="px-3 py-3">{latestSession ? formatDateTime(latestSession.started_at) : "-"}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <div className="mt-6 rounded border border-border bg-muted/30 p-4">
                <h4 className="text-base font-medium text-foreground">
                  {t('page.lblRecentHistory')}{selectedLocationProfile ? `: ${selectedLocationProfile.display_name || selectedLocationProfile.email || selectedLocationProfile.id}` : ""}
                </h4>
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200 text-sm">
                    <thead className="bg-card text-left text-xs uppercase tracking-wide text-muted-foreground/80">
                      <tr>
                        <th className="px-3 py-2">{t('page.jsxCapturedAt')}</th>
                        <th className="px-3 py-2">{t('page.jsxLatitudeHdr')}</th>
                        <th className="px-3 py-2">{t('page.jsxLongitudeHdr')}</th>
                        <th className="px-3 py-2">{t('page.jsxAccuracy')}</th>
                        <th className="px-3 py-2">{t('page.jsxSpeed')}</th>
                        <th className="px-3 py-2">{t('page.jsxMap')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 bg-card">
                      {selectedStaffLocationPoints.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-3 py-4 text-muted-foreground">{t('page.jsxNoRecentPoints')}</td>
                        </tr>
                      ) : (
                        selectedStaffLocationPoints.slice(0, 50).map((point) => (
                          <tr key={point.id}>
                            <td className="px-3 py-3">{formatDateTime(point.captured_at)}</td>
                            <td className="px-3 py-3">{formatCoordinate(point.latitude)}</td>
                            <td className="px-3 py-3">{formatCoordinate(point.longitude)}</td>
                            <td className="px-3 py-3">{point.accuracy ? `${Math.round(point.accuracy)} m` : "-"}</td>
                            <td className="px-3 py-3">{point.speed ? `${point.speed.toFixed(1)} m/s` : "-"}</td>
                            <td className="px-3 py-3">
                              <a
                                href={`https://www.google.com/maps?q=${point.latitude},${point.longitude}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-primary hover:underline"
                              >{t('page.jsxOpenMap')}</a>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="mt-5 rounded border border-primary/20 bg-primary/5 p-4">
                <h4 className="text-base font-medium text-primary/90">{t('page.jsxPossibleStops')}</h4>
                <p className="mt-1 text-sm text-primary">
                  V1 stop detection checks for two consecutive points within roughly 50 meters over 5 minutes or more.
                </p>
                {selectedStaffChronologicalPoints.length < 2 ? (
                  <p className="mt-3 text-sm text-primary">{t('page.jsxNotEnoughHistory')}</p>
                ) : possibleStops.length === 0 ? (
                  <p className="mt-3 text-sm text-primary">{t('page.jsxNoPossibleStops')}</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="min-w-full divide-y divide-purple-200 text-sm">
                      <thead className="bg-card text-left text-xs uppercase tracking-wide text-primary">
                        <tr>
                          <th className="px-3 py-2">{t('page.jsxStart')}</th>
                          <th className="px-3 py-2">{t('page.jsxEnd')}</th>
                          <th className="px-3 py-2">{t('page.jsxDuration')}</th>
                          <th className="px-3 py-2">{t('page.jsxApproxLocation')}</th>
                          <th className="px-3 py-2">{t('page.jsxMap')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-purple-200 bg-card">
                        {possibleStops.map((stop) => (
                          <tr key={`${stop.startTime}-${stop.endTime}`}>
                            <td className="px-3 py-3">{formatDateTime(stop.startTime)}</td>
                            <td className="px-3 py-3">{formatDateTime(stop.endTime)}</td>
                            <td className="px-3 py-3">{stop.durationMinutes} min</td>
                            <td className="px-3 py-3">{formatCoordinate(stop.latitude)}, {formatCoordinate(stop.longitude)}</td>
                            <td className="px-3 py-3">
                              <a
                                href={`https://www.google.com/maps?q=${stop.latitude},${stop.longitude}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-primary hover:underline"
                              >{t('page.jsxOpenMap')}</a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
        )}

        {activeSectionAllowed && activeSection === "mobile-app" && (
        <section className="workspace-section operations-screen">
          <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-2xl font-semibold text-foreground">{t('sections.mobileApp')}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {t('sections.mobileAppHint')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleSectionChange("deployment")}
              className="rounded border border-primary bg-card px-3 py-2 text-sm text-primary hover:bg-primary/5"
            >{t('page.jsxOpenDeploymentReadiness')}</button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {mobileReadinessItems.map((item) => {
              const ready = item.status === "Ready";
              return (
                <div key={item.label} className="workspace-panel rounded-xl border border-border bg-card p-4">
                  <div className="text-sm font-medium text-foreground">{item.label}</div>
                  <span className={`mt-3 inline-flex rounded px-2 py-1 text-xs font-medium ${
                    ready ? "bg-success/10 text-success" : "bg-primary/10 text-primary"
                  }`}>
                    {item.status}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="mt-5 grid gap-4 lg:grid-cols-2">
            <div className="workspace-panel rounded-xl border border-border bg-card p-4">
              <h3 className="mb-3 text-lg font-medium text-foreground">Android Chrome</h3>
              <ol className="list-decimal space-y-2 pl-5 text-sm text-foreground/80">
                <li>{t('page.jsxOpenTradeosChrome')}</li>
                <li>{t('page.jsxTapThreeDot')}</li>
                <li>{t('page.jsxTapAddHomeOrInstall')}</li>
                <li>{t('page.jsxOpenTradeosHomeIcon')}</li>
              </ol>
            </div>

            <div className="workspace-panel rounded-xl border border-border bg-card p-4">
              <h3 className="mb-3 text-lg font-medium text-foreground">iPhone Safari</h3>
              <ol className="list-decimal space-y-2 pl-5 text-sm text-foreground/80">
                <li>{t('page.jsxOpenTradeosSafari')}</li>
                <li>{t('page.jsxTapShare')}</li>
                <li>{t('page.jsxTapAddHomeScreen')}</li>
                <li>{t('page.jsxOpenTradeosHomeIcon')}</li>
              </ol>
            </div>
          </div>

          <div className="mt-5 rounded border border-primary/20 bg-primary/5 p-4">
            <h3 className="text-lg font-medium text-primary/90">{t('page.jsxFutureMobileRoadmap')}</h3>
            <p className="mt-1 text-sm text-primary">
              These mobile capabilities are planned for later and are not active yet.
            </p>
            <p className="mt-2 text-sm text-primary">
              Staff Duty Mode uses browser location permission and works best when Aankh is installed on the phone home screen.
            </p>
            <p className="mt-2 text-sm text-primary">
              AI voice input works best in supported mobile browsers. Full home-screen voice shortcut will be added later.
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {mobileRoadmapItems.map((item) => (
                <div key={item} className="rounded border border-primary/20 bg-card px-3 py-2 text-sm text-primary">
                  {item}
                </div>
              ))}
            </div>
          </div>
        </section>
        )}

        {activeSectionAllowed && activeSection === "employees" && (
        <section className="workspace-section operations-screen">
          <h2 className="sr-only">{t('sections.employees')}</h2>
          {currentOrganization?.id === currentOrganizationId
            ? <EmployeeSettingsHub key={fsmReloadKey} isOwner={currentProfile?.role === "owner"} currency={booksCurrency}
                directoryActions={canImportExport ? (
                  <ImportExportSection
                    entityKey="employees"
                    entityLabel={t('sections.employees')}
                    supabase={supabase}
                    organizationId={currentOrganizationId}
                    actorProfileId={currentProfile?.id ?? null}
                    createAuditLog={createAuditLog}
                    onImported={() => setFsmReloadKey((k) => k + 1)}
                  />
                ) : undefined} />
            : <p role="status" className="p-4 text-sm text-body">{t('fsm.employees.loadingEmployees')}</p>}
        </section>
        )}

        {activeSectionAllowed && activeSection === "territories" && (
        <section className="workspace-section operations-screen">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-2xl font-semibold text-foreground">{t('sections.territories')}</h2>
            {canImportExport && (
              <ImportExportSection
                entityKey="territories"
                entityLabel={t('sections.territories')}
                supabase={supabase}
                organizationId={currentOrganizationId}
                actorProfileId={currentProfile?.id ?? null}
                createAuditLog={createAuditLog}
                onImported={() => setFsmReloadKey((k) => k + 1)}
              />
            )}
          </div>
          <TerritoriesManager key={fsmReloadKey} />
        </section>
        )}

        {activeSectionAllowed && activeSection === "routes" && (
        <section className="workspace-section operations-screen">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-2xl font-semibold text-foreground">{t('sections.routes')}</h2>
            {canImportExport && (
              <ImportExportSection
                entityKey="routes"
                entityLabel={t('sections.routes')}
                supabase={supabase}
                organizationId={currentOrganizationId}
                actorProfileId={currentProfile?.id ?? null}
                createAuditLog={createAuditLog}
                onImported={() => setFsmReloadKey((k) => k + 1)}
              />
            )}
          </div>
          <RoutesManager key={fsmReloadKey} />
        </section>
        )}

        {activeSectionAllowed && activeSection === "notifications" && (
        <section className="workspace-section operations-screen">
          <NotificationCenter
            notifications={visibleNotifications}
            unreadCount={unreadNotificationCount}
            loading={Boolean(notificationScope && notificationRows.scope !== notificationScope && notificationLoadError?.scope !== notificationScope)}
            loadError={notificationLoadError?.scope === notificationScope ? notificationLoadError.message : null}
            onMarkRead={markVisibleNotificationRead}
            onMarkAllRead={markAllVisibleNotificationsRead}
            onClearStored={() => updateStoredNotifications("DELETE", { action: "clear_all" })}
            onReviewDraft={(draftEntityId, notificationId) => {
              void openDraftReview(draftEntityId, notificationId);
            }}
            onRequestConfirm={setConfirmDialog}
          />
        </section>
        )}

        {activeSectionAllowed && activeSection === "live-tracking" && (
        <section className="workspace-section operations-screen">
          <div className="mb-5">
            <h2 className="text-2xl font-semibold text-foreground">{t('sections.liveTracking')}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('sections.liveTrackingHint')}
            </p>
          </div>
          <LiveTrackingView />
        </section>
        )}

        {activeSectionAllowed && activeSection === "deployment" && (
        <section className="workspace-section operations-screen">
          <div className="mb-5">
            <h2 className="text-2xl font-semibold text-foreground">{t('sections.deployment')}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('sections.deploymentHint')}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="workspace-panel rounded-xl border border-border bg-card p-4">
              <div className="text-sm text-muted-foreground/80">{t('page.jsxAppBuildStatus')}</div>
              <div className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{appVersion}</div>
              <div className="mt-2 text-lg font-semibold text-foreground">{t('page.jsxManualBuildRequired')}</div>
              <p className="mt-1 text-xs text-muted-foreground/80">{t('page.jsxRunLocalBuild')}</p>
            </div>
            <div className="workspace-panel rounded-xl border border-border bg-card p-4">
              <div className="text-sm text-muted-foreground/80">{t('page.jsxEnvironmentStatus')}</div>
              <div className="mt-2 text-lg font-semibold text-foreground">
                {deploymentWarningCount === 0 ? t('page.readyLocally') : t('page.needsReview')}
              </div>
              <p className="mt-1 text-xs text-muted-foreground/80">
                {deploymentPassedCount} passing, {deploymentManualCount} manual.
              </p>
            </div>
            <div className="workspace-panel rounded-xl border border-border bg-card p-4">
              <div className="text-sm text-muted-foreground/80">{t('page.jsxSecurityStatus')}</div>
              <div className="mt-2 text-lg font-semibold text-foreground">
                {allSecurityChecksPassed ? t('page.securityPassed') : t('page.finalChecksPending')}
              </div>
              <p className="mt-1 text-xs text-muted-foreground/80">{t('page.jsxUseSecurityBeforeLaunch')}</p>
            </div>
            <div className="workspace-panel rounded-xl border border-border bg-card p-4">
              <div className="text-sm text-muted-foreground/80">{t('page.jsxBusinessSetupStatus')}</div>
              <div className="mt-2 text-lg font-semibold text-foreground">
                {businessSettingsComplete ? t('page.bizDetailsReady') : t('page.bizDetailsNeeded')}
              </div>
              <p className="mt-1 text-xs text-muted-foreground/80">{t('page.jsxBizNamePhoneAddress')}</p>
            </div>
          </div>

          <div className="mt-5 rounded border border-border bg-card p-4">
            <h3 className="mb-3 text-lg font-medium text-foreground">{t('page.jsxEnvironmentChecklist')}</h3>
            <div className="grid gap-3 lg:grid-cols-2">
              {deploymentEnvironmentChecks.map((check) => {
                const statusClass =
                  check.status === "pass"
                    ? "bg-success/10 text-success"
                    : check.status === "manual"
                      ? "bg-primary/10 text-primary"
                      : check.status === "info"
                        ? "bg-muted text-foreground"
                        : "bg-warning/10 text-warning-text";
                return (
                  <div key={check.key} className="rounded border border-border bg-muted/30 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-medium text-foreground">{check.label}</div>
                      <span className={`rounded px-2 py-1 text-xs font-medium ${statusClass}`}>
                        {check.status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{check.detail}</p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-5 rounded border border-border bg-card p-4">
            <h3 className="mb-3 text-lg font-medium text-foreground">{t('page.jsxDeploymentCommands')}</h3>
            <div className="grid gap-4 lg:grid-cols-3">
              <div>
                <h4 className="mb-2 text-sm font-medium text-foreground">{t('page.jsxBuildLocally')}</h4>
                <pre className="overflow-x-auto rounded bg-foreground p-3 text-xs text-background">{`taskkill /F /IM node.exe
rmdir /s /q .next
set NODE_OPTIONS=--max-old-space-size=4096
npm.cmd run build`}</pre>
              </div>
              <div>
                <h4 className="mb-2 text-sm font-medium text-foreground">{t('page.jsxPushLatestMain')}</h4>
                <pre className="overflow-x-auto rounded bg-foreground p-3 text-xs text-background">{`git status
git push origin main`}</pre>
              </div>
              <div>
                <h4 className="mb-2 text-sm font-medium text-foreground">{t('page.jsxVercelSetupReminder')}</h4>
                <pre className="overflow-x-auto rounded bg-foreground p-3 text-xs text-background">{`Add these variables in Vercel:
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY`}</pre>
              </div>
            </div>
            <p className="mt-3 text-xs text-muted-foreground/80">{t('page.jsxSecretNeverDisplayed')}</p>
          </div>

          <div className="mt-5 rounded border border-warning/20 bg-warning/5 p-4 text-sm text-warning-text/90">
            <h3 className="mb-2 text-lg font-medium text-warning-text/80">{t('page.jsxBeforePublicLaunch')}</h3>
            <ul className="list-disc space-y-1 pl-5">
              <li>{t('page.jsxDoNotExposeServiceKey')}</li>
              <li>{t('page.jsxConfirmRls')}</li>
              <li>{t('page.jsxConfirmOwnerLogin')}</li>
              <li>{t('page.jsxTestFlowsDeployed')}</li>
              <li>{t('page.jsxKeepDbBackups')}</li>
            </ul>
          </div>

          <div className="mt-5 rounded border border-border bg-card p-4">
            <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="text-lg font-medium text-foreground">{t('page.jsxDeploymentTestChecklist')}</h3>
              <span className="text-sm text-muted-foreground/80">
                {deploymentManualCompletedCount} / {deploymentManualChecklistItems.length} complete
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {deploymentManualChecklistItems.map((item) => (
                <label key={item} className="flex items-center gap-2 rounded border border-border bg-muted/30 px-3 py-2 text-sm text-foreground/80">
                  <input
                    type="checkbox"
                    checked={Boolean(deploymentChecklistState[item])}
                    onChange={(event) =>
                      setDeploymentChecklistState((current) => ({
                        ...current,
                        [item]: event.target.checked,
                      }))
                    }
                  />
                  <span>{item}</span>
                </label>
              ))}
            </div>
          </div>
        </section>
        )}

        {activeSectionAllowed && activeSection === "security-check" && (
        <section className="workspace-section operations-screen">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-2xl font-semibold text-foreground">{t('sections.securityCheck')}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t('sections.securityCheckHint')}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={seedSecurityChecklist}
                className="rounded bg-primary px-3 py-2 text-sm text-white hover:bg-primary/90"
              >{t('page.jsxSeedSecurityChecklist')}</button>
              <button
                type="button"
                onClick={() => fetchSecurityChecks(currentOrganizationId)}
                className="rounded border border-border bg-card px-3 py-2 text-sm text-foreground/80 hover:bg-muted/30"
              >{t('page.jsxRefresh')}</button>
            </div>
          </div>

          {securityCheckMessage && <p className="mb-4 text-sm text-success">{securityCheckMessage}</p>}
          {securityCheckError && <p className="mb-4 whitespace-pre-wrap text-sm text-destructive">{securityCheckError}</p>}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="operations-card rounded-xl border border-border bg-card p-3">
              <div className="text-sm text-muted-foreground/80">{t('page.jsxTotalChecks')}</div>
              <div className="mt-1 text-2xl font-semibold text-foreground">{securityCheckSummary.total}</div>
            </div>
            <div className="rounded border border-success/20 bg-card p-3">
              <div className="text-sm text-success">{t('page.jsxPassed')}</div>
              <div className="mt-1 text-2xl font-semibold text-success">{securityCheckSummary.passed}</div>
            </div>
            <div className="rounded border border-warning/20 bg-card p-3">
              <div className="text-sm text-warning-text">{t('page.jsxPending')}</div>
              <div className="mt-1 text-2xl font-semibold text-warning-text">{securityCheckSummary.pending}</div>
            </div>
            <div className="rounded border border-destructive/20 bg-card p-3">
              <div className="text-sm text-destructive">{t('page.jsxFailed')}</div>
              <div className="mt-1 text-2xl font-semibold text-destructive/90">{securityCheckSummary.failed}</div>
            </div>
          </div>

          <div className="mt-5 rounded border border-border bg-card p-4">
            <h3 className="mb-3 text-lg font-medium text-foreground">{t('page.jsxProductionReadiness')}</h3>
            <div className="space-y-3">
              {displayedSecurityChecks.map((check) => {
                const statusClass =
                  check.status === "pass"
                    ? "bg-success/10 text-success"
                    : check.status === "fail"
                      ? "bg-destructive/10 text-destructive/90"
                      : "bg-warning/10 text-warning-text";
                return (
                  <div key={check.check_key} className="rounded border border-border bg-muted/30 p-3">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-medium text-foreground">{check.check_label}</h4>
                          <span className={`rounded px-2 py-1 text-xs font-medium ${statusClass}`}>
                            {check.status}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground/80">
                          {t('page.lblCheckedAt')} {check.checked_at ? formatDate(check.checked_at) : t('page.notCheckedYet')}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => updateSecurityCheckStatus(check, "pass")}
                          className="rounded border border-success px-3 py-2 text-xs text-success hover:bg-success/5"
                        >{t('page.jsxMarkPass')}</button>
                        <button
                          type="button"
                          onClick={() => updateSecurityCheckStatus(check, "fail")}
                          className="rounded border border-destructive px-3 py-2 text-xs text-destructive hover:bg-destructive/5"
                        >{t('page.jsxMarkFail')}</button>
                        <button
                          type="button"
                          onClick={() => updateSecurityCheckStatus(check, "pending")}
                          className="rounded border border-muted-foreground px-3 py-2 text-xs text-foreground/80 hover:bg-muted"
                        >{t('page.jsxResetPending')}</button>
                      </div>
                    </div>
                    <label className="mt-3 flex flex-col gap-2 text-sm text-foreground/80">
                      <span>{t('page.jsxNotesHdr')}</span>
                      <textarea
                        value={securityCheckNotes[check.check_key] ?? ""}
                        onChange={(e) =>
                          setSecurityCheckNotes((current) => ({
                            ...current,
                            [check.check_key]: e.target.value,
                          }))
                        }
                        rows={2}
                        className="rounded border border-border px-3 py-2"
                        placeholder={t('page.addNotesBeforeStatus')}
                      />
                    </label>
                  </div>
                );
              })}
            </div>
          </div>

          <div className={`mt-5 rounded border p-4 text-sm ${
            allSecurityChecksPassed
              ? "border-success/20 bg-success/5 text-success/90"
              : "border-warning/20 bg-warning/5 text-warning-text/90"
          }`}>
            {allSecurityChecksPassed
              ? t('page.tradeosReadyDeploy')
              : t('page.completeSecurityChecks')}
          </div>
        </section>
        )}

        {activeSectionAllowed && activeSection === "security-check" && (
        <div className="workspace-flow operations-screen mt-8 grid gap-6 lg:grid-cols-2">
          <div className="rounded border border-border bg-card">
            <RoleManagement
              onRequestConfirm={setConfirmDialog}
              onRolesChanged={(deletedRoleId?: string) => {
                // A role was created, edited or deleted in Role
                // Management — refetch the assignable list at once so
                // the Staff & Permissions dropdown is current when the
                // owner opens it, instead of waiting for the next
                // section entry or a manual reload. On a delete the id
                // is tombstoned and dropped from the dropdown at once:
                // the refetch can return a stale list that still holds
                // the deleted role, and the tombstone stops it coming back.
                if (deletedRoleId) {
                  deletedAssignableRoleIdsRef.current.add(deletedRoleId);
                  setAssignableCustomRoles((prev) => prev.filter((role) => role.id !== deletedRoleId));
                }
                void loadAssignableCustomRoles();
              }}
            />
          </div>
          <div className="rounded border border-border bg-card">
            <SessionManagement />
          </div>
          <div className="rounded border border-border bg-card">
            <LoginLockoutPanel />
          </div>
          <div className="rounded border border-border bg-card">
            <PermissionMatrix />
          </div>
          <div className="rounded border border-border bg-card lg:col-span-2">
            <AuditLogPanel />
          </div>
        </div>
        )}

        {activeSectionAllowed && activeSection === "activity-logs" && (
        <section className="workspace-section operations-screen">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-2xl font-semibold text-foreground">{t('logs.title')}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t('logs.subtitle')}</p>
            </div>
            <button
              type="button"
              onClick={() => fetchAuditLogs(currentOrganizationId)}
              className="rounded border border-border bg-card px-3 py-2 text-sm text-foreground/80 hover:bg-muted/30"
            >
              {t('logs.refresh')}
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="operations-card rounded-xl border border-border bg-card p-3">
              <div className="text-sm text-muted-foreground/80">{t('logs.totalLogs')}</div>
              <div className="mt-1 text-2xl font-semibold text-foreground">{auditLogSummary.total}</div>
            </div>
            <div className="operations-card rounded-xl border border-border bg-card p-3">
              <div className="text-sm text-muted-foreground/80">{t('logs.todayActivity')}</div>
              <div className="mt-1 text-2xl font-semibold text-foreground">{auditLogSummary.today}</div>
            </div>
            <div className="operations-card rounded-xl border border-border bg-card p-3">
              <div className="text-sm text-muted-foreground/80">{t('logs.creates')}</div>
              <div className="mt-1 text-2xl font-semibold text-foreground">{auditLogSummary.creates}</div>
            </div>
            <div className="operations-card rounded-xl border border-border bg-card p-3">
              <div className="text-sm text-muted-foreground/80">{t('logs.updatesDeletes')}</div>
              <div className="mt-1 text-2xl font-semibold text-foreground">{auditLogSummary.updatesDeletes}</div>
            </div>
          </div>

          <div className="mt-5 rounded border border-border bg-card p-4">
            <h3 className="mb-3 text-lg font-medium text-foreground">{t('logs.filters')}</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <label className="flex flex-col gap-2 text-sm text-foreground/80 lg:col-span-2">
                <span>{t('common.search')}</span>
                <input
                  type="search"
                  value={auditLogSearch}
                  onChange={(e) => setAuditLogSearch(e.target.value)}
                  placeholder={t('logs.searchPlaceholder')}
                  className="rounded border border-border px-3 py-2"
                />
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('logs.entityType')}</span>
                <select
                  value={auditLogEntityFilter}
                  onChange={(e) => setAuditLogEntityFilter(e.target.value)}
                  className="rounded border border-border px-3 py-2"
                >
                  <option value="all">{t('logs.allEntityTypes')}</option>
                  {auditLogEntityTypes.map((entityType) => (
                    <option key={entityType} value={entityType}>{entityType.replace(/_/g, " ")}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('logs.action')}</span>
                <select
                  value={auditLogActionFilter}
                  onChange={(e) => setAuditLogActionFilter(e.target.value)}
                  className="rounded border border-border px-3 py-2"
                >
                  <option value="all">{t('logs.allActions')}</option>
                  {auditLogActions.map((action) => (
                    <option key={action} value={action}>{action}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('logs.dateFrom')}</span>
                <input
                  type="date"
                  value={auditLogDateFrom}
                  onChange={(e) => setAuditLogDateFrom(e.target.value)}
                  className="rounded border border-border px-3 py-2"
                />
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('logs.dateTo')}</span>
                <input
                  type="date"
                  value={auditLogDateTo}
                  onChange={(e) => setAuditLogDateTo(e.target.value)}
                  className="rounded border border-border px-3 py-2"
                />
              </label>
            </div>
          </div>

          <div className="mt-5 rounded border border-border bg-card p-4">
            <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="text-lg font-medium text-foreground">{t('logs.entries')}</h3>
              <div className="text-sm text-muted-foreground/80">{t('logs.shownCount').replace('{count}', String(filteredAuditLogs.length))}</div>
            </div>

            {filteredAuditLogs.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('logs.noMatch')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-sm">
                  <thead className="bg-muted/30 text-left text-xs uppercase tracking-wide text-muted-foreground/80">
                    <tr>
                      <th className="px-3 py-2">{t('logs.colTime')}</th>
                      <th className="px-3 py-2">{t('logs.action')}</th>
                      <th className="px-3 py-2">{t('logs.entityType')}</th>
                      <th className="px-3 py-2">{t('logs.colEntityLabel')}</th>
                      <th className="px-3 py-2">{t('logs.colDescription')}</th>
                      <th className="px-3 py-2">{t('logs.colActor')}</th>
                      <th className="px-3 py-2">{t('logs.colDetails')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {filteredAuditLogs.map((log) => {
                      const isExpanded = Boolean(expandedAuditLogIds[log.id]);
                      return (
                        <tr key={log.id} className="align-top">
                          <td className="px-3 py-3 whitespace-nowrap">{formatDate(log.created_at)}</td>
                          <td className="px-3 py-3 font-medium capitalize text-foreground">{log.action}</td>
                          <td className="px-3 py-3">{log.entity_type.replace(/_/g, " ")}</td>
                          <td className="px-3 py-3">{log.entity_label ?? "-"}</td>
                          <td className="px-3 py-3 min-w-[240px]">{log.description ?? "-"}</td>
                          <td className="px-3 py-3">{log.actor_email ?? "-"}</td>
                          <td className="px-3 py-3">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedAuditLogIds((current) => ({
                                  ...current,
                                  [log.id]: !current[log.id],
                                }))
                              }
                              className="rounded border border-border px-2 py-1 text-xs text-foreground/80 hover:bg-muted/30"
                            >
                              {isExpanded ? t('logs.hide') : t('logs.show')}
                            </button>
                            {isExpanded && (
                              <div className="mt-3 grid min-w-[320px] gap-3 lg:grid-cols-2">
                                <div>
                                  <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground/80">{t('logs.oldValues')}</div>
                                  <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-foreground p-3 text-xs text-background">
                                    {JSON.stringify(log.old_values ?? null, null, 2)}
                                  </pre>
                                </div>
                                <div>
                                  <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground/80">{t('logs.newValues')}</div>
                                  <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-foreground p-3 text-xs text-background">
                                    {JSON.stringify(log.new_values ?? null, null, 2)}
                                  </pre>
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
        )}

        {activeSectionAllowed && activeSection === "task-manager" && (
        <section className="workspace-section operations-screen">
          <h2 className="mb-4 text-2xl font-semibold text-foreground">{t('tasks.title')}</h2>

          <div className="workspace-panel rounded-xl border border-border bg-card p-4">
            <h3 className="mb-3 text-lg font-medium text-foreground">{t('tasks.create')}</h3>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('tasks.titleLabel')}</span>
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  className="rounded border border-border px-3 py-2"
                />
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('tasks.type')}</span>
                <select
                  value={taskType}
                  onChange={(e) => setTaskType(e.target.value)}
                  className="rounded border border-border px-3 py-2"
                >
                  {taskTypes.map((type) => (
                    <option key={type} value={type}>{taskTypeLabels[type]}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('tasks.priority')}</span>
                <select
                  value={taskPriority}
                  onChange={(e) => setTaskPriority(e.target.value)}
                  className="rounded border border-border px-3 py-2"
                >
                  {taskPriorities.map((priority) => (
                    <option key={priority} value={priority}>{taskPriorityLabels[priority]}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('sell.statusLabel')}</span>
                <select
                  value={taskStatus}
                  onChange={(e) => setTaskStatus(e.target.value)}
                  className="rounded border border-border px-3 py-2"
                >
                  {taskStatuses.map((status) => (
                    <option key={status} value={status}>{taskStatusLabelMap[status] ?? status}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('tasks.dueDate')}</span>
                <input
                  type="date"
                  value={taskDueDate}
                  onChange={(e) => setTaskDueDate(e.target.value)}
                  className="rounded border border-border px-3 py-2"
                />
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('tasks.relatedCustomer')}</span>
                <select
                  value={selectedTaskCustomerId}
                  onChange={(e) => setSelectedTaskCustomerId(e.target.value)}
                  className="rounded border border-border px-3 py-2"
                >
                  <option value="">{t('tasks.noCustomer')}</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>{customer.customer_name}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('tasks.relatedSupplier')}</span>
                <select
                  value={selectedTaskSupplierId}
                  onChange={(e) => setSelectedTaskSupplierId(e.target.value)}
                  className="rounded border border-border px-3 py-2"
                >
                  <option value="">{t('tasks.noSupplier')}</option>
                  {activeSuppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>{supplier.supplier_name}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('tasks.relatedProduct')}</span>
                <select
                  value={selectedTaskProductId}
                  onChange={(e) => setSelectedTaskProductId(e.target.value)}
                  className="rounded border border-border px-3 py-2"
                >
                  <option value="">{t('tasks.noProduct')}</option>
                  {activeProducts.map((product) => (
                    <option key={product.id} value={String(product.id)}>{product.name}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('tasks.relatedPurchaseInvoice')}</span>
                <select
                  value={selectedTaskPurchaseId}
                  onChange={(e) => setSelectedTaskPurchaseId(e.target.value)}
                  className="rounded border border-border px-3 py-2"
                >
                  <option value="">{t('tasks.noPurchaseInvoice')}</option>
                  {purchaseTransactions.map((transaction) => (
                    <option key={transaction.id} value={transaction.id}>{transaction.invoice_number}</option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-sm text-foreground/80">
                <span>{t('tasks.relatedSalesInvoice')}</span>
                <select
                  value={selectedTaskSaleId}
                  onChange={(e) => setSelectedTaskSaleId(e.target.value)}
                  className="rounded border border-border px-3 py-2"
                >
                  <option value="">{t('tasks.noSalesInvoice')}</option>
                  {salesTransactions.map((transaction) => (
                    <option key={transaction.id} value={transaction.id}>{transaction.invoice_number}</option>
                  ))}
                </select>
              </label>
            </div>

            <label className="mt-4 flex flex-col gap-2 text-sm text-foreground/80">
              <span>{t('sell.notesLabel')}</span>
              <textarea
                value={taskNotes}
                onChange={(e) => setTaskNotes(e.target.value)}
                rows={3}
                className="rounded border border-border px-3 py-2"
              />
            </label>

            <button
              type="button"
              onClick={saveTask}
              disabled={taskLoading}
              className="mt-4 rounded bg-primary px-4 py-2 text-white hover:bg-primary/90 disabled:bg-primary/30"
            >
              {taskLoading ? t('common.saving') : t('tasks.save')}
            </button>
            {taskMessage && <p className="mt-3 text-sm text-success">{taskMessage}</p>}
            {taskError && <p className="mt-3 whitespace-pre-wrap text-sm text-destructive">{taskError}</p>}
          </div>

          <div className="mt-6 rounded border border-warning/20 bg-warning/5 p-4">
            <h3 className="mb-3 text-lg font-medium text-warning-text/80">{t('tasks.suggested')}</h3>
            {taskSuggestions.length === 0 ? (
              <p className="text-sm text-warning-text/90">{t('tasks.noSuggestions')}</p>
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {taskSuggestions.map((suggestion) => (
                  <div key={suggestion.key} className="rounded border border-warning/20 bg-card p-3 text-sm">
                    <div className="font-medium text-foreground">{suggestion.title}</div>
                    <div className="mt-1 text-muted-foreground">{suggestion.reason}</div>
                    <div className="mt-2 flex flex-wrap gap-2 text-xs text-muted-foreground/80">
                      <span>{taskTypeLabels[suggestion.task_type]}</span>
                      <span>{taskPriorityLabels[suggestion.priority]}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => createTaskFromSuggestion(suggestion)}
                      disabled={taskLoading}
                      className="mt-3 rounded border border-primary px-3 py-2 text-sm text-primary hover:bg-primary/5 disabled:border-border disabled:text-muted-foreground"
                    >
                      {t('tasks.createButton')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-6 rounded border border-border bg-card p-4">
            <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <h3 className="text-lg font-medium text-foreground">{t('tasks.listTitle')}</h3>
              <div className="grid gap-2 sm:grid-cols-2 lg:w-[520px]">
                <select
                  value={taskFilter}
                  onChange={(e) => setTaskFilter(e.target.value)}
                  className="rounded border border-border px-3 py-2 text-sm"
                >
                  <option value="all">{t('tasks.filterAll')}</option>
                  <option value="pending">{t('tasks.filterPending')}</option>
                  <option value="in_progress">{t('tasks.filterInProgress')}</option>
                  <option value="completed">{t('tasks.filterCompleted')}</option>
                  <option value="cancelled">{t('tasks.filterCancelled')}</option>
                  <option value="overdue">{t('tasks.filterOverdue')}</option>
                  <option value="due_today">{t('tasks.filterDueToday')}</option>
                  <option value="high_urgent">{t('tasks.filterHighUrgent')}</option>
                  <option value="payment_collection">{t('task.collectionTasks')}</option>
                  <option value="follow_ups">{t('task.customerFollowUps')}</option>
                  <option value="stock_check">{t('task.stockChecks')}</option>
                  <option value="expiry_check">{t('task.expiringStockChecks')}</option>
                </select>
                <input
                  type="search"
                  value={taskSearch}
                  onChange={(e) => setTaskSearch(e.target.value)}
                  placeholder={t('tasks.searchPlaceholder')}
                  className="rounded border border-border px-3 py-2 text-sm"
                />
              </div>
            </div>

            {filteredTasks.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('tasks.noMatch')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-sm">
                  <thead className="bg-muted/30 text-left text-xs uppercase tracking-wide text-muted-foreground/80">
                    <tr>
                      <th className="px-3 py-2">{t('tasks.colTask')}</th>
                      <th className="px-3 py-2">{t('tasks.colType')}</th>
                      <th className="px-3 py-2">{t('tasks.colPriority')}</th>
                      <th className="px-3 py-2">{t('sell.statusLabel')}</th>
                      <th className="px-3 py-2">{t('tasks.colDue')}</th>
                      <th className="px-3 py-2">{t('tasks.colRelated')}</th>
                      <th className="px-3 py-2">{t('tasks.colActions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {filteredTasks.map((task) => {
                      const customer = customers.find((item) => item.id === task.customer_id);
                      const supplier = suppliers.find((item) => item.id === task.supplier_id);
                      const product = products.find((item) => String(item.id) === String(task.product_id));
                      const purchase = purchaseTransactions.find((item) => item.id === task.purchase_transaction_id);
                      const sale = salesTransactions.find((item) => item.id === task.sales_transaction_id);
                      const dueDate = getDateOnly(task.due_date);
                      const isOverdue =
                        task.status !== "completed" &&
                        task.status !== "cancelled" &&
                        Boolean(dueDate && dueDate < todayDateValue);

                      return (
                        <tr key={task.id}>
                          <td className="px-3 py-3">
                            <div className="font-medium text-foreground">{task.title}</div>
                            {task.notes && <div className="mt-1 text-xs text-muted-foreground/80">{task.notes}</div>}
                          </td>
                          <td className="px-3 py-3">{taskTypeLabels[task.task_type] ?? task.task_type}</td>
                          <td className="px-3 py-3">{taskPriorityLabels[task.priority] ?? task.priority}</td>
                          <td className="px-3 py-3">
                            <span className={`rounded px-2 py-1 text-xs font-medium ${
                              task.status === "completed"
                                ? "bg-success/10 text-success"
                                : task.status === "cancelled"
                                  ? "bg-muted text-foreground/80"
                                  : isOverdue
                                    ? "bg-destructive/10 text-destructive"
                                    : "bg-primary/10 text-primary"
                            }`}>
                              {isOverdue ? t('sell.statusOverdue') : taskStatusLabelMap[task.status] ?? task.status}
                            </span>
                          </td>
                          <td className="px-3 py-3">{dueDate ?? t('tasks.noDueDate')}</td>
                          <td className="px-3 py-3 text-xs text-muted-foreground">
                            {customer && <div>{t('sell.customer')}: {customer.customer_name}</div>}
                            {supplier && <div>{t('buy.supplier')}: {supplier.supplier_name}</div>}
                            {product && <div>{t('sell.product')}: {product.name}</div>}
                            {purchase && <div>{t('tasks.relatedPurchase')}: {purchase.invoice_number}</div>}
                            {sale && <div>{t('tasks.relatedSale')}: {sale.invoice_number}</div>}
                            {!customer && !supplier && !product && !purchase && !sale && <div>-</div>}
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex flex-col gap-2">
                              {task.status !== "in_progress" && task.status !== "completed" && task.status !== "cancelled" && (
                                <button
                                  type="button"
                                  onClick={() => updateTaskStatus(task.id, "in_progress")}
                                  className="rounded border border-primary px-2 py-1 text-xs text-primary hover:bg-primary/5"
                                >
                                  {t('tasks.markInProgress')}
                                </button>
                              )}
                              {task.status !== "completed" && task.status !== "cancelled" && (
                                <button
                                  type="button"
                                  onClick={() => updateTaskStatus(task.id, "completed")}
                                  className="rounded border border-success px-2 py-1 text-xs text-success hover:bg-success/5"
                                >
                                  {t('tasks.markCompleted')}
                                </button>
                              )}
                              {task.status !== "cancelled" && task.status !== "completed" && (
                                <button
                                  type="button"
                                  onClick={() => updateTaskStatus(task.id, "cancelled")}
                                  className="rounded border border-muted-foreground px-2 py-1 text-xs text-foreground/80 hover:bg-muted/30"
                                >
                                  {t('tasks.cancelTask')}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
        )}

        {activeSectionAllowed && activeSection === "business-settings" && (
          <BusinessSettingsView
            businessSettingsName={businessSettingsName}
            setBusinessSettingsName={setBusinessSettingsName}
            businessSettingsPhone={businessSettingsPhone}
            setBusinessSettingsPhone={setBusinessSettingsPhone}
            businessSettingsAddress={businessSettingsAddress}
            setBusinessSettingsAddress={setBusinessSettingsAddress}
            businessSettingsCity={businessSettingsCity}
            setBusinessSettingsCity={setBusinessSettingsCity}
            businessSettingsLogoUrl={businessSettingsLogoUrl}
            setBusinessSettingsLogoUrl={setBusinessSettingsLogoUrl}
            businessSettingsWhatsapp={businessSettingsWhatsapp}
            setBusinessSettingsWhatsapp={setBusinessSettingsWhatsapp}
            businessSettingsEmail={businessSettingsEmail}
            setBusinessSettingsEmail={setBusinessSettingsEmail}
            businessSettingsMapsUrl={businessSettingsMapsUrl}
            businessSettingsLatitude={businessSettingsLatitude}
            setBusinessSettingsLatitude={setBusinessSettingsLatitude}
            businessSettingsLongitude={businessSettingsLongitude}
            setBusinessSettingsLongitude={setBusinessSettingsLongitude}
            businessSettingsNtn={businessSettingsNtn}
            setBusinessSettingsNtn={setBusinessSettingsNtn}
            businessSettingsStrn={businessSettingsStrn}
            setBusinessSettingsStrn={setBusinessSettingsStrn}
            owner={isOwner()}
            activeOwner={currentProfile?.role === 'owner' && currentProfile?.is_active === true}
            desktop={isDesktopApp()}
            settingsPage={settingsPage}
            navigateSettings={navigateSettings}
            settingsLoadState={settingsLoadState}
            settingsReady={settingsReady}
            settingsToast={settingsToast}
            setSettingsToast={setSettingsToast}
            showSettingsToast={showSettingsToast}
            businessSettingsError={businessSettingsError}
            setBusinessSettingsError={setBusinessSettingsError}
            settingsFieldErrors={settingsFieldErrors}
            booksCurrency={booksCurrency}
            searchScopeKey={searchScopeKey}
            authorizedFetch={authorizedFetch}
            cloudFetch={cloudFetch}
            profileExtrasAvailable={profileExtrasAvailable}
            logoUploading={logoUploading}
            handleUploadBusinessLogo={handleUploadBusinessLogo}
            handleBusinessSettingsMapsUrlChange={handleBusinessSettingsMapsUrlChange}
            mapsPinStatus={mapsPinStatus}
            renderSettingsSaveBar={renderSettingsSaveBar}
            backupBusy={backupBusy}
            setBackupBusy={setBackupBusy}
            backupLegacyPending={backupLegacyPending}
            handleExportBackup={handleExportBackup}
            handleRestoreBackup={handleRestoreBackup}
            backupHistory={backupHistory}
            setBackupHistory={setBackupHistory}
            webRestorePending={webRestorePending}
            setWebRestorePending={setWebRestorePending}
            webRestoreConfirmed={webRestoreConfirmed}
            setWebRestoreConfirmed={setWebRestoreConfirmed}
            businessSettingsDrawerNoSaleStaffAllowed={businessSettingsDrawerNoSaleStaffAllowed}
            setBusinessSettingsDrawerNoSaleStaffAllowed={setBusinessSettingsDrawerNoSaleStaffAllowed}
            drawerEvents={drawerEvents}
            drawerEventsLoading={drawerEventsLoading}
            fetchDrawerEvents={fetchDrawerEvents}
            drawerEventTypeFilter={drawerEventTypeFilter}
            setDrawerEventTypeFilter={setDrawerEventTypeFilter}
            drawerEventResultFilter={drawerEventResultFilter}
            setDrawerEventResultFilter={setDrawerEventResultFilter}
          />
        )}

        {saleAlert && (
          <div className="fixed bottom-6 right-6 z-[100] w-[340px] max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-card p-4 shadow-lg animate-scaleIn">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-500">
                <Bell className="size-4.5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground">{saleAlert.title}</p>
                {saleAlert.body && <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">{saleAlert.body}</p>}
                <button
                  type="button"
                  onClick={() => {
                    setSaleAlert(null);
                    if (saleAlert.entity_id) {
                      void openDraftReview(saleAlert.entity_id, saleAlert.id);
                    } else {
                      handleSectionChange("sales");
                      setSalesTab("orders");
                      setSalesOrderStatusFilter("pending_approval");
                      refreshSalesOrders();
                    }
                  }}
                  className="mt-2 rounded bg-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-primary/90"
                >
                  {t('draft.reviewApprove')}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setSaleAlert(null)}
                className="text-muted-foreground hover:text-foreground"
                title={t('draft.dismiss')}
              >
                <X className="size-4" />
              </button>
            </div>
          </div>
        )}

        {confirmDialog && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center bg-foreground/30 p-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-label={confirmDialog.title}
              className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-xl"
            >
              <h3 className="text-lg font-semibold text-foreground">{confirmDialog.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{confirmDialog.body}</p>
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDialog(null)}
                  className="rounded border border-border px-4 py-2 text-sm text-foreground/80 hover:bg-muted/30"
                >{t('page.jsxKeep')}</button>
                <button
                  type="button"
                  onClick={() => {
                    const action = confirmDialog.onConfirm;
                    setConfirmDialog(null);
                    action();
                  }}
                  className="rounded bg-destructive px-4 py-2 text-sm font-medium text-white hover:opacity-90"
                >
                  {confirmDialog.confirmLabel}
                </button>
              </div>
            </div>
          </div>
        )}

        {draftReviewOrder && (() => {
          const order = draftReviewOrder;
          const orderItems = salesOrderItems.filter((item) => item.sales_order_id === order.id);
          const customer = customers.find((c) => c.id === order.customer_id);
          // The total the owner is approving: line subtotal minus the invoice
          // discount, plus tax — the same math as the normal save. Drafts
          // created before this slice carry 0/0/0, so the result equals the
          // plain item sum for them.
          let reviewAmounts: { invoiceDiscount: number; tax: number; total: number } | null = null;
          try {
            reviewAmounts = calculateSaleAmounts(
              orderItems.map((item) => ({ quantity: item.quantity_ordered, sellingPrice: item.unit_price ?? 0, discount: item.discount ?? 0 })),
              { invoiceDiscount: order.invoice_discount ?? 0, invoiceDiscountType: order.invoice_discount_type ?? "flat", taxRate: order.tax_rate ?? 0 },
            );
          } catch {
            reviewAmounts = null;
          }
          const total = reviewAmounts?.total ?? orderItems.reduce(
            (sum, item) => sum + Number(item.quantity_ordered) * Number(item.unit_price ?? 0) - Number(item.discount ?? 0),
            0
          );
          return (
            <div className="fixed inset-0 z-[110] flex items-center justify-center bg-foreground/30 p-4">
              <div className="w-full max-w-lg rounded-xl border border-border bg-card p-5 shadow-xl">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold text-foreground">{t('draft.title')}</h3>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {order.so_number} · {t('draft.by')} {order.created_by_profile_id ? (
                        <span className="font-medium text-foreground">{staffProfiles.find((p) => p.id === order.created_by_profile_id)?.display_name ?? t('draft.employee')}</span>
                      ) : t('draft.employee')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDraftReviewOrder(null)}
                    className="text-muted-foreground hover:text-foreground"
                    title={t('common.close')}
                  >
                    <X className="size-5" />
                  </button>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded border border-border bg-muted/30 p-3">
                    <div className="text-xs text-muted-foreground">{t('sell.customer')}</div>
                    <div className="mt-0.5 font-medium text-foreground">{customer?.customer_name ?? t('sell.unknown')}</div>
                  </div>
                  <div className="rounded border border-border bg-muted/30 p-3">
                    <div className="text-xs text-muted-foreground">{t('activity.payment')}</div>
                    <div className={`mt-0.5 font-medium capitalize ${order.payment_type === "cash" ? "text-success" : order.payment_type === "card" ? "text-primary" : "text-warning-text"}`}>
                      {order.payment_type === "cash" ? t('sell.paymentCash') : order.payment_type === "card" ? t('sell.paymentCard') : `${t('sell.paymentCredit')}${order.credit_days ? ` (${order.credit_days}d)` : ""}`}
                    </div>
                  </div>
                </div>

                <div className="mt-3 rounded border border-border">
                  <div className="border-b border-border bg-muted/30 px-3 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {t('draft.items')}
                  </div>
                  <ul className="divide-y divide-border">
                    {orderItems.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">{t('draft.noItems')}</li>}
                    {orderItems.map((item) => {
                      const product = products.find((p) => String(p.id) === String(item.product_id));
                      return (
                        <li key={item.sales_order_id + String(item.product_id)} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                          <span className="min-w-0 truncate text-foreground/90">{product?.name ?? t('draft.unknownProduct')}</span>
                          <span className="shrink-0 text-muted-foreground">
                            {formatStockQty(item.quantity_ordered)} × {formatBooksMoney(Number(item.unit_price ?? 0))}
                            {Number(item.discount ?? 0) > 0 && <span className="ml-1 text-destructive">-{formatBooksMoney(Number(item.discount))}</span>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  {reviewAmounts && reviewAmounts.invoiceDiscount > 0 && (
                    <div className="flex items-center justify-between px-3 py-2 text-sm text-foreground/90">
                      <span>{t('sell.invoiceDiscountRow')}{order.invoice_discount_type === "percent" ? ` (${order.invoice_discount}%)` : ""}</span>
                      <span>-{formatBooksMoney(reviewAmounts.invoiceDiscount)}</span>
                    </div>
                  )}
                  {reviewAmounts && reviewAmounts.tax > 0 && (
                    <div className="flex items-center justify-between px-3 py-2 text-sm text-foreground/90">
                      <span>{t('sell.tax')} ({order.tax_rate}%)</span>
                      <span>{formatBooksMoney(reviewAmounts.tax)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between border-t border-border px-3 py-2 text-sm font-semibold text-foreground">
                    <span>{t('common.total')}</span>
                    <span>{formatBooksMoney(total)}</span>
                  </div>
                  {order.payment_type === "cash" && order.cash_received !== null && order.cash_received !== undefined && draftReviewAction !== "approve" && (
                    <div className="flex items-center justify-between px-3 py-2 text-sm text-foreground/90">
                      <span>{t('pos.cashReceived')}</span>
                      <span>{formatBooksMoney(Number(order.cash_received))}</span>
                    </div>
                  )}
                </div>

                <InvoicePaymentBreakdown value={order.split_tender} />
                {!order.split_tender && order.payment_type === "cash" && draftReviewAction === "approve" && order.status === "pending_approval" && (
                  <div className="mt-3">
                    <label className="mb-1 block text-xs font-medium text-foreground/80">{t('pos.cashReceived')}</label>
                    <input
                      type="text" inputMode="decimal"
                      value={draftReviewCashReceived}
                      onChange={(e) => setDraftReviewCashReceived(e.target.value)}
                      placeholder={String(total)}
                      className="w-full rounded border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground outline-none focus:border-primary"
                    />
                    {draftReviewCashReceived.trim() !== "" && Number.isFinite(safeNumber(draftReviewCashReceived)) && (
                      <p className="mt-1 text-xs text-muted-foreground/80">
                        {safeNumber(draftReviewCashReceived) >= total
                          ? `${t('pos.changeDueLabel')} ${formatBooksMoney(safeNumber(draftReviewCashReceived) - total)}`
                          : `${t('pos.cashShortBy')} ${formatBooksMoney(total - safeNumber(draftReviewCashReceived))}`}
                      </p>
                    )}
                  </div>
                )}

                {order.notes && <div className="mt-3 text-xs text-muted-foreground/80">{t('sell.notesLabel')}: {order.notes}</div>}

                {draftReviewAction === "reject" && (
                  <div className="mt-3">
                    <label className="mb-1 block text-xs font-medium text-foreground/80">{t('draft.rejectionReason')}</label>
                    <textarea
                      value={draftReviewReason}
                      onChange={(e) => setDraftReviewReason(e.target.value)}
                      rows={2}
                      placeholder={t('draft.rejectionPlaceholder')}
                      className="w-full rounded border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                    />
                  </div>
                )}

                {order.status !== "pending_approval" && (
                  <p className="mt-4 text-sm text-muted-foreground">{t('draft.notPendingAnymore')}</p>
                )}

                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDraftReviewOrder(null)}
                    className="rounded border border-border px-4 py-2 text-sm text-foreground/80 hover:bg-muted/30"
                  >
                    {t('common.cancel')}
                  </button>
                  {order.status === "pending_approval" && (
                    <button
                      type="button"
                      onClick={() => submitDraftReview()}
                      disabled={draftReviewLoading}
                      className={cn(
                        "rounded px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50",
                        draftReviewAction === "reject" ? "bg-destructive" : "bg-primary"
                      )}
                    >
                      {draftReviewLoading
                        ? t('draft.working')
                        : draftReviewAction === "reject"
                          ? t('draft.rejectDraft')
                          : t('draft.approveConvert')}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

          </div>
    </DashboardLayout>
  );
}
