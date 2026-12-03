import { useMemo, useState } from "react";
import { exportSelection } from "./api";
import { categoricalColor, cssColor } from "./coloring";
import type { CategoricalColumn } from "./columns";
import type { FieldSpec, GeneVector } from "./types";

const MAX_EXPORT = 2_000_000;

interface Props {
  datasetId: string;
  releaseId: string;
  cells: Uint32Array;             // selected cell_idx (displayed cells only)
  nDisplayed: number;
  units: string;
  groupFields: FieldSpec[];
  getColumn: (name: string) => CategoricalColumn | null;
  ranksFor: (name: string) => Int32Array | null;
  gene: GeneVector | null;
  geneLabel: string | null;
  context: Record<string, unknown>;
  field: string;
  onField: (name: string) => void;
  onClear: () => void;
}

export function SelectionPanel({
  datasetId, releaseId, cells, nDisplayed, units, groupFields, getColumn, ranksFor, gene, geneLabel, context,
  field, onField, onClear,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const col = getColumn(field);
  const ranks = ranksFor(field);

  const composition = useMemo(() => {
    if (!col) return null;
    const tally = new Int32Array(col.labels.length + 1);   // last slot = not annotated
    for (const i of cells) { const c = col.codes[i]; tally[c < 0 ? col.labels.length : c]++; }
    const counts: [number, number][] = [];
    tally.forEach((n, c) => { if (n) counts.push([c === col.labels.length ? -1 : c, n]); });
    return counts.sort((a, b) => b[1] - a[1]).map(([code, n]) => ({
      code, n, label: code < 0 ? "not annotated" : col.labels[code],
    }));
  }, [col, cells]);

  const geneStats = useMemo(() => {
    if (!gene) return null;
    let measured = 0, detected = 0, sum = 0;
    for (const i of cells) {
      if (gene.valid && !gene.valid[i]) continue;
      measured++;
      const v = gene.values[i];
      sum += v;
      if (v > 0) detected++;
    }
    return { measured, detected, mean: measured ? sum / measured : NaN };
  }, [gene, cells]);

  const doExport = async () => {
    setBusy(true); setError(null);
    try {
      const { blob, filename } = await exportSelection(datasetId, cells, { ...context, release_id: releaseId });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel selection-panel">
      <div className="panel-head">
        <span>Selection: {cells.length.toLocaleString()} of {nDisplayed.toLocaleString()} displayed {units}</span>
        <button className="link" onClick={onClear}>clear</button>
      </div>
      {geneStats && geneLabel && (
        <div className="small">
          {geneLabel}: detected in {geneStats.detected.toLocaleString()} / {geneStats.measured.toLocaleString()} measured
          ({geneStats.measured ? ((100 * geneStats.detected) / geneStats.measured).toFixed(1) : "–"}%),
          mean {Number.isFinite(geneStats.mean) ? geneStats.mean.toPrecision(3) : "–"} {gene!.units}
          <div className="muted">Descriptive only; not a differential-expression test.</div>
        </div>
      )}
      <label className="row">
        Composition by
        <select value={field} onChange={(e) => onField(e.target.value)}>
          {groupFields.map((f) => <option key={f.name} value={f.name}>{f.label}</option>)}
        </select>
      </label>
      {!col && <div className="muted small">loading…</div>}
      {composition && (
        <ul className="composition">
          {composition.slice(0, 30).map((c) => (
            <li key={c.code}>
              <span className="swatch" style={{ background: cssColor(categoricalColor(ranks ? (c.code < 0 ? -1 : ranks[c.code]) : -1)) }} />
              <span className="legend-label">{c.label}</span>
              <span className="bar"><span style={{ width: `${(100 * c.n) / cells.length}%` }} /></span>
              <span className="legend-count">{c.n.toLocaleString()} ({((100 * c.n) / cells.length).toFixed(1)}%)</span>
            </li>
          ))}
        </ul>
      )}
      <button disabled={busy || cells.length > MAX_EXPORT} onClick={doExport}>
        {busy ? "Exporting…" : "Download cell IDs + metadata (TSV)"}
      </button>
      {cells.length > MAX_EXPORT && <div className="error small">Exports are limited to {MAX_EXPORT.toLocaleString()} cells.</div>}
      {error && <div className="error small">{error}</div>}
    </div>
  );
}
