// BRAIN-8 P1 — Word, PowerPoint and Excel files, IN-PROCESS, from the spec + ledger.
//
// Fixed templates driven by the model's structured JSON — no model-written code runs here. Every
// figure is substituted by code from the ledger (plainInline / typed cells); unknown prints
// "unknown". Same design tokens as the HTML page, so the three files look like one family.
//   · DOCX via `docx`  · PPTX via `pptxgenjs` (native, editable charts)  · XLSX via `exceljs`
//     (real number formats, frozen headers, and SUM formulas over the ledger's own cells)

import type { ArtifactCheckIssue, ArtifactLedger, ArtifactSpec, LedgerTable, SpecBlock } from '../types'
import { resolvePalette, type Palette } from '../design/tokens'
import { formatFigure, formatValue, todayAu, UNKNOWN_TEXT } from '../design/format'
import { resolveChart } from '../design/charts'
import { plainInline } from '../render/plain'
import { specFigureKeys } from '../spec'

const hex = (c: string) => c.replace('#', '').toUpperCase()
const PPTX_FACES = ['Inter', 'Fraunces'] as const

function allBlocks(spec: ArtifactSpec): SpecBlock[] {
  return spec.layout === 'deck' && spec.slides?.length ? spec.slides.flatMap(s => [{ type: 'heading', text: s.title, level: 2 } as SpecBlock, ...s.blocks]) : spec.blocks
}

function cellText(t: LedgerTable, r: Record<string, unknown>, key: string): string {
  const c = t.columns.find(x => x.key === key)
  const v = r[key]
  if (v === null || v === undefined) return c?.unit === 'text' ? '' : UNKNOWN_TEXT
  return formatValue(v as number | string, c?.unit ?? 'text')
}

/* ── DOCX ─────────────────────────────────────────────────────────────────────────────────────── */

