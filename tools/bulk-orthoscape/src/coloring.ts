import {
  schemeCategory10,
  schemeTableau10,
  interpolateViridis,
  interpolateYlOrRd,
} from "d3-scale-chromatic";

export type RGBA = [number, number, number, number];

const HEX_RE = /^#?([0-9a-f]{6})$/i;
function hexToRgb(hex: string): [number, number, number] {
  const m = hex.match(HEX_RE);
  if (!m) return [128, 128, 128];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Stable categorical color from a string label. */
export function colorForLabel(label: string, alpha = 200): RGBA {
  if (label === "(none)" || !label) return [120, 120, 120, alpha];
  // Simple hash → schemeTableau10 (10 distinct) → falls back to Category10
  let h = 0;
  for (let i = 0; i < label.length; i++) h = (h * 31 + label.charCodeAt(i)) >>> 0;
  const palette = [...schemeTableau10, ...schemeCategory10];
  const [r, g, b] = hexToRgb(palette[h % palette.length]);
  return [r, g, b, alpha];
}

/** Categorical color with an optional curated palette (label → hex). Falls
 *  back to the hash-based `colorForLabel` when the label isn't in the override.
 *  Used for the `family_top20` and `po_bucket` color modes — keeps the same
 *  swatches in the viewer that the static figures use. */
export function colorForLabelWithPalette(
  label: string,
  palette?: Record<string, string> | null,
  alpha = 200,
): RGBA {
  if (palette && palette[label]) {
    const [r, g, b] = hexToRgb(palette[label]);
    return [r, g, b, alpha];
  }
  return colorForLabel(label, alpha);
}

/** 10-bucket PO palette — same hex codes the prep script uses. */
export const PO_BUCKET_PALETTE: Record<string, string> = {
  "leaf":         "#2ca02c",
  "root":         "#8c564b",
  "stem":         "#bcbd22",
  "flower":       "#e377c2",
  "fruit":        "#d62728",
  "seed":         "#ff7f0e",
  "embryo":       "#9467bd",
  "cell-culture": "#7f7f7f",
  "whole-plant":  "#17becf",
  "other":        "#BDBDBD",
};

/** Parse a d3 color string to [r,g,b]. d3-scale-chromatic interpolators return
 *  HEX (e.g. "#440154"), but older builds returned "rgb(r,g,b)" — handle both
 *  (matching only one format silently fell back to grey → all points grey). */
function parseColorRGB(c: string): [number, number, number] {
  if (c[0] === "#") return hexToRgb(c);
  const m = c.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
  return m ? [+m[1], +m[2], +m[3]] : [128, 128, 128];
}

/** Map a number in [0,1] to viridis. */
export function viridis(t: number, alpha = 200): RGBA {
  const [r, g, b] = parseColorRGB(interpolateViridis(Math.max(0, Math.min(1, t))));
  return [r, g, b, alpha];
}

/** Predefined per-trait palette so different traits keep distinct colors
 * even when shown together. */
export const TRAIT_PALETTE: string[] = [
  "#d94743", "#277ad1", "#ffe119", "#4363d8", "#f58231",
  "#911eb4", "#46f0f0", "#f032e6", "#bcf60c", "#fabebe",
  "#008080", "#e6beff", "#9a6324", "#fffac8", "#800000",
  "#aaffc3", "#808000", "#ffd8b1", "#000075", "#a9a9a9",
];

export function traitColor(i: number, alpha = 220): RGBA {
  const [r, g, b] = hexToRgb(TRAIT_PALETTE[i % TRAIT_PALETTE.length]);
  return [r, g, b, alpha];
}

type TraitMask = { mask: Uint8Array | boolean[] };

export function matchingTraitRows(traitMasks: TraitMask[], count: number): Uint32Array {
  const matches: number[] = [];
  if (traitMasks.length) {
    for (let row = 0; row < count; row++) {
      if (traitMasks.some(({ mask }) => mask[row])) matches.push(row);
    }
  }
  return Uint32Array.from(matches);
}

/** The first selected group supplies the color for overlapping rows. */
export function colorByTraits(traitMasks: TraitMask[], count: number): RGBA[] {
  const dim: RGBA = [70, 75, 90, 60];
  const colors = new Array<RGBA>(count).fill(dim);
  for (const [index, { mask }] of traitMasks.entries()) {
    const color = traitColor(index);
    for (let row = 0; row < count; row++) {
      if (mask[row] && colors[row] === dim) colors[row] = color;
    }
  }
  return colors;
}

/** Map a signature score in [0,1] to a sequential YlOrRd. Low scores fade
 * almost to transparent grey so the high-scoring samples pop. */
export function signatureColor(t: number, alpha = 220): RGBA {
  t = Math.max(0, Math.min(1, t));
  const [r, g, b] = parseColorRGB(interpolateYlOrRd(t));
  // Fade alpha at the low end so background near-zero scores recede
  const a = Math.round(60 + (alpha - 60) * t);
  return [r, g, b, a];
}
