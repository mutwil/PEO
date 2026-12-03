import { useEffect, useState } from "react";
import { fetchCell } from "./api";
import type { FieldSpec, GeneVector } from "./types";

interface Props {
  datasetId: string;
  releaseId: string;
  cellIdx: number;
  pinned: boolean;
  fields: FieldSpec[];
  gene: GeneVector | null;
  geneLabel: string | null;
  onUnpin: () => void;
}

/** Links only for identifiers whose format is unambiguous; never synthesised. */
function accessionLink(field: string, value: string): string | null {
  if (/^(library_id|source_capture)$/.test(field) && /^[SED]R[RX]\d+$/.test(value)) return `https://www.ebi.ac.uk/ena/browser/view/${value}`;
  if (field === "library_id" && /^SAM(N|EA|D)\d+$/.test(value)) return `https://www.ebi.ac.uk/biosamples/samples/${value}`;
  if (/^(sample_id|source_capture)$/.test(field) && /^GSM\d+$/.test(value)) return `https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=${value}`;
  if (field === "sample_id" && /^[SED]RS\d+$/.test(value)) return `https://www.ebi.ac.uk/ena/browser/view/${value}`;
  if (field === "source_study" && /^GSE\d+$/.test(value)) return `https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=${value}`;
  if (field === "source_study" && /^(PRJ[NED][A-Z]\d+|[SED]RP\d+)$/.test(value)) return `https://www.ebi.ac.uk/ena/browser/view/${value}`;
  return null;
}

function fmt(v: unknown, f: FieldSpec | undefined): string {
  if (v === null || v === undefined) return f?.kind === "categorical" ? "not annotated" : "missing";
  if (typeof v === "number") return Number.isInteger(v) ? v.toLocaleString() : v.toPrecision(4);
  if (typeof v === "boolean") return v ? "yes" : "no";
  return String(v);
}

const cache = new Map<string, Record<string, unknown>>();

export function CellCard({ datasetId, releaseId, cellIdx, pinned, fields, gene, geneLabel, onUnpin }: Props) {
  const key = `${releaseId}/${datasetId}/${cellIdx}`;
  const [record, setRecord] = useState<{ key: string; cell: Record<string, unknown> } | null>(null);

  useEffect(() => {
    const hit = cache.get(key);
    if (hit) return;
    const c = new AbortController();
    const t = window.setTimeout(() => {
      fetchCell(datasetId, cellIdx, c.signal).then((r) => {
        if (r.release_id !== releaseId) return;
        cache.set(key, r.cell);
        if (cache.size > 500) cache.delete(cache.keys().next().value!);
        setRecord({ key, cell: r.cell });
      }).catch(() => { /* hover moved on */ });
    }, pinned ? 0 : 120);
    return () => { window.clearTimeout(t); c.abort(); };
  }, [key, datasetId, cellIdx, releaseId, pinned]);

  const cell = cache.get(key) ?? (record?.key === key ? record.cell : null);
  return (
    <div className={`cell-card ${pinned ? "pinned" : ""}`}>
      <div className="card-head">
        <span>{pinned ? "Pinned cell" : "Cell"} #{cellIdx.toLocaleString()}</span>
        {pinned && <button className="link" onClick={onUnpin}>unpin</button>}
      </div>
      <table>
        <tbody>
          {gene && geneLabel && (
            <tr className="gene-row">
              <th>{geneLabel}</th>
              <td>{gene.valid && !gene.valid[cellIdx] ? "not measured in this species/group"
                : `${gene.values[cellIdx].toPrecision(4)} ${gene.units}`}</td>
            </tr>
          )}
          {cell && ["cell_id", ...fields.map((f) => f.name)].filter((n, i, a) => a.indexOf(n) === i && n in cell).map((name) => {
            const f = fields.find((x) => x.name === name);
            const v = cell[name];
            const s = fmt(v, f);
            const href = v != null ? accessionLink(name, String(v)) : null;
            return (
              <tr key={name}>
                <th title={f?.description}>{f?.label ?? name}</th>
                <td>{href ? <a href={href} target="_blank" rel="noreferrer noopener">{s}</a> : s}{f?.units && v != null ? ` ${f.units}` : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!cell && <div className="muted small">loading cell metadata…</div>}
    </div>
  );
}
