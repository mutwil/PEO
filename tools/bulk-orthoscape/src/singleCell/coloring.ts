import { interpolateViridis } from "d3-scale-chromatic";

export type RGBA = [number, number, number, number];

/** 30 distinguishable categorical colours (Tableau 20 + extras), assigned by rank. */
const CATEGORICAL = [
  "#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f", "#edc948", "#b07aa1", "#ff9da7",
  "#9c755f", "#bab0ac", "#a0cbe8", "#ffbe7d", "#ff9d9a", "#8cd17d", "#f1ce63", "#86bcb6",
  "#d4a6c8", "#fabfd2", "#d7b5a6", "#79706e", "#17becf", "#bcbd22", "#e377c2", "#8c564b",
  "#9467bd", "#2ca02c", "#d62728", "#ff7f0e", "#1f77b4", "#7f7f7f",
];

export const MISSING: RGBA = [95, 95, 105, 70];        // no annotation / missing value
export const UNMEASURED: RGBA = [150, 60, 60, 60];     // feature not measured in this cell
export const ZERO: RGBA = [62, 66, 82, 110];           // measured zero
export const DIMMED: RGBA = [45, 48, 60, 35];

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function categoricalColor(rank: number, alpha = 210): RGBA {
  if (rank < 0) return MISSING;
  const [r, g, b] = hexToRgb(CATEGORICAL[rank % CATEGORICAL.length]);
  return [r, g, b, alpha];
}

function parseColor(c: string): [number, number, number] {
  if (c[0] === "#") return hexToRgb(c);
  const m = c.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
  return m ? [+m[1], +m[2], +m[3]] : [128, 128, 128];
}

const VIRIDIS: RGBA[] = Array.from({ length: 256 }, (_, i) => {
  const [r, g, b] = parseColor(interpolateViridis(i / 255));
  return [r, g, b, 225];
});

/** t in [0,1] -> viridis; values are clamped (display only). */
export function viridis(t: number): RGBA {
  const k = Math.round(Math.max(0, Math.min(1, t)) * 255);
  return VIRIDIS[k];
}

export function cssColor([r, g, b, a]: RGBA): string {
  return `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;
}

export const VIRIDIS_CSS = `linear-gradient(to right, ${[0, 0.25, 0.5, 0.75, 1].map((t) => cssColor(viridis(t))).join(", ")})`;

/**
 * Colour one cell's expression value. Measured zero, unmeasured and positive
 * values are visually distinct; clipping only affects the colour.
 */
export function expressionColor(value: number, measured: boolean, clipMax: number): RGBA {
  if (!measured) return UNMEASURED;
  if (!(value > 0)) return ZERO;
  return viridis(clipMax > 0 ? value / clipMax : 1);
}
