import { Composition } from "./Composition";
import type { Table } from "apache-arrow";

interface Props {
  meta: Table | null;
  selection: number[];
  onClear: () => void;
  onSaveAsA?: () => void;
  onSaveAsB?: () => void;
  hasA?: boolean;
  hasB?: boolean;
}

function downloadTsv(meta: Table, selection: number[]) {
  const sp = meta.getChild("species");
  const po = meta.getChild("po_term");
  const st = meta.getChild("study_id");
  const lines = ["run_accession\tspecies\tpo_term\tstudy_id"];
  for (const i of selection) {
    lines.push([
      `sample_${String(i).padStart(6, "0")}`, // run_accession == row index
      String(sp?.get(i) ?? ""),
      String(po?.get(i) ?? ""),
      String(st?.get(i) ?? ""),
    ].join("\t"));
  }
  const blob = new Blob([lines.join("\n") + "\n"], { type: "text/tab-separated-values" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `selection_${selection.length}_samples.tsv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function SelectionPanel({ meta, selection, onClear, onSaveAsA, onSaveAsB, hasA, hasB }: Props) {


  if (!meta || selection.length === 0) return null;

  const total = meta.numRows;
  const pct = ((selection.length / total) * 100).toFixed(1);

  return (
    <aside className="markers-panel selection-panel">
      <div className="markers-header">
        <h3>Selection</h3>
        <p className="muted small">
          <strong>{selection.length.toLocaleString()}</strong> samples ({pct}% of corpus)
        </p>
        <div className="selection-actions">
          <button className="selection-action primary" onClick={() => downloadTsv(meta, selection)}>
            Download TSV
          </button>
          <button
            className="selection-action"
            title="Export a reproducible Atlas View bundle (manifest + atlas-version hashes + samples)"
            onClick={async () => {
              try {
                const { exportView } = await import("./api");
                await exportView({
                  view_type: "selection",
                  title: `Selection of ${selection.length} samples`,
                  url_hash: window.location.hash || "",
                  sample_indices: selection,
                });
              } catch (e) { console.error(e); alert("export failed: " + e); }
            }}
          >
            ⤓ cite/export
          </button>
          {onSaveAsA && (
            <button className="selection-action ab-save a" onClick={onSaveAsA}>
              {hasA ? "Replace A" : "Save as A"}
            </button>
          )}
          {onSaveAsB && (
            <button className="selection-action ab-save b" onClick={onSaveAsB}>
              {hasB ? "Replace B" : "Save as B"}
            </button>
          )}
          <button className="selection-action" onClick={onClear}>
            Clear
          </button>
        </div>
      </div>

      <Composition meta={meta} first={{ label: "Map selection", rows: selection }} />
    </aside>
  );
}
