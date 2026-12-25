import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

/**
 * TEAM-7 bars 1 and 2 — the sales plan, end to end through its route, on a database with the live columns.
 * MUTATION CHECKS (each turned this file red, see reports/team7/plan/report.md): P1 the forecast looks at the week it is for; P2 one trading day is
 * enough history; P3 a day with no history says 0; P4 the till wins over the typed figure; P5 drafts and refunds count as sales; P6 a manager
 * without pay rights gets dollars; P7 and may save them; P8 a second save adds a second row; P9 the drawer shows new hours with old wages.
 * Second round: S1 the scheduler reads the sales again; S2 the typed figure does not reach the scheduler; S3 a new settings row switches the labour
 * agent off; S4 the other settings in that row are lost; S5 the rate book ignores when a rate started; S6 wages are read shift by shift again.
 */
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, actor: null as unknown }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ from: (t: string) => h.db.from(t) }) }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/staff/team-actor', async orig => ({ ...(await orig() as object), teamGate: async () => ({ actor: h.actor }) }))

import { GET, POST, PUT } from '@/app/api/staff/sales-plan/route'
import { draftRosterWeek, peopleNeeded } from './scheduler-load'
import { loadRateBook, resolveHourlyRateCents } from './pay-rates'
import { againstPlan, historyFor, hoursNeeded, liveDay, perHourWords, wagesNow, wageTarget, type SalesPlan } from './sales-plan'
import { priceRoster, type PricedDay } from './roster-price'
import { loadRosterPriceInputs, toDraftShifts } from './roster-price-load'
import { readdirSync, readFileSync } from 'node:fs'
import { getRevenueForRange } from '@/lib/aria/revenue-snapshot'

const OWNER = { kind: 'owner', userId: 'u1', businessId: 'b1', staffId: null, name: 'Owner', permissions: [] }
const manager = (...permissions: string[]) => ({ kind: 'manager', userId: 'u2', businessId: 'b1', staffId: 's9', name: 'Mo', permissions })
const WEEK = '2027-03-08', NOW = new Date('2027-03-10T01:00:00Z') // Wed 10 March, noon in Melbourne. Monday 8 March is Labour Day in Victoria.
const read = async (week = WEEK) => { const r = await GET(new Request(`http://t/x?week=${week}`)); return { status: r.status, plan: await r.json() as SalesPlan } }
const save = async (days: Array<{ date: string; amount: number | null }>, week = WEEK) => { const r = await POST(new Request('http://t/x', { method: 'POST', body: JSON.stringify({ week, days }) })); return { status: r.status, body: await r.json() } }
const on = (p: SalesPlan, d: string) => p.days.find(x => x.date === d)!
/** A sale at 11 am in Melbourne (UTC+11) on that date. */
const sale = (date: string, total: number, status = 'completed') => ({ business_id: 'b1', outlet_id: 'main', status, total_amount: total, created_at: `${date}T00:00:00.000Z` })
const shift = (id: string, day: string, hours: number) => ({ id, staff_member_id: 's1', staff_name: 'Sam T', start_time: `${day}T09:00:00`, end_time: `${day}T${9 + hours}:00:00`, break_minutes: 0, hours, cost_cents: 0, status: 'scheduled' })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW }); h.actor = OWNER
  h.db = schemaDb({
    businesses: [{ id: 'b1', user_id: 'u1', name: 'Shop', industry: 'grocery', business_state: 'VIC' }], pos_outlets: [{ id: 'main', business_id: 'b1', name: 'Main', is_active: true, is_default: true }],
    staff_members: [{ id: 's1', business_id: 'b1', first_name: 'Sam', last_name: 'T', status: 'active', employment_type: 'full_time', pay_rate_cents: 3000 }],
    business_hours: [0, 1, 2, 3, 4, 5, 6].map(d => ({ business_id: 'b1', day_of_week: d, open_time: '09:00:00', close_time: '17:00:00', is_closed: false })),
    pos_rosters: [{ business_id: 'b1', outlet_id: 'main', week_start: WEEK, status: 'draft', published: false, updated_at: 'x', shifts: [shift('a', '2027-03-11', 8), shift('b', '2027-03-12', 4)] }],
    // Thursdays: 4, 11, 18, 25 Feb and 4 March = 1000, 200, 400, 600, 800. The 28 days before 8 March hold the last four: average 500.
    pos_sales: [sale('2027-02-04', 1000), sale('2027-02-11', 200), sale('2027-02-18', 400), sale('2027-02-25', 600), sale('2027-03-04', 800), sale('2027-03-04', 9000, 'draft'), sale('2027-03-04', -50, 'refunded'),
      sale('2027-03-05', 700),   // one Friday only
      sale('2027-03-02', 300), sale('2027-02-23', 500), sale('2027-03-09', 1234.56), sale('2026-03-12', 90)],
  })
})

