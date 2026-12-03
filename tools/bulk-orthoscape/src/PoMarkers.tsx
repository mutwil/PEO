import { useEffect, useState } from "react";
import { fetchPoMarkers } from "./api";
import type { Marker } from "./api";
import { OgContextTable } from "./OgContextTable";

// eggNOG functional category single-letter codes → human label.
// (Duplicated here for now; refactor into a shared module later if more
// components need it.)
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

function bareId(id: string): string {
  return id.replace(/[.\-]\d+$/, "");
}

function searchLinks(m: Marker): Record<string, string> | null {
  if (m.rep_id) {
    const id = bareId(m.rep_id);
    const idEnc = encodeURIComponent(id);
    const isArabidopsis = /^AT[1-5MC]G\d+/i.test(id);
    const isNcbiAccession =
      /^[A-Z]{2}_\d+/.test(id) || /^[A-Z]{3}\d{5,7}$/.test(id);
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
  poTerm: string | null;
  topN?: number;
}

export function PoMarkers({ poTerm }: Props) {
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasPanel, setHasPanel] = useState(true);
  const [expandedOg, setExpandedOg] = useState<string | null>(null);
  const [topN, setTopN] = useState<number>(50);

  useEffect(() => {
    if (!poTerm) {
      setMarkers([]);
      setHasPanel(true);
      return;
    }
    setLoading(true);
    fetchPoMarkers(poTerm)
      .then((m) => {
        setMarkers(m);
        setHasPanel(m.length > 0);
      })
      .finally(() => setLoading(false));
  }, [poTerm]);

  if (!poTerm) return null;

  return (
    <aside className="markers-panel po-markers">
      <div className="markers-header">
        <h3>
          PO-enriched gene families · <span className="po-label">{poTerm}</span>
        </h3>
        <p className="muted small">
          Top OGs upregulated in samples annotated <code>{poTerm}</code> vs the
          rest of the corpus (Mann-Whitney U, FDR &lt; 0.01, log2FC &gt; 1).
          POS samples include all PO ontology descendants of <code>{poTerm}</code>.
        </p>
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
      {!loading && !hasPanel && (
        <p className="muted small">
          No precomputed DE for "{poTerm}". (Panels exist for the 15 most
          populous PO terms; others would need an offline DE run.)
        </p>
      )}
      {markers.length > 0 && (
        <table className="marker-table">
          <thead>
            <tr>
              <th>OG</th>
              <th>log2FC</th>
              <th>description</th>
            </tr>
          </thead>
          <tbody>
            {markers.slice(0, topN).map((m) => {
              const isOpen = expandedOg === m.og_id;
              const links = searchLinks(m);
              const cogLabel = m.cog ? COG_LABELS[m.cog] : undefined;
              return (
                <>
                  <tr
                    key={m.og_id}
                    className={`marker-row ${isOpen ? "open" : ""}`}
                    onClick={() => setExpandedOg(isOpen ? null : m.og_id)}
                    title="click for details"
                  >
                    <td className="og">{m.og_id}</td>
                    <td className="fc">{m.log2fc.toFixed(1)}</td>
                    <td className="desc">{m.description || <span className="muted">—</span>}</td>
                  </tr>
                  {isOpen && (
                    <tr key={m.og_id + "-detail"} className="marker-detail-row">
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
                                  {(m.prev_pos * 100).toFixed(0)}% in {poTerm} ·{" "}
                                  {(m.prev_neg * 100).toFixed(0)}% in other organs
                                </dd>
                              </>
                            )}
                            {m.n_pos != null && m.n_neg != null && (
                              <>
                                <dt>n samples</dt>
                                <dd>{m.n_pos.toLocaleString()} {poTerm} · {m.n_neg.toLocaleString()} other</dd>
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
                          </div>
                          <OgContextTable ogId={m.og_id} excludePanel={poTerm} />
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
    </aside>
  );
}
