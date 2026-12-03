import { useEffect, useState, Fragment } from "react";
import { fetchOgHeatmap, type OgHeatmap as OgHeatmapData } from "./api";
import { viridis } from "./coloring";

// Short column labels (clade names get long); full name stays in the tooltip.
const ABBR: Record<string, string> = {
  "Bryophytes": "Bryo", "Lycophytes": "Lyco", "Gymnosperms": "Gymn",
  "Basal eudicots": "BasE", "Caryophyllales": "Cary", "Rosids": "Rosi",
  "Asterids": "Aste", "Monocots": "Mono", "Other": "Oth",
};
const MIN_N = 15; // cells with fewer samples are shown faint (low confidence)

function vir(t: number): string {
  const [r, g, b] = viridis(Math.max(0, Math.min(1, t)));
  return `rgb(${r},${g},${b})`;
}

export function OgHeatmap({ ogId }: { ogId: string }) {
  const [d, setD] = useState<OgHeatmapData | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    setD(null);
    fetchOgHeatmap(ogId).then(setD).catch(() => setD(null));
  }, [ogId]);

  if (!d) return <p className="muted small ogh-status">organ × clade heatmap…</p>;
  if (!d.found) return null;
  if (hidden) return (
    <button className="ogh-toggle" onClick={() => setHidden(false)}>▸ organ × clade heatmap</button>
  );

  const vmax = d.vmax || 1;
  return (
    <div className="ogh">
      <div className="ogh-head">
        <span className="muted small">organ × clade · mean log1p(TPM)</span>
        <button className="ogh-toggle" onClick={() => setHidden(true)} title="hide">▾</button>
      </div>
      <div className="ogh-grid" style={{ gridTemplateColumns: `var(--ogh-rowlabel) repeat(${d.clades.length}, 1fr)` }}>
        <div className="ogh-corner" />
        {d.clades.map((c) => (
          <div key={c} className="ogh-coltick" title={c}>{ABBR[c] ?? c.slice(0, 4)}</div>
        ))}
        {d.organs.map((o, oi) => (
          <Fragment key={o}>
            <div className="ogh-rowtick" title={o}>{o}</div>
            {d.clades.map((c, ci) => {
              const v = d.values[oi]?.[ci] ?? 0;
              const n = d.counts[oi]?.[ci] ?? 0;
              const faint = n > 0 && n < MIN_N;
              return (
                <div
                  key={c}
                  className={`ogh-cell ${n === 0 ? "empty" : ""} ${faint ? "faint" : ""}`}
                  style={{ background: n > 0 ? vir(v / vmax) : undefined }}
                  title={n > 0
                    ? `${o} · ${c}: ${v.toFixed(2)} mean log1p(TPM)  (n=${n.toLocaleString()})`
                    : `${o} · ${c}: no samples`}
                />
              );
            })}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