describe('the forecast', () => {
  it('is the usual takings of that weekday from the till, with last week, last year and what was sold beside it', async () => {
    const { plan } = await read()
    expect(on(plan, '2027-03-11')).toMatchObject({ till: 500, forecast: 500, source: 'till', week_before: 800, year_before: 90, actual: null, past: false })
    expect(on(plan, '2027-03-09')).toMatchObject({ till: 400, forecast: 400, actual: 1234.56, past: true })   // Tuesday's own sales are not in Tuesday's forecast
    expect(h.db.tables.sales_plans ?? []).toEqual([])   // looking writes nothing
  })
  it('one such day on record, or none, is unknown and never a number', async () => {
    const { plan } = await read()
    expect(on(plan, '2027-03-12')).toMatchObject({ till: null, forecast: null, source: null, week_before: 700 })
    expect(on(plan, '2027-03-13')).toMatchObject({ forecast: null, week_before: null, target_cents: expect.any(Number) })
    h.db.tables.pos_sales = []
    for (const d of (await read()).plan.days) expect([d.till, d.forecast, d.week_before, d.year_before, d.actual]).toEqual([null, null, null, null, null])
  })
  it('sold is the same figure every other screen shows for the day', async () => {
    const { plan } = await read(), r = await getRevenueForRange('b1', '2027-03-09', '2027-03-09', 'Australia/Melbourne')
    expect(on(plan, '2027-03-09').actual).toBe(r.revenue)
  })
  it('looks only at days before the week, or before today for a week ahead', () => {
    expect(historyFor('2027-03-01', '2027-03-10')).toEqual({ from: '2027-02-01', to: '2027-02-28' }); expect(historyFor('2027-03-15', '2027-03-10')).toEqual({ from: '2027-02-10', to: '2027-03-09' })
  })
  it('a public holiday’s takings are not part of a usual day', async () => {
    h.db.tables.pos_sales.push(...[sale('2027-02-22', 100), sale('2027-03-01', 300), sale('2027-03-08', 9000)].map((x, i) => ({ id: 'mon' + i, ...x })))
    expect(on((await read('2027-03-15')).plan, '2027-03-15')).toMatchObject({ till: 200, week_before: 9000 })
  })
  it('a holiday is named', async () => { expect(on((await read()).plan, '2027-03-08').holiday).toMatch(/Labour/) })
})

describe('the manager’s own figure', () => {
  it('goes over the till’s, is kept once however often it is changed, and can be taken away', async () => {
    expect((await save([{ date: '2027-03-11', amount: 12345 }])).status).toBe(200); expect((await save([{ date: '2027-03-11', amount: 900.5 }])).status).toBe(200)
    expect(h.db.tables.sales_plans).toMatchObject([{ business_id: 'b1', outlet_id: 'main', plan_date: '2027-03-11', forecast_amount: 500, override_amount: 900.5, overridden_by: 'u1' }])
    expect(on((await read()).plan, '2027-03-11')).toMatchObject({ till: 500, typed: 900.5, forecast: 900.5, source: 'typed' })
    await save([{ date: '2027-03-11', amount: null }]); expect(h.db.tables.sales_plans).toMatchObject([{ override_amount: null, overridden_by: null }]); expect(on((await read()).plan, '2027-03-11').source).toBe('till')
  })
  it('$0 is a figure someone can mean; a day outside the week, a negative or words are refused', async () => {
    await save([{ date: '2027-03-12', amount: 0 }]); expect(on((await read()).plan, '2027-03-12')).toMatchObject({ forecast: 0, source: 'typed' })
    expect((await save([{ date: '2027-03-20', amount: 5 }])).status).toBe(400); expect((await save([{ date: '2027-03-11', amount: -1 }])).status).toBe(400)
  })
  it('a refused write is an error, not a quiet yes', async () => { h.db.fail['sales_plans:insert'] = 'refused'; expect((await save([{ date: '2027-03-11', amount: 5 }])).status).toBe(500) })
})

