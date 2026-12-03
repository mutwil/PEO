import { useEffect, useRef, useState } from "react";
import { fetchMarkersAll, fetchTissueMatchedPanel } from "./api";
import type { TraitInfo, Marker, PanelTriple, TissueMatchedPanel } from "./api";
import type { ColorMode } from "./Sidebar";
import { TRAIT_PALETTE } from "./coloring";
import { OgContextTable } from "./OgContextTable";

// eggNOG functional category single-letter codes → human label
const COG_LABELS: Record<string, string> = {
  J: "Translation, ribosomal structure & biogenesis",
  A: "RNA processing & modification",
  K: "Transcription",
  L: "Replication, recombination & repair",
  B: "Chromatin structure & dynamics",
  D: "Cell cycle control, division, partitioning",
  Y: "Nuclear structure",
  V: "Defense mechanisms",
  T: "Signal transduction",
  M: "Cell wall/membrane/envelope biogenesis",
  N: "Cell motility",
  Z: "Cytoskeleton",
  W: "Extracellular structures",
  U: "Intracellular trafficking & secretion",
  O: "Post-translational modification, protein turnover, chaperones",
  X: "Mobilome: prophages, transposons",
  C: "Energy production & conversion",
  G: "Carbohydrate transport & metabolism",
  E: "Amino acid transport & metabolism",
  F: "Nucleotide transport & metabolism",
  H: "Coenzyme transport & metabolism",
  I: "Lipid transport & metabolism",
  P: "Inorganic ion transport & metabolism",
  Q: "Secondary metabolites biosynthesis, transport & catabolism",
  R: "General function prediction only",
  S: "Function unknown",
};

/** External search links for an OG. The OG ID itself doesn't resolve in any
 *  public catalog as a direct URL we've been able to verify, so we route the
 *  "eggNOG" link through a Google site-search restricted to the EMBL eggNOG
 *  domain — that finds whichever eggNOG version currently indexes the ID.
 *  The description-based links (NCBI, UniProt, KEGG, Google) are only valid
 *  when description is non-empty. */
/** Strip trailing splice variant (e.g., ".1", "-01") for cleaner DB lookups. */
function bareId(id: string): string {
  return id.replace(/[.\-]\d+$/, "");
}

/** External lookup URLs, routed by ID format. Verified via curl:
 *  - AT[1-5MC]G... (Arabidopsis TAIR locus) → TAIR + UniProt + Ensembl
 *    (all three index AT-loci)
 *  - XP_/NP_/etc + 3-letter GenBank (ABO99461) → NCBI direct (verified)
 *  - All other plant Phytozome/Ensembl IDs → Ensembl best-effort + Google
 *  Google is always shown as the universal fallback. */
function searchLinks(m: Marker): Record<string, string> | null {
  if (m.rep_id) {
    const id = bareId(m.rep_id);
    const idEnc = encodeURIComponent(id);
    const isArabidopsis = /^AT[1-5MC]G\d+/i.test(id);
    const isNcbiAccession =
      /^[A-Z]{2}_\d+/.test(id) ||           // XP_, NP_, YP_, AP_, WP_
      /^[A-Z]{3}\d{5,7}$/.test(id);          // 3-letter GenBank (e.g. ABO97996)
    const links: Record<string, string> = {
      google: `https://www.google.com/search?q=${idEnc}+protein`,
    };
    if (isNcbiAccession) {
      links.ncbi = `https://www.ncbi.nlm.nih.gov/protein/${idEnc}`;
    }
    if (isArabidopsis) {
      links.tair = `https://www.arabidopsis.org/locus?key=${idEnc}`;
      links.uniprot = `https://www.uniprot.org/uniprotkb?query=${idEnc}`;
      links.ensembl = `https://plants.ensembl.org/Multi/Search/Results?q=${idEnc}&site=ensemblthis`;
    } else if (!isNcbiAccession) {
      links.ensembl = `https://plants.ensembl.org/Multi/Search/Results?q=${idEnc}&site=ensemblthis`;
    }
    return links;
  }
  const desc = (m.description ?? "").trim();
  if (!desc) return null;
  const q = encodeURIComponent(desc).replace(/%20/g, "+");
  return {
    google: `https://www.google.com/search?q=${q}+plant`,
  };
}

