import type {
  FlowRecord,
  GlobalShapFeature,
  Meta,
  RejectionRow,
  Summary,
  TimeseriesAnalytics,
  TriageAnalytics,
} from "./types";

const API = "/api";

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || res.statusText);
  }
  return res.json() as Promise<T>;
}

export function fetchMeta() {
  return getJson<Meta>("/meta");
}

export function fetchSummary() {
  return getJson<Summary>("/summary");
}

export function fetchFlows(page: number, size: number) {
  return getJson<{
    page: number;
    size: number;
    total: number;
    flows: FlowRecord[];
  }>(`/flows?page=${page}&size=${size}`);
}

export function fetchDubious(page: number, size: number) {
  return getJson<{
    page: number;
    size: number;
    total: number;
    flows: FlowRecord[];
  }>(`/flows/dubious?page=${page}&size=${size}`);
}

export function fetchFlow(flowId: string) {
  return getJson<FlowRecord>(`/flows/${encodeURIComponent(flowId)}`);
}

export function fetchRejections() {
  return getJson<RejectionRow[]>("/rejections");
}

export function fetchGlobalShap(className: string) {
  return getJson<{ class_name: string; features: GlobalShapFeature[] }>(
    `/global-shap?class=${encodeURIComponent(className)}`
  );
}

export function fetchGlobalShapClasses() {
  return getJson<{ classes: string[] }>("/global-shap");
}

export function fetchTriageAnalytics() {
  return getJson<TriageAnalytics>("/analytics/triage");
}

/** Ensure per-bucket coverage exists (older API builds omitted the field). */
function enrichTimeseriesAnalytics(data: TimeseriesAnalytics): TimeseriesAnalytics {
  return {
    ...data,
    buckets: data.buckets.map((b) => {
      const nAccepted = b.n_accepted ?? 0;
      let coverage = b.coverage;
      if (coverage == null || Number.isNaN(coverage)) {
        if (b.n_flows > 0 && nAccepted > 0) {
          coverage = nAccepted / b.n_flows;
        } else if (b.n_flows > 0) {
          // Legacy API: approximate acceptance from triage (attack + benign are accepted)
          coverage = (b.n_attack + b.n_benign) / b.n_flows;
        } else {
          coverage = 0;
        }
      }
      return { ...b, n_accepted: nAccepted, coverage };
    }),
  };
}

export function fetchTimeseriesAnalytics(bucket = "auto") {
  return getJson<TimeseriesAnalytics>(
    `/analytics/timeseries?bucket=${encodeURIComponent(bucket)}`
  ).then(enrichTimeseriesAnalytics);
}
