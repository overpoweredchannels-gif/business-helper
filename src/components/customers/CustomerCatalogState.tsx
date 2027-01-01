import type { DashboardReadStatus } from "@/lib/dashboard/data-read-state";
import { useRegional } from "@/components/regional/RegionalProvider";

/**
 * Compact failure banner with retry, shown above the customers list when a
 * catalog refresh fails.
 *
 * A same-account transient failure keeps previously loaded rows visible and
 * selectable — entered drafts are preserved — but the failure must never be
 * silent, hence the persistent banner even when stale rows are rendered.
 * Account/organization switches and logout clear the catalog and selections
 * outright instead (see clearDashboardSourceData in src/app/page.tsx).
 */
export function CustomerCatalogErrorBanner({
  onRetry,
  hasStaleData,
}: {
  onRetry: () => void;
  hasStaleData: boolean;
}) {
  const { t } = useRegional();
  return (
    <div role="alert" className="space-y-2 rounded-lg border border-destructive/30 bg-destructive-bg p-3">
      <p className="text-sm text-destructive">
        {hasStaleData
          ? t('customers.catalog.staleError')
          : t('customers.catalog.loadError')}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-11 rounded border border-border bg-card px-3 py-2 text-sm text-foreground/80 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t('ai.assistant.retry')}
      </button>
    </div>
  );
}

/**
 * Distinct UI states for the customer list, driven by the shared dashboard
 * read-state contract:
 * - "loading" / "not-loaded": the list is being fetched (or no fetch has
 *   started yet for the current account/organization).
 * - "failed": the refresh failed. The caller renders the banner above the
 *   retained rows; this component renders the banner when no rows match, so
 *   the warning is never duplicated and never silent. Retained rows stay
 *   visible and selectable, so drafts and selections survive a same-account
 *   transient failure.
 * - "successful-empty": the organization genuinely has no customers.
 * - "successful-populated": the query matched nothing (caller shows the list
 *   otherwise; this component then renders nothing).
 */
export function CustomerCatalogState({
  status,
  searchQuery,
  matchCount,
  hasCustomers,
  onRetry,
}: {
  status: DashboardReadStatus;
  searchQuery: string;
  matchCount: number;
  hasCustomers: boolean;
  onRetry: () => void;
}) {
  const { t } = useRegional();
  if (status === "loading" || status === "not-loaded") {
    return (
      <div role="status" aria-live="polite" aria-label={t('manager.customers.loading')} className="space-y-3">
        <span className="sr-only">{t('manager.customers.loading')}</span>
        {[0, 1, 2].map((row) => <div key={row} className="h-20 animate-pulse rounded-xl border border-border bg-muted/50" />)}
      </div>
    );
  }

  if (status === "failed") {
    return <CustomerCatalogErrorBanner onRetry={onRetry} hasStaleData={hasCustomers} />;
  }

  if (status === "successful-empty") {
    return <p className="text-sm text-muted-foreground">{t('summary.noCustomers')}</p>;
  }

  const trimmed = searchQuery.trim();
  if (matchCount === 0 && trimmed) {
    return <p className="text-sm text-muted-foreground">{t('customers.catalog.noMatch').replace('{query}', trimmed)}</p>;
  }

  return null;
}
