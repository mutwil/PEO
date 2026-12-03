import { useEffect, useState } from "react";
import { fetchCoexpression } from "./api";
import type { CoexpressionResult, CoexprNeighbor } from "./api";

interface Props {
  ogId: string;
  /** OG currently coloring the map (to highlight the active row). */
  activeColorOg?: string | null;
  onClose: () => void;
  onColorOg: (ogId: string) => void;     // paint the map by this family
  onRequery: (ogId: string) => void;     // drill into another family
  onOpenNetwork?: (ogId: string) => void; // open the network explorer seeded here
}

const COG_LETTER: Record<string, string> = {
  T: "signal transduction", K: "transcription", O: "PTM/chaperone",
  M: "cell wall/membrane", G: "carbohydrate", Q: "2° metabolite",
  C: "energy", E: "amino acid", F: "nucleotide", H: "coenzyme",
  I: "lipid", P: "ion transport", U: "trafficking", D: "cell cycle",
  V: "defense", L: "replication/repair", J: "translation",
  S: "unknown", R: "general",
};

export function CoexpressionPanel({ ogId, activeColorOg, onClose, onColorOg, onRequery, onOpenNetwork }: Props) {
  const [res, setRes] = useState<CoexpressionResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState(ogId);
  const [showAnti, setShowAnti] = useState(false);
  const [resolution, setResolution] = useState<number>(64);

  useEffect(() => { setInput(ogId); }, [ogId]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    fetchCoexpression(ogId, 40, resolution).then((r) => { if (live) { setRes(r); setLoading(false); } });
    return () => { live = false; };
  }, [ogId, resolution]);

  const RES_LABEL: Record<number, string> = { 16: "rough", 64: "medium", 256: "fine" };
  const avail = res?.available_res ?? [64];

  // Same visual schema as the Trait-specific gene-families table: OG · value ·
  // description. Click a row to color the map by that family; ⇄ drills into its
  // own coexpressed set.
  const NeighborTable = ({ rows }: { rows: CoexprNeighbor[] }) => (
    <table className="marker-table coexpr-marker-table">
      <thead>
        <tr><th>OG</th><th className="fc">r</th><th>family</th><th></th></tr>
      </thead>
      <tbody>
        {rows.map((nb) => (
          <tr
            key={nb.og_id}
            className={`marker-row ${activeColorOg === nb.og_id ? "open" : ""}`}
            onClick={() => onColorOg(nb.og_id)}
            title="color the map by this family"
          >
            <td className="og">{nb.og_id}</td>
            <td className="fc">{nb.rho.toFixed(2)}</td>
            <td className="desc">
              {nb.description || <span className="muted">—</span>}
              {nb.cog && (
                <span className="cog-mini" title={COG_LETTER[nb.cog] ?? nb.cog}>{nb.cog}</span>
              )}
            </td>
            <td className="drill">
              <button
                className="link-og"
                title="coexpressed families of this one"
                onClick={(e) => { e.stopPropagation(); onRequery(nb.og_id); }}
              >⇄</button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <aside className="coexpr-panel">
      <div className="coexpr-header">
        <h3>Coexpressed gene families</h3>
        <span className="panel-fold-right">
          {onOpenNetwork && res?.found && (
            <button className="mini-pill" title="open the network explorer seeded here"
              onClick={() => onOpenNetwork(res.og_id)}>⊸ network</button>
          )}
          <button className="legend-clear" onClick={onClose} title="close">×</button>
        </span>
      </div>

      <div className="coexpr-query">
        <input
          type="text" value={input} placeholder="OG id e.g. 37SHB"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && input.trim()) onRequery(input.trim()); }}
        />
        <button onClick={() => { if (input.trim()) onRequery(input.trim()); }}>go</button>
      </div>

      {loading && <p className="muted small">computing…</p>}

      {res && !res.found && !loading && (
        <p className="muted small">OG <code>{ogId}</code> not in the cluster-mean table.</p>
      )}

      {res && res.found && (
        <>
          <p className="coexpr-q-desc">
            <strong>{res.og_id}</strong>
            {res.query_description ? ` · ${res.query_description}` : ""}
          </p>
          <p className="muted small">
            {res.method?.startsWith("TEA-GCN") ? (
              <>Co-expression strength from <strong>within-condition</strong> correlation
              aggregated over sample partitions (TEA-GCN) — recovers co-regulated modules
              (ribosomal, histone, cell-cycle). <strong>r</strong> = mean within-partition PCC.
              Click a row to color the map · ⇄ to pivot.</>
            ) : (
              <>Pearson <strong>r</strong> across {res.res ?? 64} tissue-state clusters —
              tissue-level, not single-sample. Click a row to color the map · ⇄ to pivot.</>
            )}
          </p>
          {avail.length > 1 && (
            <div className="coexpr-res">
              <span className="muted small">resolution</span>
              {avail.map((k) => (
                <button
                  key={k}
                  className={`mini-pill ${resolution === k ? "active" : ""}`}
                  onClick={() => setResolution(k)}
                  title={`${k} clusters — ${RES_LABEL[k] ?? ""}${k === 256 ? " (most discriminating)" : k === 16 ? " (broad strokes)" : ""}`}
                >{k}{RES_LABEL[k] ? ` ${RES_LABEL[k]}` : ""}</button>
              ))}
            </div>
          )}

          {res.flat ? (
            <p className="muted small">
              This family's profile is flat across tissue states — correlation undefined.
            </p>
          ) : res.coexpressed.length === 0 ? (
            <p className="muted small">No correlated families found.</p>
          ) : (
            <>
              <NeighborTable rows={res.coexpressed} />
              {(res.anticorrelated?.length ?? 0) > 0 && (
                <div className="coexpr-anti">
                  <button className="mini-pill" onClick={() => setShowAnti((s) => !s)}>
                    {showAnti ? "hide" : "show"} anticorrelated ({res.anticorrelated!.length})
                  </button>
                  {showAnti && <NeighborTable rows={res.anticorrelated!} />}
                </div>
              )}
            </>
          )}
        </>
      )}
    </aside>
  );
}
