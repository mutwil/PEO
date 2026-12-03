import { useEffect, useMemo, useRef, useState } from "react";
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, type Simulation } from "d3-force";
import {
  fetchCoexNetwork, fetchContexts, fetchEdge,
  type Breakdown, type Contexts, type EdgeDetail, type NetEdge, type NetNode,
} from "./api";
import { categoricalColor, cssColor } from "./coloring";
import type { Manifest } from "./types";

interface Props {
  manifest: Manifest;
  seed: string;
  network: string;
  onNetwork: (id: string) => void;
  onClose: () => void;
  onPick: (featureId: string) => void;
}

const COG_COLOR: Record<string, string> = {
  J: "#e6194b", A: "#e6194b", K: "#f58231", L: "#911eb4", B: "#911eb4", D: "#4363d8", O: "#42d4f4",
  M: "#3cb44b", N: "#3cb44b", T: "#ffe119", U: "#42d4f4", V: "#ffe119", C: "#f032e6", G: "#bfef45",
  E: "#bfef45", F: "#bfef45", H: "#bfef45", I: "#bfef45", P: "#aaffc3", Q: "#fabed4", R: "#9a9a9a", S: "#6a6a6a",
};
const cogColor = (c?: string | null) => (c ? COG_COLOR[c[0]] ?? "#6a6a6a" : "#6a6a6a");

type PNode = NetNode & { x: number; y: number; fx?: number | null; fy?: number | null };
type PLink = Omit<NetEdge, "source" | "target"> & { source: PNode; target: PNode };
type EdgeColour = "strength" | "species" | "cell_type";
type Hover = { x: number; y: number; link: PLink } | null;

const edgeR = (l: PLink) => (l.context_r ?? l.r);
/** Strongest group of an edge (needs >= 2 partitions so one partition cannot decide it). */
const strongest = (rows?: Breakdown[]) => rows?.find((x) => x.n >= 2) ?? rows?.[0];

/** "Conserved" when active (r >= threshold) in at least half of the partitions measuring it,
 *  as in the bulk TEA-GCN viewer; otherwise "context-specific". */
function EdgeSummary({ l, activeR }: { l: PLink; activeR: number }) {
  const n = l.n_measured ?? l.n_partitions, act = l.active_count ?? 0;
  const conserved = n > 0 && act >= n / 2;
  const fmt = (rows?: Breakdown[], k = 4) => (rows ?? []).slice(0, k).map((x) => (
    <div key={x.name} className="tip-cl"><span className="tip-r">{x.mean_r.toFixed(2)}</span> {x.name} <span className="muted">({x.n})</span></div>
  ));
  return (
    <>
      <div className="tip-og">{l.source.gene_id} ↔ {l.target.gene_id}</div>
      <div className="muted small">
        r {l.r.toFixed(2)}{l.context_r != null ? ` · in context ${l.context_r.toFixed(2)} (${l.context_n} partitions)` : ""}
        {" · "}{l.mutual ? "mutual" : "one-way"}
      </div>
      <div className="small">{conserved
        ? `conserved — active (r ≥ ${activeR}) in ${act}/${n} partitions`
        : `context-specific — active in ${act}/${n} partitions; strongest in:`}</div>
      {!conserved && <>
        <div className="muted small">cell type</div>{fmt(l.by_cell_type)}
        <div className="muted small">species</div>{fmt(l.by_species, 3)}
      </>}
      {conserved && <div className="muted small">strongest: {strongest(l.by_cell_type)?.name ?? strongest(l.by_species)?.name}</div>}
    </>
  );
}

function Bars({ title, rows, max = 14 }: { title: string; rows: Breakdown[]; max?: number }) {
  if (!rows.length) return null;
  return (
    <div className="edge-bars">
      <div className="muted small">{title} (mean r · partitions)</div>
      {rows.slice(0, max).map((x) => (
        <div key={x.name} className="edge-bar-row" title={`${x.name}: mean r ${x.mean_r.toFixed(3)} over ${x.n} partitions, active in ${x.active}`}>
          <span className="eb-name">{x.name}</span>
          <span className="eb-bar"><span className={x.mean_r < 0 ? "neg" : ""}
            style={{ width: `${Math.min(100, Math.abs(x.mean_r) * 100)}%` }} /></span>
          <span className="eb-val">{x.mean_r.toFixed(2)} · {x.n}</span>
        </div>
      ))}
      {rows.length > max && <div className="muted tiny">+{rows.length - max} more</div>}
    </div>
  );
}

/** Force-directed view of a seed family and its top single-cell coexpression neighbours,
 *  with where each edge is strongest (species, cell type, organ, partitions). */
