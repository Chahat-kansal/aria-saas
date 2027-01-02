/**
 * M11P4 — several jobs ran for one request: one report, and a check by code before it is read. Pure. The checker never corrects anything and never
 * picks a side: it says what is missing, where two jobs give different figures for the same thing, and where a day's takings are not what the till says.
 */
export interface Part { id: string; title: string; status: string; error: string | null; text: string | null; note: string | null }
export interface Till { [ymd: string]: number }
export interface Merged { ready: boolean; title: string; finished: number; of: number; checks: Array<{ ok: boolean; says: string }>; parts: Array<{ title: string; text: string | null; said: string }> }

const going = (s: string) => s === 'queued' || s === 'running'
const money = (n: number) => '$' + n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const figure = (s: string) => Number(s.replace(/[$,\s]/g, ''))
const label = (s: string) => s.replace(/[*_`#>|]/g, ' ').replace(/^[\s\-•\d.)]+/, '').replace(/\s+/g, ' ').trim().toLowerCase()

/** Rows that are one name and one dollar figure: "| Wages | $1,200.00 |", "- **Wages:** $1,200.00". A line with two figures is not one figure's line. */
export function labelled(text: string): Array<{ label: string; value: number }> {
  return text.split('\n').flatMap(l => {
    const m = [...l.matchAll(/-?\$\s?[\d,]+(?:\.\d+)?/g)]
    if (m.length !== 1) return []
    const name = label(l.slice(0, m[0].index).replace(/[:|=\-–]+\s*\**\s*$/, '')), tail = l.slice(m[0].index! + m[0][0].length).replace(/[*|\s.]/g, '')
    return name.length >= 4 && name.length <= 60 && !tail ? [{ label: name, value: figure(m[0][0]) }] : []
  })
}
/** "Takings on 4/1/2027 … $812.40": a dated day's takings. The day and the figure must be the only ones on the line. */
export function takingsSaid(text: string): Array<{ day: string; value: number }> {
  return text.split('\n').flatMap(l => {
    if (!/\b(takings|revenue|total sales)\b/i.test(l) || /\b(target|average|forecast|expected|cash|card|week|month|online)\b/i.test(l)) return []
    const d = [...l.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)], m = [...l.matchAll(/\$\s?[\d,]+(?:\.\d+)?/g)]
    return d.length === 1 && m.length === 1 ? [{ day: `${d[0][3]}-${d[0][2].padStart(2, '0')}-${d[0][1].padStart(2, '0')}`, value: figure(m[0][0]) }] : []
  })
}
export const daysNamed = (parts: Part[]): string[] => [...new Set(parts.flatMap(p => takingsSaid(p.text ?? '').map(t => t.day)))].slice(0, 10)

export function mergeReport(asked: string[], parts: Part[], till: Till, tillRead = true): Merged {
  const checks: Merged['checks'] = [], done = parts.filter(p => p.status === 'done' && p.text?.trim()), order = (p: Part) => { const i = asked.indexOf(p.title); return i < 0 ? 99 : i }
  const sorted = [...parts].sort((a, b) => order(a) - order(b))
  for (const t of asked) if (!parts.some(p => p.title === t)) checks.push({ ok: false, says: `“${t}” was asked for and there is no job for it.` })
  for (const p of sorted) if (!done.includes(p) && !going(p.status)) checks.push({ ok: false, says: `“${p.title}” is not in this report: ${p.status === 'cancelled' ? 'it was stopped' : p.status === 'done' ? 'it finished with nothing Aria can read here. Open it in Made for you' : (p.error ?? 'it did not finish').replace(/[.\s]+$/, '')}.` })
  for (const p of sorted) if (done.includes(p) && p.note) checks.push({ ok: false, says: `“${p.title}”: ${p.note}` })
  const by = new Map<string, Array<{ from: string; value: number }>>()
  for (const p of done) for (const f of labelled(p.text!)) { const x = by.get(f.label) ?? []; if (!x.some(y => y.from === p.title)) x.push({ from: p.title, value: f.value }); by.set(f.label, x) }
  for (const [name, xs] of by) if (xs.some(x => Math.abs(x.value - xs[0].value) >= 0.01)) checks.push({ ok: false, says: `Two answers for “${name}”: ${xs.map(x => `${money(x.value)} in “${x.from}”`).join(', ')}. They may be for different dates, so look at both.` })
  let matched = 0
  for (const p of done) for (const t of takingsSaid(p.text!)) {
    if (till[t.day] === undefined) continue
    if (Math.abs(till[t.day] - t.value) < 0.01) matched++
    else checks.push({ ok: false, says: `“${p.title}” says takings on ${Number(t.day.slice(8))}/${Number(t.day.slice(5, 7))} were ${money(t.value)}. Your till says ${money(till[t.day])}.` })
  }
  if (!tillRead) checks.push({ ok: false, says: 'The takings in these jobs could not be checked against your till just now.' })
  else if (matched) checks.push({ ok: true, says: `${matched} ${matched === 1 ? 'day’s takings match' : 'days’ takings match'} your till.` })
  if (!checks.some(c => !c.ok) && done.length === Math.max(asked.length, parts.length)) checks.unshift({ ok: true, says: `All ${done.length} jobs are here, and no two give different figures for the same thing.` })
  return { ready: !parts.some(p => going(p.status)), title: `One report of ${Math.max(asked.length, parts.length)} jobs`, finished: done.length, of: Math.max(asked.length, parts.length), checks, parts: sorted.map(p => ({ title: p.title, text: done.includes(p) ? p.text : null, said: going(p.status) ? 'Still going' : done.includes(p) ? 'Done' : 'Not in this report' })) }
}
