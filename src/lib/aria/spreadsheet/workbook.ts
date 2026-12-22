import type ExcelJS from 'exceljs'
import { colLetters, evaluate, type Cell } from './formula'

/**
 * GAPS-1 (C5 / D4) — EXCEL FILES THAT CALCULATE.
 *   · exportWorkbook — the "in Excel" export: typed columns, frozen headers, a filter, live totals, and a
 *     live value column where the rows hold both parts (price or cost × stock). Unknown stays blank.
 *   · modelWorkbook — a cash-flow, roster-cost or pricing model: the cells and formulas Aria proposes, each
 *     formula checked and worked out by formula.ts. Typed-in numbers are blue, formulas black, and a Notes
 *     sheet says where the typed-in numbers came from, so nobody mistakes an assumption for a record.
 */
const DEEP = 'FF2D5240', HEAD_INK = 'FFFFFFFF', INPUT_BLUE = 'FF1D4ED8'
const FMT = { money: '"$"#,##0.00;[Red]-"$"#,##0.00', number: '#,##0.##', percent: '0.0%', date: 'dd/mm/yyyy', text: '@' } as const
export type ColumnFormat = keyof typeof FMT

async function newBook(): Promise<ExcelJS.Workbook> {
  const m = await import('exceljs')
  const WB = ((m as unknown as { default?: { Workbook: unknown } }).default?.Workbook ?? (m as unknown as { Workbook: unknown }).Workbook) as new () => ExcelJS.Workbook
  const wb = new WB()
  wb.creator = 'Aria'
  wb.calcProperties = { fullCalcOnLoad: true }
  return wb
}
const sheetName = (s: string, used: Set<string>) => {
  const base = s.replace(/[\\/?*[\]:'!]/g, ' ').trim().slice(0, 28) || 'Sheet'
  let n = base; for (let k = 2; used.has(n.toLowerCase()); k++) n = base + ' ' + k
  used.add(n.toLowerCase()); return n
}
const head = (row: ExcelJS.Row) => row.eachCell(c => { c.font = { bold: true, color: { argb: HEAD_INK } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: DEEP } } })
const human = (k: string) => { const s = k.replace(/_cents$/, '').replace(/_/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1) }

const MONEY_KEY = /(^|_)(price|cost|total|amount|spent|spend|revenue|value|gst|tax|discount|subtotal|balance)(_|$)/
/** Only things that add up: a price or a cost PER ITEM does not. */
const SUMMABLE = /^(total_amount|total|amount|subtotal|line_total|total_spent|total_spend|revenue|tax_amount|gst_total|discount_amount|stock_quantity|items_on_hand|quantity|visit_count|hours_worked)$/

export async function exportWorkbook(title: string, rows: Array<Record<string, unknown>>): Promise<Buffer> {
  const wb = await newBook()
  const ws = wb.addWorksheet(sheetName(title, new Set()), { views: [{ state: 'frozen', ySplit: 1 }] })
  const keys = [...new Set(rows.flatMap(r => Object.keys(r)))]
  const kind = (k: string): ColumnFormat | null => {
    const v = rows.map(r => r[k]).filter(x => x !== null && x !== undefined)
    const numeric = v.length > 0 && v.every(x => typeof x === 'number' || (typeof x === 'string' && /^-?\d+(\.\d+)?$/.test(x) && MONEY_KEY.test(k)))
    if (numeric) return /_cents$/.test(k) || MONEY_KEY.test(k) ? 'money' : /pct|percent/.test(k) ? 'number' : 'number'
    if (v.length > 0 && v.every(x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}/.test(x))) return 'date'
    return null
  }
  const kinds = keys.map(kind)
  // A value column only when both parts are really there; the header says which price it uses.
  const stock = keys.indexOf('stock_quantity') >= 0 ? 'stock_quantity' : keys.indexOf('items_on_hand') >= 0 ? 'items_on_hand' : null
  const per = stock ? (keys.includes('cost_price') ? 'cost_price' : keys.includes('price') ? 'price' : null) : null
  const headers = keys.map(human); if (per) headers.push(per === 'cost_price' ? 'Stock value at cost' : 'Stock value at sell price')
  ws.columns = headers.map((h, i) => ({ header: h, width: Math.min(40, Math.max(12, h.length + 4, kinds[i] === null ? 24 : 0)), style: { numFmt: FMT[kinds[i] ?? (i >= keys.length ? 'money' : 'text')] } }))
  head(ws.getRow(1))
  const cell = (v: unknown, k: ColumnFormat | null, key: string): ExcelJS.CellValue => {
    if (v === null || v === undefined) return null
    if (k === 'money' || k === 'number') { const n = Number(v); return /_cents$/.test(key) ? n / 100 : n }
    if (k === 'date') return new Date(String(v).length === 10 ? v + 'T00:00:00Z' : String(v))
    return typeof v === 'object' ? JSON.stringify(v) : (v as ExcelJS.CellValue)
  }
  const si = stock ? keys.indexOf(stock) : -1, pi = per ? keys.indexOf(per) : -1
  const totals = new Map<number, number>()
  const addTotal = (i: number, v: unknown) => { if (typeof v === 'number') totals.set(i, (totals.get(i) ?? 0) + v) }
  rows.forEach((r, n) => {
    const vals: ExcelJS.CellValue[] = keys.map((k, i) => cell(r[k], kinds[i], k))
    vals.forEach((v, i) => { if (SUMMABLE.test(keys[i].replace(/_cents$/, '')) && (kinds[i] === 'money' || kinds[i] === 'number')) addTotal(i, v) })
    if (per) {
      const a = vals[pi], b = vals[si], at = n + 2
      // Either part unknown → blank, not $0.00.
      if (typeof a === 'number' && typeof b === 'number') { vals.push({ formula: colLetters(pi + 1) + at + '*' + colLetters(si + 1) + at, result: a * b }); addTotal(keys.length, a * b) } else vals.push(null)
    }
    ws.addRow(vals)
  })
  const last = rows.length + 1
  if (totals.size > 0) {
    const t = ws.getRow(last + 1)
    totals.forEach((v, i) => { const L = colLetters(i + 1); t.getCell(i + 1).value = { formula: 'SUM(' + L + '2:' + L + last + ')', result: Math.round(v * 100) / 100 }; t.getCell(i + 1).font = { bold: true } })
    if (!totals.has(0)) t.getCell(1).value = 'Total'
    t.getCell(1).font = { bold: true }
  }
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: last, column: headers.length } }
  return Buffer.from(await wb.xlsx.writeBuffer())
}

