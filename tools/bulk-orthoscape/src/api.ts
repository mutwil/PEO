import { tableFromIPC, Table } from "apache-arrow";

// In dev, hit the FastAPI dev server on :8001.
// In a Docker/HF prod build, the static files are served from the same
// origin as /api/*, so relative URLs ("") work.
const API =
  import.meta.env.VITE_API ??
  (import.meta.env.PROD ? "" : "http://localhost:8001");

async function fetchArrow(path: string): Promise<Table> {
  const res = await fetch(`${API}${path}`);
  if (!res.ok) throw new Error(`${path} → ${res.status}`);
  const buf = await res.arrayBuffer();
  return tableFromIPC(buf);
}

export interface TraitInfo {
  id: string;
  count: number;
  name: string;
  type: string;
  key_organ: string;
  expected_gene_families?: string;
  panels?: string[];
  /** Cross-trait specificity score: fraction of this trait's top-200 OGs
   *  that don't appear in any other trait's top-200. Low score = clade-
   *  confounded (the DE mostly recovers a clade signal). */
  specificity?: number | null;
  /** Coarse-grained quality flag derived from specificity. */
  quality?: "clean" | "mixed" | "confounded" | "unknown";
  /** Available tissue-matched DE panels (POS×tissue vs NEG×tissue). Present
   *  only for traits where the systematic batch produced at least one tissue
   *  with >=50 samples per class. */
  tissue_matched?: {
    tissues: string[];
    default: string;
    counts: Record<string, number>;
  } | null;
}

export interface TraitGroup extends TraitInfo {
  trait_id: string;
  group_label: string;
}

export interface Marker {
  og_id: string;
  log2fc: number;
  description: string;
  fdr?: number | null;
  prev_pos?: number | null;
  prev_neg?: number | null;
  n_pos?: number | null;
  n_neg?: number | null;
  cog?: string | null;
  /** Representative member protein for this OG (Arabidopsis preferred, then
   *  rice / soy / maize / etc.). Used to build direct protein-page links. */
  rep_id?: string | null;
  rep_species?: string | null;
  rep_taxid?: number | null;
}

// --- TEA-GCN partition (cluster) enrichment ---------------------------------
export interface PartEntry { label: string; n: number; pct: number; fold: number; }
export interface PartFields { [field: string]: { top: PartEntry[]; sig: PartEntry[] }; }
export interface Partition { id: number; n: number; fields?: PartFields; }
export interface ClustersData { n_partitions: number; partitions: Partition[]; }

export async function fetchClusters(): Promise<ClustersData> {
  const res = await fetch(`${API}/api/clusters`);
  if (!res.ok) throw new Error(`/api/clusters → ${res.status}`);
  return res.json();
}

export async function fetchPoints(): Promise<Table> {
  return fetchArrow("/api/points");
}

export async function fetchMeta(columns?: string[]): Promise<Table> {
  const qs = columns?.length
    ? "?" + columns.map((c) => `columns=${encodeURIComponent(c)}`).join("&")
    : "";
  return fetchArrow(`/api/meta${qs}`);
}

export async function fetchTraitIndex(): Promise<TraitInfo[]> {
  const res = await fetch(`${API}/api/traits`);
  return res.json();
}

export async function fetchTraitGroups(): Promise<TraitGroup[]> {
  const res = await fetch(`${API}/api/trait-groups`);
  if (!res.ok) throw new Error(`/api/trait-groups → ${res.status}`);
  return res.json();
}

export async function fetchTraitMasks(ids: string[]): Promise<Table> {
  const qs = ids.map((id) => `ids=${encodeURIComponent(id)}`).join("&");
  return fetchArrow(`/api/trait-groups/bulk?${qs}`);
}

export async function fetchMarkersBulk(
  panelIds: string[]
): Promise<Record<string, Marker[]>> {
  const qs = panelIds.map((id) => `ids=${encodeURIComponent(id)}`).join("&");
  const res = await fetch(`${API}/api/markers?${qs}`);
  if (!res.ok) throw new Error(`markers ${res.status}`);
  return res.json();
}

export interface PanelTriple {
  unique: Marker[];
  top: Marker[];
  canonical: Marker[];
}

export async function fetchMarkersAll(
  panelIds: string[]
): Promise<Record<string, PanelTriple>> {
  const qs = panelIds.map((id) => `ids=${encodeURIComponent(id)}`).join("&");
  const res = await fetch(`${API}/api/markers?${qs}&kind=all`);
  if (!res.ok) throw new Error(`markers ${res.status}`);
  return res.json();
}

export async function fetchPoMarkers(poTerm: string): Promise<Marker[]> {
  const res = await fetch(`${API}/api/po_markers/${encodeURIComponent(poTerm)}`);
  if (!res.ok) return [];
  return res.json();
}

