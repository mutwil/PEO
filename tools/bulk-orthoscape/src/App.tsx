import { useEffect, useMemo, useRef, useState } from "react";
import type { Table } from "apache-arrow";
import { ScatterMap, colorByCategory, topCategories } from "./ScatterMap";
import { Legend } from "./Legend";
import { comparisonGroups } from "./TraitCompare";
import { Sidebar } from "./Sidebar";
import type { ColorMode } from "./Sidebar";
import { MarkersPanel } from "./MarkersPanel";
import { CoexpressionPanel } from "./CoexpressionPanel";
import { PoMarkers } from "./PoMarkers";
import { SelectionPanel } from "./SelectionPanel";
import { ComparisonPanel } from "./ComparisonPanel";
import { SearchBar } from "./SearchBar";
import { HelpModal } from "./HelpModal";
import { AboutModal } from "./AboutModal";
import { NetworkModal } from "./NetworkModal";
import { ClustersModal } from "./ClustersModal";
import { OgHeatmap } from "./OgHeatmap";
import { FamilyExpression } from "./FamilyExpression";
import { Composition } from "./Composition";
import { encodeUrlState, decodeUrlState } from "./urlState";
import {
  fetchPoints,
  fetchMeta,
  fetchTraitIndex,
  fetchTraitGroups,
  fetchTraitMasks,
  fetchPalettes,
  fetchPurityOverlay,
} from "./api";
import type { TraitInfo, TraitGroup, GeneSearchHit, Palettes, PurityOverlay } from "./api";
import { colorByTraits, matchingTraitRows, viridis } from "./coloring";
import "./App.css";
import { ViewerFrame } from "./ViewerFrame";

interface View {
  target: [number, number, number];
  zoom: number;
}

