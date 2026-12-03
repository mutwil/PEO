export type FieldKind = "identifier" | "categorical" | "numeric" | "boolean";

export interface FieldSpec {
  name: string;
  kind: FieldKind;
  label: string;
  description?: string;
  initial?: boolean;
  groupable?: boolean;
  units?: string;
  n_values?: number;
  n_missing?: number;
  range?: [number, number];
}

export interface EmbeddingSpec {
  id: string;
  label: string;
  kind: string;
  default?: boolean;
  provenance?: string;
  n_cells: number;
}

export interface LayerSpec {
  id: string;
  label: string;
  quantity: string;
  units: string;
  transform?: string;
  description?: string;
  default?: boolean;
  denominator?: string;
  target_sum?: number;
}

export interface GroupingSpec {
  field: string;
  label: string;
}

export interface Citation {
  text: string;
  doi?: string;
  pmid?: string;
  processing?: string;
}

export interface License {
  id: string;
  statement?: string;
  url?: string;
}

export interface SourceInfo {
  provider?: string;
  accession?: string;
  secondary_accessions?: string[];
  url?: string;
}

export interface Species {
  name: string;
  taxid: number;
}

export interface Manifest {
  release_id: string;
  schema_version: string;
  dataset_id: string;
  title: string;
  short_title?: string;
  description?: string;
  species: { name: string; taxid: number | null }[];
  observation_unit: string;
  assay?: string;
  tissue?: string;
  source?: SourceInfo;
  citation?: Citation;
  license?: License;
  reference?: Record<string, string>;
  provenance?: Record<string, unknown>;
  qc?: Record<string, string>;
  n_cells: number;
  n_features: number;
  cell_order_sha256: string;
  feature_order_sha256: string;
  fields: FieldSpec[];
  default_color_field: string;
  embeddings: EmbeddingSpec[];
  layers: LayerSpec[];
  coverage: { mode: "all" | "groups"; basis?: string };
  group_summaries: { groupings: GroupingSpec[]; statistics: Record<string, string>; summary_layer: string; detection_layer: string } | null;
  markers: { groupings: GroupingSpec[]; method: Record<string, string>; n_per_group: number } | null;
  capabilities: Record<string, boolean>;
  coexpression?: { networks: CoexNetworkSpec[] } | null;
}

export interface CoexNetworkSpec {
  id: string;
  label: string;
  method: Record<string, string>;
  validation?: {
    split_half?: Record<string, number | null>;
    checks?: Record<string, unknown>;
  };
}

export interface CatalogEntry {
  dataset_id: string;
  title: string;
  short_title?: string;
  species: Species[];
  observation_unit: string;
  n_cells: number;
  n_features: number;
  citation?: Citation;
  license?: License;
}

export interface Catalog {
  release_id: string;
  datasets: CatalogEntry[];
}

export interface Ready {
  ready: boolean;
  release_id?: string;
  app_code_revision: string;
  schema_version: string;
  error?: string;
}

export interface Gene {
  feature_idx: number;
  feature_id: string;
  gene_id: string;
  symbol: string | null;
  description?: string | null;
  biotype: string | null;
  taxid: number;
  matched_member?: string | null;
}

export interface GeneVector {
  datasetId: string;
  releaseId: string;
  featureId: string;
  layer: string;
  units: string;
  quantity: string;
  values: Float32Array;          // per cell_idx; 0 = measured zero unless valid[i] === 0
  valid: Uint8Array | null;      // null = measured in every cell
  unmeasuredGroups: string[];
  coverageField: string;
  nMeasured: number;
  nNonzero: number;
  maxValue: number;
}

export interface SummaryRow {
  grouping: string;
  group: string;
  feature_idx: number;
  n_eligible: number;
  n_detected: number;
  mean_expression: number | null;
  frac_detected: number | null;
}

export interface MarkerRow {
  rank: number;
  feature_id: string;
  symbol: string | null;
  description?: string | null;
  score: number;
  log2_fold_change: number;
  pval_adj: number;
  mean_in: number;
  mean_rest: number;
  frac_in: number;
  frac_rest: number;
  n_in: number;
  n_rest: number;
}

export type ColorBy =
  | { kind: "field"; name: string }
  | { kind: "gene"; featureId: string; layer: string };