export async function buildDocx(spec: ArtifactSpec, ledger: ArtifactLedger, issues: ArtifactCheckIssue[], opts: { businessName?: string | null; tz?: string } = {}): Promise<Buffer> {
  const d = await import('docx')
  const p: Palette = resolvePalette(spec.theme).palette
  const F = p.officeFaces?.display ?? 'Fraunces', B = p.officeFaces?.body ?? 'Inter', slant = F === 'Fraunces' // only the house face is set in italics
  const T = (s: string) => plainInline(s, ledger, issues)
  const children: InstanceType<typeof d.Paragraph | typeof d.Table>[] = []
  const para = (text: string, o: { bold?: boolean; size?: number; color?: string; italics?: boolean; font?: string; after?: number } = {}) =>
    new d.Paragraph({ spacing: { after: o.after ?? 120 }, children: [new d.TextRun({ text, bold: o.bold, size: o.size, color: o.color, italics: o.italics, font: o.font })] })

  children.push(para(((opts.businessName ?? ledger.business_name) ? (opts.businessName ?? ledger.business_name) + ' · ' : '') + todayAu(opts.tz ?? ledger.tz ?? undefined), { size: 16, color: hex(p.muted) }))
  children.push(para(T(spec.title), { size: 52, bold: true, italics: slant, color: hex(p.primary), font: F, after: 160 }))
  if (spec.subtitle) children.push(para(T(spec.subtitle), { size: 26, color: hex(p.muted), after: 280 }))

  const table = (t: LedgerTable, cols: string[] | undefined, limit: number) => {
    const columns = cols && cols.length ? t.columns.filter(c => cols.includes(c.key)) : t.columns
    const head = new d.TableRow({ tableHeader: true, children: columns.map(c => new d.TableCell({ shading: { type: d.ShadingType.SOLID, color: hex(p.primary), fill: hex(p.primary) }, children: [new d.Paragraph({ children: [new d.TextRun({ text: c.label, bold: true, color: hex(p.onPrimary), size: 18 })] })] })) })
    const rows = t.rows.slice(0, limit).map((r, i) => new d.TableRow({ children: columns.map(c => new d.TableCell({
      shading: i % 2 ? { type: d.ShadingType.SOLID, color: hex(p.surface), fill: hex(p.surface) } : undefined,
      children: [new d.Paragraph({ alignment: c.unit === 'text' || c.unit === 'date' ? d.AlignmentType.LEFT : d.AlignmentType.RIGHT, children: [new d.TextRun({ text: cellText(t, r, c.key), size: 18 })] })],
    })) }))
    return new d.Table({ width: { size: 100, type: d.WidthType.PERCENTAGE }, rows: [head, ...rows] })
  }

  for (const b of allBlocks(spec)) {
    switch (b.type) {
      case 'heading': children.push(new d.Paragraph({ heading: b.level === 3 ? d.HeadingLevel.HEADING_3 : d.HeadingLevel.HEADING_2, spacing: { before: 240, after: 100 }, children: [new d.TextRun({ text: T(b.text), italics: slant && b.level !== 3, bold: true, color: hex(p.primary), font: F, size: b.level === 3 ? 22 : 32 })] })); break
      case 'paragraph': children.push(para(T(b.text), { size: 21 })); break
      case 'bullets': for (const i of b.items) children.push(new d.Paragraph({ bullet: { level: 0 }, children: [new d.TextRun({ text: T(i), size: 21 })] })); break
      case 'callout': case 'quote': children.push(para(T(b.text), { italics: true, color: hex(p.primary), size: 22 })); break
      case 'kpis': for (const k of b.figures) { const f = ledger.figures[k]; if (f) children.push(new d.Paragraph({ spacing: { after: 80 }, children: [new d.TextRun({ text: f.label + ': ', color: hex(p.muted), size: 20 }), new d.TextRun({ text: formatFigure(f), bold: true, size: 24, color: hex(p.primary) })] })) } break
      case 'table': { const t = ledger.tables[b.table]; if (t) { if (b.title) children.push(para(b.title, { bold: true, size: 20 })); children.push(table(t, b.columns, b.limit ?? 20)); children.push(para('Source: ' + t.label, { size: 14, color: hex(p.muted) })) } break }
      case 'chart': { const c = resolveChart(ledger, b); if (c) { const t = { key: 'c', label: b.title ?? 'Chart data', source_id: '', as_of: null, columns: [{ key: 'l', label: 'Item', unit: 'text' as const }, { key: 'v', label: c.unitName === 'AUD' ? 'A$' : c.unitName, unit: (c.unitName === 'AUD' ? 'AUD' : c.unitName === '%' ? 'percent' : 'count') as 'AUD' | 'percent' | 'count' }], rows: c.labels.map((l, i) => ({ l, v: c.values[i] ?? null })) }; children.push(para(b.title ?? 'Chart data', { bold: true, size: 20 })); children.push(table(t, undefined, 24)) } break }
      case 'menu_section': {
        const t = ledger.tables[b.table ?? 'price_list']; if (!t) break
        children.push(new d.Paragraph({ alignment: d.AlignmentType.CENTER, spacing: { before: 240, after: 120 }, children: [new d.TextRun({ text: T(b.title), italics: slant, bold: true, font: F, size: 30, color: hex(p.primary) })] }))
        const want = (b.category ?? '').toLowerCase()
        for (const r of t.rows.filter(r => !want || String(r.category ?? '').toLowerCase() === want).slice(0, 40)) {
          children.push(new d.Paragraph({ tabStops: [{ type: 'right' as never, position: 9000 }], children: [new d.TextRun({ text: String(r.product ?? ''), size: 21 }), new d.TextRun({ text: '\t' + (r.price === null || r.price === undefined ? 'price unknown' : formatValue(r.price as number, 'AUD')), bold: true, size: 21, color: hex(p.primary) })] }))
          if (r.allergens) children.push(para(String(r.allergens), { size: 15, color: hex(p.muted), after: 60 }))
        }
        break
      }
      case 'divider': children.push(para('')); break
      case 'signature': children.push(para('\n\n______________________________', { after: 40 })); if (b.name) children.push(para(b.name, { bold: true })); if (b.role) children.push(para(b.role, { color: hex(p.muted) })); break
    }
  }
  children.push(para('Prepared with Aria · every figure is from your own records', { size: 14, color: hex(p.muted) }))

  const doc = new d.Document({
    creator: 'Aria', title: spec.title.slice(0, 120),
    styles: { default: { document: { run: { font: B, color: hex(p.ink) } } } },
    sections: [{
      properties: { page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } } },
      footers: { default: new d.Footer({ children: [new d.Paragraph({ alignment: d.AlignmentType.RIGHT, children: [new d.TextRun({ children: ['Page ', d.PageNumber.CURRENT, ' of ', d.PageNumber.TOTAL_PAGES], size: 14, color: hex(p.muted) })] })] }) },
      children,
    }],
  })
  return Buffer.from(await d.Packer.toBuffer(doc))
}