export default function App() {
  const [points, setPoints] = useState<Table | null>(null);
  const [meta, setMeta] = useState<Table | null>(null);
  const [traits, setTraits] = useState<TraitInfo[]>([]);
  const [traitGroups, setTraitGroups] = useState<TraitGroup[]>([]);
  const [selectedTraits, setSelectedTraits] = useState<Set<string>>(new Set());
  const [rawTraitMasks, setTraitMasks] = useState<{ id: string; mask: Uint8Array }[]>([]);
  const [requestedOrgan, setOrgan] = useState("all");
  const [colorMode, setColorMode] = useState<ColorMode>({
    kind: "category",
    column: "po_term",
  });
  const [pointSize, setPointSize] = useState(1);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selection, setSelection] = useState<number[]>([]);
  const [selectionA, setSelectionA] = useState<number[] | null>(null);
  const [selectionB, setSelectionB] = useState<number[] | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [densityOverlay, setDensityOverlay] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [networkSeed, setNetworkSeed] = useState<string | null>(null);
  const [clustersOpen, setClustersOpen] = useState(false);
  const [legendPos, setLegendPos] = useState<{ x: number; y: number } | null>(null);
  const legendDrag = useRef<{ dx: number; dy: number } | null>(null);
  const [geneHit, setGeneHit] = useState<GeneSearchHit | null>(null);
  const [palettes, setPalettes] = useState<Palettes | null>(null);
  const [purityOverlay, setPurityOverlay] = useState(false);
  const [purityData, setPurityData] = useState<PurityOverlay | null>(null);
  const [ogExpr, setOgExpr] = useState<import("./api").OgExpression | null>(null);
  const [coexprOg, setCoexprOg] = useState<string | null>(null);
  const [rightOpen, setRightOpen] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const mapWrapRef = useRef<HTMLDivElement>(null);

  // Load curated palettes once at startup
  useEffect(() => { fetchPalettes().then(setPalettes); }, []);
  // Lazy-load the purity overlay only when the user enables it
  useEffect(() => {
    if (purityOverlay && !purityData) fetchPurityOverlay().then(setPurityData);
  }, [purityOverlay, purityData]);

  // Fetch per-cluster OG expression when the og_expr color mode + an OG id is set
  useEffect(() => {
    let active = true;
    setOgExpr(null);
    if (colorMode.kind === "og_expr" && colorMode.ogId) {
      import("./api").then(({ fetchOgExpression }) => fetchOgExpression(colorMode.ogId))
        .then(result => { if (active) setOgExpr(result); })
        .catch(error => { if (active) setError(String(error)); });
    }
    return () => { active = false; };
  }, [colorMode]);

  // Resolve which palette (if any) applies to the current category column
  function paletteForColumn(col: string): Record<string, string> | null {
    if (!palettes) return null;
    if (col === "family_top20") return palettes.family_top20;
    if (col === "po_bucket") return palettes.po_bucket;
    return null;
  }

  const selectionSet = useMemo(
    () => (selection.length > 0 ? new Set(selection) : null),
    [selection]
  );
  const selSetA = useMemo(
    () => (selectionA ? new Set(selectionA) : null),
    [selectionA]
  );
  const selSetB = useMemo(
    () => (selectionB ? new Set(selectionB) : null),
    [selectionB]
  );

  const activeTrait = useMemo(() => traitGroups.find(group => selectedTraits.has(group.id))?.trait_id,
    [traitGroups, selectedTraits]);
  const sampleOrgans = useMemo(() => {
    const column = meta?.getChild("po_term");
    return column ? Array.from(column, value => String(value ?? "")) : [];
  }, [meta]);
  const knownOrgans = useMemo(() => {
    const labels = new Set(sampleOrgans);
    for (const label of labels) {
      if (!label || ["(none)", "unknown", "nan"].includes(label.toLowerCase())) labels.delete(label);
    }
    return labels;
  }, [sampleOrgans]);
  const organ = !meta || knownOrgans.has(requestedOrgan) ? requestedOrgan : "all";
  const organOptions = useMemo(() => {
    const coverage = new Map<string, number>();
    for (const [group, {mask}] of rawTraitMasks.entries()) {
      for (let i = 0; i < mask.length; i++) {
        if (mask[i]) {
          const name = sampleOrgans[i];
          coverage.set(name, (coverage.get(name) ?? 0) | (1 << group));
        }
      }
    }
    const shared: string[] = [], partial: string[] = [];
    const allGroups = (1 << rawTraitMasks.length) - 1;
    for (const [name, bits] of coverage) {
      if (knownOrgans.has(name)) (bits === allGroups ? shared : partial).push(name);
    }
    return {shared: shared.sort(), partial: partial.sort()};
  }, [rawTraitMasks, sampleOrgans, knownOrgans]);

  const traitMasks = useMemo(() => {
    if (organ === "all") return rawTraitMasks;
    return rawTraitMasks.map(({id, mask}) => ({
      id, mask: mask.map((member, i) => member && sampleOrgans[i] === organ ? 1 : 0)
    }));
  }, [rawTraitMasks, sampleOrgans, organ]);

  const traitMatches = useMemo(
    () => matchingTraitRows(traitMasks, points?.numRows ?? 0),
    [points, traitMasks]
  );

  const reviewed = useMemo(() => rawTraitMasks.map(mask =>
    traitGroups.find(group => group.id === mask.id)!
  ), [rawTraitMasks, traitGroups]);
  const pair = useMemo(() => {
    if (traitMasks.length !== 2 || !points) return null;
    return traitMasks.map((mask, i) => ({
      label: reviewed[i].group_label,
      rows: matchingTraitRows([mask], points.numRows),
    }));
  }, [traitMasks, points, reviewed]);
  const markerTraits = useMemo(() => {
    const available = new Set(traits.map(({ id }) => id));
    const byId = new Map(traitGroups.map((group) => [group.id, group.trait_id]));
    return [...new Set([...selectedTraits].map((id) => byId.get(id) ?? id))]
      .filter((id) => available.has(id));
  }, [selectedTraits, traitGroups, traits]);

  // In trait mode the comparison controls the density overlay.
  // Falls back to null (no density rendered) so the heatmap never just
  // retraces the global atlas shape.
  const densityIndices = useMemo<Uint32Array | null>(() => {
    if (!points) return null;
    if (colorMode.kind === "trait" && !selection.length) return traitMatches;
    if (selectionA || selectionB) {
      const set = new Set<number>();
      if (selectionA) for (const i of selectionA) set.add(i);
      if (selectionB) for (const i of selectionB) set.add(i);
      return Uint32Array.from(set);
    }
    if (selection.length > 0) {
      return Uint32Array.from(selection);
    }
    if (colorMode.kind === "category" && selectedCategory && meta) {
      const col = meta.getChild(colorMode.column);
      if (!col) return null;
      const out: number[] = [];
      const n = col.length;
      for (let i = 0; i < n; i++) {
        if (String(col.get(i) ?? "") === selectedCategory) out.push(i);
      }
      return Uint32Array.from(out);
    }
    return null;
  }, [points, meta, selection, selectionA, selectionB, colorMode, traitMasks, traitMatches, selectedCategory]);

  // Decode URL hash on mount → seed state
  const initialUrl = useMemo(() => decodeUrlState(window.location.hash), []);
  useEffect(() => {
    if (initialUrl.colorMode) {
      setColorMode(initialUrl.colorMode);
      if (initialUrl.colorMode.kind === "og_expr") setCoexprOg(initialUrl.colorMode.ogId);
    }
    if (initialUrl.selectedCategory) setSelectedCategory(initialUrl.selectedCategory);
    if (initialUrl.selectedTraits) setSelectedTraits(new Set(initialUrl.selectedTraits));
    if (initialUrl.tissue) setOrgan(initialUrl.tissue);
    if (initialUrl.view) setView(initialUrl.view);
    if (initialUrl.pointSize != null) setPointSize(initialUrl.pointSize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push state → URL hash (debounced)
  useEffect(() => {
    const id = window.setTimeout(() => {
      const hash = encodeUrlState({
        colorMode,
        selectedCategory,
        selectedTraits: [...selectedTraits],
        tissue: organ === "all" ? undefined : organ,
        view: view ?? undefined,
        pointSize,
      });
      const target = hash ? `#${hash}` : "";
      if (window.location.hash !== target) {
        window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}${target}`);
      }
    }, 250);
    return () => window.clearTimeout(id);
  }, [colorMode, selectedCategory, selectedTraits, organ, view, pointSize]);

  // Reset the legend filter whenever the color-by column changes
  useEffect(() => { setSelectedCategory(null); }, [colorMode]);

  // Initial data load
  useEffect(() => {
    (async () => {
      try {
        const [p, m, t, groups] = await Promise.all([
          fetchPoints(),
          fetchMeta(["species", "genus", "family", "family_top20", "order", "clade", "po_term", "po_bucket", "study_id", "cluster", "teagcn250"]),
          fetchTraitIndex(),
          fetchTraitGroups(),
        ]);
        setPoints(p);
        setMeta(m);
        setTraits(t);
        setTraitGroups(groups);
      } catch (e) {
        setError(String(e));
      }
    })();
  }, []);

  // Fetch trait masks when selection changes
  useEffect(() => {
    setTraitMasks([]);
    if (selectedTraits.size === 0 || traitGroups.length === 0) return;
    const requested = [...selectedTraits];
    const first = requested.map(id => traitGroups.find(group => group.id === id)).find(Boolean);
    const groups = traitGroups.filter(group => group.trait_id === first?.trait_id);
    const ids = comparisonGroups(groups, requested).map(group => group.id);
    if (ids.length !== requested.length || ids.some((id, i) => id !== requested[i])) {
      setSelectedTraits(new Set(ids));
      return;
    }
    let active = true;
    (async () => {
      try {
        const tab = await fetchTraitMasks(ids);
        if (!active) return;
        if (tab.numRows !== points?.numRows) throw new Error("Trait groups do not align with atlas points");
        const masks = ids.map((id) => {
          const col = tab.getChild(id)!;
          const n = col.length;
          const buf = new Uint8Array(n);
          for (let i = 0; i < n; i++) buf[i] = col.get(i) ? 1 : 0;
          return { id, mask: buf };
        });
        setTraitMasks(masks);
      } catch (e) { if (active) setError(String(e)); }
    })();
    return () => { active = false; };
  }, [selectedTraits, traitGroups, points]);

  const colorVec = useMemo(() => {
    if (!points) return null;
    const n = points.numRows;
    // When A or B is saved, override colors to highlight A=red, B=teal, ∩=yellow,
    // everything else dim. This is the dominant view; users want to see what
    // the saved sets look like even if they pick a different color-by.
    if ((selSetA || selSetB) && colorMode.kind === "category") {
      const out = new Array(n);
      const dim: [number, number, number, number] = [70, 75, 90, 40];
      const aCol: [number, number, number, number] = [232, 90, 90, 220];
      const bCol: [number, number, number, number] = [70, 200, 200, 220];
      const sharedCol: [number, number, number, number] = [240, 220, 90, 235];
      for (let i = 0; i < n; i++) {
        const inA = selSetA?.has(i) ?? false;
        const inB = selSetB?.has(i) ?? false;
        out[i] = inA && inB ? sharedCol : inA ? aCol : inB ? bCol : dim;
      }
      return out;
    }
    if (colorMode.kind === "trait" && traitMasks.length > 0) {
      return colorByTraits(traitMasks, n);
    }
    // Color-by-OG-expression: map each sample's cluster → that OG's mean
    // expression in the cluster → viridis. og_cluster cols are "c00".."c63";
    // meta.cluster labels are "cluster 00".."cluster 63".
    if (colorMode.kind === "og_expr" && ogExpr && ogExpr.found && meta) {
      const clusterCol = meta.getChild("cluster");
      if (clusterCol) {
        const colIdx: Record<string, number> = {};
        ogExpr.cols.forEach((c, j) => { colIdx[c] = j; });
        const vmin = ogExpr.vmin ?? Math.min(...ogExpr.values);
        const vmax = ogExpr.vmax ?? Math.max(...ogExpr.values);
        const span = vmax - vmin || 1;
        const out = new Array(n);
        const dim: [number, number, number, number] = [60, 65, 80, 50];
        for (let i = 0; i < n; i++) {
          const lab = String(clusterCol.get(i) ?? "");        // "cluster 07"
          const ckey = "c" + lab.replace("cluster ", "").trim();
          const j = colIdx[ckey];
          out[i] = j === undefined ? dim : viridis((ogExpr.values[j] - vmin) / span);
        }
        return out;
      }
    }
    if (colorMode.kind === "category" && meta) {
      return colorByCategory(
        meta, colorMode.column, selectedCategory,
        paletteForColumn(colorMode.column),
      );
    }
    return null;
  }, [points, meta, colorMode, traitMasks, selectedCategory, selSetA, selSetB,
      palettes, ogExpr]);

  const legendItems = useMemo(() => {
    if (!meta || colorMode.kind !== "category") return [];
    const cap = colorMode.column === "po_term" ? 500 : 200;
    return topCategories(meta, colorMode.column, cap, paletteForColumn(colorMode.column));
  }, [meta, colorMode, palettes]);

  const legendTitle = useMemo(() => {
    if (colorMode.kind !== "category") return "";
    return ({
      po_bucket: "Organ (10-bucket)",
      po_term: "Organ (raw PO term)",
      species: "Species",
      genus: "Genus",
      family_top20: "Family (top-20 curated)",
      family: "Family",
      order: "Order",
      clade: "Clade",
      study_id: "Study",
      cluster: "Cluster",
    } as Record<string, string>)[colorMode.column] ?? colorMode.column;
  }, [colorMode]);

  const hoveredInfo = useMemo(() => {
    if (hoveredIdx == null || !meta) return null;
    const species = meta.getChild("species")?.get(hoveredIdx) ?? "?";
    const po = meta.getChild("po_term")?.get(hoveredIdx) ?? "?";
    return `${species} · ${po}`;
  }, [hoveredIdx, meta]);

  // Richer per-sample annotation for the bottom-of-map hover readout.
  const hoveredSample = useMemo(() => {
    if (hoveredIdx == null || !meta) return null;
    const g = (c: string) => {
      const v = meta.getChild(c)?.get(hoveredIdx);
      const s = v == null ? "" : String(v);
      return s === "(none)" || s === "nan" ? "" : s;
    };
    return {
      // run_accession is sample_NNNNNN == row index; synthesize it instead of
      // shipping a 10 MB column over free-tier egress.
      run: `sample_${String(hoveredIdx).padStart(6, "0")}`,
      species: g("species"), organ: g("po_term"),
      order: g("order"), clade: g("clade"), study: g("study_id"),
    };
  }, [hoveredIdx, meta]);

  const resetView = () => setView(null);   // ScatterMap will re-fit on null view

  // Highlight a TEA-GCN partition's samples on the UMAP: select them (dims the
  // rest + populates the Selection panel) and frame their bounding box.
  const showPartition = (id: number) => {
    if (!meta || !points) return;
    const col = meta.getChild("teagcn250");
    if (!col) return;
    const xs = points.getChild("x")!.toArray() as Float32Array;
    const ys = points.getChild("y")!.toArray() as Float32Array;
    const idx: number[] = [];
    let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
    const n = col.length;
    for (let i = 0; i < n; i++) {
      if (col.get(i) === id) {
        idx.push(i);
        const x = xs[i], y = ys[i];
        if (x < minx) minx = x; if (x > maxx) maxx = x;
        if (y < miny) miny = y; if (y > maxy) maxy = y;
      }
    }
    if (!idx.length) return;
    const span = Math.max(maxx - minx, maxy - miny, 1);
    setView({ target: [(minx + maxx) / 2, (miny + maxy) / 2, 0], zoom: Math.max(-1, Math.min(4, Math.log2(700 / span))) });
    setSelection(idx);
  };

  // Drag-to-reposition the OG expression legend/heatmap (handle = its header).
  const onLegendDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button")) return; // let the × close work
    const legend = e.currentTarget.parentElement as HTMLElement | null;
    const map = mapWrapRef.current;
    if (!legend || !map) return;
    const lr = legend.getBoundingClientRect();
    const mr = map.getBoundingClientRect();
    legendDrag.current = { dx: e.clientX - lr.left, dy: e.clientY - lr.top };
    setLegendPos({ x: lr.left - mr.left, y: lr.top - mr.top });
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onLegendMove = (e: React.PointerEvent) => {
    if (!legendDrag.current) return;
    const map = mapWrapRef.current;
    if (!map) return;
    const mr = map.getBoundingClientRect();
    const x = Math.max(0, Math.min(e.clientX - mr.left - legendDrag.current.dx, mr.width - 60));
    const y = Math.max(0, Math.min(e.clientY - mr.top - legendDrag.current.dy, mr.height - 28));
    setLegendPos({ x, y });
  };
  const onLegendUp = (e: React.PointerEvent) => {
    legendDrag.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  };

  // Keyboard shortcuts (global)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.matches("input, textarea, select") || t.isContentEditable) return;
      if (e.key === "?" || (e.key === "/" && e.shiftKey)) {
        e.preventDefault(); setHelpOpen(true);
      } else if (e.key === "/") {
        e.preventDefault();
        document.querySelector<HTMLInputElement>(".search-input")?.focus();
      } else if (e.key === "i" || e.key === "I") {
        setAboutOpen(true);
      } else if (e.key === "Escape") {
        if (helpOpen) setHelpOpen(false);
        else if (aboutOpen) setAboutOpen(false);
        else if (selection.length > 0) setSelection([]);
      } else if (e.key === "r" || e.key === "R") {
        resetView();
      } else if (e.key === "d" || e.key === "D") {
        setDensityOverlay(v => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [helpOpen, aboutOpen, selection.length]);

  // PNG export — composite the deck.gl canvas + any HTML legend onto a new canvas
  const exportPng = async () => {
    const wrap = mapWrapRef.current;
    if (!wrap) return;
    const canvas = wrap.querySelector("canvas") as HTMLCanvasElement | null;
    if (!canvas) return;
    // Force a fresh frame so the WebGL buffer is preserved
    const out = document.createElement("canvas");
    out.width = canvas.width;
    out.height = canvas.height;
    const ctx = out.getContext("2d")!;
    ctx.drawImage(canvas, 0, 0);
    out.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `plant-atlas_${Date.now()}.png`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, "image/png");
  };

  if (error) {
    return (
      <div className="error">
        <h1>Error</h1>
        <pre>{error}</pre>
        <p>Make sure the backend is running: <code>uvicorn app:app --port 8001</code>.</p>
      </div>
    );
  }

  if (!points || !meta) {
    return <div className="loading">Loading atlas (~10 MB)…</div>;
  }

  return (
    <ViewerFrame rightOpen={rightOpen} setRightOpen={setRightOpen} mapRef={mapWrapRef}
      sidebar={<Sidebar
        traits={traitGroups}
        selectedTraits={selectedTraits}
        onCompare={ids => {
          const nextTrait = traitGroups.find(group => group.id === ids[0])?.trait_id;
          if (nextTrait !== activeTrait) setOrgan("all");
          setSelectedTraits(new Set(ids));
          setColorMode({kind: "trait"});
          setSelection([]);
          setRightOpen(true);
        }}
        colorMode={colorMode}
        setColorMode={setColorMode}
        metaColumns={meta.schema.names as string[]}
        pointSize={pointSize}
        setPointSize={setPointSize}
        hoveredInfo={hoveredInfo}
        organ={organ}
        organOptions={organOptions}
        onOrganChange={value => { setOrgan(value); setSelection([]); setRightOpen(true); }}
        selectionCount={traitMatches.length}
      />}
      map={<>
        <div className="topbar">
          <SearchBar
            meta={meta}
            points={points}
            onJumpTo={(indices, center) => {
              if (center) {
                setView({ target: [center[0], center[1], 0], zoom: 3 });
              }
              setSelection(indices);
            }}
            onPickOg={hit => {
              const ogId = hit.og_id;
              setGeneHit(hit);
              setColorMode({ kind: "og_expr", ogId });
              setCoexprOg(ogId);
            }}
          />
          <div className="topbar-actions">
            <button
              onClick={() => setRightOpen(v => !v)}
              title={rightOpen ? "fold the side panel away (more map)" : "show the side panel"}
              className={rightOpen ? "" : "active"}
            >{rightOpen ? "⟩ fold panel" : "⟨ panel"}</button>
            <button
              onClick={() => setDensityOverlay(v => !v)}
              title="density heatmap of the current selection / trait / organ (d)"
              className={densityOverlay ? "active" : ""}
              disabled={!densityIndices || densityIndices.length === 0}
            >density</button>
            <button
              onClick={() => setPurityOverlay(v => !v)}
              title={
                purityData
                  ? `organ-purity overlay — median per-cell PO purity ${(purityData.summary.median_purity_po ?? 0).toFixed(2)}`
                  : "kingdom-scale organ-purity heatmap (Fig 1 panel c)"
              }
              className={purityOverlay ? "active" : ""}
            >organ-purity</button>
            <button onClick={resetView} title="reset view (r)">⟲</button>
            <button onClick={exportPng} title="export PNG">⤓ PNG</button>
            <button
              onClick={() => { setNetworkSeed(coexprOg ?? "37HE0"); setNetworkOpen(true); }}
              title="coexpression network explorer"
            >⊸ network</button>
            <button
              onClick={() => setClustersOpen(true)}
              title="describe the 250 TEA-GCN sample clusters"
            >▦ clusters</button>
            <button onClick={() => setAboutOpen(true)} title="about (i)">ⓘ</button>
            <button onClick={() => setHelpOpen(true)} title="help (?)">?</button>
          </div>
        </div>
        <ScatterMap
          points={points}
          colorVec={colorVec}
          onHover={setHoveredIdx}
          pointSize={pointSize}
          selectedSet={selectionSet}
          onBoxSelect={setSelection}
          view={view}
          onViewChange={setView}
          densityOverlay={densityOverlay}
          highlightIndices={densityIndices}
          purityOverlay={purityOverlay && purityData ? {
            imageUrl: purityData.image_url,
            bounds: purityData.bounds,
            opacity: 0.55,
          } : null}
        />
        {hoveredSample && (
          <div className="sample-hover-wrap">
            <div className="sample-hover">
              {hoveredSample.run && <span className="sh-run">{hoveredSample.run}</span>}
              {hoveredSample.species && <span className="sh-sp">{hoveredSample.species}</span>}
              {hoveredSample.organ && <span className="sh-organ">{hoveredSample.organ}</span>}
              {hoveredSample.order && <span className="sh-tax">{hoveredSample.order}</span>}
              {hoveredSample.clade && <span className="sh-tax">{hoveredSample.clade}</span>}
              {hoveredSample.study && <span className="sh-study">{hoveredSample.study}</span>}
            </div>
          </div>
        )}
        {colorMode.kind === "category" && legendItems.length > 0 && (
          <Legend
            title={legendTitle}
            items={legendItems}
            selected={selectedCategory}
            onSelect={setSelectedCategory}
            total={points.numRows}
          />
        )}
        {colorMode.kind === "og_expr" && colorMode.ogId && (
          <div
            className="og-expr-legend"
            style={legendPos ? { left: legendPos.x, top: legendPos.y, right: "auto", bottom: "auto" } : undefined}
          >
            <div
              className="og-expr-legend-head"
              onPointerDown={onLegendDown}
              onPointerMove={onLegendMove}
              onPointerUp={onLegendUp}
              title="drag to move"
            >
              <span className="og-grip" aria-hidden>⠿</span>
              <span><strong>{colorMode.ogId}</strong> expression</span>
              <button
                className="legend-clear"
                onClick={() => setColorMode({ kind: "category", column: "po_bucket" })}
                title="stop coloring by OG"
              >×</button>
            </div>
            <p className="gene-mapping">
              <strong>{geneHit?.og_id === colorMode.ogId && geneHit.query ? geneHit.query + " → " : ""}orthogroup {colorMode.ogId}</strong>
              {ogExpr?.og_id === colorMode.ogId && ogExpr.description && <><br />{ogExpr.description}</>}
            </p>
            {ogExpr && ogExpr.found ? (
              <>
                <div className="og-expr-bar" />
                <div className="og-expr-scale">
                  <span>{(ogExpr.vmin ?? Math.min(...ogExpr.values)).toFixed(1)}</span>
                  <span>{(ogExpr.vmax ?? Math.max(...ogExpr.values)).toFixed(1)}</span>
                </div>
                <p className="muted small">Color shows the family’s mean log1p(TPM) in each of 64 tissue-state clusters.</p>
              </>
            ) : ogExpr && !ogExpr.found ? (
              <p className="muted small">OG {colorMode.ogId} not in vocabulary</p>
            ) : (
              <p className="muted small">loading…</p>
            )}
            <OgHeatmap ogId={colorMode.ogId} />
          </div>
        )}
      </>}
      details={<>
      {colorMode.kind === "trait" && !selection.length && selectedTraits.size > 0 &&
        (traitMasks.length !== selectedTraits.size || traitMasks.some(m => !selectedTraits.has(m.id)) ?
          <p role="status" className="cohort-composition">Loading reviewed groups…</p> :
          <>
            <FamilyExpression key={JSON.stringify(reviewed.map(g => g.id))} selected={reviewed} scope={organ} />
            {pair ? <Composition meta={meta} title={reviewed[0].trait_id.replaceAll("_", " ")} first={pair[0]} second={pair[1]}
            overlap={pair[0].rows.length + pair[1].rows.length - traitMatches.length} />
            : <Composition meta={meta} first={{label: reviewed.map(g => g.trait_id + " · " + g.group_label).join(", "), rows: traitMatches}} />}
          </>)}
      {colorMode.kind === "category" && selectedCategory && !selection.length && !selectionA && !selectionB && densityIndices &&
        <Composition meta={meta} first={{label: selectedCategory, rows: densityIndices}} />}
      {coexprOg && (
        <CoexpressionPanel
          ogId={coexprOg}
          activeColorOg={colorMode.kind === "og_expr" ? colorMode.ogId : null}
          onClose={() => setCoexprOg(null)}
          onColorOg={(id) => setColorMode({ kind: "og_expr", ogId: id })}
          onRequery={(id) => setCoexprOg(id)}
          onOpenNetwork={(id) => { setNetworkSeed(id); setNetworkOpen(true); }}
        />
      )}
      {selectionA && selectionB ? (
        <ComparisonPanel
          meta={meta}
          selectionA={selSetA!}
          selectionB={selSetB!}
          onClear={() => { setSelectionA(null); setSelectionB(null); }}
          onSwap={() => { const t = selectionA; setSelectionA(selectionB); setSelectionB(t); }}
        />
      ) : selection.length > 0 ? (
        <SelectionPanel
          meta={meta}
          selection={selection}
          onClear={() => setSelection([])}
          onSaveAsA={() => { setSelectionA(selection); setSelection([]); }}
          onSaveAsB={() => { setSelectionB(selection); setSelection([]); }}
          hasA={!!selectionA}
          hasB={!!selectionB}
        />
      ) : colorMode.kind === "category" &&
        colorMode.column === "po_term" &&
        selectedCategory ? (
        <PoMarkers poTerm={selectedCategory} />
      ) : (
        <MarkersPanel
          selectedTraits={markerTraits}
          organContext={null}
          traitIndex={traits}
          colorMode={colorMode}
          setColorMode={setColorMode}
          onCoexpr={setCoexprOg}
        />
      )}
      </>}
    >
      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <NetworkModal
        open={networkOpen}
        seedOg={networkSeed}
        onClose={() => setNetworkOpen(false)}
        onColorOg={(og) => { setColorMode({ kind: "og_expr", ogId: og }); }}
      />
      <ClustersModal
        open={clustersOpen}
        onClose={() => setClustersOpen(false)}
        onShowPartition={showPartition}
      />
    </ViewerFrame>
  );
}
