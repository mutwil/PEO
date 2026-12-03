import { useMemo, useState } from "react";
import type { LegendItem } from "./ScatterMap";

interface Props {
  title: string;
  items: LegendItem[];
  selected: string | null;
  onSelect: (label: string | null) => void;
  total: number;
}

function rgba([r, g, b, a]: [number, number, number, number]): string {
  return `rgba(${r},${g},${b},${a / 255})`;
}

export function Legend({ title, items, selected, onSelect, total }: Props) {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState(false);

  const filtered = useMemo(() => {
    if (!query.trim()) return items;
    const q = query.toLowerCase();
    return items.filter((it) => it.label.toLowerCase().includes(q));
  }, [items, query]);

  if (items.length === 0) return null;
  const shown = items.reduce((acc, it) => acc + it.count, 0);
  const otherCount = total - shown;
  return (
    <aside className={`legend ${collapsed ? "collapsed" : ""}`}>
      <div
        className="legend-header panel-foldhead"
        onClick={() => setCollapsed((c) => !c)}
        title={collapsed ? "click to expand" : "click to collapse"}
      >
        <span className="legend-title">{title}</span>
        <span className="panel-fold-right">
          {selected && !collapsed && (
            <button
              className="legend-clear"
              onClick={(e) => { e.stopPropagation(); onSelect(null); }}
            >show all</button>
          )}
          <span className="panel-fold-chevron">{collapsed ? "▸ show" : "▾ hide"}</span>
        </span>
      </div>
      <input
        type="search"
        className="legend-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={`filter ${items.length.toLocaleString()} entries…`}
      />
      <ul className="legend-scroll">
        {filtered.map((it) => {
          const active = selected === it.label;
          const muted = selected !== null && !active;
          return (
            <li
              key={it.label}
              className={`legend-row ${active ? "active" : ""} ${muted ? "muted" : ""}`}
              onClick={() =>
                onSelect(selected === it.label ? null : it.label)
              }
              title={`${it.label}: ${it.count.toLocaleString()} samples`}
            >
              <span
                className="swatch"
                style={{ background: rgba(it.color), borderColor: rgba(it.color) }}
              />
              <span className="legend-label">{it.label}</span>
              <span className="legend-count">{it.count.toLocaleString()}</span>
            </li>
          );
        })}
        {filtered.length === 0 && (
          <li className="legend-row other">
            <span className="muted small">no match</span>
          </li>
        )}
      </ul>
      <div className="legend-footer">
        <span className="muted small">
          {filtered.length.toLocaleString()} shown
          {otherCount > 0 && ` · ${otherCount.toLocaleString()} not in top`}
        </span>
      </div>
    </aside>
  );
}
