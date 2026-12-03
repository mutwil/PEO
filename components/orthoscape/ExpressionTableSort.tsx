import { useState, type ReactNode } from "react"

type Direction = "ascending" | "descending"
type SortValue = string | number | null

export function useExpressionTableSort<Column extends string | number>() {
  const [sort, setSort] = useState<{ column: Column; direction: Direction }>()

  function sortRows<Row>(rows: readonly Row[], valueFor: (row: Row, column: Column) => SortValue) {
    if (!sort) return rows

    return [...rows].sort((a, b) => {
      const left = valueFor(a, sort.column)
      const right = valueFor(b, sort.column)
      if (left === null) return right === null ? 0 : 1
      if (right === null) return -1
      const comparison = typeof left === "number" && typeof right === "number"
        ? left - right
        : String(left).localeCompare(String(right))
      return sort.direction === "ascending" ? comparison : -comparison
    })
  }

  function sortBy(column: Column) {
    setSort(previous => ({
      column,
      direction: previous?.column === column && previous.direction === "ascending" ? "descending" : "ascending",
    }))
  }

  return { sort, sortBy, sortRows }
}

export function ExpressionSortHeader<Column extends string | number>({
  column, sort, sortBy, className, children,
}: Pick<ReturnType<typeof useExpressionTableSort<Column>>, "sort" | "sortBy"> & {
  column: Column
  className: string
  children: ReactNode
}) {
  const direction = sort?.column === column ? sort.direction : undefined
  return (
    <th scope="col" className={className} aria-sort={direction}>
      <button type="button" className="inline-flex items-center gap-1 text-inherit hover:underline" onClick={() => sortBy(column)}>
        {children}
        <span aria-hidden="true">{direction === "ascending" ? "↑" : direction === "descending" ? "↓" : "↕"}</span>
      </button>
    </th>
  )
}