export async function fetchPoMarkerList(): Promise<string[]> {
  const res = await fetch(`${API}/api/po_markers`);
  if (!res.ok) return [];
  return res.json();
}

export interface TissueMatchedPanel {
  top: Marker[];
  canonical: Marker[];
  n_pos: number;
  n_neg: number;
}

export async function fetchTissueMatchedPanel(
  traitId: string,
  tissue: string
): Promise<TissueMatchedPanel | null> {
  const res = await fetch(
    `${API}/api/tissue_matched/${encodeURIComponent(traitId)}?tissue=${encodeURIComponent(tissue)}`
  );
  if (!res.ok) return null;
  return res.json();
}

export interface OgContext {
  panel: string;
  kind: "trait" | "po" | "tissue_matched";
  log2fc: number;
  mean_pos: number | null;
  n_pos: number | null;
}
export interface OgBreadth { species: number; orders: number; organs: number; prevalence: number; }
export interface OgProfile {
  trait: OgContext[];
  po: OgContext[];
  breadth?: OgBreadth;
  breadth_totals?: { species: number; orders: number; organs: number; thr: number };
}

export async function fetchOgProfile(ogId: string): Promise<OgProfile> {
  const res = await fetch(`${API}/api/og/${encodeURIComponent(ogId)}`);
  if (!res.ok) return { trait: [], po: [] };
  return res.json();
}

// ---------- BYO signature ----------
export interface SignatureIdRecord {
  raw: string;
  normalized: string;
  id_type: string;
  species_key: string | null;
  recognized: boolean;
  og_ids: string[];
  descriptions: string[];
}
export interface SignatureResponse {
  cache_key: string;
  detection: {
    counts: Record<string, number>;
    n_input: number;
    n_recognized: number;
    n_mapped: number;
  };
  mapping: SignatureIdRecord[];
  og_ids: string[];
  n_ogs: number;
  scores: number[] | null;
  score_summary: {
    mean: number;
    median: number;
    max: number;
    p95: number;
    p99: number;
    histogram: { counts: number[]; edges: number[] };
  };
}

export async function postSignature(
  ids: string[],
  summary_only: boolean = false
): Promise<SignatureResponse> {
  const res = await fetch(`${API}/api/signature`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids, summary_only }),
  });
  if (!res.ok) throw new Error(`signature ${res.status}: ${await res.text()}`);
  return res.json();
}

export interface CanonicalTraitSummary {
  tissue: string;
  n_genes: number;
  n_resolved: number;
  n_unique_ogs: number;
  gene_symbols: string[];
}
export async function fetchCanonicalList(): Promise<Record<string, CanonicalTraitSummary>> {
  const res = await fetch(`${API}/api/canonical`);
  if (!res.ok) return {};
  return res.json();
}

export interface CanonicalTraitDetail {
  tissue: string;
  genes: Array<{
    gene_symbol: string;
    function: string;
    canonical_id: string;
    id_source: string;
    species: string;
    og_ids: string[];
    og_descriptions: string[];
    og_cogs: string[];
    resolved: boolean;
    notes?: string;
  }>;
  n_total: number;
  n_resolved: number;
  unique_ogs: string[];
  n_unique_ogs: number;
}
export interface PurityOverlay {
  image_url: string;
  bounds: { xmin: number; xmax: number; ymin: number; ymax: number; grid_size: number; image_size: number };
  summary: {
    median_purity_po?: number;
    median_purity_clade?: number;
    frac_cells_purity_po_ge_0_9?: number;
    n_cells_occupied_ge_5?: number;
    [k: string]: any;
  };
}
let _purityCache: PurityOverlay | null = null;
export async function fetchPurityOverlay(): Promise<PurityOverlay | null> {
  if (_purityCache) return _purityCache;
  const res = await fetch(`${API}/api/fig1/purity`);
  if (!res.ok) return null;
  const obj = await res.json();
  // Resolve image_url to absolute against API base so it works in dev (CORS) too
  obj.image_url = `${API}${obj.image_url}`;
  _purityCache = obj;
  return obj;
}

export interface Palettes {
  family_top20: Record<string, string>;
  family_top20_ordered: string[];
  po_bucket: Record<string, string>;
  n_distinct_families: number;
}
let _palettesCache: Palettes | null = null;
export async function fetchPalettes(): Promise<Palettes> {
  if (_palettesCache) return _palettesCache;
  const res = await fetch(`${API}/api/palettes`);
  if (!res.ok) {
    return { family_top20: {}, family_top20_ordered: [], po_bucket: {}, n_distinct_families: 0 };
  }
  _palettesCache = await res.json();
  return _palettesCache!;
}

