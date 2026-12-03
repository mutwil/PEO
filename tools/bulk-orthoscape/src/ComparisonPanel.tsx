import { useMemo } from "react";
import type { Table } from "apache-arrow";

interface Props {
  meta: Table | null;
  selectionA: Set<number>;
  selectionB: Set<number>;
  onClear: () => void;
  onSwap: () => void;
}

function topCountsInSet(meta: Table, col: string, set: Set<number>, n = 6): Array<[string, number]> {
  const c = meta.getChild(col);
  if (!c) return [];
  const counts = new Map<string, number>();
  for (const i of set) {
    const v = String(c.get(i) ?? "(none)");
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

/** Jaccard-style label enrichment: for the label set in A and in B, compute
 *  fraction of total samples with that label that fell into A or B. */
function topEnrichedLabels(
  meta: Table, col: string, sub: Set<number>, n = 6
): Array<{ label: string; in_sub: number; in_total: number; pct: number }> {
  const c = meta.getChild(col);
  if (!c) return [];
  const inSub = new Map<string, number>();
  for (const i of sub) {
    const v = String(c.get(i) ?? "(none)");
    inSub.set(v, (inSub.get(v) ?? 0) + 1);
  }
  const inTotal = new Map<string, number>();
  for (let i = 0; i < c.length; i++) {
    const v = String(c.get(i) ?? "(none)");
    inTotal.set(v, (inTotal.get(v) ?? 0) + 1);
  }
  const rows = [...inSub.entries()].map(([label, n_sub]) => {
    const n_tot = inTotal.get(label) ?? 1;
    return { label, in_sub: n_sub, in_total: n_tot, pct: n_sub / n_tot };
  });
  // Rank by fraction-of-total (enrichment), but require >= 5 samples in the set
  return rows.filter((r) => r.in_sub >= 5).sort((a, b) => b.pct - a.pct).slice(0, n);
}

export function ComparisonPanel({ meta, selectionA, selectionB, onClear, onSwap }: Props) {
  const shared = useMemo(() => {
    const s = new Set<number>();
    for (const i of selectionA) if (selectionB.has(i)) s.add(i);
    return s;
  }, [selectionA, selectionB]);

  const aOnly = useMemo(() => {
    const s = new Set<number>();
    for (const i of selectionA) if (!selectionB.has(i)) s.add(i);
    return s;
  }, [selectionA, selectionB]);
  const bOnly = useMemo(() => {
    const s = new Set<number>();
    for (const i of selectionB) if (!selectionA.has(i)) s.add(i);
    return s;
  }, [selectionA, selectionB]);

  const stats = useMemo(() => {
    if (!meta) return null;
    return {
      aSpecies: topCountsInSet(meta, "species", aOnly),
      bSpecies: topCountsInSet(meta, "species", bOnly),
      aPo: topCountsInSet(meta, "po_term", aOnly),
      bPo: topCountsInSet(meta, "po_term", bOnly),
      enrichedA: topEnrichedLabels(meta, "po_term", selectionA),
      enrichedB: topEnrichedLabels(meta, "po_term", selectionB),
    };
  }, [meta, selectionA, selectionB, aOnly, bOnly]);

  if (!meta || !stats) return null;
  const nA = selectionA.size, nB = selectionB.size, nShared = shared.size;
  const jaccard = nA + nB - nShared > 0 ? nShared / (nA + nB - nShared) : 0;

  return (
    <aside className="markers-panel selection-panel comparison-panel">
      <div className="markers-header">
        <h3>Compare A vs B</h3>
        <div className="ab-totals">
          <div className="ab-pill a">
            <span className="ab-tag">A</span>
            <span>{nA.toLocaleString()}</span>
          </div>
          <div className="ab-pill b">
            <span className="ab-tag">B</span>
            <span>{nB.toLocaleString()}</span>
          </div>
          <div className="ab-pill shared">
            <span className="ab-tag">∩</span>
            <span>{nShared.toLocaleString()}</span>
          </div>
        </div>
        <p className="muted small">Jaccard = {jaccard.toFixed(3)} · A-only {(nA - nShared).toLocaleString()} · B-only {(nB - nShared).toLocaleString()}</p>
        <div className="selection-actions">
          <button className="selection-action" onClick={onSwap}>swap A↔B</button>
          <button
            className="selection-action"
            title="Export a reproducible A-vs-B comparison bundle"
            onClick={async () => {
              try {
                const { exportView } = await import("./api");
                await exportView({
                  view_type: "comparison",
                  title: `Comparison A(${selectionA.size}) vs B(${selectionB.size})`,
                  url_hash: window.location.hash || "",
                  sample_indices: [...selectionA],
                  selection_b: [...selectionB],
                });
              } catch (e) { console.error(e); alert("export failed: " + e); }
            }}
          >⤓ cite/export</button>
          <button className="selection-action" onClick={onClear}>clear A &amp; B</button>
        </div>
      </div>

      <section className="sel-section">
        <h4>Top species — A-only</h4>
        <ul className="sel-list">
          {stats.aSpecies.map(([label, n]) => (
            <li key={label}>
              <span className="sel-label" title={label}>{label}</span>
              <span className="sel-count">{n.toLocaleString()}</span>
            </li>
          ))}
          {stats.aSpecies.length === 0 && <li><span className="muted small">A ⊆ B (no A-only samples)</span></li>}
        </ul>
      </section>
      <section className="sel-section">
        <h4>Top species — B-only</h4>
        <ul className="sel-list">
          {stats.bSpecies.map(([label, n]) => (
            <li key={label}>
              <span className="sel-label" title={label}>{label}</span>
              <span className="sel-count">{n.toLocaleString()}</span>
            </li>
          ))}
          {stats.bSpecies.length === 0 && <li><span className="muted small">B ⊆ A (no B-only samples)</span></li>}
        </ul>
      </section>

      <section className="sel-section">
        <h4>Top organs — A-only</h4>
        <ul className="sel-list">
          {stats.aPo.map(([label, n]) => (
            <li key={label}>
              <span className="sel-label" title={label}>{label}</span>
              <span className="sel-count">{n.toLocaleString()}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="sel-section">
        <h4>Top organs — B-only</h4>
        <ul className="sel-list">
          {stats.bPo.map(([label, n]) => (
            <li key={label}>
              <span className="sel-label" title={label}>{label}</span>
              <span className="sel-count">{n.toLocaleString()}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="sel-section">
        <h4>PO enrichment (% of all that-PO samples in A)</h4>
        <ul className="sel-list">
          {stats.enrichedA.map((r) => (
            <li key={r.label} title={`${r.in_sub} of ${r.in_total} ${r.label} samples`}>
              <span className="sel-label">{r.label}</span>
              <span className="sel-count">{(r.pct * 100).toFixed(1)}%</span>
            </li>
          ))}
        </ul>
        <h4>PO enrichment in B</h4>
        <ul className="sel-list">
          {stats.enrichedB.map((r) => (
            <li key={r.label} title={`${r.in_sub} of ${r.in_total} ${r.label} samples`}>
              <span className="sel-label">{r.label}</span>
              <span className="sel-count">{(r.pct * 100).toFixed(1)}%</span>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}