interface Props {
  selectedTraits: string[];
  /** Subset of selectedTraits that came from PO-organ auto-selection rather
   *  than user checkbox. Rendered with a small "(from organ)" tag. */
  autoTraits?: Set<string>;
  /** For auto-derived traits, the filtered panels to display (only the ones
   *  matching the selected PO organ). Falls back to the trait's full panel
   *  list when not present (i.e., for user-checked traits). */
  autoPanelOverrides?: Map<string, string[]>;
  /** When the user has selected an organ in the PO legend, this is its label.
   *  Shown in the panel header as context. */
  organContext?: string | null;
  traitIndex: TraitInfo[];
  topN?: number;
  /** Current map color mode + setter, so an OG detail card can toggle the map
   *  to color-by-this-OG's-expression (per-cluster mean) and back. */
  colorMode: ColorMode;
  setColorMode: (m: ColorMode) => void;
  /** Open the coexpression panel for an OG (gene families that covary with it
   *  across the 64 tissue states). */
  onCoexpr?: (ogId: string) => void;
}

type Kind = "canonical" | "top" | "unique" | "tissue_matched";

const KIND_DESCRIPTIONS: Record<Kind, string> = {
  canonical:
    "OGs from the full DE whose eggNOG description matches one of the trait's expected gene families (curated list from the literature).",
  top: "Top OGs by log2FC from the full trait DE (FDR<0.01). Includes whatever the data ranks highest, annotated or not.",
  unique:
    "OGs that appear in this trait's top-200 but in no other trait's top-200 — discovery view, robust to clade confound.",
  tissue_matched:
    "Paired DE within a single tissue: POS_genera × tissue vs NEG_genera × same tissue. Removes clade- and organ-confounds that dominate the genus-level DE.",
};

const KIND_LABELS: Record<Kind, string> = {
  canonical: "canonical",
  top: "top by log2FC",
  unique: "trait-unique",
  tissue_matched: "tissue-matched",
};

