import { describe, it, expect } from 'vitest'
import { steerPlan } from './steer'
import { recapText, shortBrief } from './recap'

const NOW = new Date('2026-12-21T02:00:00Z')

describe('PARITY-12 P5 · steering a job from the phone', () => {
  const job = (status: string, schedule: string | null = null) => ({ status, schedule, task_prompt: 'Compare my top suppliers', spec: {} })
  it('queued → amended in place; running → restarted (honestly); a standing job → future runs change', () => {
    expect(steerPlan(job('queued'), 'only Bidfood', NOW)).toMatchObject({ mode: 'amend', prompt: 'Compare my top suppliers\n\nChange from the owner: only Bidfood' })
    expect(steerPlan(job('running'), 'only Bidfood', NOW)).toMatchObject({ mode: 'restart' })
    expect(steerPlan(job('done', 'mon_07:00'), 'add PFD', NOW)).toMatchObject({ mode: 'amend' })
  })
  it('a finished one-off job, or an empty change, is refused', () => {
    expect(steerPlan(job('done'), 'only Bidfood', NOW)).toHaveProperty('error')
    expect(steerPlan(job('queued'), ' ', NOW)).toHaveProperty('error')
  })
  it('every change is kept in spec.steer', () => {
    const p = steerPlan({ ...job('queued'), spec: { steer: [{ note: 'a', at: 'x' }] } }, 'second', NOW) as unknown as { spec: { steer: unknown[] } }
    expect(p.spec.steer).toHaveLength(2)
  })
})

describe('PARITY-12 P5 · the weekly recap words only what was read', () => {
  const period = { start: '2026-12-14', end: '2026-12-20' }
  it('with a prior week: the change, both figures', () => {
    const t = recapText('Sip', { revenue: 11_000, transactions: 900, prior_revenue: 10_000, prior_transactions: 850, change_pct: 10, waiting: 2, jobs_done: 1, held_by_rules: 0 }, period)
    expect(t).toContain('Takings were $11,000.00 from 900 sales. That is up 10.0% on the week before ($10,000.00).')
    expect(t).toContain('2 decisions are waiting for you.')
  })
  it('no prior week: no percentage is invented', () => {
    const t = recapText('Sip', { revenue: 500, transactions: 20, prior_revenue: 0, prior_transactions: 0, change_pct: null, waiting: 0, jobs_done: 0, held_by_rules: 0 }, period)
    expect(t).not.toMatch(/%/)
    expect(t).toContain('no sales the week before to compare')
  })
  it('no sales and an unreadable count: said in words, never zero', () => {
    const t = recapText('Sip', { revenue: 0, transactions: 0, prior_revenue: 0, prior_transactions: 0, change_pct: null, waiting: null, jobs_done: null, held_by_rules: null }, period)
    expect(t).toContain('No completed sales were recorded this week.')
    expect(t).toContain('I could not read what is waiting for you right now.')
  })
  it('a text-sized brief stops at a sentence', () => {
    expect(shortBrief('## Today\nYou took **$1,200** yesterday. Rain is due at 2pm. ' + 'x'.repeat(400))).toBe('Today You took $1,200 yesterday. Rain is due at 2pm.')
  })
})
