import symbols from "../data/arabidopsis-symbols.json"

const entries = Object.entries(symbols).flatMap(([label, names]) =>
  names.map(name => ({ label, name, key: name.toUpperCase() }))
).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

export function findArabidopsisSymbols(term: string) {
  const key = term.toUpperCase()
  const matches = new Map<string, string>()
  if (!key) return matches
  let low = 0
  let high = entries.length
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (entries[mid].key < key) low = mid + 1
    else high = mid
  }
  for (let i = low; i < entries.length; i++) {
    const entry = entries[i]
    if (key.length < 3 ? entry.key !== key : !entry.key.startsWith(key)) break
    if (!matches.has(entry.label)) matches.set(entry.label, entry.name)
  }
  return matches
}
