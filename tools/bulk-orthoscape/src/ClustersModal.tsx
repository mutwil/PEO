import { useEffect, useMemo, useState } from "react";
import { fetchClusters, type ClustersData, type Partition, type PartEntry } from "./api";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Highlight this partition's samples on the UMAP (closes the modal). */
  onShowPartition: (id: number) => void;
}

// Display order + human labels for the enrichment fields.
const FIELDS: Array<[string, string]> = [
  ["organ", "Organs"],
  ["po", "Tissue / cell type (PO)"],
  ["genus", "Genus"],
  ["species", "Species"],
  ["family", "Family"],
  ["order", "Order"],
  ["clade", "Clade"],
  ["study", "Studies"],
];

export function ClustersModal({ open, onClose, onShowPartition }: Props) {
  const [data, setData] = useState<ClustersData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"id" | "size">("size");
  const [sel, setSel] = useState<number | null>(null);
  const [rank, setRank] = useState<"prev" | "enrich">("prev");

  // Lazy-load once on first open.
  useEffect(() => {
    if (!open || data || err) return;
    fetchClusters().then(setData).catch((e) => setErr(String(e)));
  }, [open, data, err]);

  const total = useMemo(
    () => (data ? data.partitions.reduce((s, p) => s + p.n, 0) : 0),
    [data]
  );

  // One lowercased search blob per partition (all field labels).
  const blobs = useMemo(() => {
    const m = new Map<number, string>();
    if (data) for (const p of data.partitions) {
      const parts: string[] = [];
      if (p.fields) for (const k in p.fields) {
        for (const e of p.fields[k].top) parts.push(e.label);
        for (const e of p.fields[k].sig) parts.push(e.label);
      }
      m.set(p.id, parts.join(" ").toLowerCase());
    }
    return m;
  }, [data]);

  const rows = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    let r = data.partitions.filter((p) => p.n > 0);
    if (q) r = r.filter((p) => (blobs.get(p.id) ?? "").includes(q));
    r = [...r].sort((a, b) => (sort === "size" ? b.n - a.n : a.id - b.id));
    return r;
  }, [data, query, sort, blobs]);

  const selected = useMemo(
    () => data?.partitions.find((p) => p.id === sel) ?? null,
    [data, sel]
  );

  // Default selection = first row once data loads / filter changes.
  useEffect(() => {
    if (rows.length && (sel == null || !rows.some((p) => p.id === sel))) setSel(rows[0].id);
  }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  const summary = (p: Partition) => {
    const f = p.fields;
    const a = f?.organ?.top?.[0]?.label;
    const b = f?.genus?.top?.[0]?.label ?? f?.species?.top?.[0]?.label;
    return [a, b].filter(Boolean).join(" · ");
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal clusters-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Sample clusters · {data?.n_partitions ?? 250} TEA-GCN partitions</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="cl-controls">
          <input
            type="text" className="cl-search"
            placeholder="filter — organ, species, family… (e.g. root, Poaceae, Allium)"
            value={query} onChange={(e) => setQuery(e.target.value)}
          />
          <span className="muted small">sort</span>
          <button className={`mini-pill ${sort === "size" ? "active" : ""}`} onClick={() => setSort("size")}>size</button>
          <button className={`mini-pill ${sort === "id" ? "active" : ""}`} onClick={() => setSort("id")}>#</button>
          <span className="muted small cl-count">{rows.length} / {data?.partitions.length ?? 0}</span>
        </div>

        {err && <div className="cl-body"><p className="muted" style={{ padding: 16 }}>Failed to load: {err}</p></div>}
        {!data && !err && <div className="cl-body"><p className="muted" style={{ padding: 16 }}>Loading partition annotations…</p></div>}

        {data && (
          <div className="cl-body">
            <div className="cl-list">
              {rows.map((p) => (
                <div key={p.id}
                  className={`cl-row ${p.id === sel ? "active" : ""}`}
                  onClick={() => setSel(p.id)}>
                  <div className="cl-row-head">
                    <span className="cl-id">#{p.id}</span>
                    <span className="cl-n">{p.n.toLocaleString()}</span>
                  </div>
                  <div className="cl-row-sum" title={summary(p)}>{summary(p) || "—"}</div>
                </div>
              ))}
            </div>

            <div className="cl-detail">
              {selected && (
                <>
                  <div className="cl-detail-head">
                    <div>
                      <span className="cl-id big">partition #{selected.id}</span>
                      <span className="muted small">
                        {" "}{selected.n.toLocaleString()} samples · {total ? ((100 * selected.n) / total).toFixed(2) : "?"}% of corpus
                      </span>
                    </div>
                    <button className="cl-show" onClick={() => { onShowPartition(selected.id); onClose(); }}>
                      ◎ show on map
                    </button>
                  </div>

                  <div className="cl-rank">
                    <span className="muted small">rank by</span>
                    <button className={`mini-pill ${rank === "prev" ? "active" : ""}`} onClick={() => setRank("prev")}>prevalence</button>
                    <button className={`mini-pill ${rank === "enrich" ? "active" : ""}`} onClick={() => setRank("enrich")}>enrichment</button>
                  </div>

                  <div className="cl-fields">
                    {FIELDS.map(([key, label]) => {
                      const fld = selected.fields?.[key];
                      const list: PartEntry[] = (rank === "enrich" ? fld?.sig : fld?.top) ?? [];
                      return (
                        <div key={key} className="cl-field">
                          <h4>{label}</h4>
                          {list.length === 0 ? (
                            <div className="muted small cl-empty">— not resolved —</div>
                          ) : (
                            list.map((e) => (
                              <div key={e.label} className="cl-bar-row" title={`${e.n.toLocaleString()} samples · ${e.fold}× enriched vs corpus`}>
                                <span className="cl-bar-label">{e.label}</span>
                                <span className="cl-bar-track">
                                  <span className="cl-bar-fill" style={{ width: `${Math.min(100, e.pct)}%` }} />
                                </span>
                                <span className="cl-pct">{e.pct}%</span>
                                <span className={`cl-fold ${e.fold >= 5 ? "hi" : e.fold >= 2 ? "mid" : ""}`}>{e.fold}×</span>
                              </div>
                            ))
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <p className="muted small cl-foot">
                    <b>%</b> = share of this partition's samples · <b>×</b> = fold-enrichment vs the whole corpus
                    (observed ÷ expected). Family/order/clade are coarse (top-20 families only); genus &amp; species carry the fine taxonomy.
                  </p>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