describe('who sees dollars', () => {
  it('a manager who may edit the roster but not see pay gets hours only, and cannot type a figure', async () => {
    h.actor = manager('edit_roster'); await save([{ date: '2027-03-11', amount: 5 }]).then(r => expect(r.status).toBe(403))
    const { plan } = await read(); expect(plan).toMatchObject({ money: false, may_change: false, avg_hour_cents: null })
    for (const d of plan.days) expect([d.till, d.typed, d.forecast, d.week_before, d.year_before, d.actual, d.cost_cents, d.target_cents]).toEqual(Array(8).fill(null))
    expect(on(plan, '2027-03-11').hours_rostered).toBe(8)
  })
  it('a manager with both may change it, and that is recorded', async () => {
    h.actor = manager('edit_roster', 'see_pay_rates'); expect((await save([{ date: '2027-03-11', amount: 5 }])).status).toBe(200)
    expect(h.db.tables.audit_logs).toMatchObject([{ action: 'team.permission_used', metadata: { by_name: 'Mo', what: 'Changed the sales plan for the week of 2027-03-08' } }])
  })
})

describe('hours and wages against the plan', () => {
  it('rostered hours and award wages come from the saved roster; a day with nobody on costs 0', async () => {
    const { plan } = await read(); expect(on(plan, '2027-03-11')).toMatchObject({ hours_rostered: 8 }); expect(on(plan, '2027-03-11').cost_cents).toBeGreaterThanOrEqual(8 * 3000); expect(on(plan, '2027-03-13')).toMatchObject({ hours_rostered: 0, cost_cents: 0 })
    // The same wages the roster's cost card works out for the same shifts.
    const { priceRoster } = await import('./roster-price'), { loadAwardContext, loadPayPersons } = await import('./roster'), { personFloor } = await import('./award-rules'), ctx = await loadAwardContext('b1'), who = await loadPayPersons('b1', ['s1'])
    const card = priceRoster([shift('a', '2027-03-11', 8), shift('b', '2027-03-12', 4)] as never, [], { a: 3000, b: 3000 }, [], ctx, { s1: 'full_time' }, () => personFloor(who.s1, ctx.awards, '2027-03-11').floor)
    expect(card.days.map(d => d.cost_cents)).toEqual([on(plan, '2027-03-11').cost_cents, on(plan, '2027-03-12').cost_cents])
    h.db.tables.staff_members[0].pay_rate_cents = null; expect(on((await read()).plan, '2027-03-11').cost_cents).toBeNull()
  })
  it('the target is the owner’s share of the forecast when there is one; without one it says it is the needed hours at average pay', async () => {
    const a = on((await read()).plan, '2027-03-11'); expect(a.hours_needed).toBe(18); expect(a).toMatchObject({ target_cents: 18 * 3000, target_from: 'needed' })   // open 8 hours, 2 people each, and 4 at 11 when the $500 comes in (one for each $150)
    h.db.tables.agent_settings = [{ business_id: 'b1', agent_type: 'team_rules', config: { labour_target_pct: 20 }, updated_at: 'x' }]
    const { plan } = await read(); expect(on(plan, '2027-03-11')).toMatchObject({ target_cents: 10_000, target_from: 'share' }); expect(on(plan, '2027-03-12')).toMatchObject({ target_cents: null, target_from: null })
  })
  it('a week that is over has no hours needed, and says why', async () => { expect(on((await read('2027-03-01')).plan, '2027-03-04')).toMatchObject({ hours_needed: null, needed_note: 'The week is over', actual: 800 }) })
  it('a part hour at opening or closing counts as the part it is', () => { expect(hoursNeeded({ status: 'open', open: '09:30', close: '11:00', needs: [{ hour: 9, people: 2, role: null, why: 'sales' }, { hour: 10, people: 3, role: null, why: 'sales' }] })).toBe(4); expect(hoursNeeded({ status: 'closed', open: null, close: null })).toBeNull() })
  it('nothing is worked out of a gap', () => { expect(wageTarget(null, 20, 10, 3000)).toEqual({ cents: null, from: null }); expect(wageTarget(null, null, 10, null)).toEqual({ cents: null, from: null }); expect(againstPlan(100, null)).toBeNull(); expect(againstPlan(110, 100)).toEqual({ diff: 10, pct: 10 }) })
})

