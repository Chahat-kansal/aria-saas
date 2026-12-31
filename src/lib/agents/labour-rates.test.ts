/**
 * LABOUR-TRUTH-1 — the labour agent on a database that refuses what the live one refuses (columns read 24 Dec 2026).
 * Before: every read of a wage failed on a column that does not exist and each hour was costed at $25.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ sms: [] as string[], prompts: [] as string[], day: null as null | object }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/lib/staff/team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('@/lib/staff/team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async (to: string, m: string) => { h.sms.push(to + '|' + m); return { ok: true } } }))
vi.mock('@/lib/staff/attention', async o => ({ ...(await o<typeof import('@/lib/staff/attention')>()), labourToday: async () => h.day ?? { wages_cents: 0, unknown_pay: 0, on_now: 0, sales: 0, pct: null } }))

import { fakeDb, reset, rowsOf, state } from '@/lib/staff/team3-fake-db'
import { LabourOptimisationAgent, peopleNeeded } from './labour-optimisation-agent'
import { GET } from '@/app/api/agents/labour/forecast/route'
import { PATCH as settings } from '@/app/api/agents/council/settings/route'
import { POST as autonomy } from '@/app/api/aria/autonomy/route'

const NOW = new Date('2026-12-21T20:00:00Z')   // Tuesday 22 December, 7 am in Melbourne
const person = (id: string, first: string, cents: number | null, extra = {}) => ({ id, business_id: 'b1', first_name: first, last_name: 'T', preferred_name: null, mobile: '+6140000000' + id, status: 'active', employment_type: 'casual', pay_rate_cents: cents, ...extra })
const shift = (id: string, who: string, day: string) => ({ id, staff_member_id: who, staff_name: who, start_time: `${day}T09:00:00`, end_time: `${day}T13:00:00`, break_minutes: 0, role: null, status: 'scheduled' })
/** Four weeks of trade: two $60 sales an hour from 9 to 12, every day. */
const sales = Array.from({ length: 28 }, (_, d) => [9, 10, 11, 12].flatMap(hr => [5, 40].map(m => {
  const day = new Date(Date.UTC(2026, 10, 24 + d)).toISOString().slice(0, 10)
  return { id: `${day}-${hr}-${m}`, business_id: 'b1', status: 'completed', total_amount: 60, created_at: new Date(`${day}T${String(hr).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+11:00`).toISOString() }
}))).flat()
const WED = '2026-12-30', THU = '2026-12-31'
const seed = (staff: object[], config: object = {}, shifts = [shift('s1', '1', WED), shift('s2', '2', WED), shift('s3', '3', WED), shift('s4', '1', THU)], published = true) => reset({
  businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Test Cafe', lat: null, lng: null, business_state: 'VIC', industry: 'cafe', timezone: 'Australia/Melbourne' }],
  staff_members: staff as Record<string, unknown>[], pos_sales: sales,
  agent_settings: [{ business_id: 'b1', agent_type: 'labour_optimisation', enabled: true, config }],
  pos_rosters: [{ id: 'r1', business_id: 'b1', outlet_id: null, week_start: '2026-12-28', published, status: published ? 'published' : 'draft', shifts }],
})
const TEAM = [person('1', 'Mia', 3000), person('2', 'Ben', 2800), person('3', 'Cal', null)]
const run = () => new LabourOptimisationAgent(fakeDb as never).run('b1', NOW)
const hour = (date: string, hr: number) => rowsOf('labour_demand_forecast').find(r => r.forecast_date === date && r.hour_of_day === hr)!
const said = (type: string) => rowsOf('labour_optimisation_actions').filter(a => a.action_type === type)

beforeEach(() => { h.sms.length = 0; h.prompts.length = 0; h.day = null; vi.spyOn(console, 'error').mockImplementation(() => {}); LabourOptimisationAgent.prototype['claudeStructured'] = (async (o: { user: string }) => { h.prompts.push(o.user); return null }) as never })

