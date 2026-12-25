// Bar 30 — eight reports open in under 3 seconds as PDF or Excel: weekly roster, daily team sheet on one A4 page at 35 people, agreed
// against rostered hours, rule breaches, short shifts, leave calendar, unapproved hours, timecard edit history.
// Each report is asked for by its button and timed from the click to the file arriving. The file itself is opened and looked at:
// a PDF must be a PDF, an Excel file must be a real workbook, and the daily team sheet must be one A4 page that names all 35 people.
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { must, sel, ms } from '../lib.mjs'

const REPORTS = ['weekly-roster', 'daily-team-sheet', 'agreed-vs-rostered', 'rule-breaches', 'short-shifts', 'leave-calendar', 'unapproved-hours', 'timecard-edits'], LIMIT = 3000
/** The text a PDF draws, as far as it can be read without a PDF library: every stream inflated, the strings inside ( ) and < > joined. */
const pdfText = buf => { const s = buf.toString('latin1'), out = []; for (const m of s.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) { try { out.push(inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1')) } catch { out.push(m[1]) } } return out.join('\n').replace(/\)\s*-?\d*\.?\d*\s*\(/g, '').match(/\(((?:[^()\\]|\\.)*)\)/g)?.join(' ') ?? '' }
export default async function (t) {
  const { db } = t
  t.stored('35 people are stored for the reports to cover', t.staff.length === 35, `${t.staff.length}`, '35')
  const w = await t.open(), p = w.p
  await t.sabotage('every report request is cut off before it reaches the server', () => p.route(/\/api\/.*report/i, r => r.abort()))
  await w.go('/dashboard/staff/reports'); await p.locator(`${sel('report-row')}, main`).first().waitFor({ state: 'attached', timeout: 240000 }).catch(() => {})
  await must(p, 'report-row', {}, 20000)
  await t.reload(w, async () => { await must(p, 'report-row', {}, 240000); await p.waitForTimeout(1500) }); await t.shot(w, 'reports')
  const listed = await p.locator(sel('report-row')).evaluateAll(r => r.map(x => x.getAttribute('data-report')))
  t.shown('all eight reports are listed', REPORTS.every(r => listed.includes(r)), `${REPORTS.filter(r => listed.includes(r)).length} of 8${REPORTS.some(r => !listed.includes(r)) ? '; missing: ' + REPORTS.filter(r => !listed.includes(r)).join(', ') : ''}`, '8 of 8')
  const got = {}
  for (const r of REPORTS) for (const format of ['pdf', 'xlsx']) {
    const b = p.locator(sel('report-row', { report: r })).locator(sel('report-open', { format })).first(); if (!(await b.count())) continue
    const at = Date.now(), d = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), b.click()]).then(x => x[0], () => null), took = Date.now() - at
    const buf = d ? readFileSync(await d.path()) : null, real = !!buf && buf.length > 800 && (format === 'pdf' ? buf.subarray(0, 5).toString() === '%PDF-' : buf.subarray(0, 2).toString() === 'PK' && buf.includes('xl/workbook.xml'))
    ;(got[r] ??= []).push({ format, took, real, buf })
  }
  const both = REPORTS.filter(r => (got[r] ?? []).some(x => x.real)), quick = REPORTS.filter(r => (got[r] ?? []).length && got[r].every(x => x.real && x.took < LIMIT)), slowest = Math.max(0, ...Object.values(got).flat().map(x => x.took))
  t.shown('each of the eight gives a real PDF or Excel file', both.length === 8, `${both.length} of 8${both.length < 8 ? '; no real file for: ' + REPORTS.filter(r => !both.includes(r)).join(', ') : ''}`, '8 of 8')
  t.shown('each file arrives in under 3 seconds', quick.length === 8, `${quick.length} of 8 in time; the slowest took ${ms(slowest)}`, '8 of 8 under 3 s')
  // ── the daily team sheet: one A4 page, all 35 people ──
  const sheet = (got['daily-team-sheet'] ?? []).find(x => x.format === 'pdf' && x.real)?.buf, raw = sheet?.toString('latin1') ?? ''
  const pages = (raw.match(/\/Type\s*\/Page(?![s])/g) ?? []).length, box = raw.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/), a4 = !!box && [[595, 842], [842, 595]].some(([x, y]) => Math.abs(+box[1] - x) < 3 && Math.abs(+box[2] - y) < 3)
  const words = sheet ? pdfText(sheet) : '', named = t.staff.filter(s => words.includes(s.last_name) || words.includes(s.first_name)).length
  t.shown('the daily team sheet is one A4 page', !!sheet && pages === 1 && a4, sheet ? `${pages} page${pages === 1 ? '' : 's'}, ${box ? `${box[1]} x ${box[2]} points` : 'page size not found'}` : 'no PDF of it', '1 page, A4')
  t.shown('and it names all 35 people', named === 35, sheet ? `${named} of 35 names found in it` : 'no PDF of it', '35 of 35')
  t.measured(`${both.length} of 8 reports give a real file, ${quick.length} of 8 inside 3 s (slowest ${ms(slowest)}); team sheet: ${pages} page${pages === 1 ? '' : 's'}, ${named} of 35 names`)
}