export function NetworkModal({ manifest, seed: initialSeed, network, onNetwork, onClose, onPick }: Props) {
  const [seed, setSeed] = useState(initialSeed);
  const [k, setK] = useState(12);
  const [context, setContext] = useState("");
  const [contexts, setContexts] = useState<Contexts | null>(null);
  const [activeR, setActiveR] = useState(0.3);
  const [colourBy, setColourBy] = useState<EdgeColour>("strength");
  const [graph, setGraph] = useState<{ nodes: PNode[]; links: PLink[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const [selected, setSelected] = useState<PNode | null>(null);
  const [edge, setEdge] = useState<{ key: string; detail: EdgeDetail | null } | null>(null);
  const [hover, setHover] = useState<Hover>(null);
  const [view, setView] = useState({ tx: 0, ty: 0, s: 1 });
  const wrapRef = useRef<HTMLDivElement>(null);
  const simRef = useRef<Simulation<PNode, undefined> | null>(null);
  const dragRef = useRef<{ node: PNode; moved: boolean } | null>(null);
  const panRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const c = new AbortController();
    fetchContexts(manifest.dataset_id, network, c.signal)
      .then((r) => { setContexts(r.contexts); setActiveR(r.active_r); })
      .catch(() => setContexts(null));
    return () => c.abort();
  }, [manifest.dataset_id, network]);

  useEffect(() => {
    const c = new AbortController();
    fetchCoexNetwork(manifest.dataset_id, [seed], network, k, context, c.signal).then((d) => {
      const nodes: PNode[] = d.nodes.map((n, i) => ({ ...n, x: Math.cos(i) * 90, y: Math.sin(i) * 90 }));
      const by = new Map(nodes.map((n) => [n.feature_id, n]));
      const links: PLink[] = d.edges.map((e) => ({ ...e, source: by.get(e.source)!, target: by.get(e.target)! }));
      simRef.current?.stop();
      const sim = forceSimulation<PNode>(nodes)
        .force("link", forceLink<PNode, PLink>(links).distance((l) => 40 + 60 * (1 - Math.max(0, edgeR(l)))).strength(0.5))
        .force("charge", forceManyBody().strength(-240))
        .force("center", forceCenter(0, 0))
        .force("collide", forceCollide(14))
        .stop();
      for (let i = 0; i < 200; i++) sim.tick();
      sim.on("tick", () => setTick((t) => t + 1));
      simRef.current = sim;
      setGraph({ nodes, links });
      setSelected(null);
      setEdge(null);
      setError(null);
      const el = wrapRef.current;
      if (el && nodes.length) {
        const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
        const w = el.clientWidth, h = el.clientHeight;
        const s = Math.min((w - 80) / Math.max(Math.max(...xs) - Math.min(...xs), 1),
                           (h - 80) / Math.max(Math.max(...ys) - Math.min(...ys), 1), 2.5);
        setView({ s, tx: w / 2 - ((Math.max(...xs) + Math.min(...xs)) / 2) * s, ty: h / 2 - ((Math.max(...ys) + Math.min(...ys)) / 2) * s });
      }
    }).catch((e) => { if (e.name !== "AbortError") { setError(String(e.message ?? e)); setGraph(null); } });
    return () => { c.abort(); simRef.current?.stop(); };
  }, [manifest.dataset_id, seed, network, k, context]);

  const openEdge = (l: PLink) => {
    const key = `${l.source.feature_id}|${l.target.feature_id}`;
    setEdge({ key, detail: null });
    setSelected(null);
    fetchEdge(manifest.dataset_id, network, l.source.feature_id, l.target.feature_id)
      .then((d) => setEdge((cur) => (cur?.key === key ? { key, detail: d } : cur)))
      .catch((e) => setError(String(e.message ?? e)));
  };

  // categorical colours for the "strongest species / cell type" edge colouring
  const groupColours = useMemo(() => {
    const counts = new Map<string, number>();
    graph?.links.forEach((l) => {
      const g = colourBy === "species" ? strongest(l.by_species)?.name : colourBy === "cell_type" ? strongest(l.by_cell_type)?.name : undefined;
      if (g) counts.set(g, (counts.get(g) ?? 0) + 1);
    });
    const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    return new Map(ordered.map(([g, n], i) => [g, { colour: cssColor(categoricalColor(i, 230)), n }]));
  }, [graph, colourBy]);
  const edgeColour = (l: PLink) => {
    if (colourBy === "strength") return l.mutual ? "#7aa7d0" : "#46506a";
    const g = colourBy === "species" ? strongest(l.by_species)?.name : strongest(l.by_cell_type)?.name;
    return (g && groupColours.get(g)?.colour) || "#46506a";
  };

  const toWorld = (cx: number, cy: number): [number, number] => {
    const r = wrapRef.current!.getBoundingClientRect();
    return [(cx - r.left - view.tx) / view.s, (cy - r.top - view.ty) / view.s];
  };
  const rToSeed = useMemo(() => {
    const m: Record<string, number> = {};
    graph?.links.forEach((l) => {
      if (l.source.feature_id === seed) m[l.target.feature_id] = edgeR(l);
      if (l.target.feature_id === seed) m[l.source.feature_id] = edgeR(l);
    });
    return m;
  }, [graph, seed]);
  const list = useMemo(() => [...(graph?.nodes ?? [])].sort((a, b) => (rToSeed[b.feature_id] ?? -2) - (rToSeed[a.feature_id] ?? -2)), [graph, rToSeed]);
  const nets = manifest.coexpression?.networks ?? [];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal net-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Single-cell coexpression network</h2>
          <button className="link" onClick={onClose}>close</button>
        </div>
        <div className="net-controls">
          <select value={network} onChange={(e) => { setContext(""); onNetwork(e.target.value); }}>
            {nets.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
          </select>
          <label className="row small">context
            <select value={context} onChange={(e) => setContext(e.target.value)} title="re-rank neighbours and re-weight edges using only these partitions">
              <option value="">all partitions</option>
              {contexts && (["cell_type", "species", "organ"] as const).map((f) => contexts[f].length > 0 && (
                <optgroup key={f} label={f === "cell_type" ? "cell type" : f}>
                  {contexts[f].map((c) => <option key={c.name} value={`${f}:${c.name}`}>{c.name} ({c.partitions})</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="row small">edge colour
            <select value={colourBy} onChange={(e) => setColourBy(e.target.value as EdgeColour)}>
              <option value="strength">strength (mutual = blue)</option>
              <option value="cell_type">strongest cell type</option>
              <option value="species">strongest species</option>
            </select>
          </label>
          <span className="muted small">neighbours</span>
          {[8, 12, 20].map((n) => (
            <button key={n} className={`mini-pill ${k === n ? "active" : ""}`} onClick={() => setK(n)}>{n}</button>
          ))}
          <span className="muted small">click an edge for where it is strongest · drag nodes · scroll to zoom</span>
        </div>
        {error && <div className="error small">{error}</div>}
        {colourBy !== "strength" && groupColours.size > 0 && (
          <div className="net-legend">
            {[...groupColours.entries()].slice(0, 14).map(([g, { colour, n }]) => (
              <span key={g}><span className="swatch" style={{ background: colour }} /> {g} ({n})</span>
            ))}
          </div>
        )}
        <div className="net-body">
          <div className="net-canvas" ref={wrapRef}
            onPointerDown={(e) => { panRef.current = { x: e.clientX, y: e.clientY }; }}
            onPointerMove={(e) => {
              if (dragRef.current) {
                const [wx, wy] = toWorld(e.clientX, e.clientY);
                const n = dragRef.current.node;
                n.fx = n.x = wx; n.fy = n.y = wy; dragRef.current.moved = true;
                setTick((t) => t + 1);
              } else if (panRef.current) {
                const dx = e.clientX - panRef.current.x, dy = e.clientY - panRef.current.y;
                panRef.current = { x: e.clientX, y: e.clientY };
                setView((v) => ({ ...v, tx: v.tx + dx, ty: v.ty + dy }));
              }
            }}
            onPointerUp={() => {
              if (dragRef.current && !dragRef.current.moved) { setSelected(dragRef.current.node); setEdge(null); }
              dragRef.current = null; panRef.current = null;
            }}
            onPointerLeave={() => { dragRef.current = null; panRef.current = null; setHover(null); }}
            onWheel={(e) => {
              const r = wrapRef.current!.getBoundingClientRect();
              const mx = e.clientX - r.left, my = e.clientY - r.top, f = e.deltaY < 0 ? 1.12 : 1 / 1.12;
              setView((v) => {
                const s = Math.max(0.2, Math.min(6, v.s * f));
                return { s, tx: mx - (mx - v.tx) * (s / v.s), ty: my - (my - v.ty) * (s / v.s) };
              });
            }}>
            <svg className="net-svg">
              <g transform={`translate(${view.tx},${view.ty}) scale(${view.s})`}>
                {graph?.links.map((l, i) => {
                  const key = `${l.source.feature_id}|${l.target.feature_id}`;
                  const rr = edgeR(l);
                  return (
                    <g key={i}>
                      <line x1={l.source.x} y1={l.source.y} x2={l.target.x} y2={l.target.y}
                        stroke={edgeColour(l)} strokeWidth={0.5 + 3.5 * Math.max(0, rr)}
                        strokeOpacity={edge?.key === key ? 1 : l.context_r === null ? 0.12 : l.mutual ? 0.7 : 0.4}
                        pointerEvents="none" />
                      <line x1={l.source.x} y1={l.source.y} x2={l.target.x} y2={l.target.y}
                        stroke="transparent" strokeWidth={9} style={{ cursor: "pointer" }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => { e.stopPropagation(); openEdge(l); }}
                        onPointerEnter={(e) => {
                          const r = wrapRef.current!.getBoundingClientRect();
                          setHover({ x: e.clientX - r.left, y: e.clientY - r.top, link: l });
                        }}
                        onPointerLeave={() => setHover(null)} />
                    </g>
                  );
                })}
                {graph?.nodes.map((n) => (
                  <g key={n.feature_id} transform={`translate(${n.x},${n.y})`} style={{ cursor: "pointer" }}
                    onPointerDown={(e) => { e.stopPropagation(); dragRef.current = { node: n, moved: false }; }}>
                    <circle r={n.seed ? 12 : 8} fill={cogColor(n.cog)}
                      stroke={selected?.feature_id === n.feature_id ? "#fff" : n.seed ? "#cfe6ff" : "rgba(0,0,0,0.4)"}
                      strokeWidth={n.seed || selected?.feature_id === n.feature_id ? 2.5 : 0.8} />
                    <text y={n.seed ? 22 : 18} textAnchor="middle" className="net-label">{n.gene_id}</text>
                    <title>{`${n.gene_id}${n.description ? ` — ${n.description}` : ""}${n.cog ? ` (COG ${n.cog})` : ""}`}</title>
                  </g>
                ))}
              </g>
            </svg>
            {hover && (
              <div className="net-tip" style={{ left: hover.x + 12, top: hover.y + 12 }}>
                <EdgeSummary l={hover.link} activeR={activeR} />
              </div>
            )}
          </div>
          <div className="net-side">
            {edge && (
              <div className="panel">
                {!edge.detail && <div className="muted small">loading edge…</div>}
                {edge.detail && (() => {
                  const d = edge.detail;
                  return (
                    <>
                      <b>{d.a.gene_id} ↔ {d.b.gene_id}</b>
                      <div className="muted tiny">{d.a.description ?? ""}<br />{d.b.description ?? ""}</div>
                      <div className="small">
                        measured in {d.n_partitions} partitions · active (r ≥ {d.active_r}) in {d.active_count} ·
                        {" "}{d.positive_share != null ? `${(100 * d.positive_share).toFixed(0)}% positive` : ""} · mean r {d.mean_r?.toFixed(2)}
                      </div>
                      <Bars title="by cell type" rows={d.by_cell_type} />
                      <Bars title="by species" rows={d.by_species} />
                      <Bars title="by organ (study-level)" rows={d.by_organ} max={8} />
                      <div className="muted small">strongest partitions</div>
                      <table className="markers">
                        <tbody>{d.top_partitions.slice(0, 12).map((p) => (
                          <tr key={p.name}><td>{p.r.toFixed(2)}</td><td>{p.study}</td><td>{p.species}</td>
                            <td>{p.cell_type ?? "all cells"}</td><td className="muted">{p.n_metacells} mc</td></tr>
                        ))}</tbody>
                      </table>
                    </>
                  );
                })()}
              </div>
            )}
            {selected && (
              <div className="panel">
                <b>{selected.gene_id}</b>
                <div className="small">{selected.description ?? "no description"}</div>
                <div className="row">
                  <button onClick={() => setSeed(selected.feature_id)}>re-centre here</button>
                  <button onClick={() => onPick(selected.feature_id)}>colour map</button>
                </div>
              </div>
            )}
            <div className="small muted">Families ({list.length}) · r to {graph?.nodes.find((n) => n.seed)?.gene_id}{context ? ` in ${context.split(":")[1]}` : ""}</div>
            <ul className="net-list">
              {list.map((n) => (
                <li key={n.feature_id} className={selected?.feature_id === n.feature_id ? "sel" : ""}
                    onClick={() => { setSelected(n); setEdge(null); }}>
                  <span className="swatch" style={{ background: cogColor(n.cog) }} />
                  <span className="nl-id">{n.gene_id}</span>
                  <span className="nl-r">{n.seed ? "seed" : rToSeed[n.feature_id] != null ? rToSeed[n.feature_id].toFixed(2) : "·"}</span>
                  <span className="nl-desc">{n.description ?? ""}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
