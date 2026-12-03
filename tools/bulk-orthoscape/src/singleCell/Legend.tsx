import { useMemo, useState } from "react";
import { categoricalColor, cssColor, MISSING, UNMEASURED, VIRIDIS_CSS, ZERO } from "./coloring";
import type { CategoricalColumn } from "./columns";

interface CategoricalProps {
  title: string;
  column: CategoricalColumn;
  ranks: Int32Array;               // code -> colour rank
  selected: string | null;
  onSelect: (label: string | null) => void;
  missingLabel: string;
}

export function CategoricalLegend({ title, column, ranks, selected, onSelect, missingLabel }: CategoricalProps) {
  const [q, setQ] = useState("");
  const items = useMemo(() => {
    const it = column.labels.map((label, code) => ({ label, code, count: column.counts[code] }));
    it.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    return it;
  }, [column]);
  const nMissing = useMemo(() => column.codes.reduce((acc, c) => acc + (c < 0 ? 1 : 0), 0), [column]);
  const shown = q ? items.filter((i) => i.label.toLowerCase().includes(q.toLowerCase())) : items;
  return (
    <div className="legend">
      <div className="legend-head">
        <span className="legend-title">{title}</span>
        {selected !== null && <button className="link" onClick={() => onSelect(null)}>show all</button>}
      </div>
      {items.length > 12 && (
        <input className="legend-search" type="search" placeholder={`filter ${items.length} values…`}
               value={q} onChange={(e) => setQ(e.target.value)} />
      )}
      <ul className="legend-list">
        {shown.map((it) => (
          <li key={it.label}
              className={selected === it.label ? "active" : selected !== null ? "muted" : ""}
              onClick={() => onSelect(selected === it.label ? null : it.label)}
              title="click to highlight">
            <span className="swatch" style={{ background: cssColor(categoricalColor(ranks[it.code])) }} />
            <span className="legend-label">{it.label}</span>
            <span className="legend-count">{it.count.toLocaleString()}</span>
          </li>
        ))}
        {nMissing > 0 && !q && (
          <li className="missing" title="cells without a value in this field">
            <span className="swatch" style={{ background: cssColor(MISSING) }} />
            <span className="legend-label">{missingLabel}</span>
            <span className="legend-count">{nMissing.toLocaleString()}</span>
          </li>
        )}
      </ul>
    </div>
  );
}

interface ContinuousProps {
  title: string;
  subtitle?: string;
  min: number;
  max: number;
  clipped: boolean;
  clipNote?: string;
  showZero?: boolean;
  nUnmeasured?: number;
  unmeasuredNote?: string;
  nMissing?: number;
}

export function ContinuousLegend({ title, subtitle, min, max, clipped, clipNote, showZero, nUnmeasured, unmeasuredNote, nMissing }: ContinuousProps) {
  const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toPrecision(3));
  return (
    <div className="legend">
      <div className="legend-head"><span className="legend-title">{title}</span></div>
      {subtitle && <div className="legend-sub">{subtitle}</div>}
      <div className="gradient" style={{ background: VIRIDIS_CSS }} />
      <div className="gradient-labels">
        <span>{showZero ? ">0" : fmt(min)}</span>
        <span>{clipped ? "≥ " : ""}{fmt(max)}</span>
      </div>
      {clipped && clipNote && <div className="legend-note">{clipNote}</div>}
      <ul className="legend-list static">
        {showZero && (
          <li><span className="swatch" style={{ background: cssColor(ZERO) }} />
            <span className="legend-label">measured zero</span></li>
        )}
        {!!nUnmeasured && (
          <li><span className="swatch" style={{ background: cssColor(UNMEASURED) }} />
            <span className="legend-label">not measured in this cell</span>
            <span className="legend-count">{nUnmeasured.toLocaleString()}</span></li>
        )}
        {!!nUnmeasured && unmeasuredNote && <li className="legend-note static-note">{unmeasuredNote}</li>}
        {!!nMissing && (
          <li><span className="swatch" style={{ background: cssColor(MISSING) }} />
            <span className="legend-label">missing value</span>
            <span className="legend-count">{nMissing.toLocaleString()}</span></li>
        )}
      </ul>
    </div>
  );
}
