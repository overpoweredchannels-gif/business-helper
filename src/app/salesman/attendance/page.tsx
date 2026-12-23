"use client";

import { useCallback, useEffect, useState } from "react";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { readJsonBody } from "@/lib/tradeos/safe-json";
import { Clock, Loader2, AlertCircle, CheckCircle2, LogIn, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { acquireBrowserLocation, getBrowserLocationErrorMessage } from "@/lib/location/browser-geolocation";
import { deriveDutyState, dutyToday, isStaleOpenRecord } from "@/lib/attendance/duty-state";
import { useRegional } from "@/components/regional/RegionalProvider";
import { localeFor } from "@/lib/regional/settings";
import { renderDeferred, type DeferredMessage } from "@/lib/regional/deferred";
import type { MessageKey } from "@/lib/regional/messages";
import { formatCalendarDate } from "@/lib/regional/dates";
import { EmployeeCalendar } from "@/components/employees/EmployeeCardViews";

interface AttendanceRecord {
  id: string;
  date: string;
  status: string;
  duty_start?: string | null;
  duty_end?: string | null;
  total_hours?: number | null;
}

/** Error/status values: raw server strings stay untranslated; app-owned messages
 * are stored as keys and translated during render so they follow language switches. */
type Notice = string | DeferredMessage;

export default function AttendancePage() {
  const { t, language } = useRegional();
  const locale = localeFor(language);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [calendarRevision, refreshCalendar] = useState(0);
  // Duty-timezone date from GET /api/attendance (additive `today`).
  // Null until the first load settles; the card derives from it so an
  // old open row can never pose as today's session.
  const [todayDate, setTodayDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Notice | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "error"; text: Notice } | null>(null);
  const [acting, setActing] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<DeferredMessage | null>(null);
  // Last clock action (in/out) so the location-denial hint's Retry button
  // re-runs the same action; showLocationHint is set only for code 1.
  const [lastClockAction, setLastClockAction] = useState<"clock_in" | "clock_out" | null>(null);
  const [showLocationHint, setShowLocationHint] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setLoadError(false);
    try {
      const res = await cloudFetch("/api/attendance?limit=30");
      const data = await readJsonBody(res);
      if (data?.ok) {
        setRecords(data.records ?? []);
        // Older servers omit `today`; fall back to the device-local
        // date rather than records[0].date, which is exactly the
        // stale-row bug this fixes.
        setTodayDate(typeof data.today === "string" ? data.today : dutyToday(Intl.DateTimeFormat().resolvedOptions().timeZone));
      } else {
        setError(data?.error || { key: 'salesman.att.loadError' });
        setLoadError(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : { key: 'salesman.att.networkError' });
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const clock = async (action: "clock_in" | "clock_out") => {
    setActing(true);
    setMessage(null);
    setLastClockAction(action);
    setShowLocationHint(false);
    setGpsStatus({ key: 'salesman.att.gettingLocation' });
    try {
      const position = await acquireBrowserLocation();
      const pos = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      setGpsStatus({ key: action === "clock_in" ? 'salesman.att.clockingIn' : 'salesman.att.clockingOut' });
      const res = await cloudFetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, latitude: pos.latitude, longitude: pos.longitude }),
      });
      const data = await readJsonBody(res);
      if (!data?.ok) throw new Error(data?.error || "Failed");
      setMessage({
        type: "ok",
        text: action === "clock_in"
          ? { key: 'salesman.att.clockedIn' }
          : { key: 'salesman.att.clockedOut', values: { hours: String(data.record?.total_hours ?? "—") } },
      });
      refreshCalendar(revision => revision + 1);
      await load();
    } catch (err) {
      // Location denial (code 1) gets a re-enable hint + retry. Codes 2/3
      // keep their mapped messages from getBrowserLocationErrorMessage
      // with no hint. The check runs before the mapping so the hint is
      // shown only for a real denial, not for a server error (no code).
      const errCode = typeof err === "object" && err !== null && "code" in err
        ? (err as { code?: unknown }).code
        : undefined;
      if (errCode === 1) setShowLocationHint(true);
      setMessage({ type: "error", text: getBrowserLocationErrorMessage(err) });
    } finally {
      setActing(false);
      setGpsStatus(null);
    }
  };

  // Today-only status card (stale-session slice, 11 Dec 2026): only a
  // record dated today in the duty timezone counts. An old open row
  // (forgotten clock-out) must never hide the Clock In button.
  const duty = deriveDutyState(records, todayDate ?? "");
  const todayRecord = duty.kind === "not-started" ? null : duty.record;

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading font-bold text-2xl text-foreground">{t('salesman.att.title')}</h1>
        <p className="text-sm text-body mt-1">{t('salesman.att.subtitle')}</p>
      </div>

      {message && (
        <div className={cn(
          "flex items-start gap-2 rounded-2xl border p-4 text-sm",
          message.type === "ok" ? "border-success/30 bg-success/10 text-success" : "border-destructive/30 bg-destructive-bg text-destructive",
        )}>
          {message.type === "ok" ? <CheckCircle2 className="size-4 mt-0.5 shrink-0" /> : <AlertCircle className="size-4 mt-0.5 shrink-0" />}
          {typeof message.text === "string" ? message.text : renderDeferred(t, message.text)}
        </div>
      )}

      {showLocationHint && (
        <div className="rounded-2xl border border-border bg-card p-4 text-sm text-body">
          <p>{renderDeferred(t, { key: 'salesman.att.locationBlockedHint' })}</p>
          <button
            type="button"
            onClick={() => { if (lastClockAction) clock(lastClockAction); }}
            disabled={acting || !lastClockAction}
            className="mt-3 inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t('salesman.att.retry')}
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-destructive/30 bg-destructive-bg p-4 text-sm text-destructive">
          <AlertCircle className="size-4 mt-0.5 shrink-0" />
          <span className="flex-1">{typeof error === "string" ? error : renderDeferred(t, error)}</span>
          <button
            type="button"
            onClick={() => load()}
            disabled={loading}
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-destructive/30 px-4 text-sm font-medium text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {t('salesman.att.retry')}
          </button>
        </div>
      )}
      {gpsStatus && <div className="text-sm text-body">{renderDeferred(t, gpsStatus)}</div>}

      <div className="rounded-2xl border border-border bg-card p-6 grid gap-5">
        <div>
          <h2 className="font-heading font-bold text-xl text-foreground">
            {duty.kind === "on-duty" ? t('salesman.att.onDuty') : t('salesman.att.startDuty')}
          </h2>
          <p className="text-sm text-body mt-1">
            {todayRecord?.duty_start
              ? <><bdi>{renderDeferred(t, { key: 'salesman.att.clockedInAt', values: { time: new Date(todayRecord.duty_start).toLocaleTimeString(locale) } })}</bdi>{todayRecord.duty_end ? <bdi>{` · ${renderDeferred(t, { key: 'salesman.att.outAt', values: { time: new Date(todayRecord.duty_end).toLocaleTimeString(locale) } })}`}</bdi> : ""}</>
              : t('salesman.att.noClockIn')}
          </p>
        </div>

        {duty.kind === "not-started" ? (
          <button
            onClick={() => clock("clock_in")}
            disabled={acting}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-primary px-6 text-primary-foreground font-medium disabled:opacity-50"
          >
            {acting ? <Loader2 className="size-4 animate-spin" /> : <LogIn className="size-4" />}
            {acting ? t('salesman.att.clockingIn') : t('salesman.att.clockIn')}
          </button>
        ) : duty.kind === "on-duty" ? (
          <button
            onClick={() => clock("clock_out")}
            disabled={acting}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-destructive px-6 text-destructive-foreground font-medium disabled:opacity-50"
          >
            {acting ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
            {acting ? t('salesman.att.clockingOut') : t('salesman.att.clockOut')}
          </button>
        ) : (
          <div className="flex items-center gap-2 rounded-lg bg-success/10 px-4 py-3 text-sm text-success">
            <CheckCircle2 className="size-4" /> {t('salesman.att.dutyComplete')}{typeof todayRecord?.total_hours === "number" ? ` — ${renderDeferred(t, { key: 'salesman.att.hours', values: { count: todayRecord.total_hours } })}` : ""}.
          </div>
        )}
      </div>

      <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <h2 className="font-semibold text-foreground">Attendance calendar</h2>
        <EmployeeCalendar revision={calendarRevision} />
      </section>

      <div>
        <h2 className="font-semibold text-foreground mb-2 flex items-center gap-2"><Clock className="size-4 text-primary" /> {t('salesman.att.history')}</h2>
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <Loader2 className="size-8 text-primary animate-spin" />
          </div>
        ) : !loadError && records.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-body">{t('salesman.att.noRecords')}</div>
        ) : records.length > 0 ? (
          <div className="rounded-2xl border border-border bg-card divide-y divide-border">
            {records.map((r) => (
              <div key={r.id} className="flex items-center justify-between px-5 py-3">
                <div>
                  <div className="font-medium text-foreground">{formatCalendarDate(r.date, locale)}</div>
                  <div className="text-xs text-body">
                    {r.duty_start ? renderDeferred(t, { key: 'salesman.att.in', values: { time: new Date(r.duty_start).toLocaleTimeString(locale) } }) : t('salesman.att.noClockInHistory')}
                    {r.duty_end ? ` · ${renderDeferred(t, { key: 'salesman.att.out', values: { time: new Date(r.duty_end).toLocaleTimeString(locale) } })}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {todayDate && isStaleOpenRecord(r, todayDate) ? (
                    <span className="text-[11px] font-medium text-body">{t('salesman.att.noClockOutRecorded')}</span>
                  ) : (
                    <span className="text-sm font-medium text-foreground">{r.total_hours != null ? `${r.total_hours}h` : "—"}</span>
                  )}
                  <StatusBadge status={r.status} t={t} />
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function StatusBadge({ status, t }: { status: string; t: (key: MessageKey) => string }) {
  const colors: Record<string, string> = {
    present: "bg-success/10 text-success",
    absent: "bg-destructive/10 text-destructive",
    late: "bg-warning/10 text-warning-text",
    half_day: "bg-warning/10 text-warning-text",
    leave: "bg-muted text-muted-foreground",
    holiday: "bg-muted text-muted-foreground",
  };
  const labels: Record<string, string> = {
    present: t('salesman.att.status.present'),
    absent: t('salesman.att.status.absent'),
    late: t('salesman.att.status.late'),
    half_day: t('salesman.att.status.half_day'),
    leave: t('salesman.att.status.leave'),
    holiday: t('salesman.att.status.holiday'),
  };
  return (
    <span className={cn("px-2 py-0.5 rounded-full text-[11px] font-medium capitalize", colors[status] ?? "bg-muted text-muted-foreground")}>
      {labels[status] ?? status.replace("_", " ")}
    </span>
  );
}
