import { describe, it, expect } from 'vitest'
import { daysNamed, labelled, mergeReport, takingsSaid, type Part } from './merged-report'
const part = (title: string, x: Partial<Part> = {}): Part => ({ id: title, title, status: 'done', error: null, text: 'Fine, nothing to say about money.', note: null, ...x })
const bad = (m: ReturnType<typeof mergeReport>) => m.checks.filter(c => !c.ok).map(c => c.says)
describe('M11P4 one report, checked by code', () => {
  it('all there and nothing at odds: said so, in the order they were asked for', () => {
    const m = mergeReport(['A job', 'B job'], [part('B job'), part('A job')], {})
    expect(m.parts.map(p => p.title)).toEqual(['A job', 'B job']); expect(m.checks).toEqual([{ ok: true, says: 'All 2 jobs are here, and no two give different figures for the same thing.' }])
  })
  it('what is missing, failed, stopped or empty is named first; still going is not ready', () => {
    const m = mergeReport(['A', 'B', 'C', 'D'], [part('A'), part('B', { status: 'failed', error: 'Too busy.', text: null }), part('C', { text: null })], {})
    expect(bad(m)).toEqual(['“D” was asked for and there is no job for it.', expect.stringContaining('Too busy.'), expect.stringContaining('nothing Aria can read')]); expect([m.finished, m.of, m.ready]).toEqual([1, 4, true])
    expect(mergeReport(['A'], [part('A', { status: 'running', text: null })], {}).ready).toBe(false)
  })
  it('two jobs, one name, two figures: both are shown, neither is picked', () => {
    const m = mergeReport([], [part('A', { text: '| Wages | $1,200.00 |' }), part('B', { text: '- **Wages:** $1,300.00' }), part('C', { text: 'Wages: $1,200.00' })], {})
    expect(bad(m)).toEqual(['Two answers for “wages”: $1,200.00 in “A”, $1,300.00 in “B”, $1,200.00 in “C”. They may be for different dates, so look at both.'])
    expect(labelled('Milk went from $2.00 to $2.50')).toEqual([])
  })
  it('a day’s takings are held against the till; a target or an average is not takings', () => {
    const t = 'Takings on 4/1/2027 were $812.40.'
    expect(takingsSaid(t)).toEqual([{ day: '2027-01-04', value: 812.4 }]); expect(daysNamed([part('A', { text: t })])).toEqual(['2027-01-04'])
    expect(bad(mergeReport([], [part('A', { text: t })], { '2027-01-04': 700 }))).toEqual(['“A” says takings on 4/1 were $812.40. Your till says $700.00.'])
    expect(mergeReport([], [part('A', { text: t })], { '2027-01-04': 812.4 }).checks.some(c => c.ok && c.says.includes('match your till'))).toBe(true)
    expect(takingsSaid('Average takings on 4/1/2027 were $812.40')).toEqual([]); expect(bad(mergeReport([], [part('A')], {}, false))[0]).toContain('could not be checked')
  })
})
