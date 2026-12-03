import { useEffect, useMemo, useRef, useState } from "react";
import {
  forceSimulation, forceManyBody, forceLink, forceCenter, forceCollide, forceRadial,
} from "d3-force";
import { fetchCoexprNetwork } from "./api";
import type { CoexprNetwork, NetNode } from "./api";

interface Props {
  open: boolean;
  seedOg?: string | null;
  onClose: () => void;
  onColorOg: (ogId: string) => void;
}

const COG_COLOR: Record<string, string> = {
  J: "#e6194b", A: "#e6194b", K: "#f58231", L: "#911eb4", B: "#911eb4",
  D: "#4363d8", O: "#42d4f4", M: "#3cb44b", N: "#3cb44b", T: "#ffe119",
  U: "#42d4f4", V: "#ffe119", C: "#f032e6", G: "#bfef45", E: "#bfef45",
  F: "#bfef45", H: "#bfef45", I: "#bfef45", P: "#aaffc3", Q: "#fabed4",
  R: "#9a9a9a", S: "#6a6a6a",
};
const cogColor = (c: string) => COG_COLOR[c] ?? "#6a6a6a";
const r_of = (n: any) => (n.seed ? 13 : 8);

type Layout = "force" | "radial" | "circle";
type PNode = NetNode & { x: number; y: number; fx?: number | null; fy?: number | null; _pin?: boolean };
type Hover =
  | { kind: "node"; x: number; y: number; node: PNode }
  | { kind: "edge"; x: number; y: number; edge: any }
  | null;

