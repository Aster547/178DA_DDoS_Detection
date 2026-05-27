import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart2,
  ChevronLeft,
  ChevronRight,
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

const ITEMS_PER_PAGE = 10;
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
  let cumulativeOffset = 0;
  const slices: { type: Triage; count: number; color: string }[] = [
    { type: "attack", count: counts.attack ?? 0, color: TRIAGE_COLORS.attack },
    { type: "dubious", count: counts.dubious ?? 0, color: TRIAGE_COLORS.dubious },
    { type: "benign", count: counts.benign ?? 0, color: TRIAGE_COLORS.benign },
  ];

  return (
    <div className="flex items-center space-x-6 h-full">
      <div className="w-32 h-32 relative">
        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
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
        <div className="absolute inset-0 flex items-center justify-center flex-col">
          <span className="text-2xl font-bold text-slate-100">{total.toLocaleString()}</span>
          <span className="text-[10px] text-slate-400 uppercase">Total</span>
        </div>
      </div>
      <div className="space-y-3 flex-1">
        {slices.map((slice) => (
          <div key={slice.type} className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: slice.color }} />
              <span className="text-sm text-slate-300 capitalize">{slice.type}</span>
            </div>
            <span className="font-mono text-sm">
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
    <div className="relative w-full h-44 bg-slate-950/50 rounded border border-slate-800">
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
          className="absolute top-2 px-2 py-1.5 text-[10px] bg-slate-950/95 border border-slate-700 rounded font-mono pointer-events-none"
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
          <div className="flex justify-between gap-3 text-slate-400 mt-1 pt-1 border-t border-slate-800">
            <span>Total pkts/s</span><span>{hoverTotal.toFixed(0)}</span>
          </div>
        </div>
      )}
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
    <div className="relative w-full h-32 bg-slate-950/50 rounded border border-slate-800">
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
          className="absolute top-1 px-2 py-1 text-[10px] bg-slate-950/95 border border-slate-700 rounded font-mono pointer-events-none"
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
  currentPage,
  totalPages,
  pageMinTs,
  pageMaxTs,
  onPageChange,
}: {
  series: TimeseriesAnalytics;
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

  return (
    <div className="w-full flex flex-col gap-2">
      <div className="text-[10px] uppercase tracking-wide text-slate-500 px-1">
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
      <div className="mt-2 px-2">
        <input
          type="range"
          min={1}
          max={totalPages}
          value={currentPage}
          onChange={(e) => onPageChange(Number(e.target.value))}
          className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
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
    triage === "attack"
      ? "bg-red-500/10 text-red-400 border-red-500/20"
      : triage === "dubious"
        ? "bg-amber-500/10 text-amber-400 border-amber-500/20"
        : "bg-emerald-500/10 text-emerald-400 border-emerald-500/20";
  return (
    <span className={`px-2.5 py-1 rounded-full text-xs font-medium border ${cls}`}>
      {triage.toUpperCase()}
    </span>
  );
}

function medianConfClass(flow: FlowRecord, threshold: number): string {
  return !flow.accepted || flow.confidence < threshold ? "text-amber-400" : "text-slate-300";
}

function formatMedianConf(flow: FlowRecord): string {
  return `${(flow.confidence * 100).toFixed(1)}%`;
}

export default function App() {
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

  if (loading && !summary) {
    return (
      <div className="h-screen bg-slate-950 flex items-center justify-center text-slate-400">
        Loading dashboard…
      </div>
    );
  }

  if (error && !summary) {
    return (
      <div className="h-screen bg-slate-950 flex flex-col items-center justify-center text-red-400 gap-2">
        <p>{error}</p>
        <p className="text-slate-500 text-sm">Start: python dashboard_server/server.py</p>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-slate-950 text-slate-200 font-sans">
      <div className="w-64 bg-slate-900 border-r border-slate-800 flex flex-col">
        <div className="p-4 border-b border-slate-800 flex items-center space-x-2">
          <ShieldAlert className="text-blue-500" size={24} />
          <span className="font-bold text-lg tracking-wider text-slate-100">BCCC SOC</span>
        </div>
        <nav className="flex-1 py-4 space-y-1">
          <button
            type="button"
            onClick={() => {
              setActiveTab("triage");
              setSelectedFlow(null);
            }}
            className={`w-full flex items-center space-x-3 px-4 py-3 text-sm ${
              activeTab === "triage" ? "bg-blue-900/30 text-blue-400 border-r-2 border-blue-500" : "text-slate-400 hover:bg-slate-800"
            }`}
          >
            <Activity size={18} />
            <span>DDoS Detection Report</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("dubious")}
            className={`w-full flex items-center justify-between px-4 py-3 text-sm ${
              activeTab === "dubious" ? "bg-blue-900/30 text-blue-400 border-r-2 border-blue-500" : "text-slate-400 hover:bg-slate-800"
            }`}
          >
            <div className="flex items-center space-x-3">
              <HelpCircle size={18} />
              <span>Dubious Queue</span>
            </div>
            <span className="bg-amber-500/20 text-amber-400 text-xs py-0.5 px-2 rounded-full">
              {summary?.dubious_count ?? 0}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("health")}
            className={`w-full flex items-center space-x-3 px-4 py-3 text-sm ${
              activeTab === "health" ? "bg-blue-900/30 text-blue-400 border-r-2 border-blue-500" : "text-slate-400 hover:bg-slate-800"
            }`}
          >
            <BarChart2 size={18} />
            <span>Model Health & SHAP</span>
          </button>
        </nav>
        <div className="p-4 border-t border-slate-800 text-xs text-slate-500">
          Model: B1D-CNN Hybrid
          <br />
          Min coverage: {((summary?.min_coverage ?? 0.8) * 100).toFixed(0)}%
          <br />
          Synthetic flow metadata
        </div>
      </div>

      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-16 border-b border-slate-800 flex items-center justify-between px-6 bg-slate-900/50">
          <h1 className="text-xl font-semibold text-slate-100">
            {activeTab === "drilldown" && selectedFlow
              ? `Incident Drill-Down: ${selectedFlow.flow_id}`
              : activeTab === "triage"
                ? "DDoS Detection Report"
                : activeTab === "dubious"
                  ? "Manual Abstention Queue"
                  : "Model Health & Global SHAP"}
          </h1>
          <div className="flex items-center space-x-2 text-sm text-slate-400">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            System Active
          </div>
        </header>

        <main className="flex-1 overflow-auto p-6">
          {error && (
            <div className="mb-4 p-3 bg-red-900/30 border border-red-800 text-red-300 text-sm rounded">
              {error}
            </div>
          )}

          {meta?.scenario_banner && activeTab === "triage" && (
            <div className="mb-4 p-3 bg-blue-900/20 border border-blue-800/50 text-blue-200 text-sm rounded">
              {meta.scenario_banner}
            </div>
          )}

          {activeTab === "triage" && summary && (
            <div className="space-y-6">
              <div className="grid grid-cols-3 gap-4">
                <div className="bg-slate-900 p-4 rounded-lg border border-slate-800">
                  <div className="text-slate-400 text-sm mb-1">Flows in window</div>
                  <div className="text-2xl font-bold">{summary.n_flows.toLocaleString()}</div>
                </div>
                <div className="bg-slate-900 p-4 rounded-lg border border-slate-800">
                  <div className="text-slate-400 text-sm mb-1 flex justify-between">
                    <span>System Coverage Rate</span>
                    <span className="text-emerald-400 text-xs">Target ≥ {(summary.min_coverage * 100).toFixed(0)}%</span>
                  </div>
                  <div className="text-2xl font-bold text-emerald-400">{(summary.coverage * 100).toFixed(1)}%</div>
                </div>
                <div className="bg-slate-900 p-4 rounded-lg border border-slate-800">
                  <div className="text-slate-400 text-sm mb-1">Pending Dubious Review</div>
                  <div className="text-2xl font-bold text-amber-400">{summary.dubious_count.toLocaleString()}</div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-6">
                <div className="col-span-1 bg-slate-900 p-5 rounded-lg border border-slate-800 flex flex-col">
                  <h3 className="text-slate-400 text-sm font-medium mb-2">3-Class Operational Triage</h3>
                  <div className="flex-1">
                    {triageAnalytics ? (
                      <TriagePieChart counts={triageAnalytics.counts} total={triageAnalytics.total} />
                    ) : (
                      <div className="text-slate-500 text-sm">Loading triage distribution…</div>
                    )}
                  </div>
                </div>
                <div className="col-span-2 bg-slate-900 p-5 rounded-lg border border-slate-800 flex flex-col">
                  <h3 className="text-slate-400 text-sm font-medium mb-2">
                    24-hour traffic narrative
                    {timeseriesAnalytics?.bucket_label
                      ? ` (${timeseriesAnalytics.bucket_label} buckets, all flows)`
                      : ""}
                  </h3>
                  <div className="flex-1">
                    {timeseriesAnalytics ? (
                      <StoryTimeSeries
                        series={timeseriesAnalytics}
                        currentPage={currentPage}
                        totalPages={totalPages}
                        pageMinTs={pageTimeBounds.pageMinTs}
                        pageMaxTs={pageTimeBounds.pageMaxTs}
                        onPageChange={setCurrentPage}
                      />
                    ) : (
                      <div className="text-slate-500 text-sm">Loading time series…</div>
                    )}
                  </div>
                </div>
              </div>

              <div className="bg-slate-900 rounded-lg border border-slate-800">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="p-4 font-medium">Arrival Time</th>
                        <th className="p-4 font-medium">Source → Destination</th>
                        <th className="p-4 font-medium">Operational Triage</th>
                        <th className="p-4 font-medium">Type</th>
                        <th className="p-4 font-medium">Confidence</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/50">
                      {flows.map((flow) => (
                        <tr
                          key={flow.flow_id}
                          className="hover:bg-slate-800/50 cursor-pointer"
                          onClick={() => handleRowClick(flow)}
                        >
                          <td className="p-4 text-slate-400 font-mono text-xs">{flow.arrival_time}</td>
                          <td className="p-4 font-mono text-xs">
                            {flow.source_ip} → {flow.destination_ip}
                          </td>
                          <td className="p-4">{triageBadge(flow.triage)}</td>
                          <td className="p-4 font-mono text-xs text-slate-300">{flow.model_class}</td>
                          <td className="p-4">
                            <span className={medianConfClass(flow, summary.calibrated_threshold)}>
                              {formatMedianConf(flow)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="p-4 border-t border-slate-800 flex justify-between text-sm">
                  <span className="text-slate-500">
                    Showing {(currentPage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(currentPage * ITEMS_PER_PAGE, totalFlows)} of {totalFlows.toLocaleString()}
                  </span>
                  <div className="flex space-x-2">
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => setCurrentPage((p) => p - 1)}
                      className="px-3 py-1 bg-slate-800 rounded disabled:opacity-50 flex items-center"
                    >
                      <ChevronLeft size={16} className="mr-1" /> Prev
                    </button>
                    <span className="px-3 py-1 font-mono text-slate-400">
                      Page {currentPage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={currentPage >= totalPages}
                      onClick={() => setCurrentPage((p) => p + 1)}
                      className="px-3 py-1 bg-slate-800 rounded disabled:opacity-50 flex items-center"
                    >
                      Next <ChevronRight size={16} className="ml-1" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "dubious" && (
            <div className="space-y-4">
              <p className="text-slate-400 text-sm">
                Flows abstained by Zhang selective prediction (below calibrated λ*). Model class shown as Unknown until reviewed.
              </p>
              <div className="bg-slate-900 rounded-lg border border-slate-800 overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-950 text-slate-400">
                    <tr>
                      <th className="p-3">Arrival</th>
                      <th className="p-3">Flow ID</th>
                      <th className="p-3">Source → Dest</th>
                      <th className="p-3">Median Conf.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dubiousFlows.map((f) => (
                      <tr
                        key={f.flow_id}
                        className="border-t border-slate-800 hover:bg-slate-800/50 cursor-pointer"
                        onClick={() => handleRowClick(f)}
                      >
                        <td className="p-3 font-mono text-xs">{f.arrival_time}</td>
                        <td className="p-3 text-blue-400 font-mono text-xs">{f.flow_id}</td>
                        <td className="p-3 font-mono text-xs">
                          {f.source_ip} → {f.destination_ip}
                        </td>
                        <td className="p-3">
                          <span
                            className={medianConfClass(
                              f,
                              summary?.calibrated_threshold ?? 0.8
                            )}
                          >
                            {formatMedianConf(f)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-slate-500">{dubiousTotal.toLocaleString()} abstained flows</span>
                <div className="flex gap-2">
                  <button type="button" disabled={dubiousPage <= 1} onClick={() => setDubiousPage((p) => p - 1)} className="px-3 py-1 bg-slate-800 rounded disabled:opacity-50">
                    Prev
                  </button>
                  <span className="text-slate-400 font-mono">
                    {dubiousPage} / {dubiousTotalPages}
                  </span>
                  <button type="button" disabled={dubiousPage >= dubiousTotalPages} onClick={() => setDubiousPage((p) => p + 1)} className="px-3 py-1 bg-slate-800 rounded disabled:opacity-50">
                    Next
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === "health" && summary && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-6">
                <div className="bg-slate-900 p-6 rounded-lg border border-slate-800 flex justify-between items-center">
                  <div>
                    <h2 className="text-lg font-semibold flex items-center">
                      <Target size={20} className="mr-2 text-emerald-400" /> System Coverage Rate
                    </h2>
                    <p className="text-sm text-slate-400 mt-1">Auto-classified without abstention</p>
                  </div>
                  <div className="text-4xl font-bold text-emerald-400">{(summary.coverage * 100).toFixed(1)}%</div>
                </div>
                <div className="bg-slate-900 p-6 rounded-lg border border-slate-800 flex justify-between items-center">
                  <div>
                    <h2 className="text-lg font-semibold flex items-center">
                      <Sliders size={20} className="mr-2 text-blue-400" /> Calibrated Threshold λ*
                    </h2>
                    <p className="text-sm text-slate-400 mt-1">Minimum median confidence to accept</p>
                  </div>
                  <div className="text-4xl font-bold text-blue-400">{thresholdPct.toFixed(1)}%</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-6">
                <div className="bg-slate-900 p-5 rounded-lg border border-slate-800">
                  <h3 className="text-slate-200 font-medium mb-4">Top rejections to Dubious (by predicted class)</h3>
                  <div className="space-y-3">
                    {rejections.slice(0, 8).map((r) => (
                      <div key={r.class_name}>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="font-mono text-amber-400">{r.class_name}</span>
                          <span>{(r.rejection_rate * 100).toFixed(1)}%</span>
                        </div>
                        <div className="w-full bg-slate-950 rounded-full h-2">
                          <div className="bg-amber-500 h-2 rounded-full" style={{ width: `${(r.rejection_rate / maxRej) * 100}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="bg-slate-900 p-5 rounded-lg border border-slate-800">
                  <div className="flex justify-between mb-4">
                    <h3 className="text-slate-200 font-medium">Global SHAP (mean |SHAP|)</h3>
                    <select
                      value={selectedShapClass}
                      onChange={(e) => setSelectedShapClass(e.target.value)}
                      className="bg-slate-950 border border-slate-700 text-xs rounded p-1.5 font-mono"
                    >
                      {shapClasses.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-2">
                    {globalShapFeatures.map((f) => {
                      const max = globalShapFeatures[0]?.mean_abs ?? 1;
                      return (
                        <div key={f.name} className="flex items-center gap-2">
                          <div className="w-40 font-mono text-xs truncate" title={f.name}>
                            {f.name}
                          </div>
                          <div className="flex-1 bg-slate-950 h-3 rounded">
                            <div className="bg-blue-500/80 h-3 rounded" style={{ width: `${(f.mean_abs / max) * 100}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "drilldown" && selectedFlow && (
            <div className="space-y-6">
              <button type="button" onClick={() => setActiveTab("triage")} className="text-blue-400 text-sm">
                ← Back to Triage Feed
              </button>
              <div className="grid grid-cols-2 gap-6">
                <div className="bg-slate-900 p-5 rounded-lg border border-slate-800">
                  <h3 className="text-slate-400 text-sm mb-4">Model Classification</h3>
                  <div className="flex justify-between">
                    <div>
                      <div className="text-xs text-slate-500">Operational (3-Class)</div>
                      <div className="text-xl font-bold capitalize text-slate-100">{selectedFlow.triage}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-slate-500">Model class (26)</div>
                      <div className="font-mono text-slate-200 bg-slate-950 px-3 py-1 rounded border border-slate-800">
                        {selectedFlow.model_class}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="bg-slate-900 p-5 rounded-lg border border-slate-800">
                  <h3 className="text-slate-400 text-sm mb-4">Epistemic uncertainty (T=30 ensemble)</h3>
                  <div className={`text-2xl font-bold ${!selectedFlow.accepted ? "text-amber-400" : ""}`}>
                    {(selectedFlow.confidence * 100).toFixed(1)}%{" "}
                    <span className="text-sm font-normal text-slate-500">median</span>
                  </div>
                  {!selectedFlow.accepted && (
                    <p className="text-xs text-amber-400/90 mt-1">
                      Abstained — below λ* ({thresholdPct.toFixed(1)}%); median for selective class
                    </p>
                  )}
                  <div className="relative h-4 bg-slate-800 rounded-full mt-4 overflow-hidden">
                    <div
                      className="absolute h-full bg-blue-500/30 border-x border-blue-400"
                      style={{
                        left: `${selectedFlow.confRange[0] * 100}%`,
                        width: `${(selectedFlow.confRange[1] - selectedFlow.confRange[0]) * 100}%`,
                      }}
                    />
                    <div className="absolute h-full w-0.5 bg-white" style={{ left: `${selectedFlow.confidence * 100}%` }} />
                    <div className="absolute h-full w-0.5 bg-red-500/50" style={{ left: `${thresholdPct}%` }} />
                  </div>
                  <p className="text-xs text-slate-500 mt-2">
                    {(selectedFlow.confRange[0] * 100).toFixed(0)}% – {(selectedFlow.confRange[1] * 100).toFixed(0)}% credible interval
                  </p>
                </div>
              </div>

              <div className="bg-slate-900 p-5 rounded-lg border border-slate-800">
                <h3 className="text-slate-200 font-medium mb-1">Local SHAP (numeric channels)</h3>
                <p className="text-xs text-slate-400 mb-4">
                  Features pushing toward model class &quot;{selectedFlow.model_class}&quot;
                </p>
                <div className="space-y-3">
                  {(selectedFlow.shap_top ?? []).map((feat) => (
                    <div key={feat.name} className="flex items-center text-sm gap-2">
                      <div className="w-48 font-mono text-slate-300 truncate">
                        {feat.name} <span className="text-slate-500">({feat.value.toFixed(4)})</span>
                      </div>
                      <div className="flex-1 relative h-5 flex items-center">
                        <div className="absolute w-full h-px bg-slate-700" />
                        {feat.shap >= 0 ? (
                          <div className="absolute left-1/2 h-3 bg-red-500/80 rounded-r" style={{ width: `${Math.min(Math.abs(feat.shap) * 200, 50)}%` }} />
                        ) : (
                          <div className="absolute right-1/2 h-3 bg-emerald-500/80 rounded-l" style={{ width: `${Math.min(Math.abs(feat.shap) * 200, 50)}%` }} />
                        )}
                      </div>
                      <span className={`w-14 text-right font-mono text-xs ${feat.shap >= 0 ? "text-red-400" : "text-emerald-400"}`}>
                        {feat.shap >= 0 ? "+" : ""}
                        {feat.shap.toFixed(4)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-4 gap-6">
                <div className="col-span-1 bg-slate-900 p-5 rounded-lg border border-indigo-900/50">
                  <h3 className="text-slate-200 font-medium mb-4 flex items-center">
                    <Server size={16} className="mr-2 text-indigo-400" /> Routing
                  </h3>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between bg-slate-950 p-2 rounded border border-slate-800">
                      <span className="text-slate-400">src_port</span>
                      <span className="font-mono text-indigo-300">{selectedFlow.src_port}</span>
                    </div>
                    <div className="flex justify-between bg-slate-950 p-2 rounded border border-slate-800">
                      <span className="text-slate-400">dst_port</span>
                      <span className="font-mono text-indigo-300">{selectedFlow.dst_port}</span>
                    </div>
                    <div className="text-xs text-slate-500 pt-2">
                      {selectedFlow.source_ip} → {selectedFlow.destination_ip}
                    </div>
                  </div>
                </div>
                <div className="col-span-3 bg-slate-900 p-5 rounded-lg border border-slate-800">
                  <h3 className="text-slate-200 font-medium mb-4 flex items-center">
                    <Activity size={16} className="mr-2" /> Continuous flow statistics
                  </h3>
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 max-h-[400px] overflow-y-auto custom-scrollbar pr-2">
                    {(featureNames.length ? featureNames : Object.keys(selectedFlow.stats)).map((key) => {
                      const clipped = selectedFlow.clipped_features.includes(key);
                      const val = selectedFlow.stats[key];
                      return (
                        <div
                          key={key}
                          className={`bg-slate-950 p-2 rounded border flex justify-between text-xs ${clipped ? "border-red-900/50" : "border-slate-800"}`}
                        >
                          <span className="text-slate-400 font-mono truncate mr-1" title={key}>
                            {key}
                          </span>
                          <span className="flex items-center gap-1">
                            {clipped && <AlertTriangle size={10} className="text-red-400" />}
                            <span className="font-mono text-slate-200">{val?.toFixed?.(4) ?? val}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
