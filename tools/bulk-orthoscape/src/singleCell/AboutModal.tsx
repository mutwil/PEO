import type { Manifest, Ready } from "./types";

interface Props {
  manifest: Manifest;
  ready: Ready | null;
  onClose: () => void;
}

function Value({ v }: { v: unknown }) {
  if (v === null || v === undefined) return <>–</>;
  if (typeof v === "object") return <pre>{JSON.stringify(v, null, 2)}</pre>;
  return <>{String(v)}</>;
}

export function AboutModal({ manifest: m, ready, onClose }: Props) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{m.title}</h2>
          <button className="link" onClick={onClose}>close</button>
        </div>
        {m.description && <p>{m.description}</p>}
        <h3>Citation</h3>
        <p>{m.citation?.text ?? "–"}
          {m.citation?.doi && <> <a href={`https://doi.org/${m.citation.doi}`} target="_blank" rel="noreferrer noopener">doi:{m.citation.doi}</a></>}
        </p>
        {m.citation?.processing && <p className="small">Processing: {m.citation.processing}</p>}
        <h3>Source and licence</h3>
        <table className="kv"><tbody>
          <tr><th>Source</th><td>{m.source?.provider} {m.source?.url
            ? <a href={m.source.url} target="_blank" rel="noreferrer noopener">{m.source.accession}</a> : m.source?.accession}
            {m.source?.secondary_accessions?.length ? ` (${m.source.secondary_accessions.join(", ")})` : ""}</td></tr>
          <tr><th>Licence</th><td>{m.license?.id}{m.license?.statement ? ` — ${m.license.statement}` : ""}</td></tr>
          <tr><th>Species</th><td>{m.species.map((s) => (s.taxid ? `${s.name} (taxid ${s.taxid})` : s.name)).join(", ")}</td></tr>
          <tr><th>Unit</th><td>{m.observation_unit}; {m.n_cells.toLocaleString()} cells × {m.n_features.toLocaleString()} features</td></tr>
          {m.reference && Object.entries(m.reference).map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}
        </tbody></table>
        <h3>Expression layers</h3>
        <table className="kv"><tbody>
          {m.layers.map((l) => (
            <tr key={l.id}><th>{l.label}</th><td>{l.quantity} [{l.units}]. {l.transform ? `Transform: ${l.transform}. ` : ""}
              {l.denominator ? `Denominator: ${l.denominator}. ` : ""}{l.description}</td></tr>
          ))}
          <tr><th>Coverage</th><td>{m.coverage.mode === "all"
            ? `All features measured in every cell. ${m.coverage.basis ?? ""}`
            : "Feature availability differs between coverage groups; unmeasured values are shown separately from zeros."}</td></tr>
        </tbody></table>
        <h3>Embeddings</h3>
        <ul>{m.embeddings.map((e) => <li key={e.id}><b>{e.label}</b>: {e.provenance} ({e.n_cells.toLocaleString()} cells)</li>)}</ul>
        {m.qc && (<><h3>QC</h3>
          <table className="kv"><tbody>{Object.entries(m.qc).map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody></table></>)}
        {m.provenance && (<><h3>Preparation provenance</h3>
          <table className="kv"><tbody>{Object.entries(m.provenance).filter(([k]) => k !== "source_files")
            .map(([k, v]) => <tr key={k}><th>{k}</th><td><Value v={v} /></td></tr>)}</tbody></table></>)}
        <h3>Release</h3>
        <table className="kv"><tbody>
          <tr><th>Data release</th><td>{m.release_id}</td></tr>
          <tr><th>App revision</th><td>{ready?.app_code_revision ?? "–"}</td></tr>
          <tr><th>Cell order SHA-256</th><td className="mono">{m.cell_order_sha256}</td></tr>
        </tbody></table>
        <p className="small muted">Not provided: live differential expression, cross-dataset integration,
          or single-cell coexpression networks.</p>
      </div>
    </div>
  );
}
