import { execFile } from "node:child_process"
import { open } from "node:fs/promises"
import { join } from "node:path"

export type ArabidopsisHit = {
  label: string
  bitScore: number
  evalue: number
  identity: number
  referenceSymbols: string[]
}

type Result =
  | { status: "hit"; hit: ArabidopsisHit }
  | { status: "no-peptide" | "no-hit" | "unavailable" }

type Peptide = { path: string; offset: number; length: number; priority: number }

const reference = join(process.cwd(), "data", "arabidopsis-protein-search")
const cache = new Map<string, Promise<Result>>()
let queue = Promise.resolve()
let pending = 0
let lookup: { all(taxid: number, label: string): Peptide[] } | undefined

async function search(taxid: number, label: string): Promise<Result> {
  if (!lookup) {
    const { DatabaseSync } = require("node:sqlite")
    const db = new DatabaseSync(join(reference, "peptides.sqlite"), { readOnly: true })
    lookup = db.prepare(`
      SELECT path, offset, length, priority
      FROM peptide JOIN fasta ON fasta.id = peptide.fasta_id
      WHERE taxid = ? AND label = ?
      ORDER BY priority, fasta_id, offset
    `)
  }
  const peptides = lookup.all(taxid, label.toUpperCase())
  if (!peptides.length) return { status: "no-peptide" }

  const sequences: string[] = []
  for (const peptide of peptides) {
    if (peptide.priority !== peptides[0].priority) break
    const file = await open(peptide.path, "r")
    try {
      const bytes = Buffer.alloc(peptide.length)
      const { bytesRead } = await file.read(bytes, 0, bytes.length, peptide.offset)
      if (bytesRead !== bytes.length || bytes[0] !== 62) throw new Error("PEO peptide index is out of date")
      const sequence = bytes.subarray(bytes.indexOf(10) + 1).toString().trim()
      sequences.push(`>peptide-${sequences.length}\n${sequence}\n`)
    } finally {
      await file.close()
    }
  }

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = execFile("/usr/local/bin/diamond", [
      "blastp", "--quiet", "--algo", "ctg", "--sensitive",
      "--db", join(reference, "arath.dmnd"), "--threads", "1",
      "--max-target-seqs", "1", "--outfmt", "6", "sseqid", "bitscore", "evalue", "pident", "stitle",
    ], { timeout: 5000 }, (error, output) => error ? reject(error) : resolve(output))
    child.stdin.on("error", reject)
    child.stdin.end(sequences.join(""))
  })

  const hits = stdout.trim().split("\n").filter(Boolean).map(line => {
    const [label, bits, evalue, identity, ...title] = line.split("\t")
    const symbols = title.join("\t").match(/\|\s*Symbols:\s*([^|]*)/i)?.[1].trim()
    const referenceSymbols = symbols && !/^no symbol available$/i.test(symbols)
      ? symbols.split(",").map(symbol => symbol.trim()).filter(Boolean)
      : []
    return { label, bitScore: Number(bits), evalue: Number(evalue), identity: Number(identity), referenceSymbols }
  })
  hits.sort((a, b) => b.bitScore - a.bitScore || a.evalue - b.evalue || a.label.localeCompare(b.label))
  return hits.length ? { status: "hit", hit: hits[0] } : { status: "no-hit" }
}

export function findArabidopsisHit(taxid: number, label: string): Promise<Result> {
  const key = `${taxid}:${label}`
  const cached = cache.get(key)
  if (cached) return cached
  // Keep gene-page traffic from launching competing alignments on the PEO host.
  if (pending >= 8) return Promise.resolve({ status: "unavailable" })
  pending++
  const result = queue.then(() => search(taxid, label)).catch((error): Result => {
    console.error("Could not look up Arabidopsis protein hit", error)
    cache.delete(key)
    return { status: "unavailable" }
  })
  queue = result.then(() => { pending-- })
  cache.set(key, result)
  if (cache.size > 2048) cache.delete(cache.keys().next().value)
  return result
}