export function MarkersPanel({
  selectedTraits,
  autoTraits,
  autoPanelOverrides,
  organContext,
  traitIndex,
  colorMode,
  setColorMode,
  onCoexpr,
}: Props) {
  const [panels, setPanels] = useState<Record<string, PanelTriple>>({});
  const [tissuePanels, setTissuePanels] = useState<Record<string, TissueMatchedPanel | null>>({});
  const [selectedTissue, setSelectedTissue] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [kind, setKind] = useState<Kind>("canonical");
  const [expandedOg, setExpandedOg] = useState<string | null>(null);
  const [topN, setTopN] = useState<number>(50);
  const [collapsed, setCollapsed] = useState<boolean>(false);

  // For traits with tissue-matched panels, seed default tissue selection when
  // the trait is first selected. User can override via the dropdown.
  useEffect(() => {
    setSelectedTissue((prev) => {
      const next = { ...prev };
      for (const tid of selectedTraits) {
        if (next[tid]) continue;
        const info = traitIndex.find((t) => t.id === tid);
        if (info?.tissue_matched) next[tid] = info.tissue_matched.default;
      }
      return next;
    });
  }, [selectedTraits, traitIndex]);

  // Fetch tissue-matched panels when the tissue tab is active, for the
  // currently-selected (trait, tissue) pairs that aren't yet cached.
  useEffect(() => {
    if (kind !== "tissue_matched") return;
    for (const tid of selectedTraits) {
      const tissue = selectedTissue[tid];
      if (!tissue) continue;
      const key = `${tid}:${tissue}`;
      if (key in tissuePanels) continue;
      // Mark as loading sentinel so we don't fire duplicate requests.
      setTissuePanels((cur) => ({ ...cur, [key]: null }));
      fetchTissueMatchedPanel(tid, tissue).then((p) => {
        setTissuePanels((cur) => ({ ...cur, [key]: p }));
      });
    }
  }, [kind, selectedTraits, selectedTissue]);

  const toggleExpand = (key: string) => {
    setExpandedOg((cur) => (cur === key ? null : key));
  };

  // Remember the last non-OG color mode so toggling OG-coloring off restores it.
  const prevColorMode = useRef<ColorMode>({ kind: "category", column: "po_bucket" });
  useEffect(() => {
    if (colorMode.kind !== "og_expr") prevColorMode.current = colorMode;
  }, [colorMode]);

  /** Toggle: paint the whole map by this OG's per-cluster mean expression. */
  const ColorByOgButton = ({ ogId }: { ogId: string }) => {
    const active = colorMode.kind === "og_expr" && colorMode.ogId === ogId;
    return (
      <button
        className={`og-color-btn ${active ? "active" : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          setColorMode(active ? prevColorMode.current : { kind: "og_expr", ogId });
        }}
        title="Color the map by this OG's expression (per-cluster mean over the k=64 tissue states)"
      >
        {active ? "■ coloring map" : "▸ color map by expression"}
      </button>
    );
  };

  /** Open the coexpression panel for this OG. */
  const CoexprButton = ({ ogId }: { ogId: string }) =>
    onCoexpr ? (
      <button
        className="og-coexpr-btn"
        onClick={(e) => { e.stopPropagation(); onCoexpr(ogId); }}
        title="Gene families coexpressed with this one (across the 64 tissue states)"
      >⇄ coexpressed</button>
    ) : null;

  useEffect(() => {
    if (selectedTraits.length === 0) {
      setPanels({});
      return;
    }
    const wantedPanelIds = new Set<string>();
    for (const tid of selectedTraits) {
      const info = traitIndex.find((t) => t.id === tid);
      if (!info) continue;
      const ids =
        info.panels && info.panels.length > 0 ? info.panels : [tid];
      for (const p of ids) wantedPanelIds.add(p);
    }
    if (wantedPanelIds.size === 0) {
      setPanels({});
      return;
    }
    setLoading(true);
    fetchMarkersAll([...wantedPanelIds])
      .then((p) => setPanels(p))
      .finally(() => setLoading(false));
  }, [selectedTraits, traitIndex]);

  if (selectedTraits.length === 0) return null;

  return (
    <aside className={`markers-panel ${collapsed ? "collapsed" : ""}`}>
      <div className="markers-header">
        <div
          className="panel-foldhead"
          onClick={() => setCollapsed((c) => !c)}
          title={collapsed ? "click to expand" : "click to collapse"}
        >
          <h3>Trait-specific gene families</h3>
          <span className="panel-fold-chevron">{collapsed ? "▸ show" : "▾ hide"}</span>
        </div>
        {!collapsed && (
          <p className="muted small">Precomputed panels use the original atlas analysis.</p>
        )}
        {organContext && autoTraits && autoTraits.size > 0 && (
          <p className="muted small organ-context">
            showing {autoTraits.size} trait{autoTraits.size === 1 ? "" : "s"} matching
            organ <strong>{organContext}</strong>
          </p>
        )}
        {organContext && autoTraits && autoTraits.size === 0 && selectedTraits.length === 0 && (
          <p className="muted small organ-context">
            no curated traits match organ <strong>{organContext}</strong>;
            tick a trait in the sidebar to see its gene families
          </p>
        )}
        <div className="kind-toggle">
          {(Object.keys(KIND_LABELS) as Kind[]).map((k) => (
            <button
              key={k}
              className={kind === k ? "active" : ""}
              onClick={() => setKind(k)}
              title={KIND_DESCRIPTIONS[k]}
            >
              {KIND_LABELS[k]}
            </button>
          ))}
        </div>
        <p className="muted small">{KIND_DESCRIPTIONS[kind]}</p>
        <div className="topn-row">
          <span className="muted small">show top</span>
          {[25, 50, 100, 200].map((n) => (
            <button
              key={n}
              className={`topn-pill ${topN === n ? "active" : ""}`}
              onClick={() => setTopN(n)}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
      {loading && <p className="muted small">loading…</p>}
      {selectedTraits.map((tid, traitIdx) => {
        const info = traitIndex.find((t) => t.id === tid);
        const isAuto = autoTraits?.has(tid) ?? false;
        const swatch = TRAIT_PALETTE[traitIdx % TRAIT_PALETTE.length];

        // Tissue-matched view: one block per trait with a tissue dropdown.
        if (kind === "tissue_matched") {
          const tm = info?.tissue_matched;
          if (!tm) {
            return (
              <div key={tid} className="marker-block">
                <div className="marker-block-title">
                  <span className="swatch" style={{ background: swatch, borderColor: swatch }} />
                  <strong>{tid}</strong>
                  <span className="muted small">· tissue-matched DE</span>
                </div>
                <p className="muted small">
                  No tissue-matched DE for this trait — fewer than 50 POS or
                  NEG samples in every candidate tissue.
                </p>
              </div>
            );
          }
          const tissue = selectedTissue[tid] ?? tm.default;
          const key = `${tid}:${tissue}`;
          const panel = tissuePanels[key];
          const isLoading = !(key in tissuePanels) || panel === null;
          // Pick which sub-list to show: prefer canonical if non-empty, else top.
          const showCanonical = (panel?.canonical?.length ?? 0) > 0;
          const markers: Marker[] = (showCanonical ? panel!.canonical : (panel?.top ?? [])).slice(0, topN);
          const pidLabel = `${tid} @ ${tissue}`;
          return (
            <div key={tid} className={`marker-block ${isAuto ? "auto" : ""}`}>
              <div className="marker-block-title">
                <span className="swatch" style={{ background: swatch, borderColor: swatch }} />
                <strong>{tid}</strong>
                <span className="muted small">· paired DE within tissue</span>
                <span className="muted small" style={{ marginLeft: "auto" }}>
                  {panel ? `${panel.n_pos.toLocaleString()} POS · ${panel.n_neg.toLocaleString()} NEG` : "…"}
                </span>
              </div>
              <div className="tissue-picker">
                <span className="muted small">tissue</span>
                <select
                  value={tissue}
                  onChange={(e) =>
                    setSelectedTissue((cur) => ({ ...cur, [tid]: e.target.value }))
                  }
                >
                  {tm.tissues.map((t) => (
                    <option key={t} value={t}>
                      {t} ({tm.counts[t]?.toLocaleString() ?? "?"} samples)
                    </option>
                  ))}
                </select>
                {info?.key_organ && (
                  <span className="muted small">
                    · key organ: {info.key_organ}
                  </span>
                )}
              </div>
              {isLoading ? (
                <p className="muted small">loading {tissue}…</p>
              ) : markers.length === 0 ? (
                <p className="muted small">
                  No significant OGs at FDR&lt;0.01, log2FC&gt;1 in this tissue.
                </p>
              ) : (
                <>
                  <p className="muted small" style={{ marginBottom: "0.5rem" }}>
                    showing {showCanonical ? "canonical matches" : "top by log2FC"} —{" "}
                    {markers.length} OGs
                  </p>
                  <table className="marker-table">
                    <thead>
                      <tr>
                        <th>OG</th>
                        <th>log2FC</th>
                        <th>description</th>
                      </tr>
                    </thead>
                    <tbody>
                      {markers.map((m) => {
                        const rowKey = `${pidLabel}:${m.og_id}`;
                        const isOpen = expandedOg === rowKey;
                        const links = searchLinks(m);
                        const cogLabel = m.cog ? COG_LABELS[m.cog] : undefined;
                        return (
                          <>
                            <tr
                              key={rowKey}
                              className={`marker-row ${isOpen ? "open" : ""}`}
                              onClick={() => toggleExpand(rowKey)}
                              title="click for details"
                            >
                              <td className="og">{m.og_id}</td>
                              <td className="fc">{m.log2fc.toFixed(1)}</td>
                              <td className="desc">{m.description || <span className="muted">—</span>}</td>
                            </tr>
                            {isOpen && (
                              <tr key={rowKey + "-detail"} className="marker-detail-row">
                                <td colSpan={3}>
                                  <div className="marker-detail">
                                    {m.description && <p className="full-desc">{m.description}</p>}
                                    <dl className="stats">
                                      {m.rep_id && (
                                        <>
                                          <dt>representative</dt>
                                          <dd>
                                            <code>{m.rep_id}</code>{" "}
                                            <span className="muted">({m.rep_species})</span>
                                          </dd>
                                        </>
                                      )}
                                      {m.fdr != null && (
                                        <>
                                          <dt>FDR</dt>
                                          <dd>{m.fdr === 0 ? "0" : m.fdr.toExponential(1)}</dd>
                                        </>
                                      )}
                                      {m.prev_pos != null && m.prev_neg != null && (
                                        <>
                                          <dt>prevalence</dt>
                                          <dd>
                                            {(m.prev_pos * 100).toFixed(0)}% in POS · {(m.prev_neg * 100).toFixed(0)}% in NEG
                                          </dd>
                                        </>
                                      )}
                                      {m.cog && (
                                        <>
                                          <dt>COG</dt>
                                          <dd>
                                            <span className="cog-tag">{m.cog}</span>{" "}
                                            {cogLabel && <span className="muted">{cogLabel}</span>}
                                          </dd>
                                        </>
                                      )}
                                    </dl>
                                    <div className="search-links">
                                      {links ? (
                                        <>
                                          {links.tair && <a href={links.tair} target="_blank" rel="noreferrer">TAIR</a>}
                                          {links.uniprot && <a href={links.uniprot} target="_blank" rel="noreferrer">UniProt</a>}
                                          {links.ncbi && <a href={links.ncbi} target="_blank" rel="noreferrer">NCBI</a>}
                                          {links.ensembl && <a href={links.ensembl} target="_blank" rel="noreferrer">Ensembl Plants</a>}
                                          <a href={links.google} target="_blank" rel="noreferrer">Google</a>
                                        </>
                                      ) : (
                                        <span className="muted small no-annot">
                                          no protein representative — can't link out
                                        </span>
                                      )}
                                      <ColorByOgButton ogId={m.og_id} />
                                      <CoexprButton ogId={m.og_id} />
                                    </div>
                                    <OgContextTable ogId={m.og_id} excludePanel={pidLabel} />
                                  </div>
                                </td>
                              </tr>
                            )}
                          </>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              )}
            </div>
          );
        }

        // Auto-derived traits: only render panels matching the selected organ.
        // User-checked traits: render all panels for the trait.
        const panelIds =
          isAuto && autoPanelOverrides?.get(tid)
            ? autoPanelOverrides.get(tid)!
            : (info?.panels && info.panels.length > 0 ? info.panels : [tid]);
        return panelIds.map((pid) => {
          const triple = panels[pid];
          const markers: Marker[] = (triple?.[kind] ?? []).slice(0, topN);
          const swatch = TRAIT_PALETTE[traitIdx % TRAIT_PALETTE.length];
          const panelKind =
            pid.startsWith("paired_") ? "paired-clade DE"
            : pid.includes("_vs_") ? "tissue DE"
            : "genus-level DE";
          return (
            <div key={pid} className={`marker-block ${isAuto ? "auto" : ""}`}>
              <div className="marker-block-title">
                <span className="swatch" style={{ background: swatch, borderColor: swatch }} />
                <strong>{pid}</strong>
                <span className="muted small">· {panelKind}</span>
                {isAuto && (
                  <span className="auto-tag" title="auto-derived from selected PO organ">
                    from organ
                  </span>
                )}
                <span className="muted small" style={{ marginLeft: "auto" }}>{markers.length}</span>
              </div>
              {info?.expected_gene_families && kind === "canonical" && (
                <p className="muted small expected">
                  expected: {info.expected_gene_families}
                </p>
              )}
              {markers.length === 0 ? (
                <p className="muted small">
                  {kind === "canonical"
                    ? "No description matched the expected gene families (signal may be in unannotated OGs — try top by log2FC)."
                    : kind === "unique"
                    ? "No trait-unique panel (signal is clade-confounded)."
                    : "No DE results."}
                </p>
              ) : (
                <table className="marker-table">
                  <thead>
                    <tr>
                      <th>OG</th>
                      <th>log2FC</th>
                      <th>description</th>
                    </tr>
                  </thead>
                  <tbody>
                    {markers.map((m) => {
                      const key = `${pid}:${m.og_id}`;
                      const isOpen = expandedOg === key;
                      const links = searchLinks(m);
                      const cogLabel = m.cog ? COG_LABELS[m.cog] : undefined;
                      return (
                        <>
                          <tr
                            key={key}
                            className={`marker-row ${isOpen ? "open" : ""}`}
                            onClick={() => toggleExpand(key)}
                            title="click for details"
                          >
                            <td className="og">{m.og_id}</td>
                            <td className="fc">{m.log2fc.toFixed(1)}</td>
                            <td className="desc">{m.description || <span className="muted">—</span>}</td>
                          </tr>
                          {isOpen && (
                            <tr key={key + "-detail"} className="marker-detail-row">
                              <td colSpan={3}>
                                <div className="marker-detail">
                                  {m.description && (
                                    <p className="full-desc">{m.description}</p>
                                  )}
                                  <dl className="stats">
                                    {m.rep_id && (
                                      <>
                                        <dt>representative</dt>
                                        <dd>
                                          <code>{m.rep_id}</code>{" "}
                                          <span className="muted">({m.rep_species})</span>
                                        </dd>
                                      </>
                                    )}
                                    {m.fdr != null && (
                                      <>
                                        <dt>FDR</dt>
                                        <dd>{m.fdr === 0 ? "0" : m.fdr.toExponential(1)}</dd>
                                      </>
                                    )}
                                    {m.prev_pos != null && m.prev_neg != null && (
                                      <>
                                        <dt>prevalence</dt>
                                        <dd>
                                          {(m.prev_pos * 100).toFixed(0)}% in POS · {(m.prev_neg * 100).toFixed(0)}% in NEG
                                        </dd>
                                      </>
                                    )}
                                    {m.n_pos != null && m.n_neg != null && (
                                      <>
                                        <dt>n samples</dt>
                                        <dd>{m.n_pos.toLocaleString()} POS · {m.n_neg.toLocaleString()} NEG</dd>
                                      </>
                                    )}
                                    {m.cog && (
                                      <>
                                        <dt>COG</dt>
                                        <dd>
                                          <span className="cog-tag">{m.cog}</span>{" "}
                                          {cogLabel && <span className="muted">{cogLabel}</span>}
                                        </dd>
                                      </>
                                    )}
                                  </dl>
                                  <div className="search-links">
                                    {links ? (
                                      <>
                                        {links.tair && <a href={links.tair} target="_blank" rel="noreferrer">TAIR</a>}
                                        {links.uniprot && <a href={links.uniprot} target="_blank" rel="noreferrer">UniProt</a>}
                                        {links.ncbi && <a href={links.ncbi} target="_blank" rel="noreferrer">NCBI</a>}
                                        {links.ensembl && <a href={links.ensembl} target="_blank" rel="noreferrer">Ensembl Plants</a>}
                                        <a href={links.google} target="_blank" rel="noreferrer">Google</a>
                                      </>
                                    ) : (
                                      <span className="muted small no-annot">
                                        no protein representative — can't link out
                                      </span>
                                    )}
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        navigator.clipboard?.writeText(m.og_id);
                                      }}
                                      title="copy OG ID to clipboard"
                                    >
                                      copy ID
                                    </button>
                                    <ColorByOgButton ogId={m.og_id} />
                                    <CoexprButton ogId={m.og_id} />
                                  </div>
                                  <OgContextTable ogId={m.og_id} excludePanel={pid} />
                                </div>
                              </td>
                            </tr>
                          )}
                        </>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          );
        });
      })}
    </aside>
  );
}