export function NetworkModal({ open, seedOg, onClose, onColorOg }: Props) {
  const [seeds, setSeeds] = useState<string[]>(seedOg ? [seedOg] : []);
  const [k, setK] = useState(12);
  const [layout, setLayout] = useState<Layout>("force");
  const [data, setData] = useState<CoexprNetwork | null>(null);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState(seedOg ?? "");
  const [selected, setSelected] = useState<NetNode | null>(null);
  const [hover, setHover] = useState<Hover>(null);
  const [, setTick] = useState(0);

  const wrapRef = useRef<HTMLDivElement>(null);
  const nodesRef = useRef<PNode[]>([]);
  const linksRef = useRef<any[]>([]);
  const simRef = useRef<any>(null);
  const rafRef = useRef<number | null>(null);
  const viewRef = useRef({ tx: 0, ty: 0, s: 1 });
  const [view, setView] = useState({ tx: 0, ty: 0, s: 1 });
  const dragRef = useRef<{ node: PNode; moved: boolean } | null>(null);
  const panRef = useRef<{ x: number; y: number } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [sideW, setSideW] = useState(300);
  const divDrag = useRef(false);
  const onDivDown = (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId); divDrag.current = true;
  };
  const onDivMove = (e: React.PointerEvent) => {
    if (!divDrag.current || !bodyRef.current) return;
    const r = bodyRef.current.getBoundingClientRect();
    setSideW(Math.max(200, Math.min(680, r.right - e.clientX)));
  };
  const onDivUp = () => { divDrag.current = false; };

  useEffect(() => { viewRef.current = view; }, [view]);
  useEffect(() => { if (open && seedOg) { setSeeds([seedOg]); setInput(seedOg); } }, [open, seedOg]);

  const render = () => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => { rafRef.current = null; setTick((t) => t + 1); });
  };

  useEffect(() => {
    if (!open || seeds.length === 0) { setData(null); return; }
    let live = true; setLoading(true); setSelected(null); setHover(null);
    fetchCoexprNetwork(seeds, k).then((d) => { if (live) { setData(d); setLoading(false); } });
    return () => { live = false; };
  }, [open, seeds, k]);

  const fitView = () => {
    const ns = nodesRef.current, el = wrapRef.current;
    if (!ns.length || !el) return;
    const xs = ns.map((n) => n.x), ys = ns.map((n) => n.y);
    const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
    const w = el.clientWidth, h = el.clientHeight, pad = 60;
    const s = Math.min((w - pad) / Math.max(maxx - minx, 1), (h - pad) / Math.max(maxy - miny, 1), 2.5);
    const tx = w / 2 - ((minx + maxx) / 2) * s, ty = h / 2 - ((miny + maxy) / 2) * s;
    setView({ tx, ty, s });
  };

  const applyLayout = (sim: any, nodes: PNode[], lo: Layout) => {
    ["charge", "center", "radial", "collide"].forEach((f) => sim.force(f, null));
    if (lo === "circle") {
      const others = nodes.filter((n) => !n.seed);
      others.forEach((n, i) => { const a = (2 * Math.PI * i) / Math.max(others.length, 1); n.fx = Math.cos(a) * 190; n.fy = Math.sin(a) * 190; });
      nodes.filter((n) => n.seed).forEach((n) => { n.fx = 0; n.fy = 0; });
      sim.stop(); return;
    }
    nodes.forEach((n) => { if (!n._pin) { n.fx = null; n.fy = null; } });
    sim.force("collide", forceCollide().radius((d: any) => r_of(d) + 4));
    if (lo === "force") {
      sim.force("charge", forceManyBody().strength(-260)).force("center", forceCenter(0, 0));
    } else {
      sim.force("charge", forceManyBody().strength(-70))
         .force("radial", forceRadial((d: any) => (d.seed ? 0 : 180), 0, 0).strength(0.9));
    }
  };

  // Build the simulation whenever the data changes.
  useEffect(() => {
    simRef.current?.stop();
    if (!data || data.nodes.length === 0) { nodesRef.current = []; linksRef.current = []; render(); return; }
    const nodes: PNode[] = data.nodes.map((n, i) => ({ ...n, x: Math.cos(i) * 90, y: Math.sin(i) * 90 }));
    const links = data.edges.map((e) => ({ ...e }));
    nodesRef.current = nodes; linksRef.current = links;
    const sim = forceSimulation(nodes as any)
      .force("link", forceLink(links).id((d: any) => d.og).distance((l: any) => 36 + 55 * (1 - l.pcc)).strength(0.55));
    simRef.current = sim;
    applyLayout(sim, nodes, layout);
    sim.stop();                              // settle statically; only reheat on layout change / unpin
    for (let i = 0; i < 160; i++) sim.tick();
    sim.on("tick", render);
    fitView();
    render();
    return () => { sim.stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  useEffect(() => {
    const sim = simRef.current; if (!sim || !nodesRef.current.length) return;
    applyLayout(sim, nodesRef.current, layout);
    if (layout !== "circle") sim.alpha(0.9).restart(); else render();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  const toWorld = (cx: number, cy: number): [number, number] => {
    const r = wrapRef.current!.getBoundingClientRect(); const v = viewRef.current;
    return [(cx - r.left - v.tx) / v.s, (cy - r.top - v.ty) / v.s];
  };

  const onMove = (e: React.PointerEvent) => {
    if (dragRef.current) {
      // Move only this node (set position directly, no sim reheat → others stay put).
      const [wx, wy] = toWorld(e.clientX, e.clientY);
      const n = dragRef.current.node;
      n.fx = wx; n.fy = wy; n.x = wx; n.y = wy; n._pin = true; dragRef.current.moved = true;
      render();
    } else if (panRef.current) {
      const dx = e.clientX - panRef.current.x, dy = e.clientY - panRef.current.y;
      panRef.current = { x: e.clientX, y: e.clientY };
      setView((v) => ({ ...v, tx: v.tx + dx, ty: v.ty + dy }));
    }
  };
  const onUp = () => {
    if (dragRef.current) {
      if (!dragRef.current.moved) setSelected(dragRef.current.node);
      dragRef.current = null;
    }
    panRef.current = null;
  };
  const onNodeDown = (e: React.PointerEvent, node: PNode) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    dragRef.current = { node, moved: false };
  };
  const onWheel = (e: React.WheelEvent) => {
    const r = wrapRef.current!.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const f = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    setView((v) => {
      const s = Math.max(0.2, Math.min(6, v.s * f));
      return { s, tx: mx - (mx - v.tx) * (s / v.s), ty: my - (my - v.ty) * (s / v.s) };
    });
  };

  const recenter = (og: string) => { setSeeds([og]); setSelected(null); };
  const unpin = () => { nodesRef.current.forEach((n) => { n._pin = false; n.fx = null; n.fy = null; }); simRef.current?.alpha(0.7).restart(); };

  const nodes = nodesRef.current, links = linksRef.current;
  const tf = useMemo(() => `translate(${view.tx},${view.ty}) scale(${view.s})`, [view]);

  const seed = data?.seeds?.[0];
  const pccToSeed = useMemo(() => {
    const m: Record<string, number> = {};
    if (data && seed) {
      for (const e of data.edges) {
        if (e.source === seed) m[e.target] = e.pcc;
        else if (e.target === seed) m[e.source] = e.pcc;
      }
      m[seed] = 1;
    }
    return m;
  }, [data, seed]);
  const sortedNodes = useMemo(
    () => [...(data?.nodes ?? [])].sort((a, b) => (pccToSeed[b.og] ?? -1) - (pccToSeed[a.og] ?? -1)),
    [data, pccToSeed]
  );

  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal net-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Coexpression network</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className="net-controls">
          <input type="text" placeholder="seed OG e.g. 37HE0" value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && input.trim()) setSeeds([input.trim()]); }} />
          <button onClick={() => input.trim() && setSeeds([input.trim()])}>build</button>
          <span className="muted small">layout</span>
          {(["force", "radial", "circle"] as Layout[]).map((lo) => (
            <button key={lo} className={`mini-pill ${layout === lo ? "active" : ""}`} onClick={() => setLayout(lo)}>{lo}</button>
          ))}
          <span className="muted small">nbrs</span>
          {[8, 12, 20].map((n) => (
            <button key={n} className={`mini-pill ${k === n ? "active" : ""}`} onClick={() => setK(n)}>{n}</button>
          ))}
          <button className="mini-pill" onClick={fitView} title="fit to view">fit</button>
          <button className="mini-pill" onClick={unpin} title="release dragged nodes">unpin</button>
          <span className="muted small net-legend">drag nodes · scroll = zoom · drag bg = pan · hover for info</span>
        </div>

        <div className="net-body" ref={bodyRef}>
          <div className="net-canvas" ref={wrapRef}
            onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp}
            onPointerDown={(e) => { panRef.current = { x: e.clientX, y: e.clientY }; }}
            onWheel={onWheel}>
            {loading && <p className="muted small net-status">building network…</p>}
            {!loading && data && data.nodes.length === 0 && (
              <p className="muted small net-status">seed OG not found.</p>
            )}
            <svg className="net-svg">
              <g transform={tf}>
                {links.map((l: any, i: number) => (
                  <g key={i}>
                    <line x1={l.source.x} y1={l.source.y} x2={l.target.x} y2={l.target.y}
                      stroke="transparent" strokeWidth={8} style={{ cursor: "help" }}
                      onPointerEnter={(e) => setHover({ kind: "edge", x: e.clientX, y: e.clientY, edge: l })}
                      onPointerLeave={() => setHover(null)} />
                    <line x1={l.source.x} y1={l.source.y} x2={l.target.x} y2={l.target.y}
                      stroke={l.mutual ? "#7aa7d0" : "#46506a"} strokeWidth={0.5 + 2.6 * l.pcc}
                      strokeOpacity={l.mutual ? 0.6 : 0.3} pointerEvents="none" />
                  </g>
                ))}
                {nodes.map((n) => (
                  <g key={n.og} transform={`translate(${n.x},${n.y})`} className="net-node"
                    onPointerDown={(e) => onNodeDown(e, n)}
                    onPointerEnter={(e) => setHover({ kind: "node", x: e.clientX, y: e.clientY, node: n })}
                    onPointerLeave={() => setHover(null)}>
                    <circle r={r_of(n)} fill={cogColor(n.cog)}
                      stroke={selected?.og === n.og ? "#fff" : n._pin ? "#ffd166" : n.seed ? "#cfe6ff" : "rgba(0,0,0,0.4)"}
                      strokeWidth={selected?.og === n.og ? 2.5 : (n._pin || n.seed) ? 2 : 0.8} />
                    <text y={r_of(n) + 9} textAnchor="middle" className="net-label">{n.og}</text>
                  </g>
                ))}
              </g>
            </svg>

            {hover && (
              <div className="net-tip" style={{ left: (hover.x - (wrapRef.current?.getBoundingClientRect().left ?? 0)) + 12, top: (hover.y - (wrapRef.current?.getBoundingClientRect().top ?? 0)) + 12 }}>
                {hover.kind === "node" ? (
                  <>
                    <div className="tip-og">{hover.node.og}{hover.node.seed && " · seed"}</div>
                    <div>{hover.node.label}</div>
                    <div className="muted small">{hover.node.cog ? `COG ${hover.node.cog}` : "no COG"}{hover.node.prevalence != null ? ` · ${(hover.node.prevalence * 100).toFixed(0)}% prevalence` : ""}</div>
                  </>
                ) : (
                  <>
                    <div className="tip-og">{hover.edge.source.og} ↔ {hover.edge.target.og}</div>
                    <div className="muted small">PCC {hover.edge.pcc.toFixed(2)} · score {hover.edge.weight.toFixed(2)} · {hover.edge.mutual ? "mutual" : "one-way"}</div>
                    {(() => {
                      const e: any = hover.edge;
                      const clean = (s: string) => (s || "").replace(/\s*\(\d+\)\s*$/, "");
                      const all = (e.clusters || []);
                      const SHOW = 18;
                      const list = all.slice(0, SHOW).map((c: any) => (
                        <div key={c.p} className="tip-cl">
                          <span className="tip-r">{c.r.toFixed(2)}</span> {clean(c.organ) || "?"}
                          {c.family && c.family !== "mixed" ? ` · ${clean(c.family)}` : ""}
                          {c.order && c.order !== "mixed" && clean(c.order) !== clean(c.family) ? ` · ${clean(c.order)}` : ""}
                        </div>
                      ));
                      const more = all.length > SHOW
                        ? <div className="tip-cl muted small">+{all.length - SHOW} more</div> : null;
                      if (e.active_count != null && e.n_partitions) {
                        if (e.active_count >= e.n_partitions * 0.5)
                          return <div className="tip-clusters"><div className="muted small">conserved — co-expressed in {e.active_count}/{e.n_partitions} clusters</div></div>;
                        if (e.active_count > 0)
                          return <div className="tip-clusters"><div className="muted small">condition-specific — active in {e.active_count}/{e.n_partitions} clusters:</div>{list}{more}</div>;
                        return <div className="tip-clusters"><div className="muted small">strongest in:</div>{list}{more}</div>;
                      }
                      return list.length ? <div className="tip-clusters"><div className="muted small">active in clusters:</div>{list}{more}</div> : null;
                    })()}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="net-divider" title="drag to resize"
            onPointerDown={onDivDown} onPointerMove={onDivMove} onPointerUp={onDivUp} />
          <div className="net-side" style={{ flex: `0 0 ${sideW}px`, width: sideW }}>
            {selected && (
              <div className="net-sel">
                <div className="net-sel-og">{selected.og}{selected.seed && <span className="muted small"> · seed</span>}</div>
                <p className="net-sel-desc">{selected.label}</p>
                <p className="muted small">{selected.cog ? `COG ${selected.cog}` : "no COG"}{selected.prevalence != null ? ` · ${(selected.prevalence * 100).toFixed(0)}% prevalence` : ""}</p>
                <div className="net-sel-actions">
                  <button onClick={() => recenter(selected.og)}>↻ re-center here</button>
                  <button onClick={() => onColorOg(selected.og)}>▸ color map</button>
                </div>
              </div>
            )}
            <div className="net-nodelist">
              <h5>Families ({sortedNodes.length}) <span className="muted small">· PCC to {seed ?? "seed"}</span></h5>
              <ul>
                {sortedNodes.map((n) => (
                  <li key={n.og} className={selected?.og === n.og ? "sel" : ""}
                    onClick={() => setSelected(n)} title={n.label}>
                    <span className="nl-dot" style={{ background: cogColor(n.cog) }} />
                    <span className="nl-og">{n.og}</span>
                    <span className="nl-pcc">{n.og === seed ? "—" : pccToSeed[n.og] != null ? pccToSeed[n.og].toFixed(2) : "·"}</span>
                    <span className="nl-desc">{n.label || "—"}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
