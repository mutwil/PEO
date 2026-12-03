import { useEffect, useState } from "react";
import { fetchCoexpression, type CoexResult } from "./api";
import type { Manifest } from "./types";

interface Props {
  manifest: Manifest;
  featureId: string;
  network: string;
  onNetwork: (id: string) => void;
  onPick: (featureId: string) => void;          // colour the map by this family
  onOpenNetwork: (featureId: string) => void;
}

/** Top coexpressed families of the coloured feature in one precomputed single-cell network. */
export function CoexpressionPanel({ manifest, featureId, network, onNetwork, onPick, onOpenNetwork }: Props) {
  const [res, setRes] = useState<CoexResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showNeg, setShowNeg] = useState(false);
  const nets = manifest.coexpression?.networks ?? [];

  useEffect(() => {
    if (!nets.length) return;
    const c = new AbortController();
    fetchCoexpression(manifest.dataset_id, featureId, network, c.signal)
      .then((r) => { setRes(r); setError(null); })
      .catch((e) => { if (e.name !== "AbortError") { setError(String(e.message ?? e)); setRes(null); } });
    return () => c.abort();
  }, [manifest.dataset_id, featureId, network, nets.length]);

  if (!nets.length) return null;
  const spec = nets.find((n) => n.id === network);
  const rows = showNeg ? res?.negative : res?.positive;
  return (
    <div className="panel">
      <div className="panel-head">
        <span>Single-cell coexpression</span>
        <button className="link" onClick={() => onOpenNetwork(featureId)}>network ▸</button>
      </div>
      <label className="row">
        Network
        <select value={network} onChange={(e) => onNetwork(e.target.value)}>
          {nets.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
        </select>
      </label>
      <div className="row small">
        <button className={`mini-pill ${!showNeg ? "active" : ""}`} onClick={() => setShowNeg(false)}>coexpressed</button>
        <button className={`mini-pill ${showNeg ? "active" : ""}`} onClick={() => setShowNeg(true)}>anti-correlated</button>
      </div>
      {error && <div className="error small">{error}</div>}
      {res && rows && rows.length === 0 && (
        <div className="muted small">No neighbours: the family was not detected in enough partitions of this network.</div>
      )}
      {rows && rows.length > 0 && (
        <table className="markers">
          <thead><tr><th>#</th><th>family</th><th title="tanh of the mean Fisher z over partitions">r</th>
            <th title="partitions in which both families were measured / share with r > 0">partitions</th></tr></thead>
          <tbody>
            {rows.map((n) => (
              <tr key={n.feature_id} className="clickable" onClick={() => onPick(n.feature_id)}
                  title={`${n.description ?? ""}\ncolour map by this family`}>
                <td>{n.rank}</td>
                <td>{n.gene_id}{n.symbol && <span className="muted"> · {n.symbol}</span>}{n.description && <div className="muted tiny">{n.description}</div>}</td>
                <td>{n.r.toFixed(2)}</td>
                <td>{n.n_partitions} · {(100 * n.frac_positive).toFixed(0)}% +</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {spec && (
        <div className="muted small" title={Object.entries(spec.method).map(([k, v]) => `${k}: ${v}`).join("\n")}>
          {spec.method.correlation}; {spec.method.ensemble}. {spec.method.caveat}
        </div>
      )}
    </div>
  );
}
