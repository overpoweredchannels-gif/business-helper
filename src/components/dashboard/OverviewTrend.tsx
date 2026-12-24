import { useId, useState } from "react";
import { formatBooksMoney } from "@/lib/tradeos/formatters";
import type { TrendPoint } from "@/lib/dashboard/trends";

// The existing BI series is independent of the selected accounting period.
export function OverviewTrend({ data, label, format = formatBooksMoney }: {
  data: TrendPoint[]; label: string; format?: (amount: number) => string;
}) {
  const gradient = useId();
  const [active, setActive] = useState<number | null>(null);
  if (!data.length) return null;
  const values = data.map(point => point.value);
  const high = Math.max(0, ...values);
  const low = Math.min(0, ...values);
  const y = (value: number) => 92 - 84 * (value - low) / (high - low || 1);
  const x = (index: number) => data.length === 1 ? 50 : index * 100 / (data.length - 1);
  const line = data.map(({ value }, i) => x(i) + "," + y(value)).join(" ");
  const index = Math.min(active ?? data.length - 1, data.length - 1);
  const detail = data[index].label + " · " + format(data[index].value);
  return (
    <div className="overview-trend" dir="ltr">
      <div className="relative mx-3 flex-1">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id={gradient} x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".22" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient></defs>
          <polygon points={`0,${y(0)} ${line} 100,${y(0)}`} fill={`url(#${gradient})`} />
          <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        {data.map((point, i) => <i key={i} aria-hidden="true" data-active={i === index}
          style={{ left: x(i) + "%", top: y(point.value) + "%" }} />)}
        <input type="range" aria-label={label} aria-valuetext={detail} min={0} max={data.length - 1}
          value={index} onChange={event => setActive(event.target.valueAsNumber)}
          onFocus={() => setActive(index)} onBlur={() => setActive(null)}
          onKeyDown={event => { if (event.key === "Escape") setActive(null); }} />
        {active !== null && <output className="pointer-events-none absolute inset-x-0 -top-4 mx-auto w-fit rounded-lg bg-foreground px-2 py-1 text-xs text-background">{detail}</output>}
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        {data.map((point, i) => (i % Math.ceil(data.length / 6) === 0 || i === data.length - 1)
          && <span key={i}>{point.label}</span>)}
      </div>
    </div>
  );
}
