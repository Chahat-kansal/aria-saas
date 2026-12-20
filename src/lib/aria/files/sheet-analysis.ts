/**
 * PARITY-3 P1 (E3) — SPREADSHEET / CSV ANALYSIS COMPUTED IN CODE, NOT BY THE MODEL.
 *
 * Before this, an attached spreadsheet reached the model as raw CSV text (first 10,000 chars per
 * sheet) and the model added up the columns itself — the exact failure GROUNDING-TEETH exists for:
 * a long column summed "in its head" comes out plausible and wrong, and a sheet cut at 10,000 chars
 * is summed over the rows it happened to see.
 *
 * This file reads EVERY row (no truncation for the maths) and computes, per sheet:
 *   · rows, and per column: filled count, numeric count, sum, mean, min, max (numeric columns)
 *   · distinct values + the top values for text columns
 *   · group totals: each text column with ≤ 25 distinct values × each numeric column
 * The model is handed these as "COMPUTED BY CODE" facts and told to quote them, never re-add.
 *
 * Pure: takes rows already parsed (array of arrays), no I/O, no model. Numbers are parsed the way
 * an Australian sheet writes them: "$1,234.50", "1 234", "(12.00)" (negative), "12%" (kept as 12).
 * A cell that is not cleanly a number is NOT a number — it is never coerced to 0 (an honest
 * "not numeric" beats a silent zero).
 */

export type Cell = string | number | boolean | null | undefined

export interface ColumnStats {
  name: string
  filled: number
  numeric: number
  /** Present only when every filled cell is numeric (or ≥ 90% numeric with the rest noted). */
  sum?: number
  mean?: number
  min?: number
  max?: number
  /** Filled cells that are not numbers, in a column treated as numeric. */
  nonNumeric?: number
  distinct?: number
  top?: Array<{ value: string; count: number }>
}

export interface GroupTotal {
  by: string
  of: string
  groups: Array<{ key: string; sum: number; count: number }>
}

export interface SheetAnalysis {
  sheet: string
  rows: number
  columns: ColumnStats[]
  groups: GroupTotal[]
}

const MAX_GROUP_KEYS = 25
const MAX_COLUMNS = 40

/** "$1,234.50" → 1234.5 · "(12.00)" → -12 · "12%" → 12 · "abc" → null · "" → null. */
export function parseNumber(v: Cell): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string') return null
  let s = v.trim()
  if (!s) return null
  let neg = false
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1).trim() }
  s = s.replace(/^(AUD|A\$|\$)\s*/i, '').replace(/\s*(AUD)$/i, '').replace(/%$/, '')
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1).trim() }
  s = s.replace(/^\$/, '')
  // Thousands separators: "1,234" / "1 234". A comma used as a decimal point is not AU style; refused.
  if (!/^\d{1,3}([, ]\d{3})*(\.\d+)?$|^\d+(\.\d+)?$|^\.\d+$/.test(s)) return null
  const n = Number(s.replace(/[, ]/g, ''))
  if (!Number.isFinite(n)) return null
  return neg ? -n : n
}

/** Round to cents for display stability; the sum itself is exact over the parsed values. */
const r2 = (n: number) => Math.round(n * 100) / 100

export function analyseRows(sheet: string, rows: Cell[][]): SheetAnalysis {
  const nonEmpty = rows.filter(r => Array.isArray(r) && r.some(c => c !== null && c !== undefined && String(c).trim() !== ''))
  if (nonEmpty.length === 0) return { sheet, rows: 0, columns: [], groups: [] }
  const header = nonEmpty[0].slice(0, MAX_COLUMNS).map((h, i) => {
    const s = h === null || h === undefined ? '' : String(h).trim()
    return s || 'Column ' + (i + 1)
  })
  const body = nonEmpty.slice(1)
  const columns: ColumnStats[] = []
  const numericCols: number[] = []
  const textCols: number[] = []

  header.forEach((name, ci) => {
    let filled = 0, numeric = 0, sum = 0, min = Infinity, max = -Infinity
    const counts = new Map<string, number>()
    for (const row of body) {
      const raw = row[ci]
      if (raw === null || raw === undefined || String(raw).trim() === '') continue
      filled++
      const n = parseNumber(raw)
      if (n !== null) { numeric++; sum += n; if (n < min) min = n; if (n > max) max = n }
      const key = String(raw).trim()
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    const stat: ColumnStats = { name, filled, numeric }
    // A column is numeric when at least 90% of its filled cells are numbers; the rest are counted,
    // never folded in as zeros.
    if (filled > 0 && numeric / filled >= 0.9) {
      stat.sum = r2(sum)
      stat.mean = r2(sum / numeric)
      stat.min = min
      stat.max = max
      if (numeric < filled) stat.nonNumeric = filled - numeric
      numericCols.push(ci)
    } else if (filled > 0) {
      stat.distinct = counts.size
      stat.top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([value, count]) => ({ value, count }))
      if (counts.size <= MAX_GROUP_KEYS && counts.size > 1) textCols.push(ci)
    }
    columns.push(stat)
  })

  const groups: GroupTotal[] = []
  for (const tc of textCols.slice(0, 3)) {
    for (const nc of numericCols.slice(0, 4)) {
      const m = new Map<string, { sum: number; count: number }>()
      for (const row of body) {
        const k = row[tc]
        const n = parseNumber(row[nc])
        if (k === null || k === undefined || String(k).trim() === '' || n === null) continue
        const key = String(k).trim()
        const g = m.get(key) ?? { sum: 0, count: 0 }
        g.sum += n; g.count++
        m.set(key, g)
      }
      if (m.size === 0) continue
      groups.push({
        by: header[tc], of: header[nc],
        groups: [...m.entries()].map(([key, g]) => ({ key, sum: r2(g.sum), count: g.count })).sort((a, b) => b.sum - a.sum),
      })
    }
  }
  return { sheet, rows: body.length, columns, groups }
}

const fmt = (n: number) => n.toLocaleString('en-AU', { maximumFractionDigits: 2 })

/** The facts block the model is handed, quoted verbatim. Deterministic text. */
export function formatSheetFacts(filename: string, analyses: SheetAnalysis[]): string {
  const out: string[] = []
  out.push(`COMPUTED BY CODE from every row of ${filename} (not by the model). Quote these figures exactly; never re-add a column yourself. If a figure you need is not here, say it was not computed — do not estimate it.`)
  for (const a of analyses) {
    out.push(`Sheet "${a.sheet}": ${a.rows} data row${a.rows === 1 ? '' : 's'}.`)
    for (const c of a.columns) {
      if (c.sum !== undefined) {
        out.push(`  · ${c.name}: numeric, ${c.numeric} values — total ${fmt(c.sum)}, average ${fmt(c.mean!)}, lowest ${fmt(c.min!)}, highest ${fmt(c.max!)}` + (c.nonNumeric ? ` (${c.nonNumeric} non-numeric cell${c.nonNumeric === 1 ? '' : 's'} left out)` : ''))
      } else if (c.filled > 0) {
        out.push(`  · ${c.name}: text, ${c.filled} filled, ${c.distinct} distinct` + (c.top && c.top.length ? ` — most common: ${c.top.map(t => `${t.value} (${t.count})`).join(', ')}` : ''))
      } else {
        out.push(`  · ${c.name}: empty`)
      }
    }
    for (const g of a.groups) {
      out.push(`  · Total ${g.of} by ${g.by}: ` + g.groups.map(x => `${x.key} ${fmt(x.sum)} (${x.count} row${x.count === 1 ? '' : 's'})`).join('; '))
    }
  }
  return out.join('\n')
}
