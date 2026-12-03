import { useEffect, useMemo, useState } from "react";
import type { TraitGroup } from "./api";
import { TRAIT_PALETTE } from "./coloring";

type Direction = "higher" | "lower";
interface GroupFile { file: number; counts: number[] }
interface Index { organs: string[]; families: [string, string][]; groups: Record<string, GroupFile> }
interface GroupData { mean: Float32Array; detected: Uint32Array; count: number }
interface Dataset { index: Index; groups: GroupData[]; scope: string }
const root = "/orthoscape/organs-v1";
let cachedIndex: Promise<Index> | undefined;

async function fetchFile(path: string, signal?: AbortSignal) {
  const response = await fetch(root + "/" + path, {signal});
  if (!response.ok) throw new Error("Family expression unavailable");
  return response;
}

function loadIndex() {
  cachedIndex ??= fetchFile("index.json").then(response => response.json()).catch(error => {
    cachedIndex = undefined;
    throw error;
  });
  return cachedIndex;
}

async function loadGroup(index: Index, group: TraitGroup, scope: string, signal: AbortSignal): Promise<GroupData> {
  const info = index.groups[group.id];
  if (!info || info.counts[0] !== group.count) throw new Error("Reviewed group has changed");
  const slot = index.organs.indexOf(scope);
  if (slot < 0) throw new Error("Unknown organ annotation");
  const count = info.counts[slot];
  if (count === 0) return {mean: new Float32Array(0), detected: new Uint32Array(0), count};
  const file = await fetchFile(info.file + "/" + slot + ".bin", signal);
  const buffer = await file.arrayBuffer();
  const n = index.families.length;
  if (buffer.byteLength !== 8 * n) throw new Error("Unexpected family file length");
  return {mean: new Float32Array(buffer, 0, n), detected: new Uint32Array(buffer, 4 * n, n), count};
}

function foldChange(first: GroupData, second: GroupData, i: number) {
  return Math.log2((first.mean[i] + 1) / (second.mean[i] + 1));
}

function download(dataset: Dataset, selected: TraitGroup[], order: number[]) {
  const [a,b] = dataset.groups;
  const header = ["orthogroup","description",...(b ? ["log2fc"] : []),
    ...selected.flatMap(g => ["mean_tpm","detected_samples","total_samples"].map(key => g.group_label + "_" + key))];
  const quote = (value: string | number) => '"' + String(value).replaceAll('"','""') + '"';
  const rows = order.map(i => [...dataset.index.families[i], ...(b ? [foldChange(a,b,i)] : []),
    ...dataset.groups.flatMap(g => [g.mean[i],g.detected[i],g.count])]);
  const csv = [header, ...rows].map(row => row.map(quote).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], {type:"text/csv;charset=utf-8"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = [selected[0].trait_id,...selected.map(g => g.group_label),dataset.scope].join("-").replace(/[^\w.-]/g,"_") + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function FamilyExpression({selected, scope}: {
  selected: TraitGroup[]; scope: string;
}) {
  const [direction, setDirection] = useState<Direction>("higher");
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    loadIndex().then(async index => {
      const groups = await Promise.all(selected.map(group => loadGroup(index,group,scope,controller.signal)));
      if (!controller.signal.aborted) setDataset({index,groups,scope});
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [selected, scope, attempt]);
  const current = dataset?.scope === scope ? dataset : null;
  const available = current && current.groups.every(group => group.count > 0);
  const ranked = useMemo(() => {
    if (!available) return [];
    const [a,b] = current.groups;
    const scores = Float64Array.from(a.mean, (v,i) => b ? foldChange(a,b,i) : v);
    const sign = direction === "higher" ? -1 : 1;
    return Array.from(scores.keys()).sort((i,j) => sign * (scores[i]-scores[j]) || i-j);
  }, [current, available, direction]);
  const pair = selected.length === 2;
  const first = selected[0].group_label;
  return <section className="family-expression">
    <h3>{selected[0].trait_id.replaceAll("_"," ")} · Family expression</h3>
    <div className="family-options">
      <span className="family-organ">{scope === "all" ? "All tissues" : scope}</span>
      {pair && <label>Families<select value={direction} onChange={e => setDirection(e.target.value as Direction)}>
        <option value="higher">Higher in {first}</option><option value="lower">Lower in {first}</option>
      </select></label>}
    </div>
    {current && <p className="family-key">{selected.map((g,i) => <span key={g.id}>
      <i aria-hidden="true" style={{background:TRAIT_PALETTE[i]}}/>{g.group_label} · {current.groups[i].count.toLocaleString()}
    </span>)}</p>}
    {available ? <>
      <div className="family-rows" tabIndex={0} aria-label="Ranked gene families">
        <table><thead><tr><th>Orthogroup</th>{pair && <th>log2FC</th>}
          {selected.map(g => <th key={g.id}>{g.group_label} TPM</th>)}
          {!pair && <th>Detected samples</th>}</tr></thead>
          <tbody>{ranked.slice(0,50).map(i => {
            const [a,b] = current.groups;
            const fc = b ? foldChange(a,b,i) : null;
            const [og,description]=current.index.families[i];
            return <tr key={og}><th scope="row">{og}<small>{description || "Unannotated family"}</small></th>
              {fc !== null && <td>{fc > 0 ? "+" : ""}{fc.toFixed(2)}</td>}
              {current.groups.map((g,j) => <td key={j}>{g.mean[i].toFixed(2)}</td>)}
              {!pair && <td>{a.detected[i].toLocaleString()}</td>}
            </tr>;
          })}</tbody>
        </table>
      </div>
      <button className="family-download" onClick={() => download(current,selected,ranked)}>
        Download {ranked.length.toLocaleString()} families (CSV)
      </button>
    </> : failed ? <p role="status">Family expression could not be loaded. <button onClick={() => setAttempt(attempt+1)}>Retry</button></p>
      : <p role="status">{current ? "This organ has no samples in at least one selected group." : "Loading family expression…"}</p>}
    <p className="small muted">{pair
      ? "log2FC compares the first group’s mean TPM with the second’s, adding 1 TPM to each mean. Sample-weighted estimates are unadjusted for species or study."
      : "Families are ranked by mean TPM. Fold change requires a reviewed comparison group."}</p>
  </section>;
}
