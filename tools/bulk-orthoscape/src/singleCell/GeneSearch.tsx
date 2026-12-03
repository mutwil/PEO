import { useEffect, useRef, useState } from "react";
import { searchGenes } from "./api";
import type { Gene } from "./types";

interface Props {
  datasetId: string;
  placeholder: string;
  onPick: (g: Gene) => void;
}

export function GeneSearch({ datasetId, placeholder, onPick }: Props) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Gene[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const ctrl = useRef<AbortController | null>(null);

  useEffect(() => {
    ctrl.current?.abort();
    const term = q.trim();
    if (!term) return;
    const c = new AbortController();
    ctrl.current = c;
    const t = window.setTimeout(() => {
      searchGenes(datasetId, term, c.signal)
        .then((r) => { setResults(r); setError(null); setOpen(true); })
        .catch((e) => { if (e.name !== "AbortError") setError(String(e.message ?? e)); });
    }, 200);
    return () => { window.clearTimeout(t); c.abort(); };
  }, [q, datasetId]);

  return (
    <div className="search-bar gene-search">
      <input
        type="search"
        className="search-input"
        value={q}
        placeholder={placeholder}
        onChange={(e) => { setQ(e.target.value); if (!e.target.value.trim()) { setResults([]); setOpen(false); } }}
        onFocus={() => results.length && setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results.length) { onPick(results[0]); setOpen(false); }
          if (e.key === "Escape") setOpen(false);
        }}
      />
      {error && <div className="error small">{error}</div>}
      {open && q.trim() && (
        <ul className="gene-results">
          {results.length === 0 && <li className="muted">no matching gene in this dataset</li>}
          {results.map((g) => (
            <li key={g.feature_id} onMouseDown={() => { onPick(g); setOpen(false); }}>
              <b>{g.symbol ?? g.gene_id}</b>
              {g.matched_member && <span className="tag"> via {g.matched_member}</span>}
              <span className="muted"> {g.symbol ? g.gene_id : ""}{g.description ? ` ${g.description}` : g.biotype ? ` · ${g.biotype}` : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