describe('wages', () => {
  it('costs an hour from the rates on file, never $25', async () => {
    seed(TEAM)
    expect((await run()).errors).toEqual([])
    // $120 an hour + 20% school holidays = $144. The average rate on file is $29, so a person covers $96.67 of sales at a 30% target: 1.5 people.
    expect(hour(WED, 9)).toMatchObject({ predicted_revenue: 120, adjusted_predicted_revenue: 144, required_staff_count: 2, optimal_labour_cost: 43.5 })
    expect(rowsOf('labour_demand_forecast')).toHaveLength(14 * 24)
  })
  it('bills nobody outside selling hours', async () => { seed(TEAM); await run(); expect(hour(WED, 3)).toMatchObject({ required_staff_count: 0, optimal_labour_cost: 0 }) })
  it('uses a dated rate ahead of the profile, from the real columns', async () => {
    seed([person('1', 'Mia', 3000)]); rowsOf('staff_pay_rates').push({ id: 'p1', business_id: 'b1', staff_member_id: '1', rate_type: 'default', hourly_rate_cents: 4000, effective_from: '2026-07-01', effective_until: null })
    await run(); expect(hour(WED, 9).optimal_labour_cost).toBe(60)   // 144 / 133.33 -> 1.5 people at $40
  })
  it('names the one person with no rate', async () => { seed(TEAM); await run(); expect(said('pay_rate_missing').map(a => a.reasoning)).toEqual(['Cal T has no pay rate on file, so wage figures leave them out.']) })
  it('makes no dollar claim at all when nobody has a rate, and says who', async () => {
    seed(TEAM.map(p => ({ ...p, pay_rate_cents: null }))); const r = await run()
    expect(said('pay_rate_missing')[0].reasoning).toBe('No wage figures: Ben T, Cal T and Mia T have no pay rate on file. Add a rate on each person’s page.')
    expect(hour(WED, 9)).toMatchObject({ predicted_revenue: 120, required_staff_count: null, optimal_labour_cost: null })
    expect(rowsOf('labour_demand_forecast').filter(f => Number(f.optimal_labour_cost) > 0)).toEqual([])
    expect(JSON.stringify([rowsOf('labour_optimisation_actions'), r.decisions])).not.toContain('$')
  })
  it('with the owner’s own sales-per-person figure still offers an early finish, without a saving', async () => {
    seed(TEAM.map(p => ({ ...p, pay_rate_cents: null })), { target_revenue_per_staff_hour: 100 }); await run()
    expect(said('early_finish_offer')).toHaveLength(1)
    expect(said('early_finish_offer')[0]).toMatchObject({ labour_cost_saving: null, target_date: WED }); expect(hour(WED, 9)).toMatchObject({ required_staff_count: 2, optimal_labour_cost: null }); expect(said('early_finish_offer')[0].reasoning).toContain('not known')
  })
})

describe('the roster and who is free', () => {
  it('offers the early finish at that person’s own rate, and a short day to someone who is free', async () => {
    seed(TEAM); await run()
    expect(said('early_finish_offer')).toHaveLength(1)
    expect(said('early_finish_offer')[0]).toMatchObject({ staff_member_id: '1', target_date: WED, labour_cost_saving: 120 })   // Mia has the most hours: 4 h x $30
    expect(said('shift_offer')[0]).toMatchObject({ staff_member_id: '2', target_date: THU, target_hour_start: 9, target_hour_end: 13 })
    expect(said('understaffed_alert')).toEqual([])
  })
  it('says nobody is free only when that is true', async () => {
    seed(TEAM); rowsOf('staff_leave').push(...['2', '3'].map(id => ({ id: 'l' + id, business_id: 'b1', staff_id: id, leave_type: 'annual', start_date: THU, end_date: THU, status: 'approved' })))
    await run(); expect(said('shift_offer')).toEqual([]); expect(said('understaffed_alert')[0].reasoning).toContain('nobody else on the team is free')
  })
  it('leaves the pay out of an offer to someone with no rate', async () => {
    seed([person('1', 'Mia', 3000), person('3', 'Cal', null)]); await run()
    expect(said('shift_offer')[0].staff_member_id).toBe('3'); expect(said('shift_offer')[0].message_sent).not.toContain('Pay')
  })
  it('claims nothing about a week whose roster is not published', async () => { seed(TEAM, {}, undefined, false); await run(); expect(rowsOf('labour_optimisation_actions').map(a => a.action_type)).toEqual(['pay_rate_missing']) })
  it('one added shift in an unpublished week is not the whole roster', async () => {
    seed(TEAM, {}, undefined, false); rowsOf('staff_shifts').push({ id: 'x1', business_id: 'b1', staff_member_id: '1', staff_name: 'Mia', start_time: new Date(`${THU}T09:00:00+11:00`).toISOString(), end_time: new Date(`${THU}T13:00:00+11:00`).toISOString(), status: 'scheduled', break_minutes: 0 })
    await run(); expect(rowsOf('labour_optimisation_actions').map(a => a.action_type)).toEqual(['pay_rate_missing'])
  })
  it('says each thing once, not every night', async () => { seed(TEAM); await run(); const n = rowsOf('labour_optimisation_actions').length; await run(); expect(rowsOf('labour_optimisation_actions')).toHaveLength(n) })
})

