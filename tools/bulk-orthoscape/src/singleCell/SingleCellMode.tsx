import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ViewerFrame } from "../ViewerFrame";
import {
  fetchCatalog, fetchExpression, fetchManifest, fetchMeta, fetchPoints, fetchReady, searchGenes,
  checkProvenance, type Expected, type PointsData, type SparseExpression,
} from "./api";
import { AboutModal } from "./AboutModal";
import { CellCard } from "./CellCard";
import { CoexpressionPanel } from "./CoexpressionPanel";
import { NetworkModal } from "./NetworkModal";
import { categoricalColor, DIMMED, expressionColor, MISSING, viridis, type RGBA } from "./coloring";
import { decodeCategorical, decodeNumeric, quantile, quantileOf, type CategoricalColumn, type DecodedColumn } from "./columns";
import { GeneSearch } from "./GeneSearch";
import { geneLabel, unitPlural } from "./labels";
import { GeneSummary, MarkerPanel } from "./GenePanel";
import { CategoricalLegend, ContinuousLegend } from "./Legend";
import { ScatterMap, type ViewState } from "../ScatterMap";
import { SelectionPanel } from "./SelectionPanel";
import type { Catalog, ColorBy, Gene, GeneVector, Manifest, Ready } from "./types";
import { decodeUrlState, encodeUrlState } from "./urlState";

interface Points extends PointsData {
  datasetId: string;
  embeddingId: string;
}

interface FieldStore {
  datasetId: string;
  cols: Record<string, DecodedColumn>;
}

interface GeneState extends SparseExpression {
  datasetId: string;
  releaseId: string;
}

type GeneName = Pick<Gene, "gene_id" | "symbol"> & { description?: string | null };

const isAbort = (e: unknown) => (e as Error)?.name === "AbortError";
const N_BUCKETS = 258;

/** Draw order by integer priority bucket (later = on top), stable, O(n). */
function bucketOrder(bucket: Uint16Array): Uint32Array {
  const counts = new Uint32Array(N_BUCKETS + 1);
  for (let k = 0; k < bucket.length; k++) counts[bucket[k] + 1]++;
  for (let b = 1; b <= N_BUCKETS; b++) counts[b] += counts[b - 1];
  const order = new Uint32Array(bucket.length);
  for (let k = 0; k < bucket.length; k++) order[counts[bucket[k]]++] = k;
  return order;
}

