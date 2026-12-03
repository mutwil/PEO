export class InvalidInput extends Error {}

export function text(value: unknown, field: string, max = 200, allowEmpty = false): string {
  if (typeof value !== "string" || value.length > max ||
      (!allowEmpty && !value.trim()) || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new InvalidInput(`${field} must be a string of at most ${max} characters`)
  }
  return value
}

export function integer(value: unknown, field: string, min: number, max: number): number {
  const number = typeof value === "string" && /^\d{1,10}$/.test(value) ? Number(value) : value
  if (typeof number !== "number" || !Number.isSafeInteger(number) || number < min || number > max) {
    throw new InvalidInput(`${field} must be an integer from ${min} to ${max}`)
  }
  return number
}

export function taxid(value: unknown): number {
  return integer(value, "taxid", 1, 2147483647)
}

export function objectId(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^[0-9a-f]{24}$/i.test(value)) {
    throw new InvalidInput(`${field} must be a MongoDB object ID`)
  }
  return value
}

export function record(value: unknown, fields: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(key => !fields.includes(key))) {
    throw new InvalidInput("Unexpected request fields")
  }
  return value as Record<string, unknown>
}

export function pagination(query: Record<string, unknown>) {
  return {
    pageIndex: integer(query.pageIndex ?? 0, "pageIndex", 0, 100000),
    pageSize: integer(query.pageSize ?? process.env.pageSize ?? 50, "pageSize", 1, 100),
  }
}

export function tableQuery(query: Record<string, unknown>, sortFields: readonly string[]) {
  const queryFilter = text(query.queryFilter ?? "", "queryFilter", 200, true)
  let sort: unknown = {}
  if (query.sortByObject !== undefined) {
    const raw = text(query.sortByObject, "sortByObject", 500)
    try {
      sort = JSON.parse(raw)
    } catch {
      throw new InvalidInput("sortByObject must be a JSON object")
    }
  }
  const sortByObject = record(sort, sortFields)
  if (Object.values(sortByObject).some(value => value !== 1 && value !== -1)) {
    throw new InvalidInput("Sort directions must be 1 or -1")
  }
  return { ...pagination(query), queryFilter, sortByObject }
}

export function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}
