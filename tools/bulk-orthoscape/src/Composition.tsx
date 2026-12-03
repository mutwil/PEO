import { useMemo } from "react";
import type { Table } from "apache-arrow";

const fields = [["species", "Species"], ["study_id", "Studies"], ["po_term", "Organs (PO term)"]] as const;
type Rows = number[] | Uint32Array;
interface Group { label: string; rows: Rows }

function summarize(meta: Table, rows: Rows) {
  return fields.map(([key]) => {
    const column = meta.getChild(key);
    const counts = new Map<string, number>();
    let missing = 0;
    for (const row of rows) {
      const label = String(column?.get(row) ?? "").trim();
      if (!label || ["(none)", "nan", "unknown"].includes(label.toLowerCase())) missing++;
      else counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    const top = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)! || a.localeCompare(b)).slice(0, 5);
    return { counts, missing, top };
  });
}

export function Composition({ meta, first, second, title, overlap = 0 }: {
  meta: Table; first: Group; second?: Group; title?: string; overlap?: number;
}) {
  const a = useMemo(() => summarize(meta, first.rows), [meta, first.rows]);
  const b = useMemo(() => second && summarize(meta, second.rows), [meta, second?.rows]);
  const groups = second && b ? [{ ...first, stats: a }, { ...second, stats: b }] : [{ ...first, stats: a }];
  return <section className="cohort-composition">
    <h3>{title ?? (second ? "Group comparison" : "Selection summary")}</h3>
    <table><thead><tr><th scope="col">Measure</th>{groups.map(g => <th scope="col" key={g.label}>{g.label}</th>)}</tr></thead>
      <tbody><tr><th>Samples</th>{groups.map(g => <td key={g.label}>{g.rows.length.toLocaleString()}</td>)}</tr>
      {fields.slice(0, 2).map(([key, label], i) => <tr key={key}><th>{label}</th>{groups.map(g => <td key={g.label}>{g.stats[i].counts.size.toLocaleString()}</td>)}</tr>)}</tbody>
    </table>
    {second && <p className="small muted">{overlap.toLocaleString()} samples belong to both groups.</p>}
    {[2, 0, 1].map(i => {
      const labels = [...new Set(groups.flatMap(g => g.stats[i].top))];
      const hasMissing = groups.some(g => g.stats[i].missing);
      return <details key={i} open={i === 2 || !!second}>
        <summary>{fields[i][1]} by sample count</summary>
        <table><thead><tr><th scope="col">{fields[i][1]}</th>{groups.map(g => <th scope="col" key={g.label}>{g.label}</th>)}</tr></thead>
          <tbody>{[...labels, ...(hasMissing ? [null] : [])].map(label => <tr key={label ?? "__missing__"}>
            <th>{label ?? "Missing annotation"}</th>
            {groups.map(g => {
              const n = label === null ? g.stats[i].missing : g.stats[i].counts.get(label) ?? 0;
              return <td key={g.label}>{n.toLocaleString()} ({g.rows.length ? (100 * n / g.rows.length).toFixed(1) : "0"}%)</td>;
            })}
          </tr>)}</tbody>
        </table>
      </details>;
    })}
  </section>;
}
