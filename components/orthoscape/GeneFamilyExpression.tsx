import { useState } from "react"
import useSWR from "swr"
import Header2 from "../atomic/texts/Header2"
import TextLink from "../atomic/TextLink"
import { ExpressionSortHeader, useExpressionTableSort } from "./ExpressionTableSort"
import type { GeneFamilyMapping } from "../../utils/orthoscapeGeneFamilies"

const evidenceLabels = {
  identifier: "Atlas identifier match",
  exact: "Full-length protein alignment",
  similarity: "Protein similarity assignment",
}

type Heatmap = {
  found: boolean
  organs: string[]
  clades: string[]
  values: number[][]
  counts: number[][]
  vmax: number
}

async function fetchHeatmap(url: string): Promise<Heatmap> {
  const response = await fetch(url)
  if (!response.ok) throw new Error("Could not load the family expression profile")
  return response.json()
}

export default function GeneFamilyExpression({ mapping }: { mapping: GeneFamilyMapping | null }) {
  const [selected, setSelected] = useState("")
  const { sort, sortBy, sortRows } = useExpressionTableSort<"organ" | number>()
  const families = mapping?.families ?? []
  const family = families.find(({ id }) => id === selected) ?? families[0]
  const { data, error } = useSWR(
    family?.profiled ? `/rna-seq/api/og_heatmap/${encodeURIComponent(family.id)}` : null,
    fetchHeatmap,
    { revalidateOnFocus: false },
  )
  const rows = data?.organs.map((organ, index) => ({ organ, index })) ?? []
  const sortedRows = data ? sortRows(rows, ({ organ, index }, column) => {
    if (column === "organ") return organ
    return data.counts[index][column] ? data.values[index][column] : null
  }) : rows

  return (
    <section className="mt-10 mb-4" id="orthoscape-expression" style={{ maxWidth: "calc(100vw - 4rem)" }}>
      <Header2>Cross-species family expression</Header2>
      {!family ? (
        <p className="mt-2 text-sm text-gray-600">
          {mapping
            ? "No unambiguous bulkOrthoScape family could be assigned to this gene."
            : "The current bulkOrthoScape release has no gene mapping for this species."}
        </p>
      ) : (
        <>
          <p className="mt-2 text-sm text-gray-600">
            bulkOrthoScape {mapping?.version} pools reads assigned to the same gene family across species.
          </p>
          <div className="my-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            {families.length === 1 ? (
              <strong>Orthogroup {family.id}</strong>
            ) : (
              <label>
                Orthogroup{" "}
                <select className="rounded border-gray-300" value={family.id} onChange={event => setSelected(event.target.value)}>
                  {families.map(({ id }) => <option key={id}>{id}</option>)}
                </select>
              </label>
            )}
            <span className="text-sm text-gray-600">
              {evidenceLabels[family.evidence]} · {family.identifier}
            </span>
            {family.profiled && (
              <TextLink href={`/tools/expression-atlas#colorMode=og_expr&og=${encodeURIComponent(family.id)}`}>
                Explore {family.id} in bulkOrthoScape
              </TextLink>
            )}
          </div>
          {!family.profiled ? <p>No expression profile is available for this family in the atlas.</p> :
            error ? <p role="status">The expression preview could not load. You can still open the atlas.</p> :
            !data ? <p role="status">Loading family expression…</p> :
            !data.found ? <p>The organ and clade preview is unavailable for this family.</p> : (
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Gene family expression by organ and clade">
                <table className="border-separate border-spacing-1 text-sm">
                  <caption className="mb-2 text-left text-gray-600">
                    Mean log1p(TPM) by organ and clade. Dashes indicate no samples.
                  </caption>
                  <thead>
                    <tr>
                      <ExpressionSortHeader column="organ" sort={sort} sortBy={sortBy} className="text-left">
                        Organ
                      </ExpressionSortHeader>
                      {data.clades.map((clade, index) => (
                        <ExpressionSortHeader key={clade} column={index} sort={sort} sortBy={sortBy} className="px-2">
                          {clade}
                        </ExpressionSortHeader>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sortedRows.map(({ organ, index: row }) => (
                      <tr key={organ}>
                        <th scope="row" className="pr-2 text-left font-medium">{organ}</th>
                        {data.clades.map((clade, col) => {
                          const count = data.counts[row][col]
                          const value = data.values[row][col]
                          const intensity = Math.min(1, value / (data.vmax || 1))
                          return (
                            <td key={clade} className="rounded px-2 py-1 text-center tabular-nums"
                              title={count ? `${count.toLocaleString()} samples` : "No samples"}
                              style={count ? { backgroundColor: `rgba(16, 120, 112, ${0.08 + 0.92 * intensity})`, color: intensity > 0.7 ? "white" : "#111827" } : undefined}>
                              {count ? value.toFixed(2) : "—"}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        </>
      )}
    </section>
  )
}