/* ── PPTX ─────────────────────────────────────────────────────────────────────────────────────── */

export async function buildPptx(spec: ArtifactSpec, ledger: ArtifactLedger, issues: ArtifactCheckIssue[], opts: { businessName?: string | null; tz?: string } = {}): Promise<Buffer> {
  const mod = await import('pptxgenjs')
  const Pptx = ((mod as unknown as { default?: unknown }).default ?? mod) as new () => import('pptxgenjs').default
  const pptx = new Pptx()
  pptx.layout = 'LAYOUT_WIDE'
  const p = resolvePalette(spec.theme).palette
  const T = (s: string) => plainInline(s, ledger, issues)
  // PowerPoint takes ONE face name per run (no CSS stack); Office falls back to its theme font.
  const [font, display] = p.officeFaces ? [p.officeFaces.body, p.officeFaces.display] : PPTX_FACES, slant = display === 'Fraunces'

  const title = pptx.addSlide()
  title.background = { color: hex(p.primary) }
  title.addShape('ellipse' as never, { x: 9.6, y: 3.6, w: 5, h: 5, fill: { color: hex(p.accent), transparency: 70 }, line: { color: hex(p.accent), transparency: 100 } })
  title.addText(((opts.businessName ?? ledger.business_name) ?? '') + '   ' + todayAu(opts.tz ?? ledger.tz ?? undefined), { x: 0.7, y: 0.5, w: 11, h: 0.4, fontFace: font, fontSize: 12, color: hex(p.onPrimary) })
  title.addText(T(spec.title), { x: 0.7, y: 2.3, w: 11.5, h: 1.6, fontFace: display, italic: slant, bold: true, fontSize: 44, color: hex(p.onPrimary) })
  if (spec.subtitle) title.addText(T(spec.subtitle), { x: 0.7, y: 3.9, w: 11, h: 0.8, fontFace: font, fontSize: 18, color: hex(p.onPrimary) })

  const slides = spec.slides && spec.slides.length ? spec.slides : [{ title: spec.title, blocks: spec.blocks }]
  slides.forEach((s, idx) => {
    const sl = pptx.addSlide()
    sl.background = { color: hex(p.paper) }
    sl.addShape('rect' as never, { x: 0, y: 0, w: 0.22, h: 7.5, fill: { color: hex(p.primary) }, line: { color: hex(p.primary) } })
    sl.addText(T(s.title), { x: 0.6, y: 0.35, w: 12, h: 0.9, fontFace: display, italic: slant, bold: true, fontSize: 30, color: hex(p.primary) })
    sl.addText(String(idx + 2) + ' / ' + String(slides.length + 1), { x: 11.8, y: 7.0, w: 1.2, h: 0.3, fontSize: 9, color: hex(p.muted), align: 'right' })
    let y = 1.4
    for (const b of s.blocks) {
      if (y > 6.8) break
      if (b.type === 'paragraph' || b.type === 'callout' || b.type === 'quote') { sl.addText(T(b.text), { x: 0.6, y, w: 12, h: 0.9, fontFace: font, fontSize: 16, color: hex(p.ink), valign: 'top' }); y += 1.0 }
      else if (b.type === 'bullets') { sl.addText(b.items.map(i => ({ text: T(i), options: { bullet: true } })), { x: 0.6, y, w: 12, h: Math.min(4, 0.45 * b.items.length + 0.2), fontFace: font, fontSize: 16, color: hex(p.ink), valign: 'top' }); y += Math.min(4, 0.45 * b.items.length + 0.3) }
      else if (b.type === 'heading') { sl.addText(T(b.text), { x: 0.6, y, w: 12, h: 0.6, fontFace: display, italic: slant, bold: true, fontSize: 20, color: hex(p.primary) }); y += 0.7 }
      else if (b.type === 'kpis') {
        const figs = b.figures.map(k => ledger.figures[k]).filter(Boolean).slice(0, 4)
        const w = 12 / Math.max(1, figs.length)
        figs.forEach((f, i) => {
          sl.addShape('roundRect' as never, { x: 0.6 + i * w, y, w: w - 0.2, h: 1.5, fill: { color: hex(p.surface) }, line: { color: hex(p.accent), width: 1 }, rectRadius: 0.1 })
          sl.addText(f!.label.toUpperCase(), { x: 0.75 + i * w, y: y + 0.1, w: w - 0.5, h: 0.4, fontFace: font, fontSize: 10, color: hex(p.muted) })
          sl.addText(formatFigure(f), { x: 0.75 + i * w, y: y + 0.5, w: w - 0.5, h: 0.8, fontFace: display, italic: slant, bold: true, fontSize: 28, color: hex(f!.value === null ? p.warn : p.primary) })
        })
        y += 1.7
      } else if (b.type === 'chart') {
        const c = resolveChart(ledger, b)
        if (c && c.values.some(v => v !== null)) {
          // Native (editable) chart; unknown points are left out, never drawn as 0.
          const pts = c.labels.map((l, i) => [l, c.values[i]] as const).filter(([, v]) => v !== null)
          const type = c.chart === 'line' ? pptx.ChartType.line : c.chart === 'pie' ? pptx.ChartType.doughnut : pptx.ChartType.bar
          sl.addChart(type, [{ name: b.title ?? c.unitName, labels: pts.map(x => x[0]), values: pts.map(x => x[1] as number) }], {
            x: 0.6, y, w: 12, h: Math.min(4.6, 6.9 - y), chartColors: p.series.map(hex), showLegend: c.chart === 'pie', catAxisLabelColor: hex(p.muted), valAxisLabelColor: hex(p.muted), valGridLine: { color: hex(p.rule), style: 'dash', size: 0.5 },
            showTitle: !!b.title, title: b.title, titleFontFace: font, titleFontSize: 12, titleColor: hex(p.ink),
          })
          y += Math.min(4.6, 6.9 - y) + 0.2
        }
      } else if (b.type === 'table' || b.type === 'menu_section') {
        const t = ledger.tables[b.type === 'table' ? b.table : (b.table ?? 'price_list')]
        if (!t) continue
        const want = b.type === 'menu_section' ? (b.category ?? '').toLowerCase() : ''
        const cols = b.type === 'table' && b.columns?.length ? t.columns.filter(c => b.columns!.includes(c.key)) : t.columns.filter(c => b.type !== 'menu_section' || c.key === 'product' || c.key === 'price')
        const rows = t.rows.filter(r => !want || String(r.category ?? '').toLowerCase() === want).slice(0, Math.min(b.type === 'table' ? (b.limit ?? 10) : 12, 12))
        const data = [cols.map(c => ({ text: c.label, options: { bold: true, color: hex(p.onPrimary), fill: { color: hex(p.primary) } } })), ...rows.map(r => cols.map(c => ({ text: cellText(t, r, c.key), options: { align: (c.unit === 'text' || c.unit === 'date' ? 'left' : 'right') as 'left' | 'right' } })))]
        sl.addTable(data, { x: 0.6, y, w: 12, fontFace: font, fontSize: 12, color: hex(p.ink), border: { type: 'solid', color: hex(p.rule), pt: 0.5 }, autoPage: false })
        y += 0.4 * (rows.length + 1) + 0.3
      }
    }
    if (s.notes) sl.addNotes(T(s.notes))
  })
  const out = await pptx.write({ outputType: 'nodebuffer' })
  return Buffer.from(out as ArrayBuffer)
}

