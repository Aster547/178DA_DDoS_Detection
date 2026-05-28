import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart2,
  ChevronLeft,
  HelpCircle,
  Server,
  ShieldAlert,
  Sliders,
  Target,
} from "lucide-react";
import {
  fetchDubious,
  fetchFlow,
  fetchFlows,
  fetchGlobalShap,
  fetchGlobalShapClasses,
  fetchMeta,
  fetchRejections,
  fetchSummary,
  fetchTimeseriesAnalytics,
  fetchTriageAnalytics,
} from "./api";
import type {
  FlowRecord,
  Meta,
  RejectionRow,
  Summary,
  TimeseriesAnalytics,
  TimeseriesBucket,
  Triage,
  TriageAnalytics,
} from "./types";
import {
  Btn,
  LoadingBlock,
  LoadingScreen,
  NavItem,
  PaginationBar,
  Panel,
  PanelHeader,
  StatCard,
  TableWrap,
  ThemeToggle,
} from "./ui";
import { getStoredTheme, persistTheme, type Theme } from "./theme";

const PIE_HUB_FILL = "rgb(var(--pie-hub))";
const ITEMS_PER_PAGE = 5;
const PIE_RADIUS = 35;
const PIE_CIRCUMFERENCE = 2 * Math.PI * PIE_RADIUS;

const TRIAGE_COLORS: Record<Triage, string> = {
  attack: "#ef4444",
  benign: "#10b981",
  dubious: "#f59e0b",
};

