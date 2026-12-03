import { tableFromIPC, Table } from "apache-arrow";
import type { Catalog, Gene, Manifest, MarkerRow, Ready, SummaryRow } from "./types";

// Production builds are served same-origin; dev talks to the backend on :8001.
const API: string =
  import.meta.env.VITE_SINGLE_CELL_API ?? (import.meta.env.PROD ? "" : "http://localhost:8001");

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function check(res: Response, path: string): Promise<Response> {
  if (res.ok) return res;
  let detail = `${res.status}`;
  try {
    const body = await res.json();
    if (body?.detail) detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    else if (body?.error) detail = body.error;
  } catch { /* non-JSON error body */ }
  throw new ApiError(res.status, `${path}: ${detail}`);
}

async function getJSON<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await check(await fetch(`${API}${path}`, { signal }), path);
  return res.json() as Promise<T>;
}

async function getArrow(path: string, signal?: AbortSignal): Promise<Table> {
  const res = await check(await fetch(`${API}${path}`, { signal }), path);
  return tableFromIPC(new Uint8Array(await res.arrayBuffer()));
}

const enc = encodeURIComponent;
const ds = (id: string) => `/api/v1/datasets/${enc(id)}`;

export interface Expected {
  datasetId: string;
  releaseId: string;
  cellOrder: string;
  nCells: number;
}

/** Throw unless an Arrow response belongs to the loaded dataset, release and cell order. */
export function checkProvenance(t: Table, e: Expected) {
  const md = t.schema.metadata;
  if (md.get("dataset_id") !== e.datasetId || md.get("release_id") !== e.releaseId
      || md.get("cell_order_sha256") !== e.cellOrder) {
    throw new Error("server response does not match the loaded dataset release/cell order; reload the page");
  }
}

export const fetchReady = (signal?: AbortSignal) => getJSON<Ready>("/api/ready", signal);
export const fetchCatalog = (signal?: AbortSignal) => getJSON<Catalog>("/api/v1/datasets", signal);
export const fetchManifest = (id: string, signal?: AbortSignal) =>
  getJSON<Manifest>(`${ds(id)}/manifest`, signal);

export interface PointsData {
  cellIdx: Uint32Array;
  xs: Float32Array;
  ys: Float32Array;
}

/** Coordinates as uint16 on the wire (4 bytes/cell), decoded to float32. */
export async function fetchPoints(id: string, embedding: string, e: Expected, signal?: AbortSignal): Promise<PointsData> {
  const t = await getArrow(`${ds(id)}/points?embedding=${enc(embedding)}&format=q16`, signal);
  checkProvenance(t, e);
  const md = t.schema.metadata;
  const decode = (name: "x" | "y") => {
    const q = t.getChild(`${name}_q`)!.toArray() as Uint16Array;
    const lo = Number(md.get(`${name}_min`)), hi = Number(md.get(`${name}_max`));
    const out = new Float32Array(q.length);
    const k = (hi - lo) / 65535;
    for (let i = 0; i < q.length; i++) out[i] = lo + q[i] * k;
    return out;
  };
  const xs = decode("x"), ys = decode("y");
  let cellIdx: Uint32Array;
  if (md.get("dense_order") === "1") {
    cellIdx = new Uint32Array(xs.length);
    for (let i = 0; i < cellIdx.length; i++) cellIdx[i] = i;
  } else {
    cellIdx = Uint32Array.from(t.getChild("cell_idx")!.toArray() as Uint32Array);
  }
  return { cellIdx, xs, ys };
}

export function fetchMeta(id: string, columns: string[], signal?: AbortSignal): Promise<Table> {
  const qs = columns.map((c) => `columns=${enc(c)}`).join("&");
  return getArrow(`${ds(id)}/meta?${qs}`, signal);
}

export async function fetchCell(id: string, cellIdx: number, signal?: AbortSignal) {
  const r = await getJSON<{ release_id: string; cell: Record<string, unknown> }>(`${ds(id)}/cells/${cellIdx}`, signal);
  return r;
}

export async function searchGenes(id: string, q: string, signal?: AbortSignal): Promise<Gene[]> {
  const r = await getJSON<{ results: Gene[] }>(`${ds(id)}/genes?q=${enc(q)}&limit=20`, signal);
  return r.results;
}

export interface SparseExpression {
  featureId: string;
  layer: string;
  units: string;
  quantity: string;
  cellIdx: Uint32Array;
  values: Float32Array;
  unmeasuredGroups: string[];
  coverageField: string;
  nMeasured: number;
  nNonzero: number;
  maxValue: number;
}

/** One feature's measured non-zero values; everything else is measured zero unless its
 *  coverage group is listed in unmeasuredGroups. */
