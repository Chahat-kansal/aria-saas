// SIM-1 — a decision tool as a spreadsheet that still works: every result is a live formula over the
// input cells, so changing a yellow cell changes the answer in Excel exactly as a slider does on the page.
//
// The formulas are translated from the SAME parsed formulas the page runs (expr.ts) and each cell carries
// the value Aria computed, so a viewer that does not recalculate shows the right number too. A blank input
// gives "unknown", never a result built on an invisible zero.

import { ariaExpr, type ExprNode } from './expr'
import { decisionCore, type Values } from './decision-core'
import type { ToolAppSpec } from './spec'

const FMT: Record<string, string> = { AUD: '"A$"#,##0.00;[Red]-"A$"#,##0.00', percent: '0.0#"%"', hours: '0.0#', number: '#,##0.##' }

/** One parsed formula → Excel. `cell` maps a key to its address. Pure. */
export function toExcel(n: ExprNode, cell: (key: string) => string): string {
  const t = (x: ExprNode) => toExcel(x, cell)
  switch (n.k) {
    case 'n': return String(n.v)
    case 'r': return cell(n.v)
    case 'g': return 'NA()'
    case 'u': return n.op === '!' ? 'NOT(' + t(n.a) + ')' : '(-' + t(n.a) + ')'
    case 'b': {
      if (n.op === '&&') return 'AND(' + t(n.a) + ',' + t(n.b) + ')'
      if (n.op === '||') return 'OR(' + t(n.a) + ',' + t(n.b) + ')'
      if (n.op === '%') { const a = t(n.a), b = t(n.b); return '(' + a + '-' + b + '*TRUNC(' + a + '/' + b + '))' } // JS keeps the sign of the first number
      const op = n.op === '==' ? '=' : n.op === '!=' ? '<>' : n.op
      return '(' + t(n.a) + op + t(n.b) + ')'
    }
    case 'f': {
      const a = n.a.map(t)
      switch (n.f) {
        case 'if': return 'IF(' + a.join(',') + ')'
        case 'round': return 'ROUND(' + a[0] + ',' + (a[1] ?? '0') + ')'
        case 'floor': return 'INT(' + a[0] + ')'
        case 'ceil': return '(-INT(-(' + a[0] + ')))'
        case 'abs': return 'ABS(' + a[0] + ')'
        case 'pow': return 'POWER(' + a.join(',') + ')'
        case 'min': return 'MIN(' + a.join(',') + ')'
        case 'max': return 'MAX(' + a.join(',') + ')'
      }
      return 'NA()'
    }
  }
}