describe('live, beside the roster', () => {
  const day = (hours: number, shift_count: number, cost_cents: number | null, known = cost_cents ?? 0, no = 0) => ({ date: '2027-03-13', hours, shift_count, cost_cents, known_cost_cents: known, unknown_rate_shifts: no }) as PricedDay, s = (hours: number) => ({ start_time: '2027-03-13T09:00', hours }), D = '2027-03-13'
  it('hours and wages move together, and the wait is said', () => {
    expect(liveDay([s(4)], [day(4, 1, 12000)], D)).toMatchObject({ hours: 4, cost_cents: 12000, settling: false })
    const wait = liveDay([s(4), s(4)], [day(4, 1, 12000)], D); expect(wait).toMatchObject({ hours: 4, cost_cents: 12000, settling: true }); expect(wagesNow(wait, true, false)).toBe('$120, updating')
    expect(liveDay([s(4), s(4)], [day(8, 2, 24000)], D)).toMatchObject({ hours: 8, cost_cents: 24000, settling: false })
  })
  it('an answer that never comes does not leave the old wages standing beside the new hours', () => { const d = liveDay([s(4), s(4)], [day(4, 1, 12000)], D, true); expect(d).toMatchObject({ hours: 8, cost_cents: null }); expect(wagesNow(d, true, true)).toBe('could not be priced') })
  it('a shift with no pay rate is counted out loud beside what is known', () => { expect(wagesNow(liveDay([s(4), s(4)], [day(8, 2, null, 12000, 1)], D), true, false)).toBe('$120 and 1 shift has no pay rate') })
  it('someone who is not shown wages sees the hours move at once; an absent person is not counted', () => { expect(liveDay([s(4), { ...s(4), absent: { at: 'x' } }], null, D)).toMatchObject({ hours: 4, cost_cents: null, settling: false }) })
  it('an unsaved shift is priced by the award engine as soon as it is on the draft, everyone’s rates in one read', async () => {
    const price = async (list: unknown[]) => { const d = toDraftShifts(list), i = await loadRosterPriceInputs('b1', d, '2027-03-10'); return priceRoster(d, i.forecast, i.rates, i.history, i.ctx, i.employment).days.find(x => x.date === D)! }
    const was = Array.from({ length: 20 }, (_, i) => shift('w' + i, D, 1)), before = await price(was); h.db.calls.length = 0
    const after = await price([...was, { ...shift('new', D, 4), hours: 0, cost_cents: 0 }]); expect(h.db.calls.filter(c => c.table === 'staff_pay_rates')).toHaveLength(2)   // the rates on file, and the book
    expect(after.hours).toBe(before.hours + 4); expect(after.cost_cents!).toBeGreaterThanOrEqual(before.cost_cents! + 4 * 3000)
    h.db.tables.staff_members.push({ ...h.db.tables.staff_members[0], id: 's2', first_name: 'New', pay_rate_cents: null }); const none = await price([...was, { ...shift('new', D, 4), staff_member_id: 's2' }])
    expect(none).toMatchObject({ cost_cents: null, known_cost_cents: before.cost_cents, unknown_rate_shifts: 1 })
  })
  it('the drawer has one card with these figures, not a second copy that can disagree', () => {
    const makers = readdirSync('src/components/staff').filter(f => f.endsWith('.tsx') && readFileSync('src/components/staff/' + f, 'utf8').includes('data-testid="plan-cost-rostered"')); expect(makers).toEqual(['SalesPlanDrawer.tsx'])
  })
})