/* ── XLSX ─────────────────────────────────────────────────────────────────────────────────────── */

const XLSX_FMT: Record<string, string> = { AUD: '"A$"#,##0.00;[Red]-"A$"#,##0.00', count: '#,##0', percent: '0.0"%"', hours: '0.00', date: 'dd/mm/yyyy', text: '@' }

export async function buildXlsx(spec: ArtifactSpec, ledger: ArtifactLedger, issues: ArtifactCheckIssue[]): Promise<Buffer> {
  const Excel = await import('exceljs')
  const WB = ((Excel as unknown as { default?: { Workbook: unknown } }).default?.Workbook ?? (Excel as unknown as { Workbook: unknown }).Workbook) as new () => import('exceljs').Workbook
  const wb = new WB()
  wb.creator = 'Aria'
  const p = resolvePalette(spec.theme).palette
  const headFill = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF' + hex(p.primary) } }
  const headFont = { bold: true, color: { argb: 'FF' + hex(p.onPrimary) }, name: 'Inter' }

  // Sheet 1 — the figures this artifact uses, with their source. Unknown is a blank cell + "unknown".
  const { figures: figKeys, tables: tableKeys } = specFigureKeys(spec)
  const ws = wb.addWorksheet('Summary', { views: [{ state: 'frozen', ySplit: 3 }] })
  ws.getCell('A1').value = plainInline(spec.title, ledger, issues)
  ws.getCell('A1').font = { bold: true, italic: true, size: 16, color: { argb: 'FF' + hex(p.primary) }, name: 'Fraunces' }
  ws.getRow(3).values = ['Figure', 'Value', 'Status', 'Source', 'As of']
  ws.getRow(3).eachCell(c => { c.fill = headFill; c.font = headFont })
  const keysToShow = figKeys.length ? figKeys : Object.keys(ledger.figures)
  keysToShow.forEach((k, i) => {
    const f = ledger.figures[k]
    if (!f) return
    const row = ws.getRow(4 + i)
    row.getCell(1).value = f.label
    if (typeof f.value === 'number') { row.getCell(2).value = f.value; row.getCell(2).numFmt = XLSX_FMT[f.unit] ?? 'General' }
    else if (typeof f.value === 'string') row.getCell(2).value = f.value
    row.getCell(3).value = f.value === null ? 'unknown' : 'verified'
    row.getCell(4).value = f.source_id
    row.getCell(5).value = f.as_of ? f.as_of.slice(0, 10).split('-').reverse().join('/') : ''
  })
  ws.columns = [{ width: 44 }, { width: 18 }, { width: 12 }, { width: 26 }, { width: 14 }]

  // One sheet per table the artifact uses (or every table, for a spreadsheet artifact), with totals as
  // live SUM formulas over the sheet's own cells — the owner can edit a cell and the total follows.
  const tkeys = spec.kind === 'spreadsheet' && !tableKeys.length ? Object.keys(ledger.tables) : tableKeys
  for (const tk of tkeys) {
    const t = ledger.tables[tk]
    if (!t || !t.rows.length) continue
    const sh = wb.addWorksheet(t.label.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] })
    sh.columns = t.columns.map(c => ({ header: c.label, key: c.key, width: c.unit === 'text' ? 34 : 16, style: { numFmt: XLSX_FMT[c.unit] } }))
    sh.getRow(1).eachCell(c => { c.fill = headFill; c.font = headFont })
    for (const r of t.rows) {
      const vals: Record<string, unknown> = {}
      for (const c of t.columns) {
        const v = r[c.key]
        vals[c.key] = v === null || v === undefined ? null : c.unit === 'date' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? new Date(v.slice(0, 10) + 'T00:00:00Z') : v
      }
      sh.addRow(vals)
    }
    const last = t.rows.length + 1
    const totalRow = sh.getRow(last + 1)
    let wroteTotal = false
    t.columns.forEach((c, i) => {
      if (c.unit !== 'AUD' && c.unit !== 'count' && c.unit !== 'hours') return
      // A price list's prices do not add up to anything meaningful.
      if (tk === 'price_list') return
      const col = sh.getColumn(i + 1).letter
      totalRow.getCell(i + 1).value = { formula: 'SUM(' + col + '2:' + col + last + ')' }
      totalRow.getCell(i + 1).numFmt = XLSX_FMT[c.unit]!
      totalRow.getCell(i + 1).font = { bold: true }
      wroteTotal = true
    })
    if (wroteTotal) { totalRow.getCell(1).value = 'Total'; totalRow.getCell(1).font = { bold: true } }
    sh.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: t.columns.length } }
  }
  return Buffer.from(await wb.xlsx.writeBuffer())
}

/** CSV of the first table the artifact uses (Excel-safe: formula-leading cells are quoted with '). */
export function buildCsv(spec: ArtifactSpec, ledger: ArtifactLedger): string | null {
  const { tables } = specFigureKeys(spec)
  const t = ledger.tables[tables[0] ?? ''] ?? (spec.kind === 'spreadsheet' ? Object.values(ledger.tables)[0] : undefined)
  if (!t) return null
  const q = (s: string) => { const v = /^[=+\-@]/.test(s) ? "'" + s : s; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v }
  return [t.columns.map(c => q(c.label)).join(','), ...t.rows.map(r => t.columns.map(c => { const v = r[c.key]; return v === null || v === undefined ? '' : q(typeof v === 'number' ? String(v) : String(v)) }).join(','))].join('\n')
}
