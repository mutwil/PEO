import { useMemo, useState, useEffect, useRef } from "react";
import DeckGL from "@deck.gl/react";
import { ScatterplotLayer, BitmapLayer } from "@deck.gl/layers";
import { HeatmapLayer } from "@deck.gl/aggregation-layers";
import { OrthographicView, OrthographicViewport } from "@deck.gl/core";
import type { Table } from "apache-arrow";
import type { RGBA } from "./coloring";
import { colorForLabelWithPalette } from "./coloring";

type Coordinates =
  | { points: Table; xs?: never; ys?: never }
  | { points?: never; xs: Float32Array; ys: Float32Array };

export interface ViewState {
  target: [number, number, number];
  zoom: number;
}

type Props = Coordinates & {
  colors?: Uint8Array;
  order?: Uint32Array | null; // sample_idx, x, y
  colorVec?: RGBA[] | null; // per-sample color [r,g,b,a]; null = uniform grey
  onHover?: (idx: number | null) => void;
  onClick?: (idx: number | null) => void;
  pointSize?: number;
  /** When set, points NOT in this set are dimmed (used during box-selection). */
  selectedSet?: Set<number> | null;
  /** Called after a shift+drag rectangle / alt+drag lasso selection completes. */
  onBoxSelect?: (indices: number[]) => void;
  /** External view-state — when null, ScatterMap auto-fits to points. */
  view?: ViewState | null;
  /** Notify parent when the user pans/zooms so the URL state stays in sync. */
  onViewChange?: (v: ViewState) => void;
  /** Render a density heatmap underneath the scatter (toggleable). */
  densityOverlay?: boolean;
  /** The "highlighted" point set drives both (a) the density heatmap layer
   *  and (b) a top scatter layer so highlighted points are drawn on top of
   *  the dimmed mass. null/undefined ⇒ heatmap is hidden and only a single
   *  scatter layer is drawn. */
  highlightIndices?: Uint32Array | number[] | null;
  /** Organ-purity overlay (Fig 1 panel c). When set, renders a BitmapLayer
   *  under the scatter showing the modal-PO colour per UMAP grid cell. */
  purityOverlay?: {
    imageUrl: string;
    bounds: { xmin: number; xmax: number; ymin: number; ymax: number };
    opacity?: number;
  } | null;
}