export async function fetchExpression(
  id: string, featureId: string, layer: string, e: Expected, signal?: AbortSignal,
): Promise<SparseExpression> {
  const t = await getArrow(`${ds(id)}/expression/${enc(featureId)}?layer=${enc(layer)}`, signal);
  checkProvenance(t, e);
  const md = t.schema.metadata;
  const encoding = md.get("encoding");
  if ((encoding !== "sparse_nonzero" && encoding !== "dense") || Number(md.get("n_cells")) !== e.nCells) {
    throw new Error(`unexpected expression encoding for ${featureId}`);
  }
  let cellIdx: Uint32Array, values: Float32Array;
  if (encoding === "dense") {
    const dense = t.getChild("value")!.toArray() as Float32Array;
    if (dense.length !== e.nCells) throw new Error(`expression length ${dense.length} != ${e.nCells}`);
    let nz = 0;
    for (let i = 0; i < dense.length; i++) if (dense[i] !== 0) nz++;
    cellIdx = new Uint32Array(nz);
    values = new Float32Array(nz);
    for (let i = 0, k = 0; i < dense.length; i++) if (dense[i] !== 0) { cellIdx[k] = i; values[k++] = dense[i]; }
  } else {
    cellIdx = Uint32Array.from(t.getChild("cell_idx")!.toArray() as Uint32Array);
    values = Float32Array.from(t.getChild("value")!.toArray() as Float32Array);
  }
  return {
    featureId, layer,
    units: md.get("units") ?? "", quantity: md.get("quantity") ?? "",
    cellIdx, values,
    unmeasuredGroups: JSON.parse(md.get("unmeasured_groups") ?? "[]"),
    coverageField: md.get("coverage_field") ?? "",
    nMeasured: Number(md.get("n_measured")), nNonzero: Number(md.get("n_nonzero")),
    maxValue: Number(md.get("max_value")),
  };
}

export async function fetchSummary(id: string, featureId: string, grouping: string, signal?: AbortSignal) {
  return getJSON<{ rows: SummaryRow[]; statistics: Record<string, string> }>(
    `${ds(id)}/summary/${enc(featureId)}?grouping=${enc(grouping)}`, signal);
}

export async function fetchMarkers(id: string, grouping: string, group: string, signal?: AbortSignal) {
  return getJSON<{ rows: MarkerRow[]; method: Record<string, string> }>(
    `${ds(id)}/markers?grouping=${enc(grouping)}&group=${enc(group)}&limit=25`, signal);
}

/** Selected cell_idx are sent as raw little-endian uint32 (4 bytes/cell). */
export async function exportSelection(
  id: string, cellIdx: Uint32Array, context: Record<string, unknown>,
): Promise<{ blob: Blob; filename: string }> {
  const path = `${ds(id)}/selection/export?context=${enc(JSON.stringify(context))}`;
  const body = new Blob([cellIdx.slice()]);   // copy: little-endian uint32 on all supported browsers
  const res = await check(await fetch(`${API}${path}`, {
    method: "POST", headers: { "Content-Type": "application/octet-stream" }, body,
  }), path);
  const cd = res.headers.get("Content-Disposition") ?? "";
  const m = cd.match(/filename="([^"]+)"/);
  return { blob: await res.blob(), filename: m ? m[1] : `${id}_selection.tsv` };
}

export interface CoexNeighbour {
  feature_id: string;
  gene_id: string;
  symbol?: string | null;
  description?: string | null;
  cog?: string | null;
  rank: number;
  r: number;
  n_partitions: number;
  frac_positive: number;
}

export interface CoexResult {
  network: string;
  label: string;
  method: Record<string, string>;
  query: { feature_id: string; gene_id: string; description?: string | null };
  positive: CoexNeighbour[];
  negative: CoexNeighbour[];
}

export function fetchCoexpression(id: string, featureId: string, network: string, signal?: AbortSignal) {
  return getJSON<CoexResult>(`${ds(id)}/coexpression/${enc(featureId)}?network=${enc(network)}&n=30`, signal);
}

export interface NetNode {
  feature_id: string;
  gene_id: string;
  description?: string | null;
  cog?: string | null;
  seed: boolean;
}

export interface Breakdown { name: string; mean_r: number; n: number; active: number }
export interface PartitionR { name: string; study: string; species: string; cell_type: string | null; n_metacells: number; r: number }

export interface NetEdge {
  source: string;
  target: string;
  r: number;
  n_partitions: number;
  frac_positive: number;
  mutual: boolean;
  active_count?: number;
  n_measured?: number;
  by_species?: Breakdown[];
  by_cell_type?: Breakdown[];
  by_organ?: Breakdown[];
  top_partitions?: PartitionR[];
  context_r?: number | null;
  context_n?: number;
}

export function fetchCoexNetwork(id: string, seeds: string[], network: string, k: number, context: string,
                                 signal?: AbortSignal) {
  const ctx = context ? `&context=${enc(context)}` : "";
  return getJSON<{ seeds: string[]; nodes: NetNode[]; edges: NetEdge[]; active_r: number }>(
    `${ds(id)}/coexpression_network?seeds=${enc(seeds.join(","))}&network=${enc(network)}&k=${k}${ctx}`, signal);
}

export interface Contexts { species: { name: string; partitions: number }[]; cell_type: { name: string; partitions: number }[]; organ: { name: string; partitions: number }[] }

export function fetchContexts(id: string, network: string, signal?: AbortSignal) {
  return getJSON<{ contexts: Contexts; active_r: number }>(`${ds(id)}/coexpression_contexts?network=${enc(network)}`, signal);
}

export interface EdgeDetail {
  a: { gene_id: string; description?: string | null };
  b: { gene_id: string; description?: string | null };
  n_partitions: number;
  active_count: number;
  positive_share: number | null;
  mean_r: number | null;
  active_r: number;
  by_species: Breakdown[];
  by_cell_type: Breakdown[];
  by_organ: Breakdown[];
  top_partitions: PartitionR[];
}

export function fetchEdge(id: string, network: string, a: string, b: string, signal?: AbortSignal) {
  return getJSON<EdgeDetail>(`${ds(id)}/coexpression_edge?network=${enc(network)}&a=${enc(a)}&b=${enc(b)}`, signal);
}
