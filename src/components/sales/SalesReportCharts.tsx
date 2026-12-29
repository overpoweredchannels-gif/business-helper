"use client";

/**
 * Sales Report charts (Umair, 29 Dec 2026: report defined in chart form,
 * product-wise graph included). Research basis: one chart per owner
 * question — trend over time (columns, zero baseline), ranking (sorted
 * horizontal bars, long product/customer names stay readable), share
 * (one split bar, not a many-slice pie). Tables stay below the charts as
 * the exact-figure detail. Token colours only, no chart library: the POS
 * speed rule means no new dependency for three bar charts.
 */
export interface ReportBar {
  label: string;
  value: number;
  /** Exact figure shown beside the bar (already formatted). */
  display: string;
  /** Optional second figure, e.g. profit beside product revenue. */
  note?: string;
}

const barRow = (bar: ReportBar, max: number, tone: string) => (
  <div key={bar.label} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2 text-sm sm:grid-cols-[minmax(0,14rem)_1fr_auto]">
    <span className="truncate text-foreground/80" title={bar.label}>{bar.label}</span>
    <span className="h-4 overflow-hidden rounded bg-muted" role="img" aria-label={`${bar.label}: ${bar.display}`}>
      <span
        className={`block h-full rounded ${tone}`}
        style={{ width: `${max > 0 ? Math.max(2, (Math.max(0, bar.value) / max) * 100) : 0}%` }}
      />
    </span>
    <span className="text-right tabular-nums text-foreground">
      {bar.display}
      {bar.note ? <span className="block text-xs tabular-nums text-muted-foreground">{bar.note}</span> : null}
    </span>
  </div>
);

/** Sorted horizontal bars — top products / top customers ranking. */
export function RankedBars({ bars, tone = "bg-primary" }: { bars: ReportBar[]; tone?: string }) {
  const max = Math.max(0, ...bars.map((b) => b.value));
  return <div className="space-y-2">{bars.map((bar) => barRow(bar, max, tone))}</div>;
}

/** Daily sales columns, chronological, zero baseline. */
export function DailyColumns({ bars }: { bars: ReportBar[] }) {
  const max = Math.max(0, ...bars.map((b) => b.value));
  return (
    <div className="flex items-end gap-1 overflow-x-auto pb-1" role="img" aria-label={bars.map((b) => `${b.label}: ${b.display}`).join(", ")}>
      {bars.map((bar) => (
        <div key={bar.label} className="flex min-w-10 flex-1 flex-col items-center gap-1" title={`${bar.label}: ${bar.display}`}>
          <span className="text-[11px] tabular-nums text-muted-foreground">{bar.display}</span>
          <span className="flex h-32 w-full items-end rounded bg-muted">
            <span
              className="block w-full rounded bg-primary"
              style={{ height: `${max > 0 ? Math.max(2, (Math.max(0, bar.value) / max) * 100) : 0}%` }}
            />
          </span>
          <span className="max-w-full truncate text-[11px] text-muted-foreground">{bar.label}</span>
        </div>
      ))}
    </div>
  );
}

export interface MixSlice {
  label: string;
  value: number;
  display: string;
  tone: string;
}

/** Payment mix as one split bar (cash / card / credit / other share). */
export function MixBar({ slices }: { slices: MixSlice[] }) {
  const total = slices.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  if (total <= 0) return null;
  return (
    <div className="space-y-2">
      <div className="flex h-5 overflow-hidden rounded" role="img" aria-label={slices.map((s) => `${s.label}: ${s.display}`).join(", ")}>
        {slices.filter((s) => s.value > 0).map((s) => (
          <span key={s.label} className={s.tone} style={{ width: `${(s.value / total) * 100}%` }} title={`${s.label}: ${s.display}`} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground/80">
        {slices.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1.5">
            <span className={`inline-block size-2.5 rounded-sm ${s.tone}`} aria-hidden="true" />
            {s.label}: <span className="tabular-nums">{s.display}</span>
            <span className="tabular-nums text-muted-foreground">({Math.round((Math.max(0, s.value) / total) * 100)}%)</span>
          </span>
        ))}
      </div>
    </div>
  );
}
