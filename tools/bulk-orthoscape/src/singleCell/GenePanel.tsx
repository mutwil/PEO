import { useEffect, useState } from "react";
import { fetchMarkers, fetchSummary } from "./api";
import type { Manifest, MarkerRow, SummaryRow } from "./types";

interface SummaryProps {
  manifest: Manifest;
  featureId: string;
  label: string;
  grouping: string;
  onGrouping: (g: string) => void;
}

/** Per-group mean expression and fraction detected for the coloured gene. */
export function GeneSummary({ manifest, featureId, label, grouping, onGrouping }: SummaryProps) {
  const [rows, setRows] = useState<SummaryRow[] | null>(null);
  const [stats, setStats] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const spec = manifest.group_summaries;

  useEffect(() => {
    if (!spec) return;
    const c = new AbortController();
    fetchSummary(manifest.dataset_id, featureId, grouping, c.signal)
      .then((r) => { setRows(r.rows); setStats(r.statistics); setError(null); })
      .catch((e) => { if (e.name !== "AbortError") { setError(String(e.message ?? e)); setRows(null); } });
    return () => c.abort();
  }, [manifest.dataset_id, featureId, grouping, spec]);

  if (!spec) return null;
  const layer = manifest.layers.find((l) => l.id === spec.summary_layer);
  const maxMean = rows ? Math.max(1e-9, ...rows.map((r) => r.mean_expression ?? 0)) : 1;
  const sorted = rows ? [...rows].sort((a, b) => (b.mean_expression ?? -1) - (a.mean_expression ?? -1)) : [];
  return (
    <div className="panel">
      <div className="panel-head"><span>{label} by group</span></div>
      <label className="row">
        Grouping
        <select value={grouping} onChange={(e) => onGrouping(e.target.value)}>
          {spec.groupings.map((g) => <option key={g.field} value={g.field}>{g.label}</option>)}
        </select>
      </label>
      {error && <div className="error small">{error}</div>}
      {rows && (
        <table className="summary">
          <thead>
            <tr><th>group</th><th title={stats.mean_expression}>mean {layer?.units}</th>
              <th title={stats.frac_detected}>% detected</th><th title={stats.n_eligible}>cells</th></tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.group}>
                <td>{r.group}</td>
                <td><span className="bar"><span style={{ width: `${(100 * (r.mean_expression ?? 0)) / maxMean}%` }} /></span>
                  {r.mean_expression == null ? "–" : r.mean_expression.toFixed(2)}</td>
                <td>{r.frac_detected == null ? "–" : (100 * r.frac_detected).toFixed(1)}</td>
                <td>{r.n_eligible.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="muted small">
        Mean includes measured zeros; detected = {spec.detection_layer} &gt; 0. Precomputed for this release.
      </div>
    </div>
  );
}

interface MarkerProps {
  manifest: Manifest;
  grouping: string;
  group: string | null;
  groups: string[];
  onGrouping: (g: string) => void;
  onGroup: (g: string) => void;
  onPickGene: (featureId: string) => void;
}

export function MarkerPanel({ manifest, grouping, group, groups, onGrouping, onGroup, onPickGene }: MarkerProps) {
  const [rows, setRows] = useState<MarkerRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const spec = manifest.markers;

  useEffect(() => {
    if (!spec || !group) return;
    const c = new AbortController();
    fetchMarkers(manifest.dataset_id, grouping, group, c.signal)
      .then((r) => { setRows(r.rows); setError(null); })
      .catch((e) => { if (e.name !== "AbortError") { setError(String(e.message ?? e)); setRows(null); } });
    return () => c.abort();
  }, [manifest.dataset_id, grouping, group, spec]);

  if (!spec) return null;
  const hasLfc = !!rows?.some((r) => Number.isFinite(r.log2_fold_change));
  const hasP = !!rows?.some((r) => Number.isFinite(r.pval_adj));
  const effectLabel = hasLfc ? "log2FC" : spec.method.score_label ?? "score";
  return (
    <div className="panel">
      <div className="panel-head"><span>Precomputed markers</span></div>
      <label className="row">
        Grouping
        <select value={grouping} onChange={(e) => onGrouping(e.target.value)}>
          {spec.groupings.map((g) => <option key={g.field} value={g.field}>{g.label}</option>)}
        </select>
      </label>
      <label className="row">
        Group
        <select value={group ?? ""} onChange={(e) => onGroup(e.target.value)}>
          <option value="" disabled>choose…</option>
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
      </label>
      {error && <div className="error small">{error}</div>}
      {group && rows && (
        <table className="markers">
          <thead><tr><th>#</th><th>feature</th>
            <th title={spec.method.score ?? "log2 fold change (scanpy)"}>{effectLabel}</th>
            <th title="fraction detected in group / rest">% in / rest</th>{hasP && <th>adj. p</th>}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.feature_id} onClick={() => onPickGene(r.feature_id)} className="clickable"
                  title={`${r.description ?? ""}\ncolour map by this feature`}>
                <td>{r.rank}</td>
                <td>{r.feature_id.split(":").slice(1).join(":")}{r.symbol && <span className="muted"> · {r.symbol}</span>}
                  {r.description && <div className="muted tiny">{r.description}</div>}</td>
                <td>{(hasLfc ? r.log2_fold_change : r.score).toFixed(2)}</td>
                <td>{(100 * r.frac_in).toFixed(0)} / {(100 * r.frac_rest).toFixed(0)}</td>
                {hasP && <td>{Number.isFinite(r.pval_adj) ? r.pval_adj.toExponential(1) : "–"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="muted small" title={Object.entries(spec.method).map(([k, v]) => `${k}: ${v}`).join("\n")}>
        {spec.method.test}. {spec.method.caveat}
      </div>
    </div>
  );
}
