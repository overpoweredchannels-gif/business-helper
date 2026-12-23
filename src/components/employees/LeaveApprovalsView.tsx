"use client";

import { useCallback, useEffect, useState } from "react";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { readJsonBody } from "@/lib/tradeos/safe-json";
import { formatDate } from "@/lib/tradeos/formatters";
import { Loader2, AlertCircle, CalendarClock, Check, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useRegional } from "@/components/regional/RegionalProvider";

// Leave approvals, moved from /manager/leaves (Employee Settings slice 2,
// 30 Nov 2026). Same UI and logic as the manager page; the fetches go
// through cloudFetch + readJsonBody so the desktop app never throws the
// empty-body JSON error on this view. Approvals are owner-only (server
// enforces it with requireOwner on PATCH /api/leave).

interface LeaveRequest {
  id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  reason: string | null;
  status: string;
  created_at: string;
  review_note: string | null;
  employee: { id: string; full_name: string; designation: string | null } | null;
}

const TYPE_KEYS: Record<string, "salesman.leave.typeAnnual" | "salesman.leave.typeSick" | "salesman.leave.typeCasual" | "salesman.leave.typeUnpaid" | "salesman.leave.typeOther"> = {
  annual: "salesman.leave.typeAnnual",
  sick: "salesman.leave.typeSick",
  casual: "salesman.leave.typeCasual",
  unpaid: "salesman.leave.typeUnpaid",
  other: "salesman.leave.typeOther",
};

const STATUS_TONE: Record<string, string> = {
  pending: "text-warning-text bg-warning/10",
  approved: "text-success bg-success/10",
  rejected: "text-destructive bg-destructive/10",
  cancelled: "text-muted-foreground bg-muted",
};

export default function LeaveApprovalsView({ employeeId }: { employeeId?: string }) {
  const { t } = useRegional();
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("pending");
  const [actingId, setActingId] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setRequests([]);
    try {
      const query = new URLSearchParams({ scope: "all", status: filter });
      if (employeeId) query.set("employee_id", employeeId);
      const res = await cloudFetch(`/api/leave?${query}`);
      const data = await readJsonBody(res);
      if (data?.ok) setRequests(data.requests ?? []);
      else setError(t('salesman.leave.loadFailed'));
    } catch {
      setError(t('tracking.networkError'));
    } finally {
      setLoading(false);
    }
  }, [employeeId, filter, t]);

  useEffect(() => {
    load();
  }, [load]);

  const review = async (id: string, status: "approved" | "rejected") => {
    setActingId(id);
    setReviewed(null);
    try {
      const res = await cloudFetch(`/api/leave?id=${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await readJsonBody(res);
      if (!data?.ok) throw new Error((data?.error as string | undefined) || t('manager.leaves.updateFailed'));
      await load();
      setReviewed(t(status === "approved" ? 'salesman.collections.status.approved' : 'salesman.collections.status.rejected'));
    } catch {
      setError(t('manager.leaves.updateRequestFailed'));
    } finally {
      setActingId(null);
    }
  };

  const statusLabels: Record<string, string> = { pending: t('salesman.collections.status.pending'), approved: t('salesman.collections.status.approved'), rejected: t('salesman.collections.status.rejected'), cancelled: t('manager.leaves.statusCancelled') };
  const filterOptions: Array<[string, string]> = [["pending", statusLabels.pending], ["approved", statusLabels.approved], ["rejected", statusLabels.rejected], ["all", t('fsm.notifications.filterAll')]];

  return (
    <div className="grid gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-heading font-bold text-2xl text-foreground">{t('salesman.leave.title')}</h2>
          <p className="text-sm text-body mt-1">{t('manager.leaves.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {filterOptions.map(([v, l]) => (
            <button
              key={v}
              onClick={() => setFilter(v)}
              className={cn(
                "min-h-11 rounded-lg px-3 py-1.5 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                filter === v ? "bg-primary text-primary-foreground" : "bg-card border border-border text-body hover:bg-muted"
              )}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl border border-destructive/30 bg-destructive-bg p-4 text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" /> {error}
          <button type="button" className="min-h-11 px-3 underline focus-visible:ring-2 focus-visible:ring-ring" onClick={load}>{t('dashboard.retry')}</button>
        </div>
      )}

      {reviewed && <p role="status" className="rounded-xl border border-border bg-card p-3 text-sm text-foreground">{reviewed}</p>}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3">
          <Loader2 className="size-8 text-primary animate-spin" />
          <p className="text-sm text-body">{t('manager.leaves.loading')}</p>
        </div>
      ) : error && requests.length === 0 ? null : requests.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-light-text">
          <CalendarClock className="size-8 mx-auto mb-2 opacity-50" />
          {filter === "all" ? t('manager.leaves.noRequests') : t('manager.leaves.noFilteredRequests').replace('{filter}', statusLabels[filter] ?? filter)}
        </div>
      ) : (
        <div className="grid gap-4">
          {requests.map((r) => {
            const days = Math.max(1, Math.round((new Date(r.end_date).getTime() - new Date(r.start_date).getTime()) / 86400000) + 1);
            return (
              <div key={r.id} className="rounded-2xl border border-border bg-card p-5">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <div className="size-9 rounded-xl bg-primary-light flex items-center justify-center font-heading font-bold text-primary">
                        {r.employee?.full_name.slice(0, 1).toUpperCase() ?? "?"}
                      </div>
                      <div>
                        <div className="font-medium text-foreground">{r.employee?.full_name ?? t('sell.unknown')}</div>
                        <div className="text-xs text-body capitalize">{r.employee?.designation ?? t('supervisor.att.staffFallback')}</div>
                      </div>
                    </div>
                    <div className="mt-3 text-sm">
                      <span className="font-medium text-foreground">{TYPE_KEYS[r.leave_type] ? t(TYPE_KEYS[r.leave_type]) : r.leave_type} {t('manager.leaves.leaveWord')}</span>
                      <span className="text-body ml-2">
                        {formatDate(r.start_date)} → {formatDate(r.end_date)}
                        <span className="text-light-text ml-1">({days === 1 ? t('manager.leaves.daysOne').replace('{days}', String(days)) : t('manager.leaves.daysMany').replace('{days}', String(days))})</span>
                      </span>
                    </div>
                    {r.reason && <div className="text-sm text-body mt-1">{r.reason}</div>}
                    {r.review_note && <div className="text-xs text-light-text mt-1">{t('buy.notesPrefix')} {r.review_note}</div>}
                  </div>
                  <div className="flex flex-col items-start sm:items-end gap-2 shrink-0">
                    <span className={cn("inline-flex px-2.5 py-1 rounded-full text-xs font-medium capitalize", STATUS_TONE[r.status] ?? "bg-muted text-muted-foreground")}>
                      {statusLabels[r.status] ?? r.status}
                    </span>
                    {r.status === "pending" && (
                      <div className="flex gap-2">
                        <button
                          onClick={() => review(r.id, "approved")}
                          disabled={actingId === r.id}
                          className="inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg bg-success px-3 py-1.5 text-xs font-medium text-success-foreground hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                        >
                          <Check className="size-3.5" /> {t('manager.collections.approve')}
                        </button>
                        <button
                          onClick={() => review(r.id, "rejected")}
                          disabled={actingId === r.id}
                          className="inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg bg-destructive px-3 py-1.5 text-xs font-medium text-destructive-foreground hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                        >
                          <X className="size-3.5" /> {t('sell.reject')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
