import { DataType, type Table } from "apache-arrow";

/** A categorical column decoded to dense codes; code -1 = missing. */
export interface CategoricalColumn {
  kind: "categorical";
  codes: Int32Array;
  labels: string[];
  counts: number[];
}

/** A numeric column; valid[i] = 0 marks missing values. */
export interface NumericColumn {
  kind: "numeric";
  values: Float32Array;
  valid: Uint8Array;
}

export type DecodedColumn = CategoricalColumn | NumericColumn;

/** Decode a (dictionary) string column. Dictionary columns are mapped through their
 *  index arrays without touching each string, so millions of cells decode quickly. */
export function decodeCategorical(table: Table, name: string): CategoricalColumn {
  const col = table.getChild(name);
  if (!col) throw new Error(`missing column ${name}`);
  const n = col.length;
  const codes = new Int32Array(n);
  const index = new Map<string, number>();
  const labels: string[] = [];
  const code = (v: unknown) => {
    if (v === null || v === undefined) return -1;
    const s = String(v);
    let c = index.get(s);
    if (c === undefined) { c = labels.length; index.set(s, c); labels.push(s); }
    return c;
  };
  const fast = DataType.isDictionary(col.type) && col.data.every((d) => d.offset === 0);
  if (fast) {
    let off = 0;
    for (const d of col.data) {
      const dict = d.dictionary!;
      const map = new Int32Array(dict.length);
      for (let k = 0; k < dict.length; k++) map[k] = code(dict.get(k));
      const idx = d.values as Int8Array | Int16Array | Int32Array;
      const nb = d.nullCount > 0 ? d.nullBitmap : null;
      for (let i = 0; i < d.length; i++) {
        codes[off + i] = nb && !((nb[i >> 3] >> (i & 7)) & 1) ? -1 : map[idx[i]];
      }
      off += d.length;
    }
  } else {
    for (let i = 0; i < n; i++) codes[i] = code(col.get(i));
  }
  const counts = new Array(labels.length).fill(0);
  for (let i = 0; i < n; i++) if (codes[i] >= 0) counts[codes[i]]++;
  return { kind: "categorical", codes, labels, counts };
}

export function decodeNumeric(table: Table, name: string): NumericColumn {
  const col = table.getChild(name);
  if (!col) throw new Error(`missing column ${name}`);
  const n = col.length;
  const values = new Float32Array(n);
  const valid = new Uint8Array(n);
  if (col.nullCount === 0) {
    values.set(col.toArray() as ArrayLike<number>);
    for (let i = 0; i < n; i++) valid[i] = Number.isFinite(values[i]) ? 1 : 0;
  } else {
    for (let i = 0; i < n; i++) {
      const v = col.get(i);
      if (v !== null && v !== undefined && Number.isFinite(Number(v))) { values[i] = Number(v); valid[i] = 1; }
    }
  }
  return { kind: "numeric", values, valid };
}

/** Approximate quantile over valid entries from an evenly strided sample of at most maxSample values. */
export function quantile(values: Float32Array, valid: Uint8Array | null, q: number,
                         positiveOnly = false, maxSample = 200_000): number {
  const stride = Math.max(1, Math.floor(values.length / maxSample));
  const xs: number[] = [];
  for (let i = 0; i < values.length; i += stride) {
    if (valid && !valid[i]) continue;
    if (positiveOnly && !(values[i] > 0)) continue;
    xs.push(values[i]);
  }
  if (!xs.length) return 0;
  xs.sort((a, b) => a - b);
  const pos = Math.min(xs.length - 1, Math.max(0, Math.round(q * (xs.length - 1))));
  return xs[pos];
}

/** Quantile over a sparse vector's stored (non-zero) values. */
export function quantileOf(values: Float32Array, q: number): number {
  return quantile(values, null, q, true);
}