export interface ModelSheet { name: string; columns: Array<{ header: string; format?: ColumnFormat }>; rows: Cell[][] }
export interface ModelInput { title: string; sheets: ModelSheet[]; notes: string[] }

/** Check the tool's input. Returns the model, or the reason it cannot be built (told to the model to fix). */
export function readModel(raw: Record<string, unknown>): ModelInput | { error: string } {
  const sheets = Array.isArray(raw.sheets) ? raw.sheets : []
  if (sheets.length < 1 || sheets.length > 6) return { error: 'Give 1 to 6 sheets.' }
  const notes = (Array.isArray(raw.notes) ? raw.notes : []).map(n => String(n).slice(0, 300)).filter(Boolean).slice(0, 30)
  if (notes.length === 0) return { error: 'Add notes saying where each typed-in number came from (a record you read, the owner, or an assumption).' }
  const out: ModelSheet[] = []
  for (const s of sheets as Array<Record<string, unknown>>) {
    const columns = (Array.isArray(s?.columns) ? s.columns : []).slice(0, 40).map((c: unknown) => {
      const x = (c ?? {}) as { header?: unknown; format?: unknown }
      return { header: String(typeof c === 'string' ? c : x.header ?? '').slice(0, 60), ...(typeof x.format === 'string' && x.format in FMT ? { format: x.format as ColumnFormat } : {}) }
    })
    const rows = (Array.isArray(s?.rows) ? s.rows : []).slice(0, 500).map((r: unknown) => (Array.isArray(r) ? r : []).slice(0, columns.length).map((v: unknown): Cell => (v === null || v === undefined || v === '' ? null : typeof v === 'number' && Number.isFinite(v) ? v : String(v).slice(0, 400))))
    if (!columns.length || !rows.length) return { error: 'Every sheet needs columns and rows.' }
    out.push({ name: String(s.name ?? 'Sheet').replace(/[\\/?*[\]:'!]/g, ' ').trim().slice(0, 28) || 'Sheet', columns, rows })
  }
  if (new Set(out.map(s => s.name.toLowerCase())).size !== out.length) return { error: 'Give each sheet a different name.' }
  if (!out.some(s => s.rows.some(r => r.some(isFormula)))) return { error: 'This has no formulas. Use generate_report for a plain list.' }
  return { title: String(raw.title ?? 'Spreadsheet').slice(0, 80), sheets: out, notes }
}
const isFormula = (v: Cell): v is string => typeof v === 'string' && v.startsWith('=')

/** Work every formula out (row 1 is the header, so data starts at row 2). Throws a plain reason naming the cell. */
export function solve(sheets: ModelSheet[]): Cell[][][] {
  const done = sheets.map(s => s.rows.map(r => r.map(v => (isFormula(v) ? undefined : v) as Cell | undefined)))
  const busy = new Set<string>()
  const at = (si: number, c: number, r: number): Cell => {
    if (r === 1) return sheets[si].columns[c - 1]?.header ?? null
    const raw = sheets[si].rows[r - 2]?.[c - 1]
    if (raw === undefined) return null
    const have = done[si][r - 2][c - 1]
    if (have !== undefined) return have
    const key = si + ':' + c + ':' + r
    if (busy.has(key)) throw new Error('it refers to itself')
    busy.add(key)
    try {
      const v = evaluate(raw as string, (name, cc, rr) => {
        const k = name === null ? si : sheets.findIndex(s => s.name.toLowerCase() === name.toLowerCase())
        if (k < 0) throw new Error('there is no sheet called "' + name + '"')
        return at(k, cc, rr)
      })
      done[si][r - 2][c - 1] = v
      return v
    } catch (e) {
      const msg = (e as Error).message
      throw /^Cell /.test(msg) ? e : new Error('Cell ' + colLetters(c) + r + ' on "' + sheets[si].name + '": ' + msg)
    } finally { busy.delete(key) }
  }
  return sheets.map((s, si) => s.rows.map((r, ri) => r.map((_, ci) => at(si, ci + 1, ri + 2))))
}

export async function modelWorkbook(m: ModelInput): Promise<{ buffer: Buffer; values: Cell[][][]; formulas: number }> {
  const values = solve(m.sheets)
  const wb = await newBook()
  let formulas = 0
  m.sheets.forEach((s, si) => {
    const ws = wb.addWorksheet(s.name, { views: [{ state: 'frozen', ySplit: 1 }] })
    ws.columns = s.columns.map((c, i) => ({ header: c.header, width: Math.min(44, Math.max(12, c.header.length + 4, i === 0 ? 26 : 0)) }))
    head(ws.getRow(1))
    s.rows.forEach((r, ri) => r.forEach((v, ci) => {
      const cell = ws.getCell(ri + 2, ci + 1), res = values[si][ri][ci]
      if (isFormula(v)) { formulas++; cell.value = { formula: v.slice(1), result: res ?? undefined } as ExcelJS.CellFormulaValue }
      else { cell.value = v; if (typeof v === 'number') cell.font = { color: { argb: INPUT_BLUE } } }
      if (typeof res === 'number') cell.numFmt = FMT[s.columns[ci].format ?? 'number']
    }))
  })
  const notes = wb.addWorksheet(sheetName('Notes', new Set(m.sheets.map(s => s.name.toLowerCase()))))
  notes.columns = [{ width: 100 }]
  notes.addRow([m.title]).font = { bold: true, size: 14 }
  notes.addRow(['Blue numbers are typed in: check them, and change them to see the rest update. Black numbers are formulas.'])
  notes.addRow([])
  m.notes.forEach(n => { notes.addRow([n]).getCell(1).alignment = { wrapText: true, vertical: 'top' } })
  return { buffer: Buffer.from(await wb.xlsx.writeBuffer()), values, formulas }
}
