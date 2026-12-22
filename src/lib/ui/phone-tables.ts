// PHONE-PASS — a table that is wider than a phone hides its last columns, and the last columns are where the buttons are
// (Approve, Edit, Pay). Fixing them one page at a time left about forty behind, so this is the general rule, like the
// floating-button one (fab-dodge.ts): at 640px or less, any dashboard table that does not fit its box becomes one card per
// row, each value labelled with its own column heading. A table that fits is left alone, and nothing changes on a desktop.
// The decision is here and unit-tested; components/ui/PhoneTables.tsx reads the page; globals.css draws it.

/** Heading for each cell of a row, following colspans. '' = no label (an empty heading, or a cell spanning the row). */
export function cellLabels(headings: string[], spans: number[]): string[] {
  let col = 0
  return spans.map(span => {
    const label = span > 1 ? '' : (headings[col] ?? '').trim()
    col += Math.max(1, span)
    return label
  })
}

export interface TableFacts {
  phone: boolean
  /** One header row, no rowspan: anything else is a matrix that only makes sense as a grid. */
  simple: boolean
  columns: number
  tableWidth: number
  boxWidth: number
  /** `data-keep-table`, or already handled by hand with `m-table-cards`. */
  optedOut: boolean
}

export function shouldBecomeCards(t: TableFacts): boolean {
  return t.phone && t.simple && !t.optedOut && t.columns >= 3 && t.boxWidth > 0 && t.tableWidth > t.boxWidth + 1
}
