/** Encode/decode the viewer's "shareable view" state in the URL hash.
 *
 *  Hash format: #colorMode=category:po_term&po=leaf&traits=nodulating,carnivorous&zoom=2.4&cx=3.1&cy=-0.5&ps=1
 */
import type { ColorMode } from "./Sidebar";

export interface UrlState {
  colorMode?: ColorMode;
  selectedCategory?: string | null;
  selectedTraits?: string[];
  tissue?: string;
  view?: { target: [number, number, number]; zoom: number };
  pointSize?: number;
  markersKind?: "canonical" | "top" | "unique";
}

export function encodeUrlState(s: UrlState): string {
  const p = new URLSearchParams();
  if (s.colorMode) {
    if (s.colorMode.kind === "category") {
      p.set("colorMode", `category:${s.colorMode.column}`);
    } else if (s.colorMode.kind === "og_expr") {
      p.set("colorMode", "og_expr");
      p.set("og", s.colorMode.ogId);
    } else {
      p.set("colorMode", "trait");
    }
  }
  if (s.selectedCategory) p.set("po", s.selectedCategory);
  if (s.selectedTraits && s.selectedTraits.length > 0) {
    p.set("traits", s.selectedTraits.join(","));
    if (s.tissue) p.set("tissue", s.tissue);
  }
  if (s.view) {
    p.set("zoom", s.view.zoom.toFixed(3));
    p.set("cx", s.view.target[0].toFixed(3));
    p.set("cy", s.view.target[1].toFixed(3));
  }
  if (s.pointSize != null) p.set("ps", String(s.pointSize));
  if (s.markersKind) p.set("kind", s.markersKind);
  return p.toString();
}

export function decodeUrlState(hash: string): UrlState {
  const out: UrlState = {};
  const clean = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!clean) return out;
  const p = new URLSearchParams(clean);
  const cm = p.get("colorMode");
  if (cm) {
    if (cm.startsWith("category:")) {
      out.colorMode = { kind: "category", column: cm.slice("category:".length) };
    } else if (cm === "trait") {
      out.colorMode = { kind: "trait" };
    }
  }
  const og = p.get("og");
  if (cm === "og_expr" && og && /^[a-z0-9_]+$/i.test(og)) {
    out.colorMode = { kind: "og_expr", ogId: og.toUpperCase() };
  }
  if (p.has("po")) out.selectedCategory = p.get("po");
  const tr = p.get("traits");
  if (tr) out.selectedTraits = tr.split(",").filter(Boolean);
  const tissue = p.get("tissue");
  if (tr && tissue) out.tissue = tissue;
  const z = p.get("zoom"), cx = p.get("cx"), cy = p.get("cy");
  if (z && cx && cy) {
    out.view = { target: [parseFloat(cx), parseFloat(cy), 0], zoom: parseFloat(z) };
  }
  const ps = p.get("ps");
  if (ps) out.pointSize = parseFloat(ps);
  const kind = p.get("kind") as UrlState["markersKind"];
  if (kind === "canonical" || kind === "top" || kind === "unique") out.markersKind = kind;
  return out;
}