export function ScatterMap({
  points, xs: sourceX, ys: sourceY, colors, order, colorVec, onHover, onClick, pointSize = 2,
  selectedSet, onBoxSelect, view: externalView, onViewChange,
  densityOverlay = false, highlightIndices = null,
  purityOverlay = null,
}: Props) {
  const [view, setView] = useState({
    target: [0, 0, 0] as [number, number, number],
    zoom: 0,
  });

  // View-sync plumbing. The parent both reads our view (onViewChange → URL) and
  // can command it (externalView: reset / jump-to). Naively echoing every frame
  // back into deck's controlled viewState fights its own interpolation and
  // re-renders the whole app 60×/s → glitchy zoom. So: (1) keep deck's view
  // local + smooth, (2) notify the parent only on a trailing debounce, and
  // (3) ignore externalView updates that are just echoes of what we emitted.
  const onViewChangeRef = useRef(onViewChange);
  onViewChangeRef.current = onViewChange;
  const lastEmitted = useRef<typeof view | null>(null);
  const emitTimer = useRef<number | null>(null);
  useEffect(() => () => { if (emitTimer.current) window.clearTimeout(emitTimer.current); }, []);

  // Selection drag state — captured by an overlay div above the WebGL canvas.
  // Two modes: Shift+drag = rectangle, Alt+drag = lasso (free polygon).
  const containerRef = useRef<HTMLDivElement>(null);
  const [shiftHeld, setShiftHeld] = useState(false);
  const [altHeld, setAltHeld] = useState(false);
  const [dragStart, setDragStart] = useState<[number, number] | null>(null);
  const [dragEnd, setDragEnd] = useState<[number, number] | null>(null);
  const [lassoPts, setLassoPts] = useState<Array<[number, number]>>([]);

  useEffect(() => {
    const onKD = (e: KeyboardEvent) => {
      if (e.key === "Shift") setShiftHeld(true);
      if (e.key === "Alt") setAltHeld(true);
    };
    const onKU = (e: KeyboardEvent) => {
      if (e.key === "Shift") {
        setShiftHeld(false); setDragStart(null); setDragEnd(null);
      }
      if (e.key === "Alt") {
        setAltHeld(false); setLassoPts([]);
      }
    };
    window.addEventListener("keydown", onKD);
    window.addEventListener("keyup", onKU);
    return () => {
      window.removeEventListener("keydown", onKD);
      window.removeEventListener("keyup", onKU);
    };
  }, []);

  const xs = useMemo(() => sourceX ?? points!.getChild("x")!.toArray() as Float32Array, [points, sourceX]);
  const ys = useMemo(() => sourceY ?? points!.getChild("y")!.toArray() as Float32Array, [points, sourceY]);
  const positions = useMemo(() => {
    if (!sourceX) return null;
    const result = new Float32Array(xs.length * 2);
    for (let i = 0; i < xs.length; i++) {
      const row = order?.[i] ?? i;
      result[2 * i] = xs[row];
      result[2 * i + 1] = ys[row];
    }
    return result;
  }, [sourceX, xs, ys, order]);
  const fill = useMemo(() => {
    if (!colors || !order) return colors;
    const result = new Uint8Array(colors.length);
    for (let i = 0; i < order.length; i++) {
      const offset = order[i] * 4;
      for (let channel = 0; channel < 4; channel++) result[i * 4 + channel] = colors[offset + channel];
    }
    return result;
  }, [colors, order]);

  // Center the view on first load — but only when the parent hasn't supplied
  // an external view (e.g. from URL hash or a programmatic reset).
  useEffect(() => {
    if (externalView) {
      // Ignore our own debounced echo; only apply genuine external commands.
      if (externalView === lastEmitted.current) return;
      setView(externalView);
      return;
    }
    let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
    for (let i = 0; i < xs.length; i++) {
      if (xs[i] < minx) minx = xs[i];
      if (xs[i] > maxx) maxx = xs[i];
      if (ys[i] < miny) miny = ys[i];
      if (ys[i] > maxy) maxy = ys[i];
    }
    const cx = (minx + maxx) / 2;
    const cy = (miny + maxy) / 2;
    const span = Math.max(maxx - minx, maxy - miny);
    const z = Math.log2(800 / Math.max(span, 1));
    setView({ target: [cx, cy, 0], zoom: z });
  }, [xs, ys, externalView]);

  // Bottom scatter layer: ALL points. Highlighted points get their normal
  // color from colorVec; non-highlighted points are dimmed.
  // Top scatter layer: only the highlighted subset, drawn AFTER the bottom
  // layer so it sits on top of the dim mass.
  const highlightSet = useMemo(() => {
    if (!highlightIndices || highlightIndices.length === 0) return null;
    return new Set<number>(highlightIndices as Iterable<number>);
  }, [highlightIndices]);

  // Bottom layer: every point with its current colorVec value. colorVec
  // already handles per-mode dimming (category-filter, trait-coloring), so
  // we DO NOT re-dim here based on highlightSet — that would double-dim and
  // hide everything.  Box-select still does its own extra dim because the
  // colorVec doesn't know about it.
  const bottomLayer = useMemo(() => {
    const n = xs.length;
    if (positions && fill) {
      const rowFor = (index: number) => index < 0 ? null : order?.[index] ?? index;
      return new ScatterplotLayer({
        id: "scatter-bottom",
        data: { length: n, attributes: {
          getPosition: { value: positions, size: 2 },
          getFillColor: { value: fill, size: 4, normalized: true },
        } },
        getRadius: pointSize,
        radiusUnits: "pixels",
        pickable: true,
        onHover: (info) => onHover?.(rowFor(info.index)),
        onClick: (info) => onClick?.(rowFor(info.index)),
        updateTriggers: { getRadius: pointSize },
      });
    }
    const idxs = new Uint32Array(n);
    for (let i = 0; i < n; i++) idxs[i] = i;
    return new ScatterplotLayer<number>({
      id: "scatter-bottom",
      data: idxs,
      getPosition: (d: number) => [xs[d], ys[d], 0],
      getFillColor: (d: number) => {
        const base = colorVec ? colorVec[d] : [180, 180, 180, 100] as RGBA;
        if (selectedSet && !selectedSet.has(d)) {
          return [base[0] >> 2, base[1] >> 2, base[2] >> 2, 40] as RGBA;
        }
        return base;
      },
      getRadius: pointSize,
      radiusUnits: "pixels" as const,
      pickable: true,
      onHover: (info) => {
        if (onHover) onHover(info.index >= 0 ? info.index : null);
      },
      updateTriggers: {
        getFillColor: [colorVec, pointSize, selectedSet],
      },
    });
  }, [xs, ys, colorVec, pointSize, onHover, onClick, selectedSet, positions, fill, order]);

  // Top layer: re-draw ONLY the highlighted subset on top of the bottom
  // layer so its full-saturation colors win visually. Same radius as the
  // bottom layer, non-pickable so it doesn't fight hover events.
  const topLayer = useMemo(() => {
    if (!highlightSet) return null;
    const subset = highlightIndices instanceof Uint32Array
      ? highlightIndices
      : Uint32Array.from(highlightIndices as number[]);
    return new ScatterplotLayer<number>({
      id: "scatter-top",
      data: subset,
      getPosition: (d: number) => [xs[d], ys[d], 0],
      getFillColor: (d: number) => (colorVec ? colorVec[d] : [180, 180, 180, 220]) as RGBA,
      getRadius: pointSize,
      radiusUnits: "pixels" as const,
      pickable: false,
      updateTriggers: {
        getPosition: highlightIndices,
        getFillColor: [colorVec, pointSize],
      },
    });
  }, [xs, ys, colorVec, pointSize, highlightSet, highlightIndices]);

  // Organ-purity bitmap — the precomputed Fig 1 panel (c) as a tile under
  // the scatter. Surfaces the kingdom-wide "organ > clade" finding in the
  // live viewer.
  const purityLayer = useMemo(() => {
    if (!purityOverlay) return null;
    const b = purityOverlay.bounds;
    return new BitmapLayer({
      id: "organ-purity",
      image: purityOverlay.imageUrl,
      bounds: [b.xmin, b.ymin, b.xmax, b.ymax],
      opacity: purityOverlay.opacity ?? 0.55,
      desaturate: 0,
      transparentColor: [0, 0, 0, 0],
      pickable: false,
    });
  }, [purityOverlay]);

  // Density heatmap — restricted to the highlighted subset (drives both
  // top-scatter layer + this). Hidden when no subset is highlighted.
  const heatmapLayer = useMemo(() => {
    if (!densityOverlay) return null;
    if (!highlightIndices || highlightIndices.length === 0) return null;
    const subset = highlightIndices instanceof Uint32Array
      ? highlightIndices
      : Uint32Array.from(highlightIndices as number[]);
    return new HeatmapLayer<number>({
      id: "density",
      data: subset,
      getPosition: (d: number) => [xs[d], ys[d]],
      getWeight: 1,
      radiusPixels: 40,
      intensity: 1.5,
      threshold: 0.04,
      aggregation: "SUM",
      updateTriggers: { getPosition: highlightIndices },
    });
  }, [xs, ys, densityOverlay, highlightIndices]);

  const getRect = () => containerRef.current?.getBoundingClientRect();
  const mkViewport = (rect: DOMRect) => new OrthographicViewport({
    id: "ortho",
    width: rect.width, height: rect.height,
    target: view.target, zoom: view.zoom, flipY: false,
  });

  // BOX (rectangle) — Shift+drag
  const handleDown = (e: React.MouseEvent) => {
    const rect = getRect(); if (!rect) return;
    const lx = e.clientX - rect.left, ly = e.clientY - rect.top;
    if (shiftHeld) { setDragStart([lx, ly]); setDragEnd([lx, ly]); }
    else if (altHeld) { setLassoPts([[lx, ly]]); }
  };
  const handleMove = (e: React.MouseEvent) => {
    const rect = getRect(); if (!rect) return;
    const lx = e.clientX - rect.left, ly = e.clientY - rect.top;
    if (dragStart) setDragEnd([lx, ly]);
    else if (lassoPts.length > 0) {
      // throttle: only append if moved > 4 px
      const [px, py] = lassoPts[lassoPts.length - 1];
      if (Math.abs(lx - px) + Math.abs(ly - py) > 4) {
        setLassoPts((pts) => [...pts, [lx, ly]]);
      }
    }
  };
  const handleUp = (_e: React.MouseEvent) => {
    const rect = getRect();
    if (!rect || !onBoxSelect) { setDragStart(null); setDragEnd(null); setLassoPts([]); return; }
    const vp = mkViewport(rect);

    if (dragStart && dragEnd) {
      const [wx0, wy0] = vp.unproject([dragStart[0], dragStart[1]]);
      const [wx1, wy1] = vp.unproject([dragEnd[0], dragEnd[1]]);
      const xmin = Math.min(wx0, wx1), xmax = Math.max(wx0, wx1);
      const ymin = Math.min(wy0, wy1), ymax = Math.max(wy0, wy1);
      const sel: number[] = [];
      for (let i = 0; i < xs.length; i++) {
        if (xs[i] >= xmin && xs[i] <= xmax && ys[i] >= ymin && ys[i] <= ymax) sel.push(i);
      }
      onBoxSelect(sel);
    } else if (lassoPts.length >= 3) {
      // Convert lasso to world polygon
      const poly = lassoPts.map(([sx, sy]) => vp.unproject([sx, sy]) as [number, number]);
      const sel: number[] = [];
      for (let i = 0; i < xs.length; i++) {
        if (pointInPoly(xs[i], ys[i], poly)) sel.push(i);
      }
      onBoxSelect(sel);
    }
    setDragStart(null); setDragEnd(null); setLassoPts([]);
  };

  const dragRect = dragStart && dragEnd ? {
    left: Math.min(dragStart[0], dragEnd[0]),
    top: Math.min(dragStart[1], dragEnd[1]),
    width: Math.abs(dragEnd[0] - dragStart[0]),
    height: Math.abs(dragEnd[1] - dragStart[1]),
  } : null;
  const selectionMode = shiftHeld ? "box" : altHeld ? "lasso" : null;

  return (
    <div
      ref={containerRef}
      className="scatter-container"
      style={{ position: "absolute", inset: 0 }}
    >
      <DeckGL
        views={new OrthographicView({ id: "ortho", flipY: false })}
        viewState={view}
        onViewStateChange={({ viewState }) => {
          const v = viewState as typeof view;
          setView(v);                       // every frame → deck stays smooth
          // Notify parent only after movement settles (trailing debounce), and
          // record the emitted object so the externalView echo is ignored.
          if (emitTimer.current) window.clearTimeout(emitTimer.current);
          emitTimer.current = window.setTimeout(() => {
            lastEmitted.current = v;
            onViewChangeRef.current?.(v);
          }, 180);
        }}
        controller={!selectionMode}
        // Layer order = z order (later = on top): density at the bottom, full
        // scatter beneath, then the highlight scatter on top + density popped
        // visually by virtue of being drawn before scatter but with additive
        // blending. Highlight subset always wins visually.
        layers={[
          ...(purityLayer ? [purityLayer] : []),
          ...(heatmapLayer ? [heatmapLayer] : []),
          bottomLayer,
          ...(topLayer ? [topLayer] : []),
        ]}
        style={{ position: "absolute", top: "0", left: "0", right: "0", bottom: "0", background: "#0c0e14" }}
      />
      {selectionMode && (
        <div
          className="select-overlay"
          onMouseDown={handleDown}
          onMouseMove={handleMove}
          onMouseUp={handleUp}
          onMouseLeave={handleUp}
          style={{
            position: "absolute", inset: 0,
            cursor: "crosshair",
            background: "rgba(106,183,255,0.02)",
          }}
        >
          {dragRect && (
            <div
              className="select-rect"
              style={{
                position: "absolute",
                left: dragRect.left, top: dragRect.top,
                width: dragRect.width, height: dragRect.height,
                border: "1.5px dashed #6ab7ff",
                background: "rgba(106,183,255,0.10)",
                pointerEvents: "none",
              }}
            />
          )}
          {lassoPts.length > 1 && (
            <svg className="lasso-svg" style={{
              position: "absolute", inset: 0, pointerEvents: "none",
              width: "100%", height: "100%",
            }}>
              <polyline
                points={lassoPts.map(([x, y]) => `${x},${y}`).join(" ")}
                fill="rgba(106,183,255,0.10)"
                stroke="#6ab7ff"
                strokeWidth="1.5"
                strokeDasharray="4 3"
              />
            </svg>
          )}
        </div>
      )}
      <div className="select-hint">
        <kbd>Shift</kbd>+drag = box · <kbd>Alt</kbd>+drag = lasso · <kbd>?</kbd> for help
      </div>
    </div>
  );
}