function formatTsLabel(ts: number, bucketLabel: string): string {
  const d = new Date(ts);
  if (bucketLabel === "minute") {
    return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  }
  if (bucketLabel === "hour") {
    return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit" });
  }
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const HOUR_MS = 3_600_000;

function formatHourTick(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function TriagePieChart({ counts, total }: { counts: Record<Triage, number>; total: number }) {
  const denom = total || 1;
  const totalDigits = total.toLocaleString().length;
  const centerTotalClass =
    totalDigits > 7 ? "text-base" : totalDigits > 5 ? "text-lg" : totalDigits > 4 ? "text-xl" : "text-2xl";
  let cumulativeOffset = 0;
  const slices: { type: Triage; count: number; color: string }[] = [
    { type: "attack", count: counts.attack ?? 0, color: TRIAGE_COLORS.attack },
    { type: "dubious", count: counts.dubious ?? 0, color: TRIAGE_COLORS.dubious },
    { type: "benign", count: counts.benign ?? 0, color: TRIAGE_COLORS.benign },
  ];

  return (
    <div className="flex flex-col items-center gap-4 w-full">
      <div className="w-48 h-48 relative shrink-0">
        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90" aria-hidden>
          <circle r={PIE_RADIUS - 10} cx="50" cy="50" fill={PIE_HUB_FILL} />
          {slices.map((slice, i) => {
            if (slice.count === 0) return null;
            const arcLen = (slice.count / denom) * PIE_CIRCUMFERENCE;
            const strokeDasharray = `${arcLen} ${PIE_CIRCUMFERENCE - arcLen}`;
            const offset = -cumulativeOffset;
            cumulativeOffset += arcLen;
            return (
              <circle
                key={i}
                r={PIE_RADIUS}
                cx="50"
                cy="50"
                fill="transparent"
                stroke={slice.color}
                strokeWidth="20"
                strokeDasharray={strokeDasharray}
                strokeDashoffset={offset}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex items-center justify-center flex-col pointer-events-none px-6">
          <span className={`${centerTotalClass} font-bold text-slate-100 leading-none tabular-nums`}>
            {total.toLocaleString()}
          </span>
          <span className="text-[10px] text-slate-400 uppercase tracking-wide mt-1">Total</span>
        </div>
      </div>
      <div className="flex flex-col gap-2 w-full">
        {slices.map((slice) => (
          <div key={slice.type} className="flex items-center justify-between gap-2 w-full">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: slice.color }} />
              <span className="text-sm text-slate-300 capitalize truncate">{slice.type}</span>
            </div>
            <span className="font-mono text-sm text-slate-200 shrink-0">
              {slice.count.toLocaleString()} ({((slice.count / denom) * 100).toFixed(0)}%)
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function tsToX(ts: number, minTs: number, maxTs: number): number {
  if (maxTs <= minTs) return 500;
  return 20 + ((ts - minTs) / (maxTs - minTs)) * 960;
}

interface AxisLayout {
  minTs: number;
  maxTs: number;
  bucketMs: number;
  hourTicks: number[];
  labelStride: number;
  pageStartX: number | null;
  pageEndX: number | null;
}

function HourlyAxis({
  layout,
  bucketLabel,
}: {
  layout: AxisLayout;
  bucketLabel: string;
}) {
  return (
    <div className="relative h-4 mt-1">
      {layout.hourTicks
        .filter((_, i) => i % layout.labelStride === 0)
        .map((t) => {
          const pct = ((t - layout.minTs) / (layout.maxTs - layout.minTs)) * 96 + 2;
          return (
            <span
              key={`tick-${t}`}
              className="absolute -translate-x-1/2 text-[9px] text-slate-500 font-mono"
              style={{ left: `${pct}%`, top: 0 }}
            >
              {formatHourTick(t)}
            </span>
          );
        })}
      <span className="absolute right-0 top-0 text-[9px] text-slate-600 font-mono">
        {bucketLabel}
      </span>
    </div>
  );
}

function StackedAreaChart({
  series,
  layout,
  hoverIdx,
  setHoverIdx,
}: {
  series: TimeseriesAnalytics;
  layout: AxisLayout;
  hoverIdx: number | null;
  setHoverIdx: (idx: number | null) => void;
}) {
  const { buckets } = series;
  const maxStack = Math.max(
    ...buckets.map(
      (b) => b.benign_packets_rate + b.dubious_packets_rate + b.attack_packets_rate
    ),
    1
  );

  const x = (b: TimeseriesBucket) => tsToX(b.bucket_ts, layout.minTs, layout.maxTs);
  const yFor = (v: number) => 180 - (v / maxStack) * 160;

  const buildArea = (bottomKey: (b: TimeseriesBucket) => number, topKey: (b: TimeseriesBucket) => number) => {
    const top = buckets.map((b) => `${x(b)},${yFor(topKey(b))}`).join(" ");
    const bottom = [...buckets]
      .reverse()
      .map((b) => `${x(b)},${yFor(bottomKey(b))}`)
      .join(" ");
    return `${top} ${bottom}`;
  };

  const benignArea = buildArea(
    () => 0,
    (b) => b.benign_packets_rate
  );
  const dubiousArea = buildArea(
    (b) => b.benign_packets_rate,
    (b) => b.benign_packets_rate + b.dubious_packets_rate
  );
  const attackArea = buildArea(
    (b) => b.benign_packets_rate + b.dubious_packets_rate,
    (b) => b.benign_packets_rate + b.dubious_packets_rate + b.attack_packets_rate
  );

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const xPx = ((e.clientX - rect.left) / rect.width) * 1000;
    const ts = layout.minTs + ((xPx - 20) / 960) * (layout.maxTs - layout.minTs);
    let best = 0;
    let bestDist = Infinity;
    buckets.forEach((b, i) => {
      const d = Math.abs(b.bucket_ts - ts);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    setHoverIdx(best);
  };

  const hoverBucket = hoverIdx != null ? buckets[hoverIdx] : null;
  const hoverX = hoverBucket ? x(hoverBucket) : null;
  const hoverTotal = hoverBucket
    ? hoverBucket.benign_packets_rate +
      hoverBucket.dubious_packets_rate +
      hoverBucket.attack_packets_rate
    : 0;

  return (
    <div className="relative w-full h-44 chart-surface">
      <svg
        viewBox="0 0 1000 200"
        preserveAspectRatio="none"
        className="w-full h-full"
        onMouseMove={onMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {layout.hourTicks.map((t, i) => (
          <line
            key={`grid-${i}`}
            x1={tsToX(t, layout.minTs, layout.maxTs)}
            y1="0"
            x2={tsToX(t, layout.minTs, layout.maxTs)}
            y2="200"
            stroke="rgba(148,163,184,0.12)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {layout.pageStartX != null && layout.pageEndX != null && (
          <>
            <rect
              x={layout.pageStartX}
              y="0"
              width={Math.max(layout.pageEndX - layout.pageStartX, 10)}
              height="200"
              fill="rgba(59, 130, 246, 0.12)"
            />
            <rect
              x={layout.pageStartX}
              y="0"
              width={Math.max(layout.pageEndX - layout.pageStartX, 10)}
              height="200"
              fill="none"
              stroke="rgba(59, 130, 246, 0.5)"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
              strokeDasharray="4 4"
            />
          </>
        )}
        <polygon points={benignArea} fill={TRIAGE_COLORS.benign} opacity="0.55" />
        <polygon points={dubiousArea} fill={TRIAGE_COLORS.dubious} opacity="0.75" />
        <polygon points={attackArea} fill={TRIAGE_COLORS.attack} opacity="0.85" />
        {hoverX != null && (
          <line
            x1={hoverX}
            y1="0"
            x2={hoverX}
            y2="200"
            stroke="rgba(226,232,240,0.7)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {hoverBucket && (
        <div
          className="absolute top-2 px-2 py-1.5 text-[10px] chart-tooltip"
          style={{
            left: `${Math.min(Math.max(((hoverBucket.bucket_ts - layout.minTs) / (layout.maxTs - layout.minTs)) * 100, 5), 80)}%`,
            transform: "translateX(-50%)",
          }}
        >
          <div className="text-slate-300 mb-0.5">{formatHourTick(hoverBucket.bucket_ts)}</div>
          <div className="flex justify-between gap-3" style={{ color: TRIAGE_COLORS.attack }}>
            <span>Attack</span><span>{hoverBucket.attack_packets_rate.toFixed(0)}</span>
          </div>
          <div className="flex justify-between gap-3" style={{ color: TRIAGE_COLORS.dubious }}>
            <span>Dubious</span><span>{hoverBucket.dubious_packets_rate.toFixed(0)}</span>
          </div>
          <div className="flex justify-between gap-3" style={{ color: TRIAGE_COLORS.benign }}>
            <span>Benign</span><span>{hoverBucket.benign_packets_rate.toFixed(0)}</span>
          </div>
          <div className="flex justify-between gap-3 text-slate-400 mt-1 pt-1 border-t border-slate-200 dark:border-slate-800">
            <span>Total pkts/s</span><span>{hoverTotal.toFixed(0)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function bucketsInPageWindow(
  buckets: TimeseriesBucket[],
  pageMinTs: number | null,
  pageMaxTs: number | null,
  bucketMs: number
): TimeseriesBucket[] {
  if (pageMinTs == null || pageMaxTs == null) return buckets;
  return buckets.filter((b) => b.bucket_ts + bucketMs > pageMinTs && b.bucket_ts <= pageMaxTs);
}

function aggregateWindowStats(
  buckets: TimeseriesBucket[],
  fallback: { n_flows: number; coverage: number }
): { n_flows: number; coverage: number } {
  if (!buckets.length) return fallback;
  const n_flows = buckets.reduce((s, b) => s + b.n_flows, 0);
  const coverage =
    n_flows > 0
      ? buckets.reduce((s, b) => {
          const bucketCov =
            b.coverage ??
            (b.n_flows > 0
              ? (b.n_accepted ?? b.n_attack + b.n_benign) / b.n_flows
              : 0);
          return s + bucketCov * b.n_flows;
        }, 0) / n_flows
      : fallback.coverage;
  return { n_flows, coverage };
}

function nearestBucketIndex(buckets: TimeseriesBucket[], ts: number): number {
  let best = 0;
  let bestDist = Infinity;
  buckets.forEach((b, i) => {
    const d = Math.abs(b.bucket_ts - ts);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  return best;
}

function FlowsVolumeChart({
  series,
  layout,
  hoverIdx,
  setHoverIdx,
}: {
  series: TimeseriesAnalytics;
  layout: AxisLayout;
  hoverIdx: number | null;
  setHoverIdx: (idx: number | null) => void;
}) {
  const { buckets } = series;
  const maxFlows = Math.max(...buckets.map((b) => b.n_flows), 1);
  const yFor = (v: number) => 180 - (v / maxFlows) * 160;
  const barHalfWidth = Math.max(
    ((layout.bucketMs / (layout.maxTs - layout.minTs)) * 960) / 2 - 1,
    4
  );

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xPx = ((e.clientX - rect.left) / rect.width) * 1000;
    const ts = layout.minTs + ((xPx - 20) / 960) * (layout.maxTs - layout.minTs);
    setHoverIdx(nearestBucketIndex(buckets, ts));
  };

  return (
    <div className="relative w-full h-28 chart-surface">
      <svg
        viewBox="0 0 1000 200"
        preserveAspectRatio="none"
        className="w-full h-full"
        onMouseMove={onMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {layout.hourTicks.map((t, i) => (
          <line
            key={`flows-grid-${i}`}
            x1={tsToX(t, layout.minTs, layout.maxTs)}
            y1="0"
            x2={tsToX(t, layout.minTs, layout.maxTs)}
            y2="200"
            stroke="rgba(148,163,184,0.12)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {layout.pageStartX != null && layout.pageEndX != null && (
          <rect
            x={layout.pageStartX}
            y="0"
            width={Math.max(layout.pageEndX - layout.pageStartX, 10)}
            height="200"
            fill="rgba(59, 130, 246, 0.08)"
          />
        )}
        {buckets.map((b, i) => {
          const cx = tsToX(b.bucket_ts, layout.minTs, layout.maxTs);
          const h = 180 - yFor(b.n_flows);
          const isHover = i === hoverIdx;
          return (
            <rect
              key={`flows-${i}`}
              x={cx - barHalfWidth}
              y={180 - h}
              width={barHalfWidth * 2}
              height={Math.max(h, 0)}
              fill={isHover ? "#60a5fa" : "#3b82f6"}
              opacity={hoverIdx == null || isHover ? 0.85 : 0.45}
            />
          );
        })}
        {hoverIdx != null && buckets[hoverIdx] && (
          <line
            x1={tsToX(buckets[hoverIdx].bucket_ts, layout.minTs, layout.maxTs)}
            y1="0"
            x2={tsToX(buckets[hoverIdx].bucket_ts, layout.minTs, layout.maxTs)}
            y2="200"
            stroke="rgba(226,232,240,0.7)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
    </div>
  );
}

function CoverageLineChart({
  series,
  layout,
  minCoverage,
  hoverIdx,
  setHoverIdx,
}: {
  series: TimeseriesAnalytics;
  layout: AxisLayout;
  minCoverage: number;
  hoverIdx: number | null;
  setHoverIdx: (idx: number | null) => void;
}) {
  const { buckets } = series;
  const yFor = (coverage: number) => 180 - Math.min(Math.max(coverage, 0), 1) * 160;
  const targetY = yFor(minCoverage);
  const cov = (b: TimeseriesBucket) =>
    b.coverage ?? (b.n_flows > 0 ? (b.n_accepted ?? b.n_attack + b.n_benign) / b.n_flows : 0);
  const points = buckets
    .map((b) => `${tsToX(b.bucket_ts, layout.minTs, layout.maxTs)},${yFor(cov(b))}`)
    .join(" ");

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xPx = ((e.clientX - rect.left) / rect.width) * 1000;
    const ts = layout.minTs + ((xPx - 20) / 960) * (layout.maxTs - layout.minTs);
    setHoverIdx(nearestBucketIndex(buckets, ts));
  };

  return (
    <div className="relative w-full h-28 chart-surface">
      <svg
        viewBox="0 0 1000 200"
        preserveAspectRatio="none"
        className="w-full h-full"
        onMouseMove={onMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {layout.hourTicks.map((t, i) => (
          <line
            key={`cov-grid-${i}`}
            x1={tsToX(t, layout.minTs, layout.maxTs)}
            y1="0"
            x2={tsToX(t, layout.minTs, layout.maxTs)}
            y2="200"
            stroke="rgba(148,163,184,0.12)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {layout.pageStartX != null && layout.pageEndX != null && (
          <rect
            x={layout.pageStartX}
            y="0"
            width={Math.max(layout.pageEndX - layout.pageStartX, 10)}
            height="200"
            fill="rgba(59, 130, 246, 0.08)"
          />
        )}
        <line
          x1="20"
          y1={targetY}
          x2="980"
          y2={targetY}
          stroke="rgba(16, 185, 129, 0.55)"
          strokeWidth="1"
          strokeDasharray="6 4"
          vectorEffect="non-scaling-stroke"
        />
        {buckets.length > 1 && (
          <polyline
            points={points}
            fill="none"
            stroke="#10b981"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {buckets.map((b, i) => (
          <circle
            key={`cov-pt-${i}`}
            cx={tsToX(b.bucket_ts, layout.minTs, layout.maxTs)}
            cy={yFor(cov(b))}
            r={hoverIdx === i ? 5 : 3}
            fill="#10b981"
            opacity={hoverIdx == null || hoverIdx === i ? 1 : 0.4}
          />
        ))}
        {hoverIdx != null && buckets[hoverIdx] && (
          <line
            x1={tsToX(buckets[hoverIdx].bucket_ts, layout.minTs, layout.maxTs)}
            y1="0"
            x2={tsToX(buckets[hoverIdx].bucket_ts, layout.minTs, layout.maxTs)}
            y2="200"
            stroke="rgba(226,232,240,0.7)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      <span className="absolute right-2 top-1 text-[9px] text-emerald-500/80 font-mono">
        target {(minCoverage * 100).toFixed(0)}%
      </span>
    </div>
  );
}

function StackedBarChart({
  series,
  layout,
  hoverIdx,
  setHoverIdx,
}: {
  series: TimeseriesAnalytics;
  layout: AxisLayout;
  hoverIdx: number | null;
  setHoverIdx: (idx: number | null) => void;
}) {
  const { buckets } = series;
  const maxStack = Math.max(...buckets.map((b) => b.n_attack + b.n_dubious), 1);

  const yFor = (v: number) => 180 - (v / maxStack) * 160;
  const barHalfWidth = Math.max(
    ((layout.bucketMs / (layout.maxTs - layout.minTs)) * 960) / 2 - 1,
    4
  );

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xPx = ((e.clientX - rect.left) / rect.width) * 1000;
    const ts = layout.minTs + ((xPx - 20) / 960) * (layout.maxTs - layout.minTs);
    let best = 0;
    let bestDist = Infinity;
    buckets.forEach((b, i) => {
      const d = Math.abs(b.bucket_ts - ts);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    setHoverIdx(best);
  };

  return (
    <div className="relative w-full h-32 chart-surface">
      <svg
        viewBox="0 0 1000 200"
        preserveAspectRatio="none"
        className="w-full h-full"
        onMouseMove={onMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {layout.hourTicks.map((t, i) => (
          <line
            key={`grid-${i}`}
            x1={tsToX(t, layout.minTs, layout.maxTs)}
            y1="0"
            x2={tsToX(t, layout.minTs, layout.maxTs)}
            y2="200"
            stroke="rgba(148,163,184,0.12)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {layout.pageStartX != null && layout.pageEndX != null && (
          <rect
            x={layout.pageStartX}
            y="0"
            width={Math.max(layout.pageEndX - layout.pageStartX, 10)}
            height="200"
            fill="rgba(59, 130, 246, 0.08)"
          />
        )}
        {buckets.map((b, i) => {
          const cx = tsToX(b.bucket_ts, layout.minTs, layout.maxTs);
          const totalH = 180 - yFor(b.n_attack + b.n_dubious);
          const attackH = 180 - yFor(b.n_attack);
          const dubiousH = totalH - attackH;
          const baseY = 180;
          const isHover = i === hoverIdx;
          return (
            <g key={`bar-${i}`} opacity={hoverIdx == null || isHover ? 1 : 0.55}>
              <rect
                x={cx - barHalfWidth}
                y={baseY - dubiousH}
                width={barHalfWidth * 2}
                height={Math.max(dubiousH, 0)}
                fill={TRIAGE_COLORS.dubious}
              />
              <rect
                x={cx - barHalfWidth}
                y={baseY - dubiousH - attackH}
                width={barHalfWidth * 2}
                height={Math.max(attackH, 0)}
                fill={TRIAGE_COLORS.attack}
              />
            </g>
          );
        })}
        {hoverIdx != null && buckets[hoverIdx] && (
          <line
            x1={tsToX(buckets[hoverIdx].bucket_ts, layout.minTs, layout.maxTs)}
            y1="0"
            x2={tsToX(buckets[hoverIdx].bucket_ts, layout.minTs, layout.maxTs)}
            y2="200"
            stroke="rgba(226,232,240,0.7)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {hoverIdx != null && buckets[hoverIdx] && (
        <div
          className="absolute top-1 px-2 py-1 text-[10px] chart-tooltip"
          style={{
            left: `${Math.min(Math.max(((buckets[hoverIdx].bucket_ts - layout.minTs) / (layout.maxTs - layout.minTs)) * 100, 5), 80)}%`,
            transform: "translateX(-50%)",
          }}
        >
          <div className="flex justify-between gap-3" style={{ color: TRIAGE_COLORS.attack }}>
            <span>Attack</span><span>{buckets[hoverIdx].n_attack.toLocaleString()}</span>
          </div>
          <div className="flex justify-between gap-3" style={{ color: TRIAGE_COLORS.dubious }}>
            <span>Dubious</span><span>{buckets[hoverIdx].n_dubious.toLocaleString()}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function StoryTimeSeries({
  series,
  summary,
  currentPage,
  totalPages,
  pageMinTs,
  pageMaxTs,
  onPageChange,
}: {
  series: TimeseriesAnalytics;
  summary: Summary;
  currentPage: number;
  totalPages: number;
  pageMinTs: number | null;
  pageMaxTs: number | null;
  onPageChange: (page: number) => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const { buckets, min_ts, max_ts, bucket_label, bucket_ms } = series;
  if (!buckets.length || min_ts == null || max_ts == null) {
    return <div className="text-slate-500 text-sm">No time-series data available.</div>;
  }

  const hourTicks: number[] = [];
  const firstHour = Math.ceil(min_ts / HOUR_MS) * HOUR_MS;
  for (let t = firstHour; t <= max_ts; t += HOUR_MS) {
    hourTicks.push(t);
  }
  const labelStride = hourTicks.length > 16 ? Math.ceil(hourTicks.length / 12) : 1;

  let pageStartX: number | null = null;
  let pageEndX: number | null = null;
  if (pageMinTs != null && pageMaxTs != null) {
    pageStartX = tsToX(pageMinTs, min_ts, max_ts);
    pageEndX = tsToX(pageMaxTs, min_ts, max_ts);
    if (pageEndX < pageStartX) [pageStartX, pageEndX] = [pageEndX, pageStartX];
  }

  const layout: AxisLayout = {
    minTs: min_ts,
    maxTs: max_ts,
    bucketMs: bucket_ms,
    hourTicks,
    labelStride,
    pageStartX,
    pageEndX,
  };

  const scenarioFallback = { n_flows: summary.n_flows, coverage: summary.coverage };
  const pageBuckets = bucketsInPageWindow(buckets, pageMinTs, pageMaxTs, bucket_ms);
  const defaultStats = aggregateWindowStats(
    pageBuckets.length ? pageBuckets : buckets,
    scenarioFallback
  );
  const hoverBucket = hoverIdx != null ? buckets[hoverIdx] : null;
  const displayFlows = hoverBucket ? hoverBucket.n_flows : defaultStats.n_flows;
  const bucketCoverage = (b: TimeseriesBucket) =>
    b.coverage ??
    (b.n_flows > 0 ? (b.n_accepted ?? b.n_attack + b.n_benign) / b.n_flows : 0);
  const displayCoverage = hoverBucket ? bucketCoverage(hoverBucket) : defaultStats.coverage;
  const statsCaption = hoverBucket
    ? formatHourTick(hoverBucket.bucket_ts)
    : pageBuckets.length
      ? "Table page time window"
      : "Scenario total";

  return (
    <div className="w-full flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-3 mb-1">
        <div className="stat-tile">
          <div className="text-[10px] uppercase tracking-wide text-slate-500">Flows in window</div>
          <div className="text-xl font-bold text-slate-100 tabular-nums mt-0.5">{displayFlows.toLocaleString()}</div>
          <div className="text-[10px] text-slate-500 font-mono mt-0.5">{statsCaption}</div>
        </div>
        <div className="stat-tile">
          <div className="text-[10px] uppercase tracking-wide text-slate-500 flex items-center justify-between gap-2">
            <span>Bucket acceptance</span>
            <span className="text-emerald-400/90 normal-case">≥ {(summary.min_coverage * 100).toFixed(0)}%</span>
          </div>
          <div className="text-xl font-bold text-emerald-400 tabular-nums mt-0.5">
            {(displayCoverage * 100).toFixed(1)}%
          </div>
          <div className="text-[10px] text-slate-500 font-mono mt-0.5">{statsCaption}</div>
        </div>
      </div>
      <div className="text-[10px] uppercase tracking-wide text-slate-500 px-1">
        Flows per {bucket_label} bucket
      </div>
      <FlowsVolumeChart
        series={series}
        layout={layout}
        hoverIdx={hoverIdx}
        setHoverIdx={setHoverIdx}
      />
      <div className="text-[10px] uppercase tracking-wide text-slate-500 px-1 mt-1">
        Acceptance rate by {bucket_label} bucket (λ* selective prediction)
      </div>
      <CoverageLineChart
        series={series}
        layout={layout}
        minCoverage={summary.min_coverage}
        hoverIdx={hoverIdx}
        setHoverIdx={setHoverIdx}
      />
      <div className="text-[10px] uppercase tracking-wide text-slate-500 px-1 mt-1">
        Packets / sec by triage (stacked)
      </div>
      <StackedAreaChart
        series={series}
        layout={layout}
        hoverIdx={hoverIdx}
        setHoverIdx={setHoverIdx}
      />
      <div className="text-[10px] uppercase tracking-wide text-slate-500 px-1 mt-1">
        Threat flow count: attack + dubious only
      </div>
      <StackedBarChart
        series={series}
        layout={layout}
        hoverIdx={hoverIdx}
        setHoverIdx={setHoverIdx}
      />
      <HourlyAxis layout={layout} bucketLabel={bucket_label} />
      <div className="flex justify-center gap-4 text-[10px] text-slate-500 mt-1">
        {(["attack", "dubious", "benign"] as Triage[]).map((t) => (
          <span key={t} className="flex items-center gap-1 capitalize">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: TRIAGE_COLORS[t] }} />
            {t}
          </span>
        ))}
      </div>
      <div className="mt-3 px-1 py-3 stat-tile">
        <input
          type="range"
          min={1}
          max={totalPages}
          value={currentPage}
          onChange={(e) => onPageChange(Number(e.target.value))}
          className="w-full h-1.5 bg-slate-700/80 rounded-full appearance-none cursor-pointer"
        />
        <div className="flex justify-between text-xs text-slate-500 mt-1 font-mono">
          <span>{formatTsLabel(min_ts, bucket_label)}</span>
          <span>Time window (page {currentPage} / {totalPages})</span>
          <span>{formatTsLabel(max_ts, bucket_label)}</span>
        </div>
      </div>
    </div>
  );
}

function triageBadge(triage: Triage) {
  const cls =
    triage === "attack" ? "badge-attack" : triage === "dubious" ? "badge-dubious" : "badge-benign";
  return <span className={cls}>{triage}</span>;
}

function medianConfClass(flow: FlowRecord, threshold: number): string {
  return !flow.accepted || flow.confidence < threshold ? "text-amber-400" : "text-slate-300";
}

function formatMedianConf(flow: FlowRecord): string {
  return `${(flow.confidence * 100).toFixed(1)}%`;
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(getStoredTheme);
  const [activeTab, setActiveTab] = useState<"triage" | "dubious" | "health" | "drilldown">("triage");
  const [selectedFlow, setSelectedFlow] = useState<FlowRecord | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [currentPage, setCurrentPage] = useState(1);
  const [totalFlows, setTotalFlows] = useState(0);
  const [flows, setFlows] = useState<FlowRecord[]>([]);
  const [triageAnalytics, setTriageAnalytics] = useState<TriageAnalytics | null>(null);
  const [timeseriesAnalytics, setTimeseriesAnalytics] = useState<TimeseriesAnalytics | null>(null);
  const [analyticsLoaded, setAnalyticsLoaded] = useState(false);

  const [dubiousPage, setDubiousPage] = useState(1);
  const [dubiousTotal, setDubiousTotal] = useState(0);
  const [dubiousFlows, setDubiousFlows] = useState<FlowRecord[]>([]);

  const [rejections, setRejections] = useState<RejectionRow[]>([]);
  const [shapClasses, setShapClasses] = useState<string[]>([]);
  const [selectedShapClass, setSelectedShapClass] = useState("");
  const [globalShapFeatures, setGlobalShapFeatures] = useState<{ name: string; mean_abs: number }[]>([]);

  const totalPages = Math.max(1, Math.ceil(totalFlows / ITEMS_PER_PAGE));
  const dubiousTotalPages = Math.max(1, Math.ceil(dubiousTotal / ITEMS_PER_PAGE));

  const pageTimeBounds = useMemo(() => {
    const ts = flows
      .map((f) => f.arrival_ts)
      .filter((t): t is number => t != null && !Number.isNaN(t));
    if (!ts.length) return { pageMinTs: null as number | null, pageMaxTs: null as number | null };
    return { pageMinTs: Math.min(...ts), pageMaxTs: Math.max(...ts) };
  }, [flows]);

  const featureNames = meta?.feature_names ?? [];

  const loadCore = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [m, s] = await Promise.all([fetchMeta(), fetchSummary()]);
      setMeta(m);
      setSummary(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCore();
  }, [loadCore]);

  useEffect(() => {
    if (!summary || activeTab !== "triage" || analyticsLoaded) return;
    const loadAnalytics = async () => {
      try {
        const [triage, timeseries] = await Promise.all([
          fetchTriageAnalytics(),
          fetchTimeseriesAnalytics("auto"),
        ]);
        setTriageAnalytics(triage);
        setTimeseriesAnalytics(timeseries);
        setAnalyticsLoaded(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load analytics");
      }
    };
    loadAnalytics();
  }, [summary, activeTab, analyticsLoaded]);

  useEffect(() => {
    if (!summary) return;
    const load = async () => {
      try {
        if (activeTab === "triage" || activeTab === "drilldown") {
          const res = await fetchFlows(currentPage, ITEMS_PER_PAGE);
          setFlows(res.flows);
          setTotalFlows(res.total);
        }
        if (activeTab === "dubious") {
          const res = await fetchDubious(dubiousPage, ITEMS_PER_PAGE);
          setDubiousFlows(res.flows);
          setDubiousTotal(res.total);
        }
        if (activeTab === "health") {
          const [rej, cls] = await Promise.all([fetchRejections(), fetchGlobalShapClasses()]);
          setRejections(rej);
          const names = cls.classes;
          setShapClasses(names);
          if (names.length && !selectedShapClass) {
            setSelectedShapClass(names[0]);
          }
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load flows");
      }
    };
    load();
  }, [activeTab, currentPage, dubiousPage, summary, selectedShapClass]);

  useEffect(() => {
    if (activeTab !== "health" || !selectedShapClass) return;
    fetchGlobalShap(selectedShapClass)
      .then((r) => setGlobalShapFeatures(r.features))
      .catch(() => setGlobalShapFeatures([]));
  }, [activeTab, selectedShapClass]);

  const handleRowClick = async (flow: FlowRecord) => {
    try {
      const detail = await fetchFlow(flow.flow_id);
      setSelectedFlow(detail);
      setActiveTab("drilldown");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load flow detail");
    }
  };

  const maxRej = useMemo(
    () => Math.max(...rejections.map((r) => r.rejection_rate), 0.001),
    [rejections]
  );

  const thresholdPct = (summary?.calibrated_threshold ?? 0.8) * 100;

  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    persistTheme(next);
    setTheme(next);
  };

  if (loading && !summary) {
    return <LoadingScreen />;
  }

  if (error && !summary) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-3 px-6">
        <div className="alert-error max-w-md text-center">{error}</div>
        <p className="text-slate-500 text-sm font-mono">python dashboard_server/server.py</p>
      </div>
    );
  }

  const pageTitle =
    activeTab === "drilldown" && selectedFlow
      ? "Incident drill-down"
      : activeTab === "triage"
        ? "DDoS detection report"
        : activeTab === "dubious"
          ? "Manual abstention queue"
          : "Model health & SHAP";

  return (
    <div className="app-shell flex h-screen overflow-hidden">
      <aside className="shell-aside w-[17rem] shrink-0 flex flex-col">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800/80">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-sky-500/15 ring-1 ring-sky-500/30 shadow-glow">
              <ShieldAlert className="text-sky-400" size={22} />
            </div>
            <div>
              <div className="font-bold text-base text-slate-50 tracking-tight">BCCC SOC</div>
              <div className="text-[10px] text-slate-500 uppercase tracking-widest">DDoS operations</div>
            </div>
          </div>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          <NavItem
            active={activeTab === "triage"}
            onClick={() => {
              setActiveTab("triage");
              setSelectedFlow(null);
            }}
            icon={<Activity size={18} />}
            label="Detection report"
          />
          <NavItem
            active={activeTab === "dubious"}
            onClick={() => setActiveTab("dubious")}
            icon={<HelpCircle size={18} />}
            label="Dubious queue"
            badge={
              <span className="badge-dubious tabular-nums">{summary?.dubious_count ?? 0}</span>
            }
          />
          <NavItem
            active={activeTab === "health"}
            onClick={() => setActiveTab("health")}
            icon={<BarChart2 size={18} />}
            label="Model health"
          />
        </nav>
        <div className="p-4 m-3 rounded-xl bg-[rgb(var(--surface-inset))]/50 border border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-500 space-y-1 font-mono">
          <div>B1D-CNN hybrid</div>
          <div>Coverage ≥ {((summary?.min_coverage ?? 0.8) * 100).toFixed(0)}%</div>
          <div className="text-slate-600">Synthetic flow metadata</div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="shell-header shrink-0 h-[4.25rem] flex items-center justify-between px-6 lg:px-8">
          <div>
            <h1 className="text-lg font-semibold text-slate-50 tracking-tight capitalize">{pageTitle}</h1>
            {activeTab === "drilldown" && selectedFlow && (
              <p className="text-xs font-mono text-sky-600 dark:text-sky-400/90 mt-0.5">{selectedFlow.flow_id}</p>
            )}
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle theme={theme} onToggle={toggleTheme} />
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 bg-emerald-500/10 border border-emerald-500/25 dark:border-emerald-500/20 rounded-full px-3 py-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400 animate-pulse" />
              Live
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-auto p-6 lg:p-8 custom-scrollbar">
          {error && <div className="alert-error mb-5">{error}</div>}

          {meta?.scenario_banner && activeTab === "triage" && (
            <div className="alert-info mb-6">{meta.scenario_banner}</div>
          )}

          {activeTab === "triage" && summary && (
            <div className="space-y-6 max-w-[1600px]">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <StatCard
                  label="Pending dubious review"
                  value={summary.dubious_count.toLocaleString()}
                  tone="amber"
                  icon={<HelpCircle size={18} className="text-amber-500/80" />}
                  hint="Abstained below λ* — needs analyst review"
                />
                <StatCard
                  label="Total flows"
                  value={summary.n_flows.toLocaleString()}
                  icon={<Activity size={18} />}
                  hint="Full scenario window"
                />
                <StatCard
                  label="Scenario coverage"
                  value={`${(summary.coverage * 100).toFixed(1)}%`}
                  tone="emerald"
                  icon={<Target size={18} className="text-emerald-500/80" />}
                  hint={`Target ≥ ${(summary.min_coverage * 100).toFixed(0)}%`}
                />
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
                <Panel className="xl:col-span-1 flex flex-col !p-5">
                  <PanelHeader title="Operational triage" subtitle="3-class distribution" />
                  {triageAnalytics ? (
                    <TriagePieChart counts={triageAnalytics.counts} total={triageAnalytics.total} />
                  ) : (
                    <LoadingBlock message="Loading triage distribution…" />
                  )}
                </Panel>
                <Panel className="xl:col-span-2 flex flex-col !p-5">
                  <PanelHeader
                    title="24-hour traffic narrative"
                    subtitle={
                      timeseriesAnalytics?.bucket_label
                        ? `${timeseriesAnalytics.bucket_label} buckets · all flows`
                        : "Time-series analytics"
                    }
                  />
                  {timeseriesAnalytics ? (
                    <StoryTimeSeries
                      series={timeseriesAnalytics}
                      summary={summary}
                      currentPage={currentPage}
                      totalPages={totalPages}
                      pageMinTs={pageTimeBounds.pageMinTs}
                      pageMaxTs={pageTimeBounds.pageMaxTs}
                      onPageChange={setCurrentPage}
                    />
                  ) : (
                    <LoadingBlock message="Loading time series…" />
                  )}
                </Panel>
              </div>

              <div>
                <PanelHeader title="Flow feed" subtitle="Click a row for incident drill-down" />
                <TableWrap
                  footer={
                    <PaginationBar
                      label={`Showing ${(currentPage - 1) * ITEMS_PER_PAGE + 1}–${Math.min(currentPage * ITEMS_PER_PAGE, totalFlows)} of ${totalFlows.toLocaleString()}`}
                      page={currentPage}
                      totalPages={totalPages}
                      prevDisabled={currentPage <= 1}
                      nextDisabled={currentPage >= totalPages}
                      onPrev={() => setCurrentPage((p) => p - 1)}
                      onNext={() => setCurrentPage((p) => p + 1)}
                    />
                  }
                >
                  <table className="w-full text-left text-sm table-shell text-slate-800 dark:text-slate-200">
                    <thead>
                      <tr>
                        <th>Arrival time</th>
                        <th>Source → destination</th>
                        <th>Triage</th>
                        <th>Model class</th>
                        <th>Confidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {flows.map((flow) => (
                        <tr key={flow.flow_id} className="cursor-pointer" onClick={() => handleRowClick(flow)}>
                          <td className="text-slate-400 font-mono text-xs">{flow.arrival_time}</td>
                          <td className="font-mono text-xs text-slate-300">
                            {flow.source_ip} → {flow.destination_ip}
                          </td>
                          <td>{triageBadge(flow.triage)}</td>
                          <td className="font-mono text-xs text-slate-400">{flow.model_class}</td>
                          <td>
                            <span className={`font-mono text-xs ${medianConfClass(flow, summary.calibrated_threshold)}`}>
                              {formatMedianConf(flow)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              </div>
            </div>
          )}

          {activeTab === "dubious" && (
            <div className="space-y-5 max-w-[1400px]">
              <Panel className="!p-4">
                <p className="text-sm text-slate-400 leading-relaxed">
                  Flows abstained by Zhang selective prediction (below calibrated λ*). Open a row to inspect
                  uncertainty and local SHAP.
                </p>
              </Panel>
              <TableWrap
                footer={
                  <PaginationBar
                    label={`${dubiousTotal.toLocaleString()} abstained flows`}
                    page={dubiousPage}
                    totalPages={dubiousTotalPages}
                    prevDisabled={dubiousPage <= 1}
                    nextDisabled={dubiousPage >= dubiousTotalPages}
                    onPrev={() => setDubiousPage((p) => p - 1)}
                    onNext={() => setDubiousPage((p) => p + 1)}
                  />
                }
              >
                <table className="w-full text-sm table-shell">
                  <thead>
                    <tr>
                      <th>Arrival</th>
                      <th>Flow ID</th>
                      <th>Source → dest</th>
                      <th>Median conf.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dubiousFlows.map((f) => (
                      <tr key={f.flow_id} className="cursor-pointer" onClick={() => handleRowClick(f)}>
                        <td className="font-mono text-xs text-slate-400">{f.arrival_time}</td>
                        <td className="text-sky-400 font-mono text-xs">{f.flow_id}</td>
                        <td className="font-mono text-xs text-slate-300">
                          {f.source_ip} → {f.destination_ip}
                        </td>
                        <td>
                          <span
                            className={`font-mono text-xs ${medianConfClass(f, summary?.calibrated_threshold ?? 0.8)}`}
                          >
                            {formatMedianConf(f)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            </div>
          )}

          {activeTab === "health" && summary && (
            <div className="space-y-6 max-w-[1400px]">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <StatCard
                  label="System coverage rate"
                  value={`${(summary.coverage * 100).toFixed(1)}%`}
                  tone="emerald"
                  icon={<Target size={18} className="text-emerald-500/80" />}
                  hint="Auto-classified without abstention"
                />
                <StatCard
                  label="Calibrated threshold λ*"
                  value={`${thresholdPct.toFixed(1)}%`}
                  tone="sky"
                  icon={<Sliders size={18} className="text-sky-500/80" />}
                  hint="Minimum median confidence to accept"
                />
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Panel>
                  <PanelHeader title="Rejections to dubious" subtitle="By predicted class (top 8)" />
                  <div className="space-y-4">
                    {rejections.slice(0, 8).map((r) => (
                      <div key={r.class_name}>
                        <div className="flex justify-between text-xs mb-1.5">
                          <span className="font-mono text-amber-300/90">{r.class_name}</span>
                          <span className="text-slate-400 tabular-nums">{(r.rejection_rate * 100).toFixed(1)}%</span>
                        </div>
                        <div className="w-full bg-[rgb(var(--surface-inset))] rounded-full h-2 overflow-hidden">
                          <div
                            className="bg-gradient-to-r from-amber-600 to-amber-400 h-2 rounded-full transition-all"
                            style={{ width: `${(r.rejection_rate / maxRej) * 100}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </Panel>
                <Panel>
                  <PanelHeader
                    title="Global SHAP"
                    subtitle="Mean |SHAP| by feature"
                    action={
                      <select
                        value={selectedShapClass}
                        onChange={(e) => setSelectedShapClass(e.target.value)}
                        className="input-select"
                      >
                        {shapClasses.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    }
                  />
                  <div className="space-y-2.5">
                    {globalShapFeatures.map((f) => {
                      const max = globalShapFeatures[0]?.mean_abs ?? 1;
                      return (
                        <div key={f.name} className="flex items-center gap-3">
                          <div className="w-36 font-mono text-[11px] truncate text-slate-400" title={f.name}>
                            {f.name}
                          </div>
                          <div className="flex-1 bg-[rgb(var(--surface-inset))] h-2.5 rounded-full overflow-hidden">
                            <div
                              className="bg-gradient-to-r from-sky-700 to-sky-400 h-2.5 rounded-full"
                              style={{ width: `${(f.mean_abs / max) * 100}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Panel>
              </div>
            </div>
          )}

          {activeTab === "drilldown" && selectedFlow && (
            <div className="space-y-6 max-w-[1500px]">
              <Btn variant="subtle" onClick={() => setActiveTab("triage")}>
                <ChevronLeft size={16} /> Back to flow feed
              </Btn>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <Panel>
                  <PanelHeader title="Model classification" subtitle="Operational vs fine-grained class" />
                  <div className="flex justify-between items-end gap-4">
                    <div>
                      <div className="text-[10px] uppercase tracking-wide text-slate-500 mb-2">3-class triage</div>
                      {triageBadge(selectedFlow.triage)}
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] uppercase tracking-wide text-slate-500 mb-2">26-class model</div>
                      <div className="font-mono text-sm text-slate-200 bg-[rgb(var(--surface-inset))] px-3 py-1.5 rounded-lg border border-slate-700/50">
                        {selectedFlow.model_class}
                      </div>
                    </div>
                  </div>
                </Panel>
                <Panel>
                  <PanelHeader title="Epistemic uncertainty" subtitle="T=30 ensemble · median confidence" />
                  <div className={`text-3xl font-bold tabular-nums ${!selectedFlow.accepted ? "text-amber-400" : "text-slate-100"}`}>
                    {(selectedFlow.confidence * 100).toFixed(1)}%
                  </div>
                  {!selectedFlow.accepted && (
                    <p className="text-xs text-amber-400/90 mt-2">
                      Abstained below λ* ({thresholdPct.toFixed(1)}%)
                    </p>
                  )}
                  <div className="relative h-5 bg-[rgb(var(--surface-inset))] rounded-full mt-5 overflow-hidden border border-slate-700/40">
                    <div
                      className="absolute h-full bg-sky-500/25 border-x border-sky-400/60"
                      style={{
                        left: `${selectedFlow.confRange[0] * 100}%`,
                        width: `${(selectedFlow.confRange[1] - selectedFlow.confRange[0]) * 100}%`,
                      }}
                    />
                    <div className="absolute h-full w-0.5 bg-white shadow-sm" style={{ left: `${selectedFlow.confidence * 100}%` }} />
                    <div className="absolute h-full w-px bg-red-400/70" style={{ left: `${thresholdPct}%` }} />
                  </div>
                  <p className="text-xs text-slate-500 mt-2 font-mono">
                    CI {(selectedFlow.confRange[0] * 100).toFixed(0)}% – {(selectedFlow.confRange[1] * 100).toFixed(0)}%
                  </p>
                </Panel>
              </div>

              <Panel>
                <PanelHeader
                  title="Local SHAP"
                  subtitle={`Features toward class “${selectedFlow.model_class}”`}
                />
                <div className="space-y-3">
                  {(selectedFlow.shap_top ?? []).map((feat) => (
                    <div key={feat.name} className="flex items-center text-sm gap-3">
                      <div className="w-52 font-mono text-xs text-slate-400 truncate">
                        {feat.name}{" "}
                        <span className="text-slate-600">({feat.value.toFixed(4)})</span>
                      </div>
                      <div className="flex-1 relative h-6 flex items-center">
                        <div className="absolute w-full h-px bg-slate-700/80" />
                        {feat.shap >= 0 ? (
                          <div
                            className="absolute left-1/2 h-3.5 bg-gradient-to-r from-red-700 to-red-400 rounded-r"
                            style={{ width: `${Math.min(Math.abs(feat.shap) * 200, 50)}%` }}
                          />
                        ) : (
                          <div
                            className="absolute right-1/2 h-3.5 bg-gradient-to-r from-emerald-400 to-emerald-700 rounded-l"
                            style={{ width: `${Math.min(Math.abs(feat.shap) * 200, 50)}%` }}
                          />
                        )}
                      </div>
                      <span
                        className={`w-16 text-right font-mono text-xs tabular-nums ${feat.shap >= 0 ? "text-red-400" : "text-emerald-400"}`}
                      >
                        {feat.shap >= 0 ? "+" : ""}
                        {feat.shap.toFixed(4)}
                      </span>
                    </div>
                  ))}
                </div>
              </Panel>

              <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
                <Panel className="lg:col-span-1 !p-4 ring-1 ring-indigo-500/15">
                  <PanelHeader
                    title="Routing"
                    subtitle="Endpoints & ports"
                    action={<Server size={18} className="text-indigo-400/90" />}
                  />
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between bg-[rgb(var(--surface-inset))] px-3 py-2 rounded-lg border border-slate-700/40">
                      <span className="text-slate-500">src_port</span>
                      <span className="font-mono text-indigo-300">{selectedFlow.src_port}</span>
                    </div>
                    <div className="flex justify-between bg-[rgb(var(--surface-inset))] px-3 py-2 rounded-lg border border-slate-700/40">
                      <span className="text-slate-500">dst_port</span>
                      <span className="font-mono text-indigo-300">{selectedFlow.dst_port}</span>
                    </div>
                    <p className="text-xs text-slate-500 font-mono pt-2 break-all">
                      {selectedFlow.source_ip} → {selectedFlow.destination_ip}
                    </p>
                  </div>
                </Panel>
                <Panel className="lg:col-span-3">
                  <PanelHeader title="Flow statistics" subtitle="Continuous features · clipped values flagged" />
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 max-h-[420px] overflow-y-auto custom-scrollbar pr-1">
                    {(featureNames.length ? featureNames : Object.keys(selectedFlow.stats)).map((key) => {
                      const clipped = selectedFlow.clipped_features.includes(key);
                      const val = selectedFlow.stats[key];
                      return (
                        <div
                          key={key}
                          className={`bg-[rgb(var(--surface-inset))]/80 px-2.5 py-2 rounded-lg border flex justify-between gap-2 text-xs ${
                            clipped ? "border-red-500/30 ring-1 ring-red-500/10" : "border-slate-700/40"
                          }`}
                        >
                          <span className="text-slate-500 font-mono truncate" title={key}>
                            {key}
                          </span>
                          <span className="flex items-center gap-1 shrink-0">
                            {clipped && <AlertTriangle size={10} className="text-red-400" />}
                            <span className="font-mono text-slate-200 tabular-nums">{val?.toFixed?.(4) ?? val}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </Panel>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
