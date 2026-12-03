import { readFile } from "node:fs/promises"
import { join } from "node:path"
import type { GeneAlias } from "./alias"
import type { GeneFamilyMapping } from "./orthoscapeGeneFamilies"

type Index = {
  release: string
  dataset: string
  taxids: number[]
  families: Record<string, [id: string, coveredTaxids: number[]]>
  genes: Record<string, string>
}

export type SingleCellFamily = {
  release: string
  dataset: string
  feature: string
  id: string
  identifier: string
  evidence: "atlas-identifier" | GeneFamilyMapping["families"][number]["evidence"]
}

let indexPromise: Promise<Index | null> | undefined

async function loadIndex(): Promise<Index | null> {
  try {
    const file = await readFile(join(process.cwd(), "data", "scorthoscape-gene-families.json"), "utf8")
    return JSON.parse(file)
  } catch (error) {
    console.error("Could not read scOrthoScape gene mappings", error)
    return null
  }
}

export async function findSingleCellFamily(
  taxid: number,
  label: string,
  aliases: GeneAlias[] = [],
  bulkMapping?: GeneFamilyMapping | null,
): Promise<SingleCellFamily | null> {
  const index = await (indexPromise ??= loadIndex())
  if (!index?.taxids.includes(taxid)) return null

  const matches = new Map<string, string>()
  const identifiers = aliases.filter(alias => alias.pident === 0 && alias.evalue === 0 && alias.label)
  for (const identifier of [label, ...identifiers.map(alias => alias.label)]) {
    const key = identifier.toUpperCase()
    if (!Object.prototype.hasOwnProperty.call(index.genes, key)) continue
    const feature = index.genes[key]
    const [, coveredTaxids] = index.families[feature]
    if (coveredTaxids.includes(taxid) && !matches.has(feature)) matches.set(feature, identifier)
  }

  if (matches.size > 1) return null
  for (const [feature, identifier] of matches) {
    return { release: index.release, dataset: index.dataset, feature, id: index.families[feature][0], identifier, evidence: "atlas-identifier" }
  }

  if (bulkMapping?.families.length !== 1) return null
  const { id, identifier, evidence } = bulkMapping.families[0]
  const feature = `33090:${id}`
  const atlasFamily = index.families[feature]
  if (!atlasFamily?.[1].includes(taxid)) return null
  return { release: index.release, dataset: index.dataset, feature, id, identifier, evidence }
}
