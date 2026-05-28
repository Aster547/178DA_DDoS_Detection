export type Triage = "attack" | "benign" | "dubious";

export interface ShapFeature {
  name: string;
  value: number;
  shap: number;
}

export interface TriageAnalytics {
  total: number;
  counts: Record<Triage, number>;
}

export interface TimeseriesBucket {
  bucket_ts: number;
  n_flows: number;
  /** Flows accepted by selective prediction (not abstained). */
  n_accepted: number;
  /** n_accepted / n_flows in this time bucket. */
  coverage: number;
  mean_packets_rate: number;
  max_packets_rate: number;
  n_attack: number;
  n_benign: number;
  n_dubious: number;
  attack_packets_rate: number;
  benign_packets_rate: number;
  dubious_packets_rate: number;
}

export interface TimeseriesAnalytics {
  bucket_ms: number;
  bucket_label: string;
  min_ts: number | null;
  max_ts: number | null;
  buckets: TimeseriesBucket[];
}

export interface FlowRecord {
  flow_id: string;
  arrival_time: string;
  arrival_ts: number | null;
  source_ip: string;
  destination_ip: string;
  triage: Triage;
  model_class: string;
  accepted: boolean;
  confidence: number;
  confRange: [number, number];
  packets_rate: number;
  src_port: number;
  dst_port: number;
  stats: Record<string, number>;
  clipped_features: string[];
  shap_top?: ShapFeature[];
}

export interface Summary {
  n_flows: number;
  coverage: number;
  dubious_count: number;
  calibrated_threshold: number;
  min_coverage: number;
  scenario_start: string;
  scenario_end: string;
}

export interface Meta {
  schema_version?: string;
  scenario_banner?: string;
  scenario_start?: string;
  scenario_end?: string;
  feature_names?: string[];
  class_names?: string[];
  lam?: number;
  min_coverage?: number;
}

export interface GlobalShapFeature {
  name: string;
  mean_abs: number;
}

export interface RejectionRow {
  class_name: string;
  rejection_rate: number;
  n_rejected: number;
  n_total: number;
}