describe('texts stay off', () => {
  it('sends none in auto mode alone, only when texting is switched on as well', async () => {
    seed(TEAM, { mode: 'auto' }); await run(); expect(h.sms).toEqual([])
    seed(TEAM, { send_texts: true }); await run(); expect(h.sms).toEqual([])
    // MS-OFF-SWITCH: and only when the shop-wide setting says so too. The agent's own 'auto' used to be enough.
    seed(TEAM, { mode: 'auto', send_texts: true }); await run(); expect(h.sms).toEqual([])
    Object.assign(rowsOf('agent_settings')[0], { mode: 'auto' }); rowsOf('labour_optimisation_actions').length = 0; await run(); expect(h.sms).toHaveLength(2)
  })
})

describe('MS-OFF-SWITCH: the agent’s button and the shop-wide setting', () => {
  const send = async (f: unknown, method: string, b: object) => (await (f as (r: Request, c?: unknown, x?: unknown) => Promise<Response>)(new Request('http://t', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }), {}, { businessId: 'b1' })).status
  it('texts go in Auto with texting on; shop-wide Suggest stops the texts, off stops everything', async () => {
    const again = async () => { h.sms.length = 0; rowsOf('labour_optimisation_actions').length = 0; rowsOf('labour_demand_forecast').length = 0; await run() }
    seed(TEAM, { mode: 'auto', send_texts: true }); Object.assign(rowsOf('agent_settings')[0], { mode: 'auto' }); await again(); expect(h.sms).toHaveLength(2)
    expect(await send(autonomy, 'POST', { mode: 'suggest' })).toBe(200); await again(); expect(h.sms).toEqual([]); expect(said('early_finish_offer')).toHaveLength(1)
    Object.assign(rowsOf('agent_settings')[0], { mode: 'auto' }); expect(await send(settings, 'PATCH', { agent_type: 'labour_optimisation', config: { enabled: false } })).toBe(200); await again(); expect(h.sms).toEqual([]); expect(rowsOf('labour_optimisation_actions')).toEqual([]); expect(rowsOf('labour_demand_forecast')).toEqual([])
  })
})

describe('database errors', () => {
  it.each([['staff_pay_rates', 'pay rates could not be read'], ['staff_members', 'pay rates could not be read'], ['pos_sales', 'sales could not be read'], ['pos_rosters', 'roster could not be read'], ['intelligence_events', 'local events read failed'], ['labour_optimisation_actions', 'earlier labour actions read failed']])('a failed read of %s is reported', async (table, words) => {
    seed(TEAM); state.fail = t => (t === table ? 'boom' : null)
    const r = await run()
    expect(r.errors.map(e => e.message).join('\n')).toContain(words); expect(vi.mocked(console.error).mock.calls.flat().join(' ')).toContain('boom')
    if (table !== 'intelligence_events' && table !== 'labour_optimisation_actions') expect(rowsOf('labour_optimisation_actions').filter(a => a.action_type === 'understaffed_alert')).toEqual([])
  })
  it('a failed rate read is not reported as people having no rate', async () => {
    seed(TEAM); state.fail = t => (t === 'staff_pay_rates' ? 'boom' : null); await run()
    expect(said('pay_rate_missing')).toEqual([]); expect(hour(WED, 9).optimal_labour_cost).toBeNull()
  })
})

