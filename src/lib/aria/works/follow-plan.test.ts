import { describe, expect, it } from 'vitest'
import { followPlan } from './follow-plan'

const plan = (status: string, report: string | null = null) => ({ id: 'p', request: 'r', title: 't', status, unplannable_reason: null, report, created_at: '' })
const res = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('M24 — the card follows a plan the engine is carrying out', () => {
  it('keeps looking through a failed look, shows each change, and stops when the plan is over', async () => {
    const answers = [res({ plans: [{ plan: plan('running'), steps: [] }] }), res({}, 500), res({ plans: [{ plan: plan('reported', 'All done'), steps: [] }] })]
    const seen: Array<[string, string | null]> = []
    await followPlan('p', 'b/1', now => seen.push([now.status, now.report]), () => true, { get: async u => { expect(u).toBe('/api/aria/works/plans?business_id=b%2F1'); return answers.shift()! }, wait: async () => {} })
    expect(seen).toEqual([['running', null], ['reported', 'All done']])
    expect(answers).toHaveLength(0)
  })
  it('stops when nobody is looking any more', async () => {
    let looks = 0
    await followPlan('p', 'b', () => {}, () => looks < 2, { get: async () => { looks++; return res({ plans: [] }) }, wait: async () => {} })
    expect(looks).toBe(2)
  })
})
