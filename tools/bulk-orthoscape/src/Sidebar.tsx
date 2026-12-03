import { useMemo, useState } from "react";
import type { TraitGroup } from "./api";
import { TraitCompare, comparisonGroups } from "./TraitCompare";

export type ColorMode =
  | { kind: "trait" }
  | { kind: "category"; column: string }
  | { kind: "og_expr"; ogId: string };

interface Props {
  onCompare: (ids: string[]) => void;
  organ: string;
  organOptions: {shared: string[]; partial: string[]};
  onOrganChange: (organ: string) => void;
  traits: TraitGroup[];
  selectedTraits: Set<string>;
  colorMode: ColorMode;
  setColorMode: (m: ColorMode) => void;
  metaColumns: string[];
  pointSize: number;
  setPointSize: (n: number) => void;
  hoveredInfo: string | null;
  selectionCount: number;
}

const META_COLOR_BY = [
  { label: "Organ (PO 10-bucket) ★", value: "po_bucket" },
  { label: "PO term (raw, ~250)", value: "po_term" },
  { label: "Family (top-20 curated) ★", value: "family_top20" },
  { label: "Family (all)", value: "family" },
  { label: "Order (taxonomy)", value: "order" },
  { label: "Clade (taxonomy)", value: "clade" },
  { label: "Species", value: "species" },
  { label: "Genus", value: "genus" },
  { label: "Study", value: "study_id" },
  { label: "Cluster (k=64 on DANN latent)", value: "cluster" },
];

const QUALITY_TITLE: Record<string, string> = {
  clean: "≥50% of top-200 OGs unique to this trait — DE recovers real trait biology",
  mixed: "25–50% unique — partial clade-confound; treat marker list with care",
  confounded: "<25% unique — DE mostly recovers the clade signal (positive samples are a sizable subset of the corpus). The expected gene families may not appear in the top markers.",
  unknown: "specificity not computed for this trait",
};

