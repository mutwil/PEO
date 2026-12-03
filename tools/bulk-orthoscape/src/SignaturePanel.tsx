import { useEffect, useState } from "react";
import {
  postSignature, fetchCanonicalList, fetchCanonicalTrait,
} from "./api";
import type {
  SignatureResponse, CanonicalTraitSummary,
} from "./api";

interface Props {
  /** Called when a signature is successfully scored; parent uses scores to
   *  recolor the UMAP by setting colorMode="signature". */
  onSignatureLoaded: (res: SignatureResponse | null) => void;
  /** Whether color-by-signature is currently active. The toggle here mirrors
   *  the App-level colorMode. */
  isActive: boolean;
  onToggleActive: (active: boolean) => void;
}

const PLACEHOLDER = `Paste gene IDs, one per line. Comments after # are ignored.

AT1G64280    # NPR1 — master regulator of SAR
AT2G14610    # PR1
AT3G57260    # PR2
AT3G48090    # EDS1
AT3G52430    # PAD4

Recognized:
  • Arabidopsis AT1G…, AT2G…
  • Oryza LOC_Os01g…, Os01t…
  • Glycine Glyma.10G…
  • Sorghum Sobic.001G…, SB01G…
  • Maize GRMZM2G…
  • Medicago Medtr…
  • Brachy BRADI…, Tomato Solyc…, Wheat TraesCS…, Barley HORVU…, Populus Potri…
  • UniProt (P12345) and NCBI (XP_001234567) are detected but cannot be
    auto-mapped to OGs yet — use a corresponding species ID instead.
`;