export async function fetchCanonicalTrait(trait: string): Promise<CanonicalTraitDetail | null> {
  const res = await fetch(`${API}/api/canonical/${encodeURIComponent(trait)}`);
  if (!res.ok) return null;
  return res.json();
}

// ---------- citeable Atlas View export ----------
export interface ViewExportReq {
  view_type: "selection" | "comparison" | "signature";
  title?: string;
  creators?: string;
  url_hash?: string;
  color_mode?: string;
  sample_indices?: number[];
  selection_b?: number[] | null;
  signature_ids?: string[] | null;
  include_gene_list?: boolean;
}

/** POST a view spec, get back a reproducible .zip bundle; triggers a download. */
export async function exportView(req: ViewExportReq): Promise<void> {
  const res = await fetch(`${API}/api/views/export`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  if (!res.ok) throw new Error(`export ${res.status}: ${await res.text()}`);
  const blob = await res.blob();
  const cd = res.headers.get("Content-Disposition") || "";
  const m = cd.match(/filename=([^;]+)/);
  const name = m ? m[1].trim() : "atlas_view.zip";
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

// ---------- color-by-OG-expression ----------
export interface OgExpression {
  og_id: string;
  found: boolean;
  cols: string[];        // ["c00".."c63"] cluster columns
  values: number[];      // per-cluster mean expression
  vmin?: number;
  vmax?: number;
  description?: string;
}
export async function fetchOgExpression(ogId: string): Promise<OgExpression> {
  const res = await fetch(`${API}/api/og_expression/${encodeURIComponent(ogId)}`);
  if (!res.ok) return { og_id: ogId, found: false, cols: [], values: [] };
  return res.json();
}

// Organ × clade expression heatmap for one OG (gene family).
export interface OgHeatmap {
  og_id: string;
  found: boolean;
  organs: string[];           // row labels
  clades: string[];           // column labels
  values: number[][];         // [organ][clade] mean log1p(TPM)
  counts: number[][];         // [organ][clade] sample count
  vmax: number;
}
export async function fetchOgHeatmap(ogId: string): Promise<OgHeatmap> {
  const res = await fetch(`${API}/api/og_heatmap/${encodeURIComponent(ogId)}`);
  if (!res.ok) return { og_id: ogId, found: false, organs: [], clades: [], values: [], counts: [], vmax: 1 };
  return res.json();
}

export interface CoexprNeighbor {
  og_id: string;
  rho: number;
  description: string;
  cog: string;
  profile?: number[];
}
export interface CoexpressionResult {
  og_id: string;
  found: boolean;
  flat?: boolean;        // query profile constant across tissues → corr undefined
  method?: string;
  cols?: string[];
  res?: number;              // cluster resolution used (16 / 64 / 256)
  available_res?: number[];  // resolutions the atlas ships
  query_description?: string;
  query_profile?: number[];
  coexpressed: CoexprNeighbor[];
  anticorrelated?: CoexprNeighbor[];
}
export async function fetchCoexpression(ogId: string, n = 30, res = 64): Promise<CoexpressionResult> {
  const r = await fetch(`${API}/api/coexpression/${encodeURIComponent(ogId)}?n=${n}&res=${res}`);
  if (!r.ok) return { og_id: ogId, found: false, coexpressed: [] };
  return r.json();
}

export interface GeneSearchHit {
  og_id: string;
  description: string;
  cog: string;
  query?: string;        // present on gene (id-resolved) hits
}
export interface GeneSearchResult {
  families: GeneSearchHit[];
  genes: GeneSearchHit[];
  query: string;
}
export async function fetchGeneSearch(q: string, limit = 12): Promise<GeneSearchResult> {
  const res = await fetch(`${API}/api/gene_search?q=${encodeURIComponent(q)}&limit=${limit}`);
  if (!res.ok) return { families: [], genes: [], query: q };
  return res.json();
}

export interface NetNode { og: string; label: string; cog: string; seed: boolean; prevalence: number | null; }
export interface EdgeCluster { p: number; r: number; organ: string; order: string; family: string; }
export interface NetEdge { source: string; target: string; weight: number; pcc: number; mutual: boolean; active_count?: number; n_partitions?: number; clusters?: EdgeCluster[]; }
export interface CoexprNetwork { nodes: NetNode[]; edges: NetEdge[]; seeds: string[]; }
export async function fetchCoexprNetwork(ogs: string[], k = 12, limit = 60): Promise<CoexprNetwork> {
  const res = await fetch(`${API}/api/coexpr_network?ogs=${encodeURIComponent(ogs.join(","))}&k=${k}&limit=${limit}`);
  if (!res.ok) return { nodes: [], edges: [], seeds: [] };
  return res.json();
}