export function Sidebar(props: Props) {
  const {
    traits, selectedTraits,
    colorMode, setColorMode,
    pointSize, setPointSize,
    hoveredInfo, selectionCount,
  } = props;
  const [sortMode, setSortMode] = useState<"count" | "quality">("quality");
  const [hideConfounded, setHideConfounded] = useState(false);
  const [ogInput, setOgInput] = useState(
    colorMode.kind === "og_expr" ? colorMode.ogId : ""
  );

  const byTrait = useMemo(() => {
    const groups = new Map<string, TraitGroup[]>();
    for (const group of traits) {
      const entries = groups.get(group.trait_id) ?? [];
      entries.push(group);
      groups.set(group.trait_id, entries);
    }
    return groups;
  }, [traits]);
  const activeTrait = traits.find(group => selectedTraits.has(group.id))?.trait_id;
  const qualityOrder: Record<string, number> = { clean: 0, mixed: 1, unknown: 2, confounded: 3 };
  const sortedTraits = [...byTrait.values()]
    .map(groups => groups.find(group => group.id === group.trait_id) ?? groups[0])
    .filter(t => !hideConfounded || t.quality !== "confounded" || t.trait_id === activeTrait)
    .sort((a, b) => {
      if (sortMode === "quality") {
        const dq = (qualityOrder[a.quality ?? "unknown"] ?? 9) - (qualityOrder[b.quality ?? "unknown"] ?? 9);
        if (dq !== 0) return dq;
        // within quality bucket, higher specificity first, then sample count
        const sa = a.specificity ?? -1, sb = b.specificity ?? -1;
        if (sa !== sb) return sb - sa;
      }
      return b.count - a.count;
    });

  return (
    <aside className="sidebar">
      <p className="muted">DANN v9 · 630k samples · 10,000+ species</p>

      <section>
        <h3>Color by</h3>
        <div className="color-mode">
          {META_COLOR_BY.map((m) => (
            <label key={m.value}>
              <input
                type="radio"
                checked={colorMode.kind === "category" && colorMode.column === m.value}
                onChange={() => setColorMode({ kind: "category", column: m.value })}
              />
              <span>{m.label}</span>
            </label>
          ))}
          <label>
            <input
              type="radio"
              checked={colorMode.kind === "trait"}
              onChange={() => setColorMode({ kind: "trait" })}
              disabled={selectedTraits.size === 0}
            />
            <span>Selected trait</span>
          </label>
          <label>
            <input
              type="radio"
              checked={colorMode.kind === "og_expr"}
              onChange={() => setColorMode({ kind: "og_expr", ogId: ogInput.trim() })}
            />
            <span>OG expression ★</span>
          </label>
        </div>
        {colorMode.kind === "og_expr" && (
          <div className="og-expr-input">
            <input
              type="text"
              placeholder="OG id e.g. 37HVN"
              value={ogInput}
              onChange={(e) => setOgInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") setColorMode({ kind: "og_expr", ogId: ogInput.trim() }); }}
            />
            <button onClick={() => setColorMode({ kind: "og_expr", ogId: ogInput.trim() })}>color</button>
            <p className="muted small">per-cluster mean expression (K=64 tissue-states)</p>
          </div>
        )}
      </section>

      <section>
        <h3>Traits ({sortedTraits.length}/{byTrait.size})</h3>
        <div className="trait-controls">
          <span className="muted small">sort:</span>
          <button
            className={`mini-pill ${sortMode === "quality" ? "active" : ""}`}
            onClick={() => setSortMode("quality")}
            title="cleanest traits first (highest specificity)"
          >quality</button>
          <button
            className={`mini-pill ${sortMode === "count" ? "active" : ""}`}
            onClick={() => setSortMode("count")}
            title="largest sample count first"
          >count</button>
          <label className="trait-toggle" title="hide traits flagged as clade-confounded">
            <input type="checkbox" checked={hideConfounded} onChange={(e) => setHideConfounded(e.target.checked)} />
            <span>hide confounded</span>
          </label>
        </div>
        <p className="muted small">Select a trait to see its reviewed groups. Gray points fall outside the selected groups.</p>
        {activeTrait && colorMode.kind === "trait" &&
          <>
            <label className="comparison-organ">Comparison organ
              <select value={props.organ} onChange={event => props.onOrganChange(event.target.value)}>
                <option value="all">All tissues</option>
                {props.organOptions.partial.length ? <>
                  <optgroup label="In both groups">{props.organOptions.shared.map(name => <option key={name}>{name}</option>)}</optgroup>
                  <optgroup label="In one group only">{props.organOptions.partial.map(name => <option key={name}>{name}</option>)}</optgroup>
                </> : props.organOptions.shared.map(name => <option key={name}>{name}</option>)}
                {props.organ !== "all" && !props.organOptions.shared.includes(props.organ) && !props.organOptions.partial.includes(props.organ) &&
                  <option value={props.organ}>{props.organ} (no matching samples)</option>}
              </select>
            </label>
            <TraitCompare groups={byTrait.get(activeTrait)!} selected={selectedTraits} apply={props.onCompare} />
          </>}
        <ul className="trait-list">
          {sortedTraits.map(t => {
            const quality = t.quality ?? "unknown";
            const groups = byTrait.get(t.trait_id)!;
            return <li key={t.trait_id}>
              <button type="button" className="trait-choice"
                aria-label={t.trait_id.replaceAll("_", " ")} aria-description={t.name + ". " + quality}
                aria-pressed={t.trait_id === activeTrait && colorMode.kind === "trait"}
                title={t.name}
                onClick={() => props.onCompare(comparisonGroups(groups).map(group => group.id))}>
                <span className={`q-dot q-${quality}`} title={QUALITY_TITLE[quality]} />
                <span>{t.trait_id.replaceAll("_", " ")}</span>
              </button>
            </li>;
          })}
        </ul>
      </section>

      <section>
        <h3>Display</h3>
        <label className="slider-row">
          <span>Point size</span>
          <input
            type="range"
            min={0.5}
            max={6}
            step={0.5}
            value={pointSize}
            onChange={(e) => setPointSize(parseFloat(e.target.value))}
          />
          <span className="muted small">{pointSize}px</span>
        </label>
      </section>

      <section className="footer">
        <p className="small muted">Gene signature scoring is unavailable in this atlas release.</p>
        <p className="muted small">Hover: {hoveredInfo ?? "—"}</p>
        <p className="muted small">Unique trait matches: {selectionCount.toLocaleString()}</p>
      </section>
    </aside>
  );
}