export function SignaturePanel({ onSignatureLoaded, isActive, onToggleActive }: Props) {
  const [pasted, setPasted] = useState<string>("");
  const [result, setResult] = useState<SignatureResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [canonicalList, setCanonicalList] = useState<Record<string, CanonicalTraitSummary>>({});
  const [showMapping, setShowMapping] = useState<boolean>(false);
  const [collapsed, setCollapsed] = useState<boolean>(false);

  useEffect(() => {
    fetchCanonicalList().then(setCanonicalList).catch(() => {});
  }, []);

  async function runScore() {
    const ids = pasted.split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith("#"));
    if (ids.length === 0) {
      setError("Paste at least one gene ID.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await postSignature(ids, false);
      setResult(res);
      onSignatureLoaded(res);
      // Auto-enable color-by-signature mode after a successful score
      onToggleActive(true);
    } catch (e: any) {
      setError(e?.message ?? "scoring failed");
      setResult(null);
      onSignatureLoaded(null);
    } finally {
      setLoading(false);
    }
  }

  async function applyExample(trait: string) {
    const detail = await fetchCanonicalTrait(trait);
    if (!detail) return;
    // Build a paste-list of canonical IDs with gene symbol comments
    const lines = detail.genes.map(g =>
      `${g.canonical_id.padEnd(18)}# ${g.gene_symbol} — ${g.function.slice(0, 60)}`
    );
    setPasted(lines.join("\n"));
  }

  function clear() {
    setPasted("");
    setResult(null);
    setError(null);
    onSignatureLoaded(null);
    onToggleActive(false);
  }

  return (
    <aside className={`signature-panel ${collapsed ? "collapsed" : ""}`}>
      <div className="signature-header">
        <div
          className="panel-foldhead"
          onClick={() => setCollapsed((c) => !c)}
          title={collapsed ? "click to expand" : "click to collapse"}
        >
          <h3>Signature overlay</h3>
          <span className="panel-fold-chevron">{collapsed ? "▸ show" : "▾ hide"}</span>
        </div>
        <p className="muted small">
          Paste a gene list → atlas samples scored by recovery of your signature in
          their top-5% expressed OGs (AUCell-style). Cross-species via eggNOG
          orthogroups; ~1 second for 629,983 samples.
        </p>
      </div>

      <div className="signature-examples">
        <span className="muted small">try this canonical set:</span>
        {Object.entries(canonicalList).map(([trait, info]) => (
          <button
            key={trait}
            className="example-chip"
            onClick={() => applyExample(trait)}
            title={`${info.n_resolved}/${info.n_genes} genes → ${info.n_unique_ogs} OGs (${info.tissue})`}
          >
            {trait} <span className="muted">({info.n_unique_ogs})</span>
          </button>
        ))}
      </div>

      <textarea
        className="signature-paste"
        rows={8}
        placeholder={PLACEHOLDER}
        value={pasted}
        onChange={(e) => setPasted(e.target.value)}
      />

      <div className="signature-actions">
        <button onClick={runScore} disabled={loading || !pasted.trim()} className="primary">
          {loading ? "scoring…" : "Score signature"}
        </button>
        <button onClick={clear} disabled={loading || (!pasted && !result)}>
          clear
        </button>
        {result && (
          <label className="signature-toggle">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => onToggleActive(e.target.checked)}
            />{" "}
            color UMAP by signature
          </label>
        )}
      </div>

      {error && <p className="error small">{error}</p>}

      {result && (
        <div className="signature-results">
          <div className="signature-summary">
            <strong>{result.detection.n_mapped}/{result.detection.n_input}</strong> IDs mapped
            {" → "}
            <strong>{result.n_ogs}</strong> unique OGs
            <span className="muted small">
              {" ("}
              {Object.entries(result.detection.counts)
                .map(([t, n]) => `${n} ${t.replace("_", " ")}`)
                .join(", ")}
              {")"}
            </span>
          </div>

          <div className="signature-stats">
            <span><span className="muted">mean</span> {result.score_summary.mean.toFixed(3)}</span>
            <span><span className="muted">p95</span> {result.score_summary.p95.toFixed(3)}</span>
            <span><span className="muted">max</span> {result.score_summary.max.toFixed(3)}</span>
          </div>

          <Histogram histogram={result.score_summary.histogram} />

          <button
            className="muted small toggle-mapping"
            onClick={() => setShowMapping(s => !s)}
          >
            {showMapping ? "hide" : "show"} mapped OGs ({result.n_ogs})
          </button>
          {showMapping && (
            <table className="mapping-table">
              <thead>
                <tr>
                  <th>input</th>
                  <th>OG(s)</th>
                  <th>description</th>
                </tr>
              </thead>
              <tbody>
                {result.mapping.map((m, i) => (
                  <tr key={i} className={m.recognized ? (m.og_ids.length ? "" : "unmapped") : "unrecognized"}>
                    <td><code>{m.raw}</code></td>
                    <td>{m.og_ids.length ? m.og_ids.join(", ") : <span className="muted">—</span>}</td>
                    <td className="desc">
                      {m.descriptions.filter(Boolean).join(" / ") || <span className="muted">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </aside>
  );
}

function Histogram({ histogram }: { histogram: { counts: number[]; edges: number[] } }) {
  const W = 220;
  const H = 60;
  const counts = histogram.counts;
  const mx = Math.max(...counts) || 1;
  const barW = W / counts.length;
  return (
    <svg width={W} height={H + 14} className="signature-hist">
      {counts.map((c, i) => {
        const h = (c / mx) * H;
        // Color encodes bin position (low = pale, high = saturated red)
        const t = (histogram.edges[i] + histogram.edges[i + 1]) / 2;
        const hue = 20;
        const sat = 80;
        const lt = 70 - 50 * t;
        return (
          <rect
            key={i}
            x={i * barW}
            y={H - h}
            width={barW - 0.5}
            height={h}
            fill={`hsl(${hue}, ${sat}%, ${lt}%)`}
          />
        );
      })}
      <text x={0} y={H + 12} fontSize="9" fill="#888">0</text>
      <text x={W} y={H + 12} fontSize="9" textAnchor="end" fill="#888">1.0 score</text>
    </svg>
  );
}