describe('one read, one figure', () => {
  const count = (t: string) => h.db.calls.filter(c => c.table === t && c.op === 'select').length
  it('each stretch of sales is read once, and everyone’s rates once however many shifts there are', async () => {
    ;(h.db.tables.pos_rosters[0].shifts as unknown[]).push(...Array.from({ length: 30 }, (_, i) => ({ ...shift('m' + i, '2027-03-13', 1) }))); h.db.calls.length = 0
    await read(); expect(count('pos_sales')).toBe(6)   // the 28 days before this week, this week so far, and the week a year ago
    expect(count('staff_pay_rates')).toBe(1); expect(count('staff_members')).toBeLessThanOrEqual(6)
  })
  it('hours needed are the same as when the scheduler reads the sales itself', async () => {
    const own = await peopleNeeded('b1', WEEK, { now: NOW }), { plan } = await read()
    for (const d of own.days.filter(x => x.status === 'open')) expect(on(plan, d.date).hours_needed, d.date).toBe(hoursNeeded(d))
  })
  it('a typed figure reaches the roster’s people needed and the week Aria builds', async () => {
    const eleven = async () => (await peopleNeeded('b1', WEEK, { now: NOW })).days.find(d => d.date === '2027-03-11')!.needs!.find(n => n.hour === 11)!.people
    expect(await eleven()).toBe(4); await save([{ date: '2027-03-11', amount: 1000 }]); expect(await eleven()).toBe(7)   // $500 then $1,000 in that hour, one person for each $150
    expect((await draftRosterWeek('b1', WEEK, { now: NOW, forecast: [{ date: '2027-03-11', predicted_revenue: 300 }] })).days.find(d => d.date === '2027-03-11')!.predicted_revenue).toBe(1000)
    expect(on((await read()).plan, '2027-03-11').hours_needed).toBe(21)
  })
  it('the rate book gives the rate the lookup gives, for old, dated, weekend and evening rates', async () => {
    const r = (rate_type: string, cents: number, from: string, more = {}) => ({ business_id: 'b1', staff_member_id: 's1', rate_type, hourly_rate_cents: cents, effective_from: from, effective_until: null, applies_to_days: null, applies_from_time: null, applies_until_time: null, ...more })
    h.db.tables.staff_pay_rates = [r('default', 3300, '2027-03-10'), r('default', 3100, '2027-01-01', { effective_until: '2027-03-09' }), r('weekend', 4000, '2027-01-01'), r('evening', 3500, '2027-01-01', { applies_from_time: '18:00', applies_until_time: '23:00' })]
    const db = { from: (t: string) => h.db.from(t) } as never, book = await loadRateBook('b1', ['s1'], db), got: number[] = []
    for (const [day, at] of [['2026-12-01', '10:00'], ['2027-03-09', '10:00'], ['2027-03-10', '10:00'], ['2027-03-11', '19:00'], ['2027-03-13', '10:00']]) {
      const when = new Date(`${day}T01:00:00Z`), a = await resolveHourlyRateCents('b1', 's1', when, at, 'Australia/Melbourne', undefined, book); got.push(a)
      if (day > '2027-03-09') expect(a, day).toBe(await resolveHourlyRateCents('b1', 's1', when, at, 'Australia/Melbourne', db))   // the test database cannot read "ended on or after"
    }
    expect(got).toEqual([3000, 3100, 3300, 3500, 4000])
  })
})

