import { useMemo, useState, useRef, useEffect } from "react";
import type { Table } from "apache-arrow";
import { fetchGeneSearch } from "./api";
import type { GeneSearchHit } from "./api";

interface Hit {
  index: number;
  label: string;
  field: "run_accession" | "species" | "genus" | "study_id";
}

interface Props {
  meta: Table | null;
  onJumpTo: (indices: number[], center: [number, number] | null) => void;
  /** points table to look up coords for the centroid of matched samples */
  points: Table;
  /** Pick a gene family / gene → color the map by its OG + open coexpression. */
  onPickOg?: (hit: GeneSearchHit) => void;
}

const MAX_RESULTS = 10;

export function SearchBar({ meta, onJumpTo, points, onPickOg }: Props) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [og, setOg] = useState<{ families: GeneSearchHit[]; genes: GeneSearchHit[] }>({
    families: [], genes: [],
  });
  const ref = useRef<HTMLDivElement>(null);

  // Close popup on outside click
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, []);

  // Debounced backend search for genes + gene families.
  useEffect(() => {
    const needle = q.trim();
    if (needle.length < 2) { setOg({ families: [], genes: [] }); return; }
    setOg({ families: [], genes: [] });
    let active = true;
    const t = setTimeout(() => {
      fetchGeneSearch(needle, 8)
        .then((r) => active && setOg({ families: r.families, genes: r.genes }))
        .catch(() => active && setOg({ families: [], genes: [] }));
    }, 180);
    return () => { active = false; clearTimeout(t); };
  }, [q]);

  const hits = useMemo<Hit[]>(() => {
    if (!meta || q.trim().length < 2) return [];
    const needle = q.toLowerCase().trim();
    const out: Hit[] = [];
    // Sample-id search: accessions are sample_NNNNNN (== row index), so we map
    // "sample_123" / "123" straight to that sample without shipping the column.
    const m = needle.match(/^(?:sample_)?(\d{1,6})$/);
    if (m) {
      const i = parseInt(m[1], 10);
      if (i >= 0 && i < (points?.numRows ?? 0)) {
        out.push({ index: i, label: `sample_${String(i).padStart(6, "0")}`, field: "run_accession" });
      }
    }
    for (const field of ["species", "genus", "study_id"] as const) {
      const col = meta.getChild(field);
      if (!col) continue;
      const seen = new Set<string>();
      for (let i = 0; i < col.length; i++) {
        const v = String(col.get(i) ?? "");
        if (!v || seen.has(v)) continue;
        if (v.toLowerCase().includes(needle)) {
          seen.add(v);
          out.push({ index: i, label: v, field });
          if (out.length >= MAX_RESULTS) return out;
        }
      }
    }
    return out;
  }, [q, meta]);

  const onSelect = (hit: Hit) => {
    if (!meta) return;
    setOpen(false);
    setQ(hit.label);
    if (hit.field === "run_accession") {
      const xs = points.getChild("x")!.toArray() as Float32Array;
      const ys = points.getChild("y")!.toArray() as Float32Array;
      onJumpTo([hit.index], [xs[hit.index], ys[hit.index]]);
      return;
    }
    const col = meta.getChild(hit.field)!;
    const matches: number[] = [];
    for (let i = 0; i < col.length; i++) {
      if (String(col.get(i) ?? "") === hit.label) matches.push(i);
    }
    if (matches.length === 0) return;
    const xs = points.getChild("x")!.toArray() as Float32Array;
    const ys = points.getChild("y")!.toArray() as Float32Array;
    let sx = 0, sy = 0;
    for (const i of matches) { sx += xs[i]; sy += ys[i]; }
    onJumpTo(matches, [sx / matches.length, sy / matches.length]);
  };

  const onPick = (h: GeneSearchHit) => {
    setOpen(false);
    setQ(h.og_id);
    onPickOg?.(h);
  };

  const hasOg = og.families.length > 0 || og.genes.length > 0;

  const OgRow = ({ h, tag }: { h: GeneSearchHit; tag: string }) => (
    <li
      className="search-hit og-hit"
      onMouseDown={(e) => { e.preventDefault(); onPick(h); }}
      title={`color the map by ${h.og_id} + show coexpressed families`}
    >
      <span className="hit-og">{h.query ? h.query + " → " : ""}orthogroup {h.og_id}</span>
      <span className="hit-label">
        {h.description || "Family description unavailable"}
      </span>
      <span className="hit-field">{tag}</span>
    </li>
  );

  return (
    <div ref={ref} className="search-bar">
      <input
        type="search"
        className="search-input"
        placeholder="search gene, family, species, study…"
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setActiveIdx(0); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActiveIdx((i) => Math.min(i + 1, hits.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActiveIdx((i) => Math.max(i - 1, 0)); }
          else if (e.key === "Enter" && hits[activeIdx]) { onSelect(hits[activeIdx]); }
          else if (e.key === "Escape") { setOpen(false); }
        }}
      />
      {open && (hits.length > 0 || hasOg) && (
        <ul className="search-popup">
          {hasOg && <li className="search-group">Map color · mean log1p(TPM) per tissue-state cluster</li>}
          {onPickOg && og.genes.length > 0 && (
            <>
              <li className="search-group">genes</li>
              {og.genes.map((h) => <OgRow key={`gene:${h.og_id}`} h={h} tag="gene→OG" />)}
            </>
          )}
          {onPickOg && og.families.length > 0 && (
            <>
              <li className="search-group">gene families</li>
              {og.families.map((h) => <OgRow key={`fam:${h.og_id}`} h={h} tag="family" />)}
            </>
          )}
          {hits.length > 0 && (
            <>
              <li className="search-group">samples</li>
              {hits.map((h, i) => (
                <li
                  key={`${h.field}:${h.label}`}
                  className={`search-hit ${i === activeIdx ? "active" : ""}`}
                  onMouseDown={(e) => { e.preventDefault(); onSelect(h); }}
                  onMouseEnter={() => setActiveIdx(i)}
                >
                  <span className="hit-label">{h.label}</span>
                  <span className="hit-field">{h.field}</span>
                </li>
              ))}
            </>
          )}
        </ul>
      )}
    </div>
  );
}
