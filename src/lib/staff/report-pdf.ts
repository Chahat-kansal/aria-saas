/**
 * TEAM-7 (bar 30) — a staff report as a PDF on A4, drawn from the same Result the screen and the spreadsheet use. There is no PDF writer among
 * the app's packages and no browser on the server to print with, and a table of words needs neither: this writes the file itself, in the
 * Helvetica every reader has built in. Pure.
 *
 * Every line of every row is drawn: long words wrap, the table runs on to more pages with its heading repeated, and `onePage` shrinks the rows
 * (never below 6 point) so a daily sheet for a whole shop comes out as one page.
 */
import { cellWords, type Result } from './report-builder'

/** Helvetica's own letter widths (thousandths of the size), from space to ~. Anything else is taken as an average letter. */
const W = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584]
export const textWidth = (s: string, size: number, bold = false) => [...s].reduce((t, c) => t + (W[c.charCodeAt(0) - 32] ?? 600), 0) / 1000 * size * (bold ? 1.09 : 1)
/** The letters past plain English that the built-in font has, by their place in it. */
const EXTRA: Record<string, number> = { '€': 0x80, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '−': 0x2d }
/** Text as the font can draw it. An accent it does not have is dropped (Nguyễn becomes Nguyen); a letter it cannot draw at all becomes ?. */
export function drawable(s: string): string {
  return [...s.normalize('NFC')].map(c => { const n = c.codePointAt(0)!; if (c in EXTRA) return String.fromCharCode(EXTRA[c]); if ((n >= 32 && n < 127) || (n >= 160 && n < 256)) return c; if (n < 32) return ' '; const b = c === 'đ' ? 'd' : c === 'Đ' ? 'D' : c.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); return /^[\x20-\x7e\xa0-\xff]+$/.test(b) ? b : '?' }).join('')
}
const lit = (s: string) => '(' + s.replace(/[\\()]/g, m => '\\' + m) + ')'
function wrap(s: string, width: number, size: number, bold = false): string[] {
  const out: string[] = []; let line = ''
  for (const word of s.split(' ')) {
    const next = line ? line + ' ' + word : word
    if (textWidth(next, size, bold) <= width) { line = next; continue }
    if (line) out.push(line)
    line = word
    while (textWidth(line, size, bold) > width && line.length > 1) { let n = line.length - 1; while (n > 1 && textWidth(line.slice(0, n), size, bold) > width) n--; out.push(line.slice(0, n)); line = line.slice(n) }
  }
  return [...out, line]
}

