import type { Gene } from "./types";

type Named = Pick<Gene, "symbol" | "gene_id"> & { description?: string | null };

/** "EXPA7 (AT1G12560)", or for unnamed features "37HDR · nonaspanin family…". */
export function geneLabel(g: Named, maxDesc = 48): string {
  if (g.symbol) return `${g.symbol} (${g.gene_id})`;
  if (g.description) {
    const d = g.description.length > maxDesc ? `${g.description.slice(0, maxDesc - 1)}…` : g.description;
    return `${g.gene_id} · ${d}`;
  }
  return g.gene_id;
}

/** "cells" or "nuclei" for a dataset's observation unit. */
export function unitPlural(observationUnit: string | undefined): string {
  const u = observationUnit?.toLowerCase() ?? "";
  if (u.startsWith("nucle")) return "nuclei";
  if (u.includes("or nucle")) return "cells/nuclei";
  return "cells";
}
