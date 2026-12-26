import { beforeEach, describe, expect, it, vi } from 'vitest'
/** M15 — the nightly check: a quarterly row for pay since 1 July 2026 is not a deadline any more, pay runs are, and a fault in one shop or in the BAS part does not stop them. */
const h = vi.hoisted(() => ({ made: [] as Array<{ title: string }>, asked: [] as string[], bad: '' }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/lib/staff/team3-fake-db')).fakeDb }))
vi.mock('@/lib/auth/cron', () => ({ verifyCronAuth: () => null }))
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: async (d: { title: string }) => { h.made.push(d); return 'x' } }))
vi.mock('@/lib/agents/bas-agent', async () => ({ BasAgent: class { async generateBasDraft() { throw new Error('BAS down') } }, getCurrentQuarter: () => ({ period_start: new Date('2026-10-01'), period_end: new Date('2026-12-31'), due_date: new Date('2027-02-28') }) }))
vi.mock('@/lib/staff/super-reminder', () => ({ remindSuper: async (id: string) => { h.asked.push(id); if (id === h.bad) throw new Error('down'); return 2 } }))
import { reset, rowsOf, state } from '@/lib/staff/team3-fake-db'
import { GET } from './route'

const soon = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)
const row = (id: string, period_start: string) => ({ id, business_id: 'b1', staff_name: id, super_amount_owed: 10, payment_due_date: soon, status: 'pending', period_start })
beforeEach(() => { h.made = []; h.asked = []; h.bad = ''; vi.spyOn(console, 'error').mockImplementation(() => {}); reset({ businesses: [{ id: 'b1', is_active: true }, { id: 'b2', is_active: true }], bas_drafts: [{ id: 'd', business_id: 'b1', period_start: '2026-10-01', status: 'draft', due_date: '2027-02-28' }], super_obligations: [row('old', '2026-04-01'), row('new', '2026-10-01')] }) })
const go = async () => (await GET(new Request('http://t/x'))).json() as Promise<Record<string, number>>
describe('bas-monitor', () => {
  it('warns by quarter only for pay before the rule began, and asks about pay runs for every shop', async () => {
    const j = await go(); expect(h.made.filter(d => d.title.startsWith('Super payment due'))).toHaveLength(1); expect(h.asked).toEqual(['b1', 'b2']); expect(j).toMatchObject({ ok: true, super_reminders: 4, super_failed: 0 })
  })
  it('MS-OFF-SWITCH: the BAS agent off, in either place, means no draft and no BAS reminder; payroll’s super reminder is its own', async () => {
    rowsOf('agent_settings').push({ business_id: 'b1', agent_type: 'bas_compliance', enabled: true, config: { enabled: false } }); expect(await go()).toMatchObject({ super_reminders: 4 }); expect(h.made).toEqual([])
    state.fail = t => (t === 'agent_settings' ? 'down' : null); await go(); expect(h.made).toEqual([]); state.fail = null
  })
  it('one shop failing is counted and does not stop the next', async () => { h.bad = 'b1'; expect(await go()).toMatchObject({ super_reminders: 2, super_failed: 1 }); expect(h.asked).toEqual(['b1', 'b2']) })
})
