import { useEffect, useState } from "react";
import { fetchOgProfile } from "./api";
import type { OgContext, OgProfile } from "./api";

interface Props {
  ogId: string;
  /** Hide rows whose panel matches this id (the row's own panel — no need
   *  to list it back to the user since they're already on it). */
  excludePanel?: string;
  topN?: number;
}

export function OgContextTable({ ogId, excludePanel, topN = 6 }: Props) {
  const [data, setData] = useState<OgProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchOgProfile(ogId).then((p) => {
      if (!cancelled) {
        setData(p);
        setLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [ogId]);

  if (loading) return <p className="muted small">looking up where else this OG is enriched…</p>;
  if (!data) return null;

  const tFilt = data.trait.filter((e) => !excludePanel || e.panel !== excludePanel).slice(0, topN);
  const pFilt = data.po.filter((e) => !excludePanel || e.panel !== excludePanel).slice(0, topN);

  const b = data.breadth, bt = data.breadth_totals;
  const breadthBlock = b && bt ? (
    <div className="og-breadth">
      <h5>Expression breadth <span className="muted small">(detected in ≥25% of a group's samples)</span></h5>
      <div className="breadth-grid">
        <div><span className="bn">{b.species.toLocaleString()}</span><span className="bd">/ {bt.species.toLocaleString()} species</span></div>
        <div><span className="bn">{b.orders}</span><span className="bd">/ {bt.orders} orders</span></div>
        <div><span className="bn">{b.organs}</span><span className="bd">/ {bt.organs} organ types</span></div>
        <div><span className="bn">{(b.prevalence * 100).toFixed(0)}%</span><span className="bd">of samples</span></div>
      </div>
    </div>
  ) : null;

  const Row = ({ e }: { e: OgContext }) => (
    <tr>
      <td className="ctx-kind">
        {e.kind === "po"
          ? "organ"
          : e.kind === "tissue_matched"
          ? "tissue-matched"
          : "trait"}
      </td>
      <td className="ctx-panel">{e.panel}</td>
      <td className="ctx-fc">{e.log2fc >= 0 ? "+" : ""}{e.log2fc.toFixed(1)}</td>
      <td className="ctx-mean">{e.mean_pos != null ? e.mean_pos.toFixed(2) : "—"}</td>
    </tr>
  );

  return (
    <div className="og-context">
      {breadthBlock}
      <h5>Where else this OG is upregulated</h5>
      {tFilt.length === 0 && pFilt.length === 0 ? (
        <p className="muted small">No other significant DE context (FDR&lt;0.01, log2FC&gt;1).</p>
      ) : (
        <table className="ctx-table">
          <thead>
            <tr><th></th><th>panel</th><th>log2FC</th><th>mean</th></tr>
          </thead>
          <tbody>
            {tFilt.map((e) => <Row key={"t:" + e.panel} e={e} />)}
            {pFilt.map((e) => <Row key={"p:" + e.panel} e={e} />)}
          </tbody>
        </table>
      )}
    </div>
  );
}