/** A text literal. Excel allows 255 characters per literal, so a long sentence is joined from pieces. */
const lit = (s: string): string => (s.match(/[\s\S]{1,240}/g) ?? ['']).map(p => '"' + p.replace(/"/g, '""') + '"').join('&')

interface Column { inputs: Record<string, string>; outputs: Record<string, string> }

export async function buildDecisionXlsx(app: ToolAppSpec, p: { businessName: string | null; dateText: string; primaryHex: string; onPrimaryHex: string }): Promise<Buffer> {
  const Excel = await import('exceljs')
  const WB = ((Excel as unknown as { default?: { Workbook: unknown } }).default?.Workbook ?? (Excel as unknown as { Workbook: unknown }).Workbook) as new () => import('exceljs').Workbook
  const wb = new WB(); wb.creator = 'Aria'; wb.calcProperties.fullCalcOnLoad = true
  const d = app.decision!, core = decisionCore(app)
  const hex = (h: string) => 'FF' + h.replace('#', '').toUpperCase()
  const head = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: hex(p.primaryHex) } }
  const inputFill = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFFFF6D6' } }
  const F = new Map(app.fields.map(f => [f.key, f]))
  const unit = (k: string) => core.unitOf(k).unit

  const formula = (src: string, c: Column): string => {
    const cell = (k: string) => c.outputs[k] ?? (F.get(k)?.type === 'checkbox' ? '(' + c.inputs[k] + '="Yes")' : F.get(k)?.optional ? 'N(' + c.inputs[k] + ')' : c.inputs[k]!)
    return toExcel(ariaExpr(src).ast, cell)
  }
  /** Every input the formula rests on that must hold a number. */
  const needs = (src: string, c: Column) => core.deps(src).filter(k => F.get(k)!.type !== 'checkbox' && !F.get(k)!.optional).map(k => c.inputs[k]!)
  const guarded = (src: string, c: Column, body: string) => { const n = needs(src, c); return n.length ? 'IF(COUNT(' + n.join(',') + ')<' + n.length + ',"unknown",IFERROR(' + body + ',"unknown"))' : 'IFERROR(' + body + ',"unknown")' }
  const text = (t: string, c: Column): string => {
    const parts: string[] = []; let at = 0
    for (const m of t.matchAll(/\{\{(abs:)?([a-z][a-z0-9_]*)\}\}/g)) {
      if (m.index! > at) parts.push(lit(t.slice(at, m.index)))
      const ref = c.outputs[m[2]!] ?? c.inputs[m[2]!]!, u = unit(m[2]!), dp = core.unitOf(m[2]!).dp
      const v = m[1] ? 'ABS(' + ref + ')' : ref
      const places = u === 'AUD' ? 2 : dp ?? (u === 'percent' || u === 'hours' ? 1 : 2)
      parts.push(u === 'AUD' ? 'TEXT(' + v + ',"A$#,##0.00;-A$#,##0.00")' : 'ROUND(' + v + ',' + places + ')' + (u === 'percent' ? '&"%"' : u === 'hours' ? '&" h"' : ''))
      at = m.index! + m[0].length
    }
    if (at < t.length) parts.push(lit(t.slice(at)))
    return parts.join('&') || '""'
  }
  const pick = (c: Column, of: (i: number) => string): string => {
    let out = '"unknown"'
    for (let i = d.verdict.length - 1; i >= 0; i--) { const r = d.verdict[i]!; out = r.when === '1' ? of(i) : 'IF(' + formula(r.when, c) + ',' + of(i) + ',' + out + ')' }
    const all = [...new Set(d.verdict.flatMap(r => needs(r.when, c)))]
    const body = 'IFERROR(' + out + ',"Can\'t be worked out with these numbers")'
    return all.length ? 'IF(COUNT(' + all.join(',') + ')<' + all.length + ',"Fill in the yellow cells that are blank",' + body + ')' : body
  }
  const answers = (values: Values) => {
    const v = core.run(values), r = core.verdict(v), rule = d.verdict[r.index]
    return { v, answer: r.state === 'ok' ? rule!.answer : 'Fill in the yellow cells that are blank', say: r.state === 'ok' ? core.fill(rule!.text, v) : 'Fill in the yellow cells that are blank' }
  }
  const put = (ws: import('exceljs').Worksheet, a: string, f: string, result: unknown, u?: string) => {
    const c = ws.getCell(a); c.value = { formula: f, result: (result ?? 'unknown') as number | string }
    if (u) c.numFmt = FMT[u] ?? 'General'
  }
  const setInput = (ws: import('exceljs').Worksheet, a: string, k: string, v: unknown) => {
    const f = F.get(k)!, c = ws.getCell(a)
    c.value = f.type === 'checkbox' ? (v ? 'Yes' : 'No') : typeof v === 'number' ? v : null
    if (f.type === 'checkbox') c.dataValidation = { type: 'list', allowBlank: false, formulae: ['"Yes,No"'] }
    else c.numFmt = FMT[f.type === 'money' ? 'AUD' : f.type === 'percent' ? 'percent' : 'number']!
    c.fill = inputFill; c.alignment = { horizontal: 'right' }
  }
  const header = (ws: import('exceljs').Worksheet, row: number, cells: string[]) => { ws.getRow(row).values = cells; ws.getRow(row).eachCell(c => { c.fill = head; c.font = { bold: true, color: { argb: hex(p.onPrimaryHex) } }; c.alignment = { wrapText: true, vertical: 'middle' } }) }

  /* ── Sheet 1: the tool ── */
  const ws = wb.addWorksheet('Decision'); ws.columns = [{ width: 44 }, { width: 20 }, { width: 66 }]
  ws.getCell('A1').value = app.title; ws.getCell('A1').font = { bold: true, size: 16, color: { argb: hex(p.primaryHex) } }
  ws.getCell('A2').value = d.question; ws.getCell('A2').alignment = { wrapText: true, vertical: 'top' }
  ws.mergeCells('A2:C2'); ws.getRow(2).height = 32
  const first = 8, c1: Column = { inputs: {}, outputs: {} }
  app.fields.forEach((f, i) => { c1.inputs[f.key] = '$B$' + (first + i) })
  const oRow = first + app.fields.length + 2
  app.outputs.forEach((o, i) => { c1.outputs[o.key] = '$B$' + (oRow + i) })
  const start = core.start(), a0 = answers(start)
  ws.getCell('A4').value = 'Answer'; put(ws, 'B4', pick(c1, i => lit(d.verdict[i]!.answer)), a0.answer); ws.mergeCells('B4:C4'); ws.getCell('B4').font = { bold: true, size: 14 }
  put(ws, 'A5', pick(c1, i => text(d.verdict[i]!.text, c1)), a0.say); ws.mergeCells('A5:C5'); ws.getRow(5).height = 48; ws.getCell('A5').alignment = { wrapText: true, vertical: 'top' }
  header(ws, first - 1, ['Inputs (change the yellow cells)', 'Value', 'Where it comes from'])
  app.fields.forEach((f, i) => {
    const r = first + i; ws.getCell('A' + r).value = f.label; setInput(ws, 'B' + r, f.key, start[f.key])
    ws.getCell('C' + r).value = f.source ? (f.source.key === 'owner' ? 'From your message' : (f.source.estimated ? 'Estimate, please check: ' : 'Your records: ') + f.source.label + (f.source.as_of ? ', as of ' + f.source.as_of.slice(0, 10).split('-').reverse().join('/') : ''))
      : f.start === undefined ? (f.optional ? 'Counted as nothing while blank' : 'Not in your records. Fill this in.') : f.role === 'lever' ? 'The choice you are weighing' : 'What-if, not a fact about your business'
  })
  header(ws, oRow - 1, ['Results (worked out from the inputs)', 'Value', ''])
  app.outputs.forEach((o, i) => { const r = oRow + i; ws.getCell('A' + r).value = o.label; put(ws, 'B' + r, guarded(o.key, c1, formula(o.formula, c1)), a0.v[o.key], o.unit); ws.getCell('B' + r).alignment = { horizontal: 'right' }; if (o.key === d.primary) { ws.getCell('A' + r).font = { bold: true }; ws.getCell('B' + r).font = { bold: true } } })
  let foot = oRow + app.outputs.length + 1
  for (const line of [...app.gaps.map(g => 'Not included: ' + g), 'Made with Aria' + (p.businessName ? ' for ' + p.businessName : '') + ' on ' + p.dateText + '.']) { ws.getCell('A' + foot).value = line; ws.getCell('A' + foot).alignment = { wrapText: true }; ws.mergeCells('A' + foot + ':C' + foot); foot++ }

  /* ── Sheet 2: the presets side by side. Inputs a preset does not set follow sheet 1. ── */
  if (d.scenarios.length) {
    const sc = wb.addWorksheet('What-ifs', { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] })
    sc.columns = [{ width: 44 }, ...d.scenarios.map(() => ({ width: 24 }))]
    header(sc, 1, ['', ...d.scenarios.map(s => s.label)])
    const ansRow = 2, inRow = 4, outRow = inRow + app.fields.length + 1
    sc.getCell('A' + ansRow).value = 'Answer'; sc.getCell('A' + ansRow).font = { bold: true }
    app.fields.forEach((f, i) => { sc.getCell('A' + (inRow + i)).value = f.label })
    app.outputs.forEach((o, i) => { sc.getCell('A' + (outRow + i)).value = o.label })
    d.scenarios.forEach((s, j) => {
      const L = sc.getColumn(j + 2).letter, c: Column = { inputs: {}, outputs: {} }
      app.fields.forEach((f, i) => { c.inputs[f.key] = L + (inRow + i) }); app.outputs.forEach((o, i) => { c.outputs[o.key] = L + (outRow + i) })
      const vals = core.withScenario(start, s), a = answers(vals)
      put(sc, L + ansRow, pick(c, i => lit(d.verdict[i]!.answer)), a.answer); sc.getCell(L + ansRow).font = { bold: true }; sc.getCell(L + ansRow).alignment = { wrapText: true }
      for (const f of app.fields) {
        const at = c.inputs[f.key]!
        if (f.key in s.values) setInput(sc, at, f.key, vals[f.key])
        else { const from = 'Decision!' + c1.inputs[f.key]; put(sc, at, 'IF(' + from + '="","",' + from + ')', f.type === 'checkbox' ? (vals[f.key] ? 'Yes' : 'No') : vals[f.key] ?? '', f.type === 'checkbox' ? undefined : f.type === 'money' ? 'AUD' : f.type === 'percent' ? 'percent' : 'number') ; sc.getCell(at).alignment = { horizontal: 'right' } }
      }
      for (const o of app.outputs) put(sc, c.outputs[o.key]!, guarded(o.key, c, formula(o.formula, c)), a.v[o.key], o.unit)
    })
  }
  return Buffer.from(await wb.xlsx.writeBuffer())
}
