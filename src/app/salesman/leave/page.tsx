"use client";

import { useCallback, useEffect, useState } from "react";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { readJsonBody } from "@/lib/tradeos/safe-json";
import { formatDate } from "@/lib/tradeos/formatters";
import { CalendarPlus, Loader2, AlertCircle, CalendarClock } from "lucide-react";
import { cn } from "@/lib/utils";
import { useRegional } from "@/components/regional/RegionalProvider";

interface LeaveRequest {
  id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  reason: string | null;
  status: string;
  created_at: string;
  review_note: string | null;
}


const STATUS_TONE: Record<string, string> = {
  pending: "text-warning-text bg-warning/10",
  approved: "text-success bg-success/10",
  rejected: "text-destructive bg-destructive/10",
  cancelled: "text-muted-foreground bg-muted",
};

export default function LeavePage() {
  const { t } = useRegional();
  const TYPE_LABEL: Record<string, string> = {
    annual: t('salesman.leave.typeAnnual'),
    sick: t('salesman.leave.typeSick'),
    casual: t('salesman.leave.typeCasual'),
    unpaid: t('salesman.leave.typeUnpaid'),
    other: t('salesman.leave.typeOther'),
  };
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const [leaveType, setLeaveType] = useState("annual");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [reason, setReason] = useState("");
  const [dutyDate, setDutyDate] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setRequests([]);
    try {
      const res = await cloudFetch("/api/leave?scope=mine");
      const data = await readJsonBody(res);
      if (data?.ok) {
        setRequests(data.requests ?? []);
        if (typeof data.today === "string") {
          setDutyDate(data.today);
          setStartDate(previous => previous || data.today);
        }
      } else setError(t('salesman.leave.loadFailed'));
    } catch {
      setError(t('tracking.networkError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async () => {
    if (!startDate) {
      setMessage({ type: "error", text: t('salesman.leave.startDateRequired') });
      return;
    }
    if (endDate && endDate < startDate) {
      setMessage({ type: "error", text: "Choose an end date on or after the start date." });
      return;
    }
    setSubmitting(true);
    setMessage(null);
    try {
      const res = await cloudFetch("/api/leave", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leave_type: leaveType, start_date: startDate, end_date: endDate || startDate, reason }),
      });
      const data = await readJsonBody(res);
      if (!data?.ok) throw new Error(t('salesman.leave.submitFailed'));
      setMessage({ type: "ok", text: t('salesman.leave.submitted') });
      setLeaveType("annual");
      setStartDate(dutyDate);
      setEndDate("");
      setReason("");
      await load();
    } catch {
      setMessage({ type: "error", text: t('salesman.leave.failed') });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading font-bold text-2xl text-foreground">{t('salesman.leave.title')}</h1>
        <p className="text-sm text-body mt-1">{t('salesman.leave.subtitle')}</p>
      </div>

      <div className="rounded-2xl border border-border bg-card p-5">
        <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2">
          <CalendarPlus className="size-5 text-primary" /> {t('salesman.leave.newRequest')}
        </h2>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm">
            <span className="text-body">{t('salesman.leave.type')}</span>
            <select
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value)}
              className="min-h-11 min-w-0 rounded-lg border border-input bg-background px-3 py-2 focus-visible:ring-2 focus-visible:ring-ring"
            >
              {Object.entries(TYPE_LABEL).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </label>
          <div className="grid min-w-0 gap-3 min-[420px]:grid-cols-2">
            <label className="grid min-w-0 gap-1.5 text-sm">
              <span className="text-body">{t('salesman.leave.startDate')}</span>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 focus-visible:ring-2 focus-visible:ring-ring" />
            </label>
            <label className="grid min-w-0 gap-1.5 text-sm">
              <span className="text-body">{t('salesman.leave.endDate')}</span>
              <input type="date" value={endDate || startDate} min={startDate || undefined} onChange={(e) => setEndDate(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 focus-visible:ring-2 focus-visible:ring-ring" />
            </label>
          </div>
        </div>
        <label className="grid gap-1.5 text-sm mt-4">
          <span className="text-body">{t('salesman.leave.reason')}</span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            placeholder={t('salesman.leave.reasonBrief')}
            className="rounded-lg border border-border bg-background px-3 py-2 resize-none"
          />
        </label>
        <button
          onClick={submit}
          disabled={submitting}
          className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          {submitting && <Loader2 className="size-4 animate-spin" />}
          {t('salesman.leave.submitRequest')}
        </button>
      </div>

      {message && (
        <div
          className={cn(
            "rounded-2xl border p-4 text-sm",
            message.type === "ok" ? "border-success/30 bg-success/10 text-success" : "border-destructive/30 bg-destructive-bg text-destructive"
          )}
        >
          {message.text}
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-destructive/30 bg-destructive-bg p-4 text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" /> {error}
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3">
          <Loader2 className="size-8 text-primary animate-spin" />
          <p className="text-sm text-body">{t('salesman.leave.loading')}</p>
        </div>
      ) : error && requests.length === 0 ? null : requests.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-light-text">
          <CalendarClock className="size-8 mx-auto mb-2 opacity-50" />
          {t('salesman.leave.noLeave')}
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card divide-y divide-border/40">
          {requests.map((r) => (
            <div key={r.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-medium text-foreground">
                  {TYPE_LABEL[r.leave_type] ?? r.leave_type} {t('salesman.leave.leaveWord')}
                  <span className="text-sm font-normal text-body ml-2">
                    {formatDate(r.start_date)} → {formatDate(r.end_date)}
                  </span>
                </div>
                {r.reason && <div className="text-xs text-body mt-0.5">{r.reason}</div>}
                {r.review_note && <div className="text-xs text-light-text mt-0.5">{t('salesman.leave.reviewNote')}: {r.review_note}</div>}
              </div>
              <span className={cn("inline-flex px-2.5 py-1 rounded-full text-xs font-medium capitalize", STATUS_TONE[r.status] ?? "bg-muted text-muted-foreground")}>
                {r.status}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