describe('wages against sales today', () => {
  it('no alert when somebody on today has no rate', async () => { seed(TEAM); h.day = { wages_cents: 90000, unknown_pay: 1, on_now: 2, sales: 1000, pct: null }; await run(); expect(said('labour_pct_alert')).toEqual([]); expect(h.prompts).toEqual([]) })
  it('alerts on real wages and sends the model no average wage', async () => { seed(TEAM); h.day = { wages_cents: 50000, unknown_pay: 0, on_now: 2, sales: 1000, pct: 50 }; await run(); expect(said('labour_pct_alert')).toHaveLength(1); expect(JSON.parse(h.prompts[0])).toEqual({ labour_pct: '50.0', threshold_pct: 38, revenue_today: 1000, active_staff: 2, wages_today: 500 }) })
})

describe('yesterday’s actuals', () => {
  const sheet = (who: string) => ({ id: 't' + who, business_id: 'b1', staff_member_id: who, staff_name: who, clock_in: '2026-12-20T22:00:00Z', clock_out: '2026-12-21T02:00:00Z', break_minutes: 0, hours_worked: 4, approved: true })
  const open = { id: 'f1', business_id: 'b1', forecast_date: '2026-12-21', hour_of_day: 9, adjusted_predicted_revenue: 90, actual_revenue: null }
  it('records real wages and how close the forecast was', async () => {
    seed(TEAM); rowsOf('labour_demand_forecast').push({ ...open }); rowsOf('pos_timesheets').push(sheet('1')); await run()
    const f = rowsOf('labour_demand_forecast').find(r => r.id === 'f1')!
    expect(f).toMatchObject({ actual_revenue: 120, actual_staff_count: 1, forecast_accuracy_pct: 75 }); expect(Number(f.actual_labour_cost)).toBeGreaterThanOrEqual(30)
  })
  it('one unknown wage leaves that hour’s cost unknown', async () => {
    seed(TEAM); rowsOf('labour_demand_forecast').push({ ...open }); rowsOf('pos_timesheets').push(sheet('1'), sheet('3')); await run()
    expect(rowsOf('labour_demand_forecast').find(r => r.id === 'f1')).toMatchObject({ actual_staff_count: 2, actual_labour_cost: null })
  })
})

it('peopleNeeded has no answer without a wage or the owner’s figure', () => { expect(peopleNeeded(100, 1, null)).toBeNull(); expect(peopleNeeded(null, 1, 100)).toBeNull(); expect(peopleNeeded(0, 2, null)).toBe(2); expect(peopleNeeded(140, 1, 100)).toBe(1.5) })

describe('GET /api/agents/labour/forecast', () => {
  const get = async () => { vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); try { return await (await GET(new Request('http://x/api?days=14') as never, {} as never)).json() } finally { vi.useRealTimers() } }
  it('costs spare hours at the rates on file and names who has none', async () => {
    seed(TEAM); await run(); const j = await get()
    expect(j.gap_summary).toEqual({ total_overstaffed_hours: 4, total_understaffed_hours: 4, estimated_cost_waste: 116, no_pay_rate: ['Cal T'], estimated_revenue_risk: null })   // 1 spare x 4 h x $29
  })
  it('null, not $25, when nobody has a rate; no headcount for an unpublished week', async () => {
    seed(TEAM.map(p => ({ ...p, pay_rate_cents: null })), {}, undefined, false); await run(); const j = await get()
    expect(j.gap_summary.estimated_cost_waste).toBeNull(); expect(j.forecast.find((d: { date: string }) => d.date === WED).hours.find((x: { hour: number }) => x.hour === 9)).toMatchObject({ required_staff: null, rostered_staff: null, gap: null })
  })
})
