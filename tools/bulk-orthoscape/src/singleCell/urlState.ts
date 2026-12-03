/** Shareable view state in the URL hash.
 *
 *  #ds=E-CURD-4&rel=pilot-20261015&emb=scea_umap_nn15&color=gene:3702:AT1G12560&layer=lognorm
 *   &filter=author_cell_type_group~trichoblast&zoom=3.1&cx=1.2&cy=-0.4&ps=2
 */
import type { ColorBy } from "./types";

export interface UrlState {
  dataset?: string;
  release?: string;
  embedding?: string;
  color?: ColorBy;
  filter?: { field: string; value: string } | null;
  view?: { target: [number, number, number]; zoom: number };
  pointSize?: number;
}

export function encodeUrlState(s: UrlState): string {
  const p = new URLSearchParams();
  if (s.dataset) p.set("ds", s.dataset);
  if (s.release) p.set("rel", s.release);
  if (s.embedding) p.set("emb", s.embedding);
  if (s.color) {
    if (s.color.kind === "field") {
      p.set("color", `field:${s.color.name}`);
    } else {
      p.set("color", `gene:${s.color.featureId}`);
      p.set("layer", s.color.layer);
    }
  }
  if (s.filter) p.set("filter", `${s.filter.field}~${s.filter.value}`);
  if (s.view) {
    p.set("zoom", s.view.zoom.toFixed(3));
    p.set("cx", s.view.target[0].toFixed(3));
    p.set("cy", s.view.target[1].toFixed(3));
  }
  if (s.pointSize != null) p.set("ps", String(s.pointSize));
  return p.toString();
}

export function decodeUrlState(hash: string): UrlState {
  const out: UrlState = {};
  const clean = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!clean) return out;
  const p = new URLSearchParams(clean);
  const get = (k: string) => p.get(k) ?? undefined;
  out.dataset = get("ds");
  out.release = get("rel");
  out.embedding = get("emb");
  const color = p.get("color");
  if (color?.startsWith("field:")) {
    out.color = { kind: "field", name: color.slice("field:".length) };
  } else if (color?.startsWith("gene:")) {
    // feature ids are species-qualified and contain ':' themselves
    out.color = { kind: "gene", featureId: color.slice("gene:".length), layer: p.get("layer") ?? "" };
  }
  const filter = p.get("filter");
  if (filter && filter.includes("~")) {
    const i = filter.indexOf("~");
    out.filter = { field: filter.slice(0, i), value: filter.slice(i + 1) };
  }
  const z = p.get("zoom"), cx = p.get("cx"), cy = p.get("cy");
  if (z && cx && cy && [z, cx, cy].every((v) => Number.isFinite(parseFloat(v)))) {
    out.view = { target: [parseFloat(cx), parseFloat(cy), 0], zoom: parseFloat(z) };
  }
  const ps = p.get("ps");
  if (ps && Number.isFinite(parseFloat(ps))) out.pointSize = parseFloat(ps);
  for (const k of Object.keys(out) as (keyof UrlState)[]) if (out[k] === undefined) delete out[k];
  return out;
}
