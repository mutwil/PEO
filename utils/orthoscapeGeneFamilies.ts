import { readFile } from "node:fs/promises"
import { join } from "node:path"
import type { GeneAlias } from "./alias"

type SequenceMatch = [family: string, evidence: "exact" | "similarity"]

type FamilyIndex = {
  version: string
  genes: Record<string, string[]>
  sequence: Record<string, SequenceMatch>
  profiled: Set<string>
}

export type GeneFamilyMapping = {
  version: string
  families: { id: string; identifier: string; profiled: boolean; evidence: "identifier" | SequenceMatch[1] }[]
}

const MAX_CACHED_TAXA = 8
const indexes = new Map<number, Promise<FamilyIndex | null>>()

async function loadIndex(taxid: number): Promise<FamilyIndex | null> {
  try {
    const file = await readFile(join(process.cwd(), "data", "orthoscape-gene-families", `${taxid}.json`), "utf8")
    const { version, genes, sequence = {}, profiled } = JSON.parse(file)
    return { version, genes, sequence, profiled: new Set(profiled) }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error("Could not read bulkOrthoScape gene mappings", error)
    }
    return null
  }
}

export async function findOrthoScapeFamilies(
  taxid: number,
  label: string,
  aliases: GeneAlias[] = [],
): Promise<GeneFamilyMapping | null> {
  if (!Number.isSafeInteger(taxid)) return null
  const pending = indexes.get(taxid) ?? loadIndex(taxid)
  indexes.delete(taxid)
  indexes.set(taxid, pending)
  if (indexes.size > MAX_CACHED_TAXA) {
    const oldest = indexes.keys().next()
    if (!oldest.done) indexes.delete(oldest.value)
  }
  const index = await pending
  if (!index) return null

  const find = (id: string) => {
    const key = id.toUpperCase()
    return Object.prototype.hasOwnProperty.call(index.genes, key) ? index.genes[key] : []
  }
  const primary = find(label)
  const matches = new Map<string, string>()
  for (const family of primary) matches.set(family, label)
  // PEO stores exact identifier aliases with zero alignment statistics.
  if (!primary.length) {
    for (const alias of aliases) {
      if (alias.pident !== 0 || alias.evalue !== 0 || !alias.label) continue
      for (const family of find(alias.label)) {
        if (!matches.has(family)) matches.set(family, alias.label)
      }
    }
  }

  const families: GeneFamilyMapping["families"] = Array.from(matches, ([id, identifier]) => ({
    id, identifier, profiled: index.profiled.has(id), evidence: "identifier",
  }))
  const normalized = label.toUpperCase()
  if (!families.length && Object.prototype.hasOwnProperty.call(index.sequence, normalized)) {
    const [id, evidence] = index.sequence[normalized]
    families.push({ id, evidence, identifier: label, profiled: index.profiled.has(id) })
  }
  families.sort((a, b) => Number(b.profiled) - Number(a.profiled) || a.id.localeCompare(b.id))
  return { version: index.version, families }
}
