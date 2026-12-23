import { beforeEach, describe, expect, it, vi } from 'vitest'
/** TEAM-3 parity row 5 — a roster change typed in words: proposed, priced, checked, never saved. MUTATION CHECK: see RUN-TEAM-3.md. */
const model = vi.hoisted(() => ({ calls: [] as Array<Record<string, any>>, reply: {} as unknown, ok: true }))
vi.mock('@/lib/ai/gateway', () => ({ callModel: async (r: Record<string, any>) => { model.calls.push(r); return { ok: model.ok, data: model.reply } } }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))

import { reset, rowsOf, state } from './team3-fake-db'
import { applyTyped, changeWords, typedPrompt } from './roster-typed'
import { usableShifts } from './roster-shape'
import { weekDatesFrom } from './schedule-week'
import { POST } from '@/app/api/staff/roster/typed/route'

const SAM = '22222222-2222-4222-8222-222222222222', MIA = '33333333-3333-4333-8333-333333333333', WEEK = '2026-12-14', week = weekDatesFrom(WEEK), NOW = '2026-12-16T10:00'
type J = Record<string, any>
const people = [{ id: SAM, name: 'Sam Ortiz', position: 'Barista', color: null }, { id: MIA, name: 'Mia Chen', position: 'Cook', color: null }]
const sh = (id: string, who: string, day: string, a: string, b: string, x: J = {}) => ({ id, staff_member_id: who, staff_name: who === SAM ? 'Sam Ortiz' : 'Mia Chen', start_time: `${day}T${a}:00`, end_time: `${day}T${b}:00`, break_minutes: 30, role: 'Barista', status: 'scheduled', ...x })
const mine = () => usableShifts([sh('a', SAM, '2026-12-14', '08:00', '14:00'), sh('b', SAM, '2026-12-18', '14:00', '20:00'), sh('c', MIA, '2026-12-18', '15:00', '20:00')]).shifts
const run = (changes: unknown[], question = '') => { const s = mine(), r = applyTyped({ changes, question }, s, people, week, NOW, 'o1', () => 'new1'); return { r, words: changeWords(s, r.shifts) } }
const post = async (b: J = {}) => { const r = await POST(new Request('http://t', { method: 'POST', body: JSON.stringify({ week_start: WEEK, ask: 'extend Friday closers to 10', shifts: mine(), ...b }) })); return { status: r.status, j: await r.json() as J } }

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-15T23:00:00Z'), toFake: ['Date'] }); model.calls.length = 0; model.ok = true
  const p = { business_id: 'b1', status: 'active', employment_type: 'casual', pay_rate_cents: 3500, custom_fields: {}, date_of_birth: null, updated_at: 'x' }
  reset({ businesses: [{ id: 'b1', user_id: 'u-owner', name: 'Sip', industry: 'cafe', business_state: 'VIC' }], pos_outlets: [{ id: 'o1', business_id: 'b1', name: 'Fitzroy', is_default: true, is_active: true }], staff_members: [{ ...p, id: SAM, first_name: 'Sam', last_name: 'Ortiz', position: 'Barista', mobile: '0400111222' }, { ...p, id: MIA, first_name: 'Mia', last_name: 'Chen', position: 'Cook' }], pos_rosters: [], staff_shifts: [], staff_documents: [], training_certificates: [], staff_leave: [], pos_staffing_rules: [], agent_settings: [] })
})

describe('putting the reply on the real shifts', () => {
  it('extends the closers and says what was and what would be', () => {
    expect(run([{ do: 'time', shift: 'S2', end: '22:00' }, { do: 'time', shift: 'S3', end: '22:00' }]).words).toEqual(['Sam Ortiz, Fri 18 Dec: 2 pm to 10 pm, was 2 pm to 8 pm.', 'Mia Chen, Fri 18 Dec: 3 pm to 10 pm, was 3 pm to 8 pm.'])
  })
  it('adds, removes, hands over and sets a break', () => {
    expect(run([{ do: 'add', person: 'P2', day: '2026-12-19', start: '09:00', end: '15:00', break: 30 }]).words).toEqual(['Add Mia Chen, Sat 19 Dec, 9 am to 3 pm, 30 min break.'])
    expect(run([{ do: 'remove', shift: 'S3' }]).words).toEqual(['Remove Mia Chen, Fri 18 Dec, 3 pm to 8 pm.'])
    expect(run([{ do: 'person', shift: 'S2', to: 'P2' }]).words).toEqual(['Fri 18 Dec: Mia Chen instead of Sam Ortiz, 2 pm to 8 pm.'])
    expect(run([{ do: 'break', shift: 'S2', at: '17:00' }]).words).toEqual(['Sam Ortiz, Fri 18 Dec: 30 min break at 5 pm, was 30 min break.'])
    expect(run([{ do: 'time', shift: 'S2', end: '01:00' }]).r.shifts[1].end_time).toBe('2026-12-19T01:00:00')
  })
  it('drops what does not fit: started shifts, people and shifts that do not exist, other weeks, bad times', () => {
    const { r, words } = run([{ do: 'time', shift: 'S1', end: '15:00' }, { do: 'remove', shift: 'S1' }, { do: 'time', shift: 'S9', end: '22:00' }, { do: 'person', shift: 'S2', to: 'P7' }, { do: 'add', person: 'P1', day: '2026-12-25', start: '09:00', end: '12:00' }, { do: 'time', shift: 'S2', end: '25:00' }, { do: 'time', shift: 'S2', start: '05:00', end: '23:00' }, { do: 'pay', shift: 'S2', rate: 99 }, null])
    expect(words).toEqual([]); expect(r.dropped).toBe(9); expect(r.shifts).toEqual(mine())
  })
  it('sends names, jobs and times, and nothing about pay', () => { const p = typedPrompt('x', week, mine().map(s => ({ ...s, cost_cents: 98765, notes: 'private' })), people); expect(p).toContain('S2 P1 Friday 2026-12-18 14:00-20:00'); expect(p).not.toMatch(/98765|private/) })
})

describe('the proposal', () => {
  it('has the cost and what it would break, and saves nothing', async () => {
    model.reply = { changes: [{ do: 'time', shift: 'S2', end: '22:00' }, { do: 'add', person: 'P2', day: '2026-12-19', start: '06:00', end: '10:00', break: 0 }] }
    const { status, j } = await post(); expect(status).toBe(200); expect(j.lines).toHaveLength(2); expect(j.cost.known).toBe(true); expect(j.cost.change_cents).toBeGreaterThan(6 * 3500)
    expect(j.warns.join(' ')).toMatch(/Sam Ortiz finishes at 10 pm.*8 hours off/); expect(j.shifts).toHaveLength(4)
    expect(state.log.filter(l => l.op !== 'select')).toEqual([]); expect(rowsOf('pos_rosters')).toEqual([])
    expect(model.calls[0]).toMatchObject({ businessId: 'b1', agentKey: 'roster_edit', model: 'haiku' }); expect(model.calls[0].userPrompt).not.toContain('0400111222')
  })
  it('gives no cost when a wage is missing', async () => { rowsOf('staff_members')[0].pay_rate_cents = null; model.reply = { changes: [{ do: 'time', shift: 'S2', end: '22:00' }] }; expect((await post()).j.cost).toEqual({ known: false, change_cents: null }) })
  it('asks instead of guessing, and says so when the model is down', async () => {
    model.reply = { changes: [], question: 'Which Sam do you mean?' }; expect((await post()).j).toMatchObject({ lines: [], question: 'Which Sam do you mean?' }); model.ok = false; expect((await post()).status).toBe(503)
  })
})
