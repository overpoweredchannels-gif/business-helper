"use client";

import { useCallback, useEffect, useState } from "react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { readJsonBody } from "@/lib/tradeos/safe-json";
import { formatBooksMoney, formatDate as formatSharedDate } from "@/lib/tradeos/formatters";
import { Banknote, Loader2, AlertCircle, User } from "lucide-react";

// Hub Collections tab (Employee Settings hub, slice 3, 30 Nov 2026): the
// owner overview of every pending employee cash collection, grouped by
// employee. Collecting itself happens in the employee profile
// (EmployeeCashCollections) — this tab only shows who still owes what and
// opens the profile. Fetches go through cloudFetch + readJsonBody so the
// desktop app never throws the empty-body JSON error.

interface PendingSale {
  id: string;
  invoice_number: string;
  customer_name: string;
  shop_name: string | null;
  employee_id: string;
  employee_name: string;
  sale_date: string;
  total_amount: number;
  collected: number;
  credited: number;
  remaining: number;
}

export default function CollectionsOverview({ onOpenProfile }: { onOpenProfile: (employeeId: string) => void }) {
  const { t } = useRegional();
  const [sales, setSales] = useState<PendingSale[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await cloudFetch("/api/employee-collections?mode=pending");
      const data = await readJsonBody(res);
      if (!data?.ok) throw new Error((data?.error as string | undefined) || t('employees.collections.loadFailed'));
      setSales((data.sales ?? []) as PendingSale[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('employees.collections.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const groups = new Map<string, { name: string; sales: PendingSale[]; total: number }>();
  for (const sale of sales) {
    const group = groups.get(sale.employee_id) ?? { name: sale.employee_name, sales: [], total: 0 };
    group.sales.push(sale);
    group.total = Math.round((group.total + sale.remaining) * 100) / 100;
    groups.set(sale.employee_id, group);
  }
  const ordered = [...groups.entries()].sort((a, b) => b[1].total - a[1].total);
  const grandTotal = Math.round(ordered.reduce((sum, [, g]) => sum + g.total, 0) * 100) / 100;

  return (
    <div className="grid gap-6">
      <div>
        <h2 className="font-heading font-bold text-2xl text-foreground">{t('employees.collections.overviewTitle')}</h2>
        <p className="text-sm text-body mt-1">
          {t('employees.collections.totalPending')}:{" "}
          <span className="font-semibold text-foreground tabular-nums">{formatBooksMoney(grandTotal)}</span>
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-destructive/30 bg-destructive-bg p-4 text-sm text-destructive">
          <AlertCircle className="size-4 mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3">
          <Loader2 className="size-8 text-primary animate-spin" />
          <p className="text-sm text-body">{t('team.loading')}</p>
        </div>
      ) : ordered.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center">
          <Banknote className="size-8 text-light-text mx-auto mb-3" />
          <p className="text-sm text-body">{t('employees.collections.overviewEmpty')}</p>
        </div>
      ) : (
        <div className="grid gap-4">
          {ordered.map(([employeeId, group]) => (
            <div key={employeeId} className="rounded-2xl border border-border bg-card p-5 grid gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="size-10 rounded-xl bg-primary-light flex items-center justify-center shrink-0">
                    <User className="size-5 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">{group.name}</div>
                    <div className="text-xs text-body">
                      {t('employees.collections.salesCount').replace('{count}', String(group.sales.length))}
                      {" · "}
                      {t('employees.collections.remainingLabel')}:{" "}
                      <span className="font-semibold text-foreground tabular-nums">{formatBooksMoney(group.total)}</span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenProfile(employeeId)}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t('employees.collections.openProfile')}
                </button>
              </div>
              <div className="divide-y divide-border rounded-lg border border-border">
                {group.sales.map((sale) => (
                  <div key={sale.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span className="text-foreground min-w-0">
                      <span className="block font-medium">{sale.invoice_number}</span>
                      <span className="block text-xs text-body truncate">
                        {sale.shop_name ?? sale.customer_name} · {formatSharedDate(sale.sale_date)}
                      </span>
                    </span>
                    <span className="font-semibold text-foreground tabular-nums shrink-0">
                      {formatBooksMoney(sale.remaining)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