function pointInPoly(x: number, y: number, poly: Array<[number, number]>): boolean {
  // Ray-casting algorithm
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    const intersect = ((yi > y) !== (yj > y)) &&
      (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Build a per-sample color vector from a single categorical column.
 * When `selectedValue` is set, samples not matching it are dimmed. */
export function colorByCategory(
  meta: Table,
  column: string,
  selectedValue?: string | null,
  palette?: Record<string, string> | null,
): RGBA[] {
  const col = meta.getChild(column);
  if (!col) throw new Error(`no column ${column}`);
  const n = col.length;
  const out: RGBA[] = new Array(n);
  const dim: RGBA = [60, 65, 80, 40];
  for (let i = 0; i < n; i++) {
    const v = String(col.get(i) ?? "");
    if (selectedValue && v !== selectedValue) {
      out[i] = dim;
    } else {
      out[i] = colorForLabelWithPalette(v, palette);
    }
  }
  return out;
}

/** Compute top-N labels by count for a column, with their swatch color
 *  (matches `colorForLabel`). Returns labels sorted by count descending. */
export interface LegendItem {
  label: string;
  count: number;
  color: RGBA;
}
export function topCategories(
  meta: Table,
  column: string,
  n = 500,
  palette?: Record<string, string> | null,
): LegendItem[] {
  const col = meta.getChild(column);
  if (!col) return [];
  const counts = new Map<string, number>();
  for (let i = 0; i < col.length; i++) {
    const v = String(col.get(i) ?? "");
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const sorted = [...counts.entries()]
    .filter(([k]) => k && k !== "(none)")
    .sort((a, b) => b[1] - a[1])
    .slice(0, n);
  return sorted.map(([label, count]) => ({
    label,
    count,
    color: colorForLabelWithPalette(label, palette),
  }));
}
