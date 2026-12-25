/** TEAM-7 (bar 30) — one built report as a file: PDF, Excel or CSV. The figures are the Result's own; nothing is worked out again here. Server only. */
import type ExcelJS from 'exceljs'
import { formatAuDate, ymdDiffDays } from '@/lib/date-au'
import { toCsv, type Cell, type FieldType, type ReportDef } from './report-builder'
import { reportPdf } from './report-pdf'
import type { Built } from './report-store'

export const FORMATS = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv; charset=utf-8' } as const
export type Format = keyof typeof FORMATS
export const periodWords = (p: Built['period']) => (!p ? 'As it stands today' : p.from === p.to ? formatAuDate(p.from) : `${formatAuDate(p.from)} to ${formatAuDate(p.to)}`)

const FMT: Partial<Record<FieldType, string>> = { money: '"$"#,##0.00', hours: '0.00', percent: '0.0', date: 'dd/mm/yyyy', number: 'General' }
/** Same rule as the CSV: a cell that is not on record is left empty, and a total with gaps says beside it how many rows were missing. */
export async function reportXlsx(name: string, b: Built): Promise<Buffer> {
  const m = await import('exceljs'), Book = ((m as unknown as { default?: { Workbook: unknown } }).default?.Workbook ?? (m as unknown as { Workbook: unknown }).Workbook) as new () => ExcelJS.Workbook
  const wb = new Book(), { columns, rows, totals } = b.result, ws = wb.addWorksheet(name.replace(/[\\/?*[\]:'!]/g, ' ').trim().slice(0, 28) || 'Report', { views: [{ state: 'frozen', ySplit: 3 }] })
  wb.creator = 'Aria'
  const gaps = columns.map((_, i) => rows.some(r => r[i].unknown > 0) || (totals?.[i].unknown ?? 0) > 0)
  const cell = (c: Cell, t: FieldType): ExcelJS.CellValue => (c.v === null ? null : t === 'money' ? Number(c.v) / 100 : t === 'date' ? new Date(String(c.v).slice(0, 10) + 'T00:00:00Z') : c.v)
  const line = (r: Cell[]) => r.flatMap((c, i) => [cell(c, columns[i].type), ...(gaps[i] ? [c.unknown] : [])])
  ws.addRow([name]).font = { bold: true, size: 14 }; ws.addRow([periodWords(b.period)])
  const h = ws.addRow(columns.flatMap((c, i) => [c.label, ...(gaps[i] ? [c.label + ', rows not on record'] : [])]))
  h.eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D5240' } } })
  for (const r of rows) ws.addRow(line(r))
  if (totals) { const t = ws.addRow(line(totals)); if (!columns[0].agg && !columns[0].derived) t.getCell(1).value = 'Total'; t.font = { bold: true } }
  columns.flatMap((c, i) => [c.type, ...(gaps[i] ? ['number' as const] : [])]).forEach((t, k) => {
    const col = ws.getColumn(k + 1); if (FMT[t]) col.numFmt = FMT[t]!
    let w = 10; for (let n = 3; n <= ws.rowCount; n++) { const v = ws.getRow(n).getCell(k + 1).value; w = Math.max(w, v instanceof Date ? 12 : String(v ?? '').length + 2) } col.width = Math.min(60, w)
  })
  if (b.notes.length) { ws.addRow([]); for (const n of b.notes) ws.addRow([n]) }
  return Buffer.from(await wb.xlsx.writeBuffer())
}
/** The daily team sheet and one week's roster are one page as long as they can be read; every other report runs on. */
export async function reportFile(format: Format, name: string, shop: string, def: ReportDef, b: Built): Promise<Buffer> {
  if (format === 'csv') return Buffer.from('\ufeff' + toCsv(b.result), 'utf8')
  if (format === 'xlsx') return reportXlsx(name, b)
  return reportPdf({ title: name, under: [shop, periodWords(b.period)].filter(Boolean).join(', '), result: b.result, notes: b.notes, upright: def.dataset === 'day', onePage: (def.dataset === 'day' && b.period?.from === b.period?.to) || (def.dataset === 'week' && !!b.period && ymdDiffDays(b.period.from, b.period.to) < 7) })
}