describe('sales per hour of work', () => {
  const put = async (v: number | null) => (await PUT(new Request('http://t/x', { method: 'PUT', body: JSON.stringify({ sales_per_hour: v }) }))).status, row = () => h.db.tables.agent_settings.find(r => r.agent_type === 'labour_optimisation')!
  it('says whose figure it is: the app’s, the owner’s, or from their wage target', async () => {
    expect((await read()).plan.per_hour).toEqual({ dollars: 150, from: 'standard' }); expect(perHourWords({ dollars: 150, from: 'standard' }, null)).toBe('Hours needed: using $150 of sales per hour of work, the app’s standard, until you set your own.')
    h.db.tables.agent_settings = [{ business_id: 'b1', agent_type: 'team_rules', config: { labour_target_pct: 20 }, updated_at: 'x' }]; expect((await read()).plan.per_hour).toEqual({ dollars: 150, from: 'target' })   // $30 an hour at 20%
    expect(await put(250)).toBe(200); expect((await read()).plan.per_hour).toEqual({ dollars: 250, from: 'own' }); expect(on((await read()).plan, '2027-03-11').hours_needed).toBe(16)
    expect(await put(null)).toBe(200); expect((await read()).plan.per_hour!.from).toBe('target')
  })
  it('setting it never switches the labour agent on or off, and keeps its other settings', async () => {
    h.db.tables.agent_settings = []; expect(await put(200)).toBe(200); expect(row()).toMatchObject({ enabled: true, config: { target_revenue_per_staff_hour: 200 } })
    h.db.tables.agent_settings = [{ business_id: 'b1', agent_type: 'labour_optimisation', enabled: false, config: { minimum_staff: 3 }, updated_at: 'x' }]
    await put(200); expect(row()).toMatchObject({ enabled: false, config: { minimum_staff: 3, target_revenue_per_staff_hour: 200 } }); await put(null); expect(row().config).toEqual({ minimum_staff: 3 })
  })
  it('nonsense is refused, and a manager without pay rights is not told the figure', async () => { expect(await put(0)).toBe(400); h.actor = manager('edit_roster'); expect((await read()).plan.per_hour).toBeNull() })
})

describe('TEAM-7 round 3 — one wage target for the week, on every screen', async () => {
  const { planWeek } = await import('./sales-plan'), { targetLine } = await import('./roster-check')
  const d = (date: string, o: Record<string, unknown> = {}) => ({ date, holiday: null, past: false, till: 1000, typed: null, forecast: 1000, source: 'till', week_before: null, year_before: null, actual: null, hours_needed: 10, needed_note: null, hours_rostered: 0, cost_cents: null, target_cents: 25000, target_from: 'share', ...o }) as never
  it('adds up the days the shop needs people or has them on', () => { expect(planWeek({ target_pct: 25, days: [d('1'), d('2')] }, new Set())).toEqual({ forecast: 2000, target_cents: 50000, target_pct: 25 }) })
  it('a shut day adds nothing; a day with people on and no figure makes the week unknown, never smaller', () => {
    const shut = d('2', { forecast: null, target_cents: null, hours_needed: null, needed_note: 'Closed' })
    expect(planWeek({ target_pct: 25, days: [d('1'), shut] }, new Set(['1']))).toMatchObject({ forecast: 1000, target_cents: 25000 }); expect(planWeek({ target_pct: 25, days: [d('1'), shut] }, new Set(['1', '2']))).toMatchObject({ forecast: null, target_cents: null })
    expect(planWeek({ target_pct: 25, days: [shut] }, new Set())).toMatchObject({ forecast: null, target_cents: null })
  })
  it('the roster check’s sentence comes out the same as the plan’s own sum', () => { const w = planWeek({ target_pct: 25, days: [d('1'), d('2')] }, new Set()), t = targetLine(w.target_pct, 60000, w.forecast, 0); expect(t).toMatchObject({ pct: 30, over: true }); expect(t.text).toContain('over your 25% target by about $100') })
  it('the strip and the check read the plan, and nothing on the roster page works a target out for itself', async () => {
    const read = (f: string) => readFileSync(f, 'utf8'), page = read('src/app/dashboard/staff/roster/page.tsx'), sched = read('src/components/staff/Schedule.tsx')
    expect(page).toContain('wageTarget={planned?.target_cents ?? null}'); expect(page).toContain('plan={planned}'); expect(sched).not.toMatch(/forecast_sales|targetPct/)
  })
})
