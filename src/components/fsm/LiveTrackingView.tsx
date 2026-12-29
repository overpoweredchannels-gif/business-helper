"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { formatDateTime, formatTime } from "@/lib/tradeos/formatters";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { readApiResponse } from "@/lib/tradeos/safe-json";
import { getMapProvider } from "@/lib/maps/map-provider";
import { getPlaceName } from "@/lib/maps/client-maps";
import {
  Loader2,
  AlertCircle,
  Navigation,
  MapPin,
  Clock,
  ChevronDown,
  Maximize2,
  Crosshair,
  ExternalLink,
} from "lucide-react";
import type { CurrentLocationView } from "@/lib/location/types";
import TraceModal, { type TracePoint } from "./TraceModal";
import NavigateModal from "./NavigateModal";

type FilterKey = "all" | "on_duty" | "off_duty" | "with_location" | "moving" | "live" | "stale";

export default function LiveTrackingView({ compact = false, profileId }: { compact?: boolean; profileId?: string }) {
  const { t } = useRegional();
  const [employees, setEmployees] = useState<CurrentLocationView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [pollInterval, setPollInterval] = useState(15000);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [history, setHistory] = useState<Record<string, TracePoint[]>>({});
  const [historyErrors, setHistoryErrors] = useState<Record<string, string | undefined>>({});
  const [booting, setBooting] = useState<string | null>(null);
  const [historyDate, setHistoryDate] = useState("");
  const [historyTruncated, setHistoryTruncated] = useState<Record<string, boolean>>({});
  const historyRequest = useRef(new Map<string, number>());
  const [historyToday, setHistoryToday] = useState("");
  const [liveLabel, setLiveLabel] = useState<Record<string, string>>({});
  const [traceModal, setTraceModal] = useState<string | null>(null);
  const [navModal, setNavModal] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await cloudFetch(profileId ? `/api/location/live?profile_id=${encodeURIComponent(profileId)}` : "/api/location/live");
      const data = await readApiResponse(res, t('fsm.tracking.loadFailed'));
      setEmployees(data.employees || []);
      setError(null);
    } catch (err) {
      setError(!profileId && err instanceof Error ? err.message : t('fsm.tracking.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t, profileId]);

  useEffect(() => {
    load();
    const interval = setInterval(load, pollInterval);
    return () => clearInterval(interval);
  }, [load, pollInterval]);

  // Lazily reverse-geocode the live location for each visible employee.
  const resolveLiveLabel = useCallback(async (emp: CurrentLocationView) => {
    if (!emp.hasLocation || emp.latitude == null || emp.longitude == null) return;
    const key = `${emp.latitude.toFixed(4)},${emp.longitude.toFixed(4)}`;
    if (liveLabel[key]) return;
    const place = await getPlaceName(emp.latitude, emp.longitude);
    if (place?.label) {
      setLiveLabel((prev) => ({ ...prev, [key]: place.label }));
    }
  }, [liveLabel]);

  useEffect(() => {
    employees.forEach((e) => {
      void resolveLiveLabel(e);
    });
  }, [employees, resolveLiveLabel]);

  const onDuty = employees.filter((e) => e.isOnDuty);
  const withLocation = employees.filter((e) => e.hasLocation);
  const moving = employees.filter((e) => (e.speed ?? 0) > 1);
  const live = employees.filter((e) => e.trackingStatus === "live");
  const stale = employees.filter((e) => e.isOnDuty && !["live", "delayed"].includes(e.trackingStatus));

  let filtered = employees;
  if (filter === "on_duty") filtered = onDuty;
  else if (filter === "off_duty") filtered = employees.filter((e) => !e.isOnDuty);
  else if (filter === "with_location") filtered = withLocation;
  else if (filter === "moving") filtered = moving;
  else if (filter === "live") filtered = live;
  else if (filter === "stale") filtered = stale;

  const counts: Record<FilterKey, number> = {
    all: employees.length,
    on_duty: onDuty.length,
    off_duty: employees.length - onDuty.length,
    with_location: withLocation.length,
    moving: moving.length,
    live: live.length,
    stale: stale.length,
  };

  const loadHistory = async (emp: CurrentLocationView, date = historyDate) => {
    // Changing the date supersedes any in-flight load for this employee:
    // only the newest request may write state, so a slow earlier response
    // can never repaint the trail with the previous date's points.
    const request = (historyRequest.current.get(emp.profileId) ?? 0) + 1;
    historyRequest.current.set(emp.profileId, request);
    const isCurrent = () => historyRequest.current.get(emp.profileId) === request;
    setBooting(emp.profileId);
    setHistoryErrors((prev) => ({ ...prev, [emp.profileId]: undefined }));
    try {
      const res = await cloudFetch(
        `/api/location/history?${new URLSearchParams({ profile_id: emp.profileId, ...(date ? { date } : { minutes: "1440" }) })}`
      );
      const data = await readApiResponse(res, t('fsm.tracking.loadFailed'));
      if (date && data.date !== date) throw new Error("The server did not return the requested history date.");
      if (!isCurrent()) return;
      if (typeof data.today === "string") setHistoryToday(data.today);
      setHistory((prev) => ({ ...prev, [emp.profileId]: data.points ?? [] }));
      setHistoryTruncated((prev) => ({ ...prev, [emp.profileId]: data.truncated === true }));
    } catch (err) {
      if (isCurrent()) {
        setHistoryErrors((prev) => ({
          ...prev,
          [emp.profileId]: err instanceof Error && err.message ? err.message : t('fsm.tracking.loadFailed'),
        }));
      }
    } finally {
      if (isCurrent()) setBooting((pending) => (pending === emp.profileId ? null : pending));
    }
  };
  const toggleDetails = (emp: CurrentLocationView) => {
    setExpanded((prev) => (prev === emp.profileId ? null : emp.profileId));
    if (emp.profileId !== expanded) void loadHistory(emp);
  };
  const openTrace = (emp: CurrentLocationView) => {
    setTraceModal(emp.profileId);
    if (!history[emp.profileId] || historyErrors[emp.profileId]) void loadHistory(emp);
  };

  /**
   * Navigate: open the in-app navigation modal which asks for your (owner's)
   * location, shows the route preview + ETA, and lets you launch turn-by-turn.
   */
  const handleNavigate = (emp: CurrentLocationView) => {
    setNavModal(emp.profileId);
  };

  const provider = getMapProvider();
  const traceEmployee = employees.find((e) => e.profileId === traceModal);
  const navModalEmployee = employees.find((e) => e.profileId === navModal);
  const historyDateInput = (inDialog: boolean) => (
    <label className="flex flex-wrap items-center gap-2 text-sm font-medium">
      History date
      <input type="date" value={historyDate} max={historyToday || undefined} className="min-h-11 rounded-lg border border-input bg-card px-3 focus-visible:ring-2 focus-visible:ring-ring"
        onChange={(event) => {
          const date = event.target.value;
          setHistoryDate(date);
          setHistory({});
          setHistoryErrors({});
          setHistoryTruncated({});
          if (inDialog && traceEmployee) void loadHistory(traceEmployee, date);
          else setExpanded(null);
        }} />
      <span className="text-xs font-normal text-body">Business duty timezone · defaults to the last 24 hours</span>
    </label>
  );

  return (
    <div className="space-y-4">
      {!traceEmployee && historyDateInput(false)}
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto flex flex-wrap gap-x-4 gap-y-1 text-sm text-body">
          <span>
            <span className="font-semibold text-foreground">{employees.length}</span> {t('fsm.tracking.employeesCount').replace('{count}', String(employees.length))}
          </span>
          <span>
            <span className="font-semibold text-success">{onDuty.length}</span> {t('fsm.tracking.onDutyLower')}
          </span>
          <span>
            <span className="font-semibold text-success">{live.length}</span> {t('fsm.tracking.liveLower')}
          </span>
          <span>
            <span className="font-semibold text-destructive">{stale.length}</span> {t('fsm.tracking.staleLower')}
          </span>
        </div>
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value as FilterKey)}
          className="rounded-lg border border-border bg-card px-3 py-2 text-sm"
        >
          {(
            [
              ["all", t('fsm.tracking.filterAll')],
              ["on_duty", t('supervisor.home.onDuty')],
              ["off_duty", t('fsm.tracking.filterOffDuty')],
              ["with_location", t('fsm.tracking.filterWithLocation')],
              ["moving", t('fsm.tracking.filterMoving')],
              ["live", t('fsm.tracking.filterLiveNow')],
              ["stale", t('fsm.tracking.filterStale')],
            ] as [FilterKey, string][]
          ).map(([key, label]) => (
            <option key={key} value={key}>
              {label} ({counts[key]})
            </option>
          ))}
        </select>
        <select
          value={pollInterval}
          onChange={(e) => setPollInterval(Number(e.target.value))}
          className="rounded-lg border border-border bg-card px-3 py-2 text-sm"
        >
          <option value={5000}>{t('fsm.tracking.refresh5s')}</option>
          <option value={15000}>{t('fsm.tracking.refresh15s')}</option>
          <option value={30000}>{t('fsm.tracking.refresh30s')}</option>
          <option value={60000}>{t('fsm.tracking.refresh1m')}</option>
        </select>
        <button
          onClick={load}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          {t('fsm.routes.refresh')}
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-destructive/30 bg-destructive-bg p-4 text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" /> {error}
        </div>
      )}

      {loading && employees.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3">
          <Loader2 className="size-8 text-primary animate-spin" />
          <p className="text-sm text-body">{t('fsm.tracking.loading')}</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-light-text">
          {profileId && employees.length === 0 ? "Live tracking is unavailable for this employee." : "No employees match the current filter."}
        </div>
      ) : (
        <div className={profileId ? "grid gap-4" : "grid gap-4 md:grid-cols-2 xl:grid-cols-3"}>
          {filtered.map((emp) => {
            const points = history[emp.profileId] ?? [];
            const embedUrl =
              emp.hasLocation && emp.latitude != null && emp.longitude != null
                ? provider.buildEmbedMapUrl({ latitude: emp.latitude, longitude: emp.longitude }, emp.employeeName)
                : null;
            const last = points[points.length - 1];
            const labelKey =
              emp.latitude != null && emp.longitude != null
                ? `${emp.latitude.toFixed(4)},${emp.longitude.toFixed(4)}`
                : "";
            const placeLabel = labelKey ? liveLabel[labelKey] : undefined;
            return (
              <div key={emp.profileId} className="operations-card rounded-2xl border border-border bg-card overflow-hidden flex flex-col">
                {/* Listing header */}
                <div className="px-4 py-3 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-foreground truncate">{emp.employeeName}</div>
                    <div className="text-xs text-body capitalize">{emp.role || t('fsm.tracking.noRole')}</div>
                    {emp.hasLocation ? (
                      <>
                        {placeLabel ? (
                          <div className="mt-0.5 flex items-start gap-1 text-xs text-foreground/90">
                            <MapPin className="size-3.5 mt-0.5 shrink-0 text-primary" />
                            <span className="truncate" title={placeLabel}>
                              {placeLabel}
                            </span>
                          </div>
                        ) : (
                          <div className="mt-0.5 flex items-center gap-1 text-xs text-light-text">
                            <Crosshair className="size-3 shrink-0 animate-pulse text-success" />
                            <span className="font-mono">
                              {emp.latitude.toFixed(4)}, {emp.longitude.toFixed(4)}
                            </span>
                          </div>
                        )}
                        <div className="text-xs text-body">Last recorded · {formatDateTime(emp.capturedAt)}</div>
                      </>
                    ) : (
                      emp.isOnDuty && <div className="text-xs text-warning-text mt-0.5">{t('fsm.tracking.noLocationData')}</div>
                    )}
                    {emp.scheduledEndAt && emp.isOnDuty && (
                      <div className="mt-0.5 text-[11px] text-light-text">
                        {t('fsm.tracking.cutoff').replace('{time}', formatTime(emp.scheduledEndAt))}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span
                      className={`size-2.5 rounded-full ${
                        emp.trackingStatus === "live"
                          ? "bg-success"
                          : emp.trackingStatus === "delayed"
                            ? "bg-warning"
                            : emp.trackingStatus === "off_duty"
                              ? "bg-muted-foreground"
                              : "bg-destructive"
                      }`}
                    />
                    <span className="max-w-28 text-right text-[11px] text-body">{emp.trackingStatusLabel}</span>
                  </div>
                </div>

                {/* Embedded live map (auto, no manual link needed) */}
                {embedUrl ? (
                  <iframe
                    title={t('fsm.tracking.liveLocationFor').replace('{name}', emp.employeeName)}
                    src={embedUrl}
                    loading="lazy"
                    allowFullScreen
                    referrerPolicy="no-referrer-when-downgrade"
                    className="w-full border-y border-border"
                    style={{ height: profileId ? 300 : compact ? 160 : 180 }}
                  />
                ) : (
                  <div className="flex items-center gap-2 bg-muted/30 px-4 py-6 text-xs text-light-text border-y border-border">
                    <MapPin className="size-4 shrink-0" /> {t('fsm.tracking.noLocationToShow')}
                  </div>
                )}

                {/* Actions */}
                <div className="px-4 py-3 flex flex-wrap gap-2">
                  {embedUrl && (
                    <a href={provider.buildMapUrl({ latitude: emp.latitude!, longitude: emp.longitude! })} target="_blank" rel="noreferrer"
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-input px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring">
                      <ExternalLink aria-hidden className="size-4" /> Open in Google Maps
                    </a>
                  )}
                  {emp.hasLocation && (
                    <button
                      onClick={() => handleNavigate(emp)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Navigation className="size-3.5" /> {t('fsm.routes.navigate')}
                    </button>
                  )}
                  {expanded === emp.profileId && (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground">
                      <MapPin className="size-3.5" />
                      {t('fsm.tracking.recordedPoints').replace('{count}', String(points.length))}
                    </span>
                  )}
                  <button type="button"
                    onClick={() => openTrace(emp)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-input px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Maximize2 className="size-3.5" /> {t('fsm.tracking.viewMoments')}
                  </button>
                  <button
                    onClick={() => toggleDetails(emp)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Clock className="size-3.5" />
                    {expanded === emp.profileId ? t('fsm.tracking.hideMovement') : t('fsm.tracking.viewMovement')}
                    <ChevronDown className={`size-3.5 transition-transform ${expanded === emp.profileId ? "rotate-180" : ""}`} />
                  </button>
                </div>

                {/* Movement trail / history */}
                {expanded === emp.profileId && (
                  <div className="border-t border-border px-4 py-3 grid gap-3">
                    {booting === emp.profileId ? (
                      <div className="flex items-center gap-2 text-xs text-body">
                        <Loader2 className="size-3.5 animate-spin" /> {t('fsm.tracking.loadingTrail')}
                      </div>
                    ) : historyErrors[emp.profileId] ? (
                      <p role="alert" className="text-xs text-destructive">{historyErrors[emp.profileId]}</p>
                    ) : points.length === 0 ? (
                      <div className="text-xs text-light-text">
                        {historyDate
                          ? `No location history found for this employee on ${historyDate}.`
                          : "No location history found for this employee in the last 24 hours."}
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-light-text">{t('fsm.tracking.recordedPoints').replace('{count}', String(points.length))}</span>
                          <span className="text-body">{t('fsm.tracking.lastSeen').replace('{time}', formatDateTime(last.captured_at))}</span>
                        </div>
                        <div className="flex items-center gap-2 text-xs text-primary">
                          <Maximize2 className="size-3.5" />
                          <button onClick={() => setTraceModal(emp.profileId)} className="underline underline-offset-2">
                            {t('fsm.tracking.openMovementMap').replace('{name}', emp.employeeName)}
                          </button>
                          <ExternalLink className="size-3.5 text-light-text" />
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {traceEmployee && (
        <TraceModal
          employee={historyDate || traceEmployee.trackingStatus !== "live" ? { ...traceEmployee, hasLocation: false } : traceEmployee}
          points={history[traceEmployee.profileId] ?? []}
          truncated={historyTruncated[traceEmployee.profileId]}
          controls={<div className="space-y-2 border-b border-border p-3">
            {historyDateInput(true)}
            {booting === traceEmployee.profileId && <p role="status">{t('fsm.tracking.loadingTrail')}</p>}
            {historyErrors[traceEmployee.profileId] && <p role="alert" className="text-destructive">{historyErrors[traceEmployee.profileId]} <button type="button" className="min-h-11 px-2 underline focus-visible:ring-2 focus-visible:ring-ring" onClick={() => void loadHistory(traceEmployee)}>{t('dashboard.retry')}</button></p>}
          </div>}
          onClose={() => setTraceModal(null)}
        />
      )}

      {navModalEmployee && (
        <NavigateModal employee={navModalEmployee} onClose={() => setNavModal(null)} />
      )}
    </div>
  );
}
