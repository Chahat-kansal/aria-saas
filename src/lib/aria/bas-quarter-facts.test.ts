import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { basQuarterFacts, netGstLabel } from './bas-quarter-facts'

// FIX-ROUND-8 P5 (phone audit 6, W7) — the BAS handover summary called the running quarter "ended" and
// suggested a nil return before lodgement on 20 Dec. The prompt now carries today, the quarter's status,
// the days left and the real due date (RULE 19: the fact, not a prohibition).
// MUTATION CHECK: in basQuarterFacts change `if (daysToEnd >= 0)` to `if (daysToEnd > 0)` → the "last day
// of the quarter" test goes red; or delete the IN PROGRESS branch → the 20 Dec tests go red.

const Q2 = { periodStart: '2026-10-01', periodEnd: '2026-12-31', due: '2027-02-28' }

describe('basQuarterFacts — the quarter on the day the audit ran (20 Dec 2026)', () => {
  const f = basQuarterFacts({ ...Q2, today: '2026-12-20' })
  it('is in progress with 11 days left', () => {
    expect(f.status).toBe('in_progress')
    expect(f.daysToEnd).toBe(11)
  })
  it('tells the model the figures are quarter-to-date and the real due date', () => {
    const p = f.promptLines.join('\n')
    expect(p).toContain('Today: 20/12/2026.')
    expect(p).toContain('IN PROGRESS — it ends on 31/12/2026 (11 days from today)')
    expect(p).toContain('quarter-to-date (01/10/2026 to 20/12/2026)')
    expect(p).toContain('can only be lodged after the quarter ends on 31/12/2026; it is due by 28/02/2027')
    expect(p).not.toMatch(/ENDED/)
  })
  it('labels the page figures as quarter to date', () => {
    expect(f.pageLabel).toBe('Quarter to date — the quarter ends on 31/12/2026 (11 days left). Lodge after it ends; due 28/02/2027.')
  })
})

describe('basQuarterFacts — edges', () => {
  it('the last day of the quarter is still in progress', () => {
    const f = basQuarterFacts({ ...Q2, today: '2026-12-31' })
    expect(f.status).toBe('in_progress')
    expect(f.promptLines.join(' ')).toContain('today is its last day')
  })
  it('the day after, it has ended and the due date counts down', () => {
    const f = basQuarterFacts({ ...Q2, today: '2027-01-01' })
    expect(f.status).toBe('ended')
    expect(f.pageLabel).toBeNull()
    expect(f.promptLines.join(' ')).toContain('ENDED on 31/12/2026')
    expect(f.promptLines.join(' ')).toContain('due by 28/02/2027 (58 days from today)')
  })
  it('after the due date it is overdue', () => {
    expect(basQuarterFacts({ ...Q2, today: '2027-03-02' }).promptLines.join(' ')).toContain('2 days overdue')
  })
  it('a future quarter has no figures yet', () => {
    expect(basQuarterFacts({ ...Q2, today: '2026-09-30' }).status).toBe('not_started')
  })
})

describe('netGstLabel', () => {
  it('zero is nil, not a refund', () => expect(netGstLabel(0)).toBe(' (nil)'))
  it('signs', () => { expect(netGstLabel(12)).toBe(' (payable)'); expect(netGstLabel(-3)).toBe(' (refund)') })
})

describe('wiring — the handover prompt and the BAS page read the facts', () => {
  const root = join(__dirname, '..', '..')
  it('bas-agent puts the fact lines into the handover prompt, from the venue\'s local date', () => {
    const a = readFileSync(join(root, 'lib/agents/bas-agent.ts'), 'utf8')
    const prompt = a.slice(a.indexOf('STEP 11'), a.indexOf('STEP 12'))
    expect(prompt).toMatch(/basQuarterFacts\(\{/)
    expect(prompt).toMatch(/today: businessToday\(/)
    expect(prompt).toMatch(/quarterFacts\.promptLines\.join\('\\n'\)/)
    expect(prompt).toMatch(/netGstLabel\(netGst\)/)
    expect(prompt).not.toMatch(/netGst > 0 \? ' \(payable\)' : ' \(refund\)'/)
  })
  it('the BAS page labels a running quarter\'s figures', () => {
    const p = readFileSync(join(root, 'app/dashboard/bas/page.tsx'), 'utf8')
    expect(p).toMatch(/basQuarterFacts\(\{ periodStart: currentDraft\.period_start/)
    expect(p).toMatch(/\{draftFacts\?\.pageLabel && \(/)
  })
})