export default function SingleCellMode() {
  const url = useMemo(() => decodeUrlState(window.location.hash), []);
  const urlApplied = useRef(false);

  const [rightOpen, setRightOpen] = useState(true);
  const [ready, setReady] = useState<Ready | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [datasetId, setDatasetId] = useState<string | null>(null);
  const [manifestState, setManifest] = useState<Manifest | null>(null);
  const [embeddingId, setEmbeddingId] = useState<string | null>(null);
  const [points, setPoints] = useState<Points | null>(null);
  const [fieldStore, setFieldStore] = useState<FieldStore | null>(null);

  const [colorBy, setColorBy] = useState<ColorBy | null>(null);
  const [geneNames, setGeneNames] = useState<Record<string, GeneName>>({});
  const [geneState, setGeneState] = useState<GeneState | null>(null);
  const [clip, setClip] = useState(true);

  const [filter, setFilter] = useState<{ field: string; value: string } | null>(null);
  const [selection, setSelection] = useState<Uint32Array | null>(null);
  const [compositionField, setCompositionField] = useState("");
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const [view, setView] = useState<ViewState | null>(url.view ?? null);
  const [pointSize, setPointSize] = useState(url.pointSize ?? 2);
  const [summaryGrouping, setSummaryGrouping] = useState<string>("");
  const [markerGrouping, setMarkerGrouping] = useState<string>("");
  const [markerGroup, setMarkerGroup] = useState<string | null>(null);
  const [showAbout, setShowAbout] = useState(false);
  const [coexNetwork, setCoexNetwork] = useState("");
  const [networkSeed, setNetworkSeed] = useState<string | null>(null);

  // An external link pasted into an open tab only changes the hash; reload so it is
  // applied from scratch. Our own replaceState updates do not fire hashchange.
  useEffect(() => {
    const onHash = () => window.location.reload();
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // ---------- release + catalog ----------
  useEffect(() => {
    const c = new AbortController();
    (async () => {
      try {
        const r = await fetchReady(c.signal);
        setReady(r);
        if (!r.ready) { setFatal(`The data release is not ready: ${r.error ?? "unknown error"}`); return; }
        const cat = await fetchCatalog(c.signal);
        setCatalog(cat);
        const ids = cat.datasets.map((d) => d.dataset_id);
        const problems: string[] = [];
        if (url.release && url.release !== cat.release_id) {
          problems.push(`This link was made for data release “${url.release}”, but this server provides “${cat.release_id}”. ` +
            "Cell indices, labels and values may differ from what the link's author saw.");
        }
        if (url.dataset && !ids.includes(url.dataset)) {
          problems.push(`Dataset “${url.dataset}” is not part of release “${cat.release_id}”.`);
        }
        if (problems.length) setNotice(problems.join(" "));
        else setDatasetId(url.dataset && ids.includes(url.dataset) ? url.dataset : ids[0] ?? null);
      } catch (e) {
        if (!isAbort(e)) setFatal(String((e as Error).message ?? e));
      }
    })();
    return () => c.abort();
  }, [url]);

  const acknowledgeNotice = () => {
    setNotice(null);
    urlApplied.current = true;
    setView(null);
    const ids = catalog?.datasets.map((d) => d.dataset_id) ?? [];
    setDatasetId(url.dataset && ids.includes(url.dataset) ? url.dataset : ids[0] ?? null);
  };

  // Dataset-scoped state is tagged with its dataset id and ignored once stale;
  // interaction state is reset here, in the event handler.
  const switchDataset = (id: string) => {
    urlApplied.current = true;
    setSelection(null); setHover(null); setPinned(null); setMarkerGroup(null); setError(null);
    setFilter(null); setView(null);
    setDatasetId(id);
  };
  const manifest = manifestState && manifestState.dataset_id === datasetId ? manifestState : null;
  const expected: Expected | null = useMemo(() => manifest && ({
    datasetId: manifest.dataset_id, releaseId: manifest.release_id,
    cellOrder: manifest.cell_order_sha256, nCells: manifest.n_cells,
  }), [manifest]);

  // ---------- dataset load ----------
  useEffect(() => {
    if (!datasetId) return;
    const c = new AbortController();
    const fromUrl = !urlApplied.current && url.dataset === datasetId;
    (async () => {
      try {
        const m = await fetchManifest(datasetId, c.signal);
        const fieldNames = new Set(m.fields.map((f) => f.name));
        const emb = fromUrl && url.embedding && m.embeddings.some((e) => e.id === url.embedding)
          ? url.embedding : (m.embeddings.find((e) => e.default) ?? m.embeddings[0]).id;
        let color: ColorBy = { kind: "field", name: m.default_color_field };
        if (fromUrl && url.color) {
          const uc = url.color;
          if (uc.kind === "field" && fieldNames.has(uc.name)) color = uc;
          if (uc.kind === "gene") {
            const layer = m.layers.some((l) => l.id === uc.layer) ? uc.layer : (m.layers.find((l) => l.default) ?? m.layers[0]).id;
            color = { kind: "gene", featureId: uc.featureId, layer };
          }
        }
        const preferred = (gs: { field: string }[]) =>
          gs.find((g) => g.field === m.default_color_field)?.field ?? gs[0]?.field ?? "";
        setSummaryGrouping(preferred(m.group_summaries?.groupings ?? []));
        setMarkerGrouping(preferred(m.markers?.groupings ?? []));
        setCompositionField(m.fields.find((f) => f.groupable)?.name ?? "");
        setCoexNetwork(m.coexpression?.networks[0]?.id ?? "");
        setNetworkSeed(null);
        setFilter(fromUrl && url.filter && fieldNames.has(url.filter.field) ? url.filter : null);
        if (!fromUrl) setView(null);
        if (!(fromUrl && url.pointSize != null)) setPointSize(m.n_cells > 1_000_000 ? 0.8 : m.n_cells > 100_000 ? 1.2 : 2);
        urlApplied.current = true;
        setFieldStore({ datasetId, cols: {} });
        setManifest(m);
        setEmbeddingId(emb);
        setColorBy(color);
      } catch (e) {
        if (!isAbort(e)) setError(String((e as Error).message ?? e));
      }
    })();
    return () => c.abort();
  }, [datasetId, url]);

  // ---------- embedding coordinates ----------
  useEffect(() => {
    if (!manifest || !expected || !embeddingId) return;
    const c = new AbortController();
    fetchPoints(manifest.dataset_id, embeddingId, expected, c.signal)
      .then((p) => setPoints({ ...p, datasetId: manifest.dataset_id, embeddingId }))
      .catch((e) => { if (!isAbort(e)) setError(String(e.message ?? e)); });
    return () => c.abort();
  }, [manifest, expected, embeddingId]);

  // ---------- metadata fields, loaded on demand ----------
  const neededFields = useMemo(() => {
    if (!manifest) return [];
    const kinds = new Map(manifest.fields.map((f) => [f.name, f.kind]));
    const want = new Set<string>(manifest.fields.filter((f) => f.initial).map((f) => f.name));
    if (colorBy?.kind === "field") want.add(colorBy.name);
    if (filter) want.add(filter.field);
    if (selection && compositionField) want.add(compositionField);
    if (markerGrouping) want.add(markerGrouping);
    const cov = manifest.coverage as { mode: string; cell_field?: string };
    if (cov.mode === "groups" && cov.cell_field) want.add(cov.cell_field);
    return [...want].filter((n) => kinds.has(n) && kinds.get(n) !== "identifier").sort();
  }, [manifest, colorBy, filter, selection, compositionField, markerGrouping]);
  const pendingFields = useRef(new Set<string>());
  const missingFields = useMemo(() => {
    if (!manifest || fieldStore?.datasetId !== manifest.dataset_id) return [];
    return neededFields.filter((n) => !(n in fieldStore.cols));
  }, [neededFields, fieldStore, manifest]);
  const missingKey = missingFields.join("|");

  useEffect(() => {
    if (!manifest || !expected || !missingKey) return;
    const did = manifest.dataset_id;
    const names = missingKey.split("|").filter((n) => !pendingFields.current.has(`${did}/${n}`));
    if (!names.length) return;
    names.forEach((n) => pendingFields.current.add(`${did}/${n}`));
    const kinds = new Map(manifest.fields.map((f) => [f.name, f.kind]));
    fetchMeta(did, names).then((t) => {
      checkProvenance(t, expected);
      const cols: Record<string, DecodedColumn> = {};
      for (const n of names) cols[n] = kinds.get(n) === "numeric" ? decodeNumeric(t, n) : decodeCategorical(t, n);
      setFieldStore((s) => (s && s.datasetId === did ? { datasetId: did, cols: { ...s.cols, ...cols } } : s));
    }).catch((e) => { if (!isAbort(e)) setError(String(e.message ?? e)); })
      .finally(() => names.forEach((n) => pendingFields.current.delete(`${did}/${n}`)));
  }, [manifest, expected, missingKey]);

  const columns = useMemo(
    () => (manifest && fieldStore?.datasetId === manifest.dataset_id ? fieldStore.cols : {}),
    [manifest, fieldStore]);
  const ranks = useMemo(() => {
    const out: Record<string, Int32Array> = {};
    for (const [name, col] of Object.entries(columns)) {
      if (col.kind !== "categorical") continue;
      const order = col.labels.map((_, i) => i)
        .sort((a, b) => col.counts[b] - col.counts[a] || col.labels[a].localeCompare(col.labels[b]));
      const r = new Int32Array(col.labels.length);
      order.forEach((code, rank) => { r[code] = rank; });
      out[name] = r;
    }
    return out;
  }, [columns]);
  const getCategorical = useCallback((name: string): CategoricalColumn | null => {
    const c = columns[name];
    return c?.kind === "categorical" ? c : null;
  }, [columns]);
  const ranksFor = useCallback((name: string) => ranks[name] ?? null, [ranks]);
  const fieldSpec = useCallback((name: string) => manifest?.fields.find((f) => f.name === name) ?? null, [manifest]);

  // ---------- gene vector ----------
  const geneKey = colorBy?.kind === "gene" ? `${colorBy.featureId}|${colorBy.layer}` : null;
  useEffect(() => {
    if (!manifest || !expected || colorBy?.kind !== "gene") return;
    const c = new AbortController();
    fetchExpression(manifest.dataset_id, colorBy.featureId, colorBy.layer, expected, c.signal)
      .then((g) => { setGeneState({ ...g, datasetId: manifest.dataset_id, releaseId: manifest.release_id }); setError(null); })
      .catch((e) => {
        if (isAbort(e)) return;
        setError(String(e.message ?? e));
        setColorBy({ kind: "field", name: manifest.default_color_field });
      });
    return () => c.abort();
    // geneKey captures the relevant parts of colorBy
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest, expected, geneKey]);

  const colorGeneId = colorBy?.kind === "gene" ? colorBy.featureId : null;
  const colorGeneKnown = colorGeneId !== null && colorGeneId in geneNames;
  useEffect(() => {
    if (!colorGeneId || colorGeneKnown || !manifest) return;
    const geneId = colorGeneId.split(":").slice(1).join(":");
    const c = new AbortController();
    searchGenes(manifest.dataset_id, geneId, c.signal)
      .then((r) => {
        const hit = r.find((g) => g.feature_id === colorGeneId);
        setGeneNames((m) => ({ ...m, [colorGeneId]: hit ?? { gene_id: geneId, symbol: null } }));
      })
      .catch(() => { /* label falls back to the feature id */ });
    return () => c.abort();
  }, [colorGeneId, colorGeneKnown, manifest]);

  const geneOk: GeneVector | null = useMemo(() => {
    const g = geneState;
    if (!g || !manifest || g.datasetId !== manifest.dataset_id || g.releaseId !== manifest.release_id) return null;
    if (colorBy?.kind !== "gene" || g.featureId !== colorBy.featureId || g.layer !== colorBy.layer) return null;
    const values = new Float32Array(manifest.n_cells);
    for (let k = 0; k < g.cellIdx.length; k++) values[g.cellIdx[k]] = g.values[k];
    let valid: Uint8Array | null = null;
    if (g.unmeasuredGroups.length) {
      const cov = columns[g.coverageField];
      if (!cov || cov.kind !== "categorical") return null;      // wait for the coverage field
      const bad = new Uint8Array(cov.labels.length);
      cov.labels.forEach((l, i) => { if (g.unmeasuredGroups.includes(l)) bad[i] = 1; });
      valid = new Uint8Array(manifest.n_cells);
      for (let i = 0; i < valid.length; i++) { const c = cov.codes[i]; valid[i] = c >= 0 && bad[c] ? 0 : 1; }
    }
    return { ...g, values, valid };
  }, [geneState, manifest, colorBy, columns]);

  // ---------- colours ----------
  const pointsReady = points && manifest && points.datasetId === manifest.dataset_id ? points : null;
  const colorField = colorBy?.kind === "field" ? colorBy.name : null;
  const colorColumn = colorField ? columns[colorField] ?? null : null;
  const colorRanks = colorField ? ranksFor(colorField) : null;
  const filterColumn = filter ? getCategorical(filter.field) : null;

  const numericRange = useMemo(() => {
    if (colorColumn?.kind !== "numeric") return null;
    return { lo: quantile(colorColumn.values, colorColumn.valid, 0.01), hi: quantile(colorColumn.values, colorColumn.valid, 0.99) };
  }, [colorColumn]);
  const geneClip = useMemo(() => {
    if (!geneOk || !geneState) return null;
    return { p99: quantileOf(geneState.values, 0.99), max: geneOk.maxValue };
  }, [geneOk, geneState]);
  const selectedSet = useMemo(() => {
    if (!selection || !manifest) return null;
    const s = new Uint8Array(manifest.n_cells);
    for (const i of selection) s[i] = 1;
    return s;
  }, [selection, manifest]);

  const { colors, order } = useMemo(() => {
    const n = pointsReady?.cellIdx.length ?? 0;
    const colors = new Uint8Array(n * 4);
    const bucket = new Uint16Array(n);
    if (!pointsReady) return { colors, order: null };
    const filterCode = filterColumn && filter ? filterColumn.labels.indexOf(filter.value) : null;
    const clipMax = geneClip ? (clip ? geneClip.p99 : geneClip.max) : 0;
    for (let k = 0; k < n; k++) {
      const i = pointsReady.cellIdx[k];
      let c: RGBA = MISSING;
      let b = 1;
      if (geneOk && geneClip) {
        const measured = !geneOk.valid || geneOk.valid[i] === 1;
        const v = geneOk.values[i];
        c = expressionColor(v, measured, clipMax);
        b = !measured ? 1 : v > 0 ? 3 + Math.min(254, Math.floor((clipMax > 0 ? v / clipMax : 1) * 254)) : 2;
      } else if (colorColumn?.kind === "categorical" && colorRanks) {
        const code = colorColumn.codes[i];
        c = code < 0 ? MISSING : categoricalColor(colorRanks[code]);
        b = code < 0 ? 1 : 2;
      } else if (colorColumn?.kind === "numeric" && numericRange) {
        if (colorColumn.valid[i]) {
          const { lo, hi } = numericRange;
          c = viridis(hi > lo ? (colorColumn.values[i] - lo) / (hi - lo) : 0.5);
          b = 2;
        }
      }
      const filteredOut = filterColumn !== null && filterCode !== null && filterColumn.codes[i] !== filterCode;
      if (filteredOut) { c = DIMMED; b = 0; }
      else if (selectedSet && !selectedSet[i]) { c = [c[0] >> 1, c[1] >> 1, c[2] >> 1, Math.min(c[3], 40)]; b = 0; }
      const o = 4 * k;
      colors[o] = c[0]; colors[o + 1] = c[1]; colors[o + 2] = c[2]; colors[o + 3] = c[3];
      bucket[k] = b;
    }
    return { colors, order: bucketOrder(bucket) };
  }, [pointsReady, geneOk, geneClip, clip, colorColumn, colorRanks, numericRange, filterColumn, filter, selectedSet]);

  // ---------- URL sync ----------
  useEffect(() => {
    if (!manifest || !colorBy || notice) return;
    const hash = encodeUrlState({
      dataset: manifest.dataset_id, release: manifest.release_id, embedding: embeddingId ?? undefined,
      color: colorBy, filter, view: view ?? undefined, pointSize,
    });
    if (window.location.hash.slice(1) !== hash) window.history.replaceState(window.history.state, "", `#${hash}`);
  }, [manifest, embeddingId, colorBy, filter, view, pointSize, notice]);

  // ---------- handlers ----------
  const onHoverRow = useCallback((row: number | null) => {
    setHover(row === null || !pointsReady ? null : pointsReady.cellIdx[row]);
  }, [pointsReady]);
  const onClickRow = useCallback((row: number | null) => {
    setPinned(row === null || !pointsReady ? null : pointsReady.cellIdx[row]);
  }, [pointsReady]);
  const onSelectRows = useCallback((rows: number[]) => {
    if (!pointsReady) return;
    setSelection(rows.length ? Uint32Array.from(rows, (r) => pointsReady.cellIdx[r]) : null);
  }, [pointsReady]);
  const pickGene = useCallback((g: { feature_id: string; gene_id?: string; symbol?: string | null; description?: string | null }) => {
    if (!manifest) return;
    const layer = colorBy?.kind === "gene" ? colorBy.layer : (manifest.layers.find((l) => l.default) ?? manifest.layers[0]).id;
    const geneId = g.gene_id;
    if (geneId !== undefined) {
      setGeneNames((m) => ({ ...m, [g.feature_id]: { gene_id: geneId, symbol: g.symbol ?? null, description: g.description } }));
    }
    setColorBy({ kind: "gene", featureId: g.feature_id, layer });
  }, [manifest, colorBy]);

  // ---------- render ----------
  if (fatal) return <div className="fatal"><h1>scOrthoScape</h1><p className="error">{fatal}</p></div>;

  const units = unitPlural(manifest?.observation_unit);
  const colorFieldSpec = colorField ? fieldSpec(colorField) : null;
  const colorableFields = manifest?.fields.filter((f) => f.kind === "categorical" || f.kind === "numeric" || f.kind === "boolean") ?? [];
  const groupFields = manifest?.fields.filter((f) => f.groupable) ?? [];
  const layerSpec = colorBy?.kind === "gene" ? manifest?.layers.find((l) => l.id === colorBy.layer) : null;
  const gLabel = colorGeneId ? (geneNames[colorGeneId] ? geneLabel(geneNames[colorGeneId]) : colorGeneId) : null;
  const markerGroups = markerGrouping ? getCategorical(markerGrouping)?.labels.slice().sort() ?? [] : [];
  const cardCell = pinned ?? hover;
  const nUnmeasured = geneOk?.valid ? manifest!.n_cells - geneOk.nMeasured : 0;
  const familyMode = manifest?.reference?.feature_space?.toLowerCase().includes("famil") ?? false;
  const searchPlaceholder = familyMode
    ? "Search gene family: OG id, member gene ID (e.g. AT1G12560) or description…"
    : `Search ${manifest?.species.map((s) => s.name).join(", ") ?? ""} genes (ID or symbol)…`;
  const loadingWhat = !pointsReady ? `map (${manifest ? manifest.n_cells.toLocaleString() : "…"} ${units})`
    : missingFields.length ? `fields: ${missingFields.map((n) => fieldSpec(n)?.label ?? n).join(", ")}`
      : colorBy?.kind === "gene" && !geneOk ? `expression of ${gLabel}` : null;

  return (
    <ViewerFrame className="single-cell-mode" rightOpen={rightOpen} setRightOpen={setRightOpen}
      sidebar={<aside className="sidebar">
        <h1>scOrthoScape</h1>
        <section className="cell-controls">
        <label>
          Dataset
          <select value={datasetId ?? ""} onChange={(e) => switchDataset(e.target.value)}>
            {catalog?.datasets.map((d) => (
              <option key={d.dataset_id} value={d.dataset_id}>
                {d.short_title ?? d.title} · {d.n_cells.toLocaleString()} {unitPlural(d.observation_unit)}
              </option>
            ))}
          </select>
        </label>
        {manifest && (
          <label>
            Embedding
            <select value={embeddingId ?? ""} onChange={(e) => setEmbeddingId(e.target.value)}>
              {manifest.embeddings.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
            </select>
          </label>
        )}
        <label>
          Point size
          <input type="range" min={0.3} max={6} step={0.1} value={pointSize} onChange={(e) => setPointSize(+e.target.value)} />
        </label>
        <span className="spacer" />
        {manifest && <button onClick={() => setShowAbout(true)}>About · citation</button>}
        {catalog && <span className="badge" title="data release / app revision">release {catalog.release_id}
          {ready ? ` · app ${ready.app_code_revision.slice(0, 7)}` : ""}</span>}
        </section>
          {manifest && (
            <>
              <div className="panel">
                <div className="panel-head"><span>Colour {units} by</span></div>
                <select value={colorBy?.kind === "field" ? colorBy.name : "__gene__"}
                        onChange={(e) => { if (e.target.value !== "__gene__") setColorBy({ kind: "field", name: e.target.value }); }}>
                  {colorableFields.map((f) => <option key={f.name} value={f.name}>{f.label}</option>)}
                  <option value="__gene__" disabled={colorBy?.kind !== "gene"}>{familyMode ? "Gene family" : "Gene"} expression (search below)</option>
                </select>
                {colorFieldSpec?.description && <div className="muted small">{colorFieldSpec.description}</div>}
                {colorBy?.kind === "gene" && (
                  <>
                    <label className="row">
                      Layer
                      <select value={colorBy.layer} onChange={(e) => setColorBy({ ...colorBy, layer: e.target.value })}>
                        {manifest.layers.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                      </select>
                    </label>
                    <label className="row small">
                      <input type="checkbox" checked={clip} onChange={(e) => setClip(e.target.checked)} />
                      clip colour scale at 99th percentile of non-zero values
                    </label>
                  </>
                )}
              </div>
              {filter && filter.field !== colorField && (
                <div className="panel small">
                  Highlighting {fieldSpec(filter.field)?.label}: <b>{filter.value}</b>{" "}
                  <button className="link" onClick={() => setFilter(null)}>clear</button>
                </div>
              )}
            </>
          )}
      </aside>}
      map={<>
          <div className="topbar">
            {manifest && <GeneSearch datasetId={manifest.dataset_id} placeholder={searchPlaceholder} onPick={pickGene} />}
            <div className="topbar-actions">
              <button onClick={() => setRightOpen(v => !v)} title={rightOpen ? "fold the side panel away (more map)" : "show the side panel"}
                className={rightOpen ? "" : "active"}>{rightOpen ? "⟩ fold panel" : "⟨ panel"}</button>
              <button onClick={() => setView(null)} title="reset view">⟲</button>
              <button onClick={() => setShowAbout(true)} disabled={!manifest} title="about">ⓘ</button>
            </div>
          </div>
          {pointsReady && (
            <ScatterMap
              key={`${pointsReady.datasetId}/${pointsReady.embeddingId}`}
              xs={pointsReady.xs} ys={pointsReady.ys} colors={colors} order={order}
              pointSize={pointSize} onHover={onHoverRow} onClick={onClickRow} onBoxSelect={onSelectRows}
              view={view} onViewChange={setView}
            />
          )}
              {colorBy?.kind === "gene" && geneOk && geneClip && layerSpec && (
                <ContinuousLegend
                  title={gLabel ?? colorBy.featureId}
                  subtitle={`${layerSpec.quantity} [${layerSpec.units}] · detected in ${geneOk.nNonzero.toLocaleString()} of ${geneOk.nMeasured.toLocaleString()} measured ${units}`}
                  min={0} max={clip ? geneClip.p99 : geneClip.max} clipped={clip && geneClip.p99 < geneClip.max}
                  clipNote={`Colour only: values above ${geneClip.p99.toPrecision(3)} (max ${geneClip.max.toPrecision(3)}) share the top colour. Exports and summaries use unclipped values.`}
                  showZero nUnmeasured={nUnmeasured}
                  unmeasuredNote={geneOk.unmeasuredGroups.length ? `${geneOk.coverageField.replace(/_/g, " ")} not measuring this feature: ${geneOk.unmeasuredGroups.join(", ")}` : undefined}
                />
              )}
              {colorColumn?.kind === "categorical" && colorRanks && colorFieldSpec && (
                <CategoricalLegend
                  title={colorFieldSpec.label} column={colorColumn} ranks={colorRanks}
                  selected={filter?.field === colorField ? filter.value : null}
                  onSelect={(v) => {
                    setFilter(v === null ? null : { field: colorField!, value: v });
                    if (v !== null && manifest?.markers?.groupings.some((g) => g.field === colorField)) {
                      setMarkerGrouping(colorField!); setMarkerGroup(v);
                    }
                  }}
                  missingLabel={colorField!.includes("author") || colorField!.includes("harmon") ? "not annotated" : "missing"}
                />
              )}
              {colorColumn?.kind === "numeric" && numericRange && colorFieldSpec && (
                <ContinuousLegend title={colorFieldSpec.label} subtitle={colorFieldSpec.units}
                  min={numericRange.lo} max={numericRange.hi} clipped
                  clipNote="Colour scale spans the 1st–99th percentile."
                  nMissing={colorColumn.valid.reduce((a, v) => a + (v ? 0 : 1), 0)} />
              )}
          {loadingWhat && !error && <div className="overlay">loading {loadingWhat}…</div>}
          {error && <div className="overlay error" onClick={() => setError(null)}>{error} <span className="muted">(click to dismiss)</span></div>}
          {pointsReady && manifest && (
            <div className="map-note">
              {pointsReady.cellIdx.length < manifest.n_cells
                ? `Embedding shows ${pointsReady.cellIdx.length.toLocaleString()} of ${manifest.n_cells.toLocaleString()} ${units}.`
                : `All ${manifest.n_cells.toLocaleString()} ${units} drawn (no subsampling).`}
            </div>
          )}
      </>}
      details={<>
          {manifest && cardCell !== null && (
            <CellCard
              datasetId={manifest.dataset_id} releaseId={manifest.release_id}
              cellIdx={cardCell} pinned={pinned !== null}
              fields={manifest.fields} gene={geneOk} geneLabel={gLabel} onUnpin={() => setPinned(null)}
            />
          )}
          {manifest && selection && pointsReady && (
            <SelectionPanel
              key={manifest.dataset_id}
              datasetId={manifest.dataset_id} releaseId={manifest.release_id}
              cells={selection} nDisplayed={pointsReady.cellIdx.length} units={units}
              groupFields={groupFields} getColumn={getCategorical} ranksFor={ranksFor}
              gene={geneOk} geneLabel={gLabel}
              field={compositionField} onField={setCompositionField}
              context={{ embedding: embeddingId, color: colorBy, filter, selected_from: "displayed cells (box/lasso)" }}
              onClear={() => setSelection(null)}
            />
          )}
          {manifest && colorBy?.kind === "gene" && summaryGrouping && (
            <GeneSummary manifest={manifest} featureId={colorBy.featureId} label={gLabel ?? colorBy.featureId}
                         grouping={summaryGrouping} onGrouping={setSummaryGrouping} />
          )}
          {manifest && colorBy?.kind === "gene" && coexNetwork && (
            <CoexpressionPanel manifest={manifest} featureId={colorBy.featureId} network={coexNetwork}
              onNetwork={setCoexNetwork} onPick={(fid) => pickGene({ feature_id: fid })}
              onOpenNetwork={setNetworkSeed} />
          )}
          {manifest && markerGrouping && (
            <MarkerPanel
              manifest={manifest} grouping={markerGrouping}
              group={markerGroup ?? (filter?.field === markerGrouping ? filter.value : null)}
              groups={markerGroups}
              onGrouping={(g) => { setMarkerGrouping(g); setMarkerGroup(null); }}
              onGroup={setMarkerGroup}
              onPickGene={(fid) => pickGene({ feature_id: fid })}
            />
          )}
          {!selection && manifest && (
            <div className="panel muted small">Shift+drag or Alt+drag on the map to select {units} for composition and export.</div>
          )}
      </>}
    >
      {notice && (
        <div className="modal-backdrop">
          <div className="modal small-modal">
            <h2>Link does not match this release</h2>
            <p>{notice}</p>
            <button onClick={acknowledgeNotice}>Continue with release {catalog?.release_id}</button>
          </div>
        </div>
      )}
      {networkSeed && manifest && coexNetwork && (
        <NetworkModal manifest={manifest} seed={networkSeed} network={coexNetwork} onNetwork={setCoexNetwork}
          onClose={() => setNetworkSeed(null)}
          onPick={(fid) => { pickGene({ feature_id: fid }); setNetworkSeed(null); }} />
      )}
      {showAbout && manifest && <AboutModal manifest={manifest} ready={ready} onClose={() => setShowAbout(false)} />}
    </ViewerFrame>
  );
}
