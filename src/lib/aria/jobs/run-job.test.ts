import { beforeEach, describe, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ writes: [] as Array<Record<string, unknown>>, outputs: [] as Array<Record<string, unknown>>, cancelled: false, view: vi.fn(), model: vi.fn(), skill: vi.fn() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  let op = ''
  const q: Record<string, unknown> = new Proxy({}, { get: (_x, k: string) => k === 'then' ? (r: (v: unknown) => void) => r({ data: op === 'update' && h.cancelled ? [] : [{ id: 'o1' }], error: null })
    : k === 'maybeSingle' ? async () => ({ data: { id: 'o1' }, error: null })
    : (a: Record<string, unknown>) => { if (k === 'update') { op = k; h.writes.push(JSON.parse(JSON.stringify(a))) } if (k === 'insert' && t === 'aria_task_outputs') h.outputs.push(a); return q } })
  return q
} } }))
vi.mock('@/lib/aria/deliverables', async o => ({ ...(await o() as object), generateDeliverable: h.view }))
vi.mock('@/lib/ai/gateway', () => ({ callModel: h.model }))
vi.mock('@/lib/aria-tools', () => ({ ARIA_POS_TOOLS: [{ name: 'query_business_data' }, { name: 'send_email_now' }, { name: 'update_product_price' }], executePOSTool: async () => ({ rows: [{ supplier: 'Riverina', price: 18.4 }] }) }))
vi.mock('@/lib/aria/ask/strategies/skill', () => ({ runJobSkill: h.skill }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
import { DeliverableFailedError } from '@/lib/aria/deliverables'
import { keepCheckedLines, plainJobError, planJob, runJob } from './run-job'
import { parseGoalJobs } from '@/lib/aria/goals/goal-jobs'

const job = (prompt: string) => runJob({ taskId: 't', businessId: 'b', title: 'T', prompt, industry: 'cafe' })
const labels = () => ((h.writes.at(-1)?.steps ?? []) as Array<{ label: string; state: string }>).map(s => s.label + ':' + s.state)
beforeEach(() => { h.writes.length = 0; h.outputs.length = 0; h.cancelled = false; h.view.mockReset(); h.model.mockReset(); h.skill.mockReset() })

describe('GAPS-1 (K3) — the maker each job gets', () => {
  // The first four are the jobs that failed in production, word for word.
  it.each([
    ["Draft next week's roster and order", { maker: 'skills', slugs: ['order', 'roster'] }],
    ['Assemble the BAS pack for your accountant', { maker: 'skills', slugs: ['bas'] }],
    ['Compare my top 3 suppliers on price', { maker: 'written' }],
    ['Reconcile the weekend and flag anything odd', { maker: 'written' }],
    ['Make me a sales dashboard for last month', { maker: 'view' }],
    ['Rank my best sellers this month', { maker: 'view' }],
    ['Write a letter to my landlord about the leak', { maker: 'document' }],
  ])('%s', (p, want) => expect(planJob(p)).toMatchObject(want))

  it('two asks are two real steps, and one failing does not lose the other', async () => {
    h.skill.mockImplementation(async (s: { slash: string }) => { if (s.slash === 'roster') throw new Error('x'); return { text: 'Order 6 milk.' } })
    const r = await job("Draft next week's roster and order")
    expect(labels()).toEqual(['Weekly supplier order:done', "Next week's roster:active"])
    expect(r.note).toContain('could not be done'); expect(h.outputs[0]).toMatchObject({ status: 'partial', output_kind: 'document' })
  })
  it('a sales view that declines is written up instead of failing', async () => {
    h.view.mockRejectedValue(new DeliverableFailedError('not in sales views', null))
    h.model.mockResolvedValue({ ok: true, raw: 'Your best sellers are not recorded for that period, so the ranking is unknown.' })
    await job('Rank my best sellers this month'); expect(h.outputs).toHaveLength(1)
  })
  it('the write-up can only read, tells what it reads, and loses a figure nobody read', async () => {
    let offered: string[] = [], blocked: unknown
    h.model.mockImplementation(async (r: { tools: Array<{ name: string }>; executeTool: (n: string, i: unknown) => Promise<unknown> }) => {
      offered = r.tools.map(t => t.name); await r.executeTool('query_business_data', { entity: 'suppliers' }); blocked = await r.executeTool('send_email_now', {})
      return { ok: true, raw: 'Riverina is the only supplier with a price on record.\nRiverina: $18.40 a crate.\nThe others average $25.00 a crate.' }
    })
    const r = await job('Compare my top 3 suppliers on price')
    expect(offered).toEqual(['query_business_data']); expect(blocked).toMatchObject({ error: expect.any(String) })
    expect(JSON.stringify(h.writes)).toContain('Reading your suppliers')
    expect(h.model).toHaveBeenCalledTimes(2) // haiku lost a line to the check → the stronger model had a go
    const html = String(h.outputs[0].render_html); expect(html).toContain('18.40'); expect(html).not.toContain('25.00'); expect(r.note).toContain('1 line was left out')
  })
  it('stopping it stops it: no result is saved', async () => {
    h.cancelled = true; await expect(job('Compare my top 3 suppliers on price')).rejects.toThrow(); expect(h.model).not.toHaveBeenCalled(); expect(h.outputs).toHaveLength(0)
  })
  it('never answers a dietary safety question from the background', async () => {
    await expect(job('Is the brownie gluten free?')).rejects.toThrow(/allergy or dietary/); expect(h.model).not.toHaveBeenCalled()
  })
})
describe('what the owner is told', () => {
  it('no raw provider or database text', () => {
    expect(plainJobError('400 {"type":"error","error":{"message":"Your credit balance is too low"}}')).toContain('out of credit')
    expect(plainJobError('column "foo" of relation "bar" does not exist')).not.toMatch(/column|relation/)
    expect(plainJobError('Deliverable could not be produced: No sales in that week')).toBe('No sales in that week')
  })
  it('keeps headings and table rules, checks the rest', () => {
    expect(keepCheckedLines('## Costs\n| A | B |\n|---|---|\n| Milk | $5.00 |\n| Oat | $9.00 |', '5')).toEqual({ text: '## Costs\n| A | B |\n|---|---|\n| Milk | $5.00 |', dropped: 1 })
  })
  it('a date proves that date and nothing else: its day is not a price', () => {
    const read = 'today 2026-12-25 {"created_at":"2026-12-18T01:44:00.820Z","price":18.4}'
    expect(keepCheckedLines('On 25/12/2026 milk was $18.40.\nOats average $25.00.\nOrdered on 18/12/2026.\nDue 3/01/2027.', read)).toEqual({ text: 'On 25/12/2026 milk was $18.40.\nOrdered on 18/12/2026.', dropped: 2 })
  })
  it('goal jobs: one per line, four at most', () => {
    expect(parseGoalJobs('1. Compare suppliers\n- Find quiet hours\n\n')).toEqual({ list: ['Compare suppliers', 'Find quiet hours'] })
    expect(parseGoalJobs(Array.from({ length: 5 }, (_, i) => 'Job number ' + i).join('\n'))).toHaveProperty('error')
  })
})