export interface PdfInput { title: string; /** The line under the title: the shop and the dates. */ under: string; result: Result; notes: string[]; /** Shrink the rows to keep it on one page if they can still be read. */ onePage?: boolean; /** Always upright, whatever the width. */ upright?: boolean }
const M = 28, FOOT = 22
export function reportPdf(i: PdfInput): Buffer {
  const cols = i.result.columns, num = cols.map(c => !['text', 'date'].includes(c.type))
  const head = cols.map(c => drawable(c.label)), body = i.result.rows.map(r => r.map((c, k) => drawable(cellWords(c, cols[k]))))
  const total = i.result.totals ? i.result.totals.map((c, k) => drawable(cols[k].agg || cols[k].derived ? cellWords(c, cols[k]) : k === 0 ? 'Total' : '')) : null
  const lines = total ? [...body, total] : body, notes = i.notes.map(drawable), title = drawable(i.title), under = drawable(i.under)
  if ([title, under, ...notes, ...head, ...lines.flat()].some((s, k) => s.includes('?') && ![i.title, i.under, ...i.notes, ...cols.map(c => c.label), ...i.result.rows.flatMap(r => r.map((c, n) => cellWords(c, cols[n])))][k]?.includes('?'))) notes.push('A ? stands for a letter this file cannot draw. The Excel file has it.')

  const natural = (size: number) => cols.map((_, k) => Math.max(textWidth(head[k], size, true), ...lines.map(l => textWidth(l[k], size, l === total))) + 10)
  const longest = (size: number) => cols.map((_, k) => Math.max(...[head, ...lines].flatMap(l => l[k].split(' ').map(x => textWidth(x, size, l === head || l === total)))) + 10)
  /** Columns at their own width when they fit; when they do not, each keeps room for its longest word and they share what is left. */
  const fit = (size: number, room: number) => {
    const w = natural(size), all = w.reduce((a, b) => a + b, 0)
    if (all <= room) { const k = Math.min(room / all, 1.6); return w.map(x => x * k) }
    const least = longest(size).map((x, k) => Math.min(x, w[k])), low = least.reduce((a, b) => a + b, 0)
    if (low >= room) return least.map(x => x * room / low)
    const share = (room - low) / (all - low)
    return w.map((x, k) => least[k] + (x - least[k]) * share)
  }
  const wide = !i.upright && natural(9).reduce((a, b) => a + b, 0) > 595 - 2 * M, PW = wide ? 842 : 595, PH = wide ? 595 : 842, room = PW - 2 * M
  const noteLines = notes.flatMap(n => wrap(n, room, 8)), top = PH - M - 40, floor = M + FOOT
  let size = 9, pad = 6, w = fit(size, room)
  const cells = (l: string[]) => l.map((s, k) => wrap(s, w[k] - 8, size, l === total)), tall = (l: string[]) => Math.max(...cells(l).map(c => c.length)) * (size + 1.5) + pad
  if (i.onePage) while (size > 6 && lines.reduce((t, l) => t + tall(l), tall(head)) + noteLines.length * 10 + 8 > top - floor) { if (pad > 2.5) pad -= .5; else size -= .25; w = fit(size, room) }

  const pages: string[] = []; let out = '', y = 0
  const text = (s: string, x: number, at: number, z: number, bold = false, grey = false) => { if (s) out += `BT ${grey ? '0.35 g' : '0 g'} /F${bold ? 2 : 1} ${z.toFixed(2)} Tf ${x.toFixed(2)} ${at.toFixed(2)} Td ${lit(s)} Tj ET\n` }
  const draw = (l: string[], bold: boolean, fill: string | null) => {
    const c = cells(l), h = Math.max(...c.map(x => x.length)) * (size + 1.5) + pad
    if (fill) out += `${fill} rg ${M} ${(y - h).toFixed(2)} ${room} ${h.toFixed(2)} re f\n`
    let x = M
    c.forEach((ls, k) => { ls.forEach((s, n) => text(s, num[k] ? x + w[k] - 4 - textWidth(s, size, bold) : x + 4, y - pad / 2 - size + 1 - n * (size + 1.5), size, bold)); x += w[k] })
    y -= h; out += `0.8 G 0.4 w ${M} ${y.toFixed(2)} m ${M + room} ${y.toFixed(2)} l S\n`
  }
  const open = () => { out = ''; text(title, M, PH - M - 12, 15, true); text(under, M, PH - M - 27, 9.5, false, true); y = top; draw(head, true, '0.89 0.93 0.9') }
  open()
  if (!lines.length) { y -= 16; text('Nothing on record for this.', M + 4, y, 10); y -= 8 }
  lines.forEach((l, n) => { if (y - tall(l) < floor) { pages.push(out); open() } draw(l, l === total, l === total ? '0.94 0.94 0.94' : n % 2 ? '0.975 0.98 0.975' : null) })
  y -= 14
  for (const n of noteLines) { if (y < floor) { pages.push(out); open(); y -= 14 } text(n, M, y, 8, false, true); y -= 10 }
  pages.push(out)

  // The file: a list of numbered parts, then where each one starts.
  const parts: string[] = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, n) => `${5 + n * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    ...['Helvetica', 'Helvetica-Bold'].map(f => `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`)]
  pages.forEach((p, n) => {
    const foot = `Page ${n + 1} of ${pages.length}`, s = p + `BT 0.35 g /F1 8 Tf ${(PW - M - textWidth(foot, 8)).toFixed(2)} ${M - 6} Td ${lit(foot)} Tj ET\n`
    parts.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + n * 2} 0 R >>`, `<< /Length ${s.length} >>\nstream\n${s}\nendstream`)
  })
  let file = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const at: number[] = []
  parts.forEach((p, n) => { at.push(file.length); file += `${n + 1} 0 obj\n${p}\nendobj\n` })
  const start = file.length
  file += `xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${parts.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
  return Buffer.from(file, 'latin1')
}
