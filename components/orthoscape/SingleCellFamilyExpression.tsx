import { useState } from "react"
import useSWR from "swr"
import Header2 from "../atomic/texts/Header2"
import TextLink from "../atomic/TextLink"
import { ExpressionSortHeader, useExpressionTableSort } from "./ExpressionTableSort"
import type { SingleCellFamily } from "../../utils/singleCellGeneFamilies"

type Summary = {
  release_id: string
  rows: {
    group: string
    mean_expression: number | null
    frac_detected: number | null
    n_eligible: number
  }[]
}

async function fetchSummary(url: string, release: string): Promise<Summary> {
  const response = await fetch(url)
  if (!response.ok) throw new Error("Could not load the single-cell expression summary")
  const summary: Summary = await response.json()
  if (summary.release_id !== release) throw new Error("The single-cell atlas release has changed")
  return summary
}

function heatmapStyle(value: number | null, max: number) {
  if (value === null) return undefined
  const intensity = Math.max(0, Math.min(1, value / (max || 1)))
  const opacity = 0.08 + 0.92 * intensity
  return {
    backgroundColor: `color-mix(in srgb, #107870 ${opacity * 100}%, white)`,
    color: intensity > 0.91 ? "white" : "black",
  }
}

const groupings = {
  harmonized_cell_type: "Harmonized cell type",
  harmonized_class: "Harmonized class",
  author_cell_type: "Author cell type",
} as const

type Grouping = keyof typeof groupings

const matchLabels: Record<SingleCellFamily["evidence"], string> = {
  "atlas-identifier": "Atlas identifier match",
  identifier: "Bulk orthogroup identifier match",
  exact: "Exact protein match via bulk orthogroup",
  similarity: "Protein similarity assignment via bulk orthogroup",
}

export default function SingleCellFamilyExpression({ family }: { family: SingleCellFamily | null }) {
  const [grouping, setGrouping] = useState<Grouping>("harmonized_cell_type")
  const { sort, sortBy, sortRows } = useExpressionTableSort<keyof Summary["rows"][number]>()
  const summaryUrl = family
    ? `/sc-rna-seq/api/v1/datasets/${encodeURIComponent(family.dataset)}/summary/${encodeURIComponent(family.feature)}?grouping=${grouping}`
    : null
  const { data, error } = useSWR(
    summaryUrl && family ? [summaryUrl, family.release] as const : null,
    ([url, release]) => fetchSummary(url, release),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  )
  const hash = family && new URLSearchParams({
    ds: family.dataset,
    rel: family.release,
    color: `gene:${family.feature}`,
    layer: "lognorm",
  }).toString()
  const rows = data?.rows.filter(row => row.n_eligible > 0)
  const maxExpression = Math.max(0, ...(rows ?? []).map(row => row.mean_expression ?? 0))
  const sortedRows = sortRows(rows ?? [], (row, column) => row[column])

  return (
    <section className="mt-10 mb-4" id="single-cell-expression" style={{ maxWidth: "calc(100vw - 4rem)" }}>
      <Header2>Single-cell family expression</Header2>
      {family ? (
        <>
          <p className="mt-2 text-sm text-gray-600">
            scOrthoScape summarizes expression of the matched gene family across cells and nuclei from multiple species.
          </p>
          <div className="my-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <strong>Orthogroup {family.id}</strong>
            <span className="text-sm text-gray-600">{matchLabels[family.evidence]} · {family.identifier}</span>
            <TextLink href={`/tools/expression-atlas?mode=single-cell#${hash}`}>
              Explore {family.id} in scOrthoScape
            </TextLink>
          </div>
          <label className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            Group by
            <select className="rounded border border-gray-300 bg-white px-2 py-1"
              value={grouping} onChange={event => setGrouping(event.target.value as Grouping)}>
              {Object.entries(groupings).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
            {rows && <span role="status" className="text-gray-600">{rows.length.toLocaleString("en")} groups</span>}
          </label>
          {error ? <p role="status">The single-cell expression preview could not load.</p> :
            !rows ? <p role="status">Loading single-cell expression…</p> :
            !rows.length ? <p>No expression summary is available for this grouping.</p> : (
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`Gene family expression by ${groupings[grouping].toLowerCase()}`}>
                <table className="border-separate border-spacing-1 text-sm">
                  <caption className="mb-2 text-left text-gray-600">
                    Mean log1p(counts per 10,000) includes measured zeros. Detection means at least one family count.
                    Color scales independently for each of those columns.
                  </caption>
                  <thead>
                    <tr>
                      <ExpressionSortHeader column="group" sort={sort} sortBy={sortBy} className="text-left">
                        {groupings[grouping]}
                      </ExpressionSortHeader>
                      <ExpressionSortHeader column="mean_expression" sort={sort} sortBy={sortBy} className="px-2">
                        Mean expression
                      </ExpressionSortHeader>
                      <ExpressionSortHeader column="frac_detected" sort={sort} sortBy={sortBy} className="px-2">
                        Detected
                      </ExpressionSortHeader>
                      <ExpressionSortHeader column="n_eligible" sort={sort} sortBy={sortBy} className="px-2">
                        Cells and nuclei measured
                      </ExpressionSortHeader>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedRows.map(row => (
                      <tr key={row.group}>
                        <th scope="row" className="pr-2 text-left font-medium">{row.group}</th>
                        <td className="rounded px-2 py-1 text-center tabular-nums"
                          style={heatmapStyle(row.mean_expression, maxExpression)}>
                          {row.mean_expression?.toFixed(3) ?? "—"}
                        </td>
                        <td className="rounded px-2 py-1 text-center tabular-nums"
                          style={heatmapStyle(row.frac_detected, 1)}>
                          {row.frac_detected == null ? "—" : `${(row.frac_detected * 100).toFixed(1)}%`}
                        </td>
                        <td className="px-2 py-1 text-center tabular-nums">{row.n_eligible.toLocaleString("en")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        </>
      ) : <p className="mt-2 text-sm text-gray-600">No single-cell atlas family could be matched for this gene.</p>}
    </section>
  )
}
