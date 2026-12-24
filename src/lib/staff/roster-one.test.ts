import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * ROSTER-ONE P2/P3 — the whole path against a small in-memory database that keeps the live rules of
 * pos_rosters (outlet_id NOT NULL, UNIQUE business + outlet + week) and refuses .maybeSingle() on two rows:
 * generate → draft → guard → publish → staff portal / owner app.
 *
 * MUTATION CHECKS (each turns this file red): save to pos_roster_templates again; drop the replace guard;
 * skip mondayOf in saveWeek; .maybeSingle() the week lookup; make toShift accept a row with no start_time;
 * portal reads from `today` instead of this Monday; drop shiftsFromRoster from phone-data.
 */
type Row = Record<string, unknown>
const h = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, n: 0, sms: [] as string[] }))
const cell = (r: Row, k: string) => r[k]
function from(table: string) {
  const tests: Array<(r: Row) => boolean> = []
  let op = 'select', payload: Row[] = [], range: [number, number] | null = null
  const rows = () => (h.tables[table] ??= [])
  const run = (): { data: Row[] | null; error: { message: string; code?: string } | null } => {
    if (op === 'insert') {
      const add = payload.map(p => ({ id: 'row-' + ++h.n, ...p }))
      if (table === 'pos_rosters') for (const a of add as Row[]) {
        if (!a.outlet_id) return { data: null, error: { message: 'null value in column "outlet_id"', code: '23502' } }
        if (rows().some(r => r.business_id === a.business_id && r.outlet_id === a.outlet_id && r.week_start === a.week_start)) return { data: null, error: { message: 'duplicate key', code: '23505' } }
      }
      rows().push(...add)
      return { data: add, error: null }
    }
    let hit = rows().filter(r => tests.every(t => t(r)))
    if (op === 'update') hit.forEach(r => Object.assign(r, payload[0]))
    if (range) hit = hit.slice(range[0], range[1] + 1)
    return { data: hit.map(r => ({ ...r })), error: null }
  }
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'order', 'limit', 'or', 'not', 'is']) q[m] = () => q
  q.range = (a: number, b: number) => { range = [a, b]; return q }
  q.eq = (k: string, v: unknown) => { tests.push(r => cell(r, k) === v); return q }
  q.in = (k: string, v: unknown[]) => { tests.push(r => v.includes(cell(r, k))); return q }
  for (const [m, f] of [['gte', (a: string, b: string) => a >= b], ['lte', (a: string, b: string) => a <= b], ['lt', (a: string, b: string) => a < b]] as const) {
    q[m] = (k: string, v: string) => { tests.push(r => f(String(cell(r, k)), v)); return q }
  }
  for (const m of ['insert', 'update']) q[m] = (p: Row | Row[]) => { op = m; payload = Array.isArray(p) ? p : [p]; return q }
  const one = (strict: boolean) => async () => {
    const r = run()
    if (r.error) return { data: null, error: r.error }
    if ((r.data ?? []).length > 1) return { data: null, error: { message: 'multiple rows returned', code: 'PGRST116' } }
    if (strict && !r.data?.length) return { data: null, error: { message: '0 rows', code: 'PGRST116' } }
    return { data: r.data?.[0] ?? null, error: null }
  }
  q.maybeSingle = one(false); q.single = one(true)
  q.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, no)
  return q
}
const db = { from, auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => from(t) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => db }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async (_to: string, m: string) => { h.sms.push(m); return { ok: true } } }))
let tz = 'Australia/Melbourne'
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => tz }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, f: unknown) => f,
  withBusinessContext: (_n: string, f: (r: Request, c: unknown, b: unknown) => unknown) => (r: Request) => f(r, {}, { supabase: db, userId: 'u1', businessId: 'b1' }),
}))

const HOURLY = { day: '2026-12-22', hour: 9, staff_id: 'till-1', staff_name: 'Maya Roberts', reasoning: 'predicted A$0', hourly_rate_cents: 2500 }
const post = async (mod: { POST: unknown }, body: unknown) => {
  const res = await (mod.POST as (r: Request) => Promise<Response>)(new Request('http://x/y', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
  return { status: res.status, body: await res.json() }
}
const generate = async (body: unknown) => post(await import('@/app/api/aria/roster/route'), body)
const rosters = () => h.tables.pos_rosters

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T03:00:00Z') }) // Wed 23 Dec, 2 pm Melbourne
  tz = 'Australia/Melbourne'; h.n = 0; h.sms = []
  h.tables = {
    businesses: [{ id: 'b1', name: 'Test Café', industry: 'cafe', business_state: 'VIC', user_id: 'u1' }],
    pos_outlets: [{ id: 'main', business_id: 'b1', name: 'Main' }],
    staff_members: ['ana', 'ben', 'cas', 'dee'].map(id => ({ id, business_id: 'b1', status: 'active', first_name: id, last_name: 'T', position: 'Barista', employment_type: 'casual', pay_rate_cents: 3500, mobile: '+61400000000' })),
    business_hours: [0, 1, 2, 3, 4, 5, 6].map(d => ({ business_id: 'b1', day_of_week: d, open_time: d ? '09:00:00' : null, close_time: d ? '17:00:00' : null, is_closed: !d })),
    pos_rosters: [], pos_roster_templates: [],
  }
})
afterEach(() => { vi.useRealTimers() })

describe('Generate roster', () => {
  it('saves a priced draft where the grid, publish and the portal look, under the week\'s Monday', async () => {
    const r = await generate({ week_starting: '2027-01-06' }) // a Wednesday
    expect(r.status).toBe(200)
    expect(rosters()).toHaveLength(1)
    const row = rosters()[0]
    expect(row).toMatchObject({ business_id: 'b1', outlet_id: 'main', week_start: '2027-01-04', status: 'draft', published: false })
    const shifts = row.shifts as Row[]
    expect(shifts).toHaveLength(12)
    for (const s of shifts) {
      expect(s.start_time).toMatch(/^2027-01-0[4-9]T09:00:00$/)
      expect(s).toMatchObject({ break_minutes: 30, hours: 7.5, ai_generated: true, status: 'scheduled', outlet_id: 'main' })
      expect(s.cost_cents as number).toBeGreaterThanOrEqual(7.5 * 3500)
    }
    let wages = 0
    for (const s of shifts) wages += s.cost_cents as number
    expect(row.total_cost_cents).toBe(wages)
    expect(r.body.basis).toBe('opening_hours')
    expect(r.body.roster.week_starting).toBe('2027-01-04')
    expect(h.tables.pos_roster_templates).toEqual([])
    expect(h.sms).toEqual([])
    const grid = await (await import('@/app/api/staff/roster/route')).GET(new Request('http://x/y?week_start=2027-01-04') as never, {} as never) as Response
    expect((await grid.json()).shifts).toHaveLength(12)
  })
  it('an unknown pay rate is unknown, never a flat $25', async () => {
    h.tables.staff_members[0].pay_rate_cents = null
    const r = await generate({ week_starting: '2027-01-04' })
    const ana = (rosters()[0].shifts as Row[]).filter(s => s.staff_member_id === 'ana')
    expect(ana.length).toBeGreaterThan(0)
    expect(ana.every(s => s.cost_cents === 0 && (s.pay_flags as string[]).includes('rate_unknown'))).toBe(true)
    expect(r.body.unknown_cost_shifts).toBe(ana.length)
    expect(r.body.warnings.join(' ')).toContain('no pay rate on file')
  })
  it.each([['a draft', { status: 'draft', published: false }], ['a published roster', { status: 'published', published: true }]])('never writes over %s until the owner chooses', async (_n, state) => {
    await generate({ week_starting: '2027-01-04' })
    Object.assign(rosters()[0], state)
    const before = JSON.stringify(rosters()[0])
    const again = await generate({ week_starting: '2027-01-04' })
    expect(again.status).toBe(409)
    expect(again.body).toMatchObject({ code: 'roster_exists', exists: { published: state.published, shift_count: 12 } })
    expect(JSON.stringify(rosters()[0])).toBe(before)
    expect((await generate({ week_starting: '2027-01-04', replace: true })).status).toBe(200)
    expect(rosters()).toHaveLength(1)
    // TEAM-5 — this used to expect the published week to turn into a draft, which took it off every staff phone. Staff keep the week
    // they were given; the new draft waits beside it, and the owner's grid shows it (team5-fixes.test.ts).
    if (state.published) expect(JSON.stringify(rosters()[0])).toBe(before)
    else expect(rosters()[0]).toMatchObject({ status: 'draft', published: false })
  })
  it('an older hourly draft counts as "something there", and is replaced cleanly when chosen', async () => {
    rosters().push({ id: 'old', business_id: 'b1', outlet_id: 'main', week_start: '2027-01-04', shifts: [HOURLY, HOURLY], status: 'draft', published: false })
    const r = await generate({ week_starting: '2027-01-04' })
    expect(r.status).toBe(409)
    expect(r.body.error).toContain('older automatic draft')
    await generate({ week_starting: '2027-01-04', replace: true })
    expect((rosters()[0].shifts as Row[]).every(s => typeof s.start_time === 'string')).toBe(true)
  })
  it('this week: leaves the days already worked alone, and Christmas empty', async () => {
    const worked = { id: 'w1', staff_member_id: 'ana', staff_name: 'ana T', start_time: '2026-12-22T09:00:00', end_time: '2026-12-22T17:00:00', break_minutes: 30, hours: 7.5, cost_cents: 26250 }
    rosters().push({ id: 'r', business_id: 'b1', outlet_id: 'main', week_start: '2026-12-21', shifts: [worked], status: 'draft', published: false }) // TEAM-5: a published week is no longer written over
    const r = await generate({ week_starting: '2026-12-21', replace: true })
    const days = (rosters()[0].shifts as Row[]).map(s => String(s.start_time).slice(0, 10))
    expect((rosters()[0].shifts as Row[])[0]).toMatchObject({ id: 'w1', cost_cents: 26250 })
    expect(new Set(days)).toEqual(new Set(['2026-12-22', '2026-12-24'])) // 2 pm Wednesday: today is already being worked
    expect(r.body.holidays.map((x: Row) => x.date)).toEqual(['2026-12-25', '2026-12-26'])
  })
  it('a week that is over, or no staff, is said plainly and saves nothing', async () => {
    expect((await generate({ week_starting: '2026-12-07' })).body.error).toContain('already over')
    h.tables.staff_members = []
    expect((await generate({ week_starting: '2027-01-04' })).body.error).toContain('No active staff')
    expect(rosters()).toEqual([])
  })
  it('in Perth, "this week" is Perth\'s week', async () => {
    tz = 'Australia/Perth'
    h.tables.businesses[0].business_state = 'WA'
    vi.setSystemTime(new Date('2027-01-03T15:30:00Z')) // Sun 23:30 Perth, already Monday 2:30 in Melbourne
    h.tables.business_hours[0] = { business_id: 'b1', day_of_week: 0, open_time: '09:00', close_time: '17:00', is_closed: false }
    const r = await generate({})
    expect(r.body.days[0].date).toBe('2026-12-28')
    expect(r.body.reasoning).toContain('no open days left')
    expect(rosters()).toEqual([])
  })
})

it('the roster page cannot save a week under a Wednesday either', async () => {
  await post(await import('@/app/api/staff/roster/route'), { week_start: '2027-01-06', shifts: [], status: 'draft' })
  expect(rosters()[0].week_start).toBe('2027-01-04')
})

// THE FOUNDER'S CASE, 23 Dec 2026, 02:58 Melbourne. Hours saved as Mon–Wed 9–5, Thu–Sun closed. He got
// everyone 10:00–15:00 on Wed–Sun ("Aria limits closures to 2 days/week — reopened 5 day(s)"), A$1,750.
// MUTATION CHECK: treat a closed day as open (or give it default hours) and this goes red.
describe('opening hours are a hard rule', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-12-22T15:58:00Z'))
    h.tables.staff_members = [['aashi', 'Aashi', 'Gupta', 'Manager'], ['chahat', 'Chahat', 'Kansal', 'Cashier']].map(([id, first_name, last_name, position]) =>
      ({ id, business_id: 'b1', status: 'active', first_name, last_name, position, employment_type: 'casual', pay_rate_cents: 3500 }))
    h.tables.business_hours = [0, 1, 2, 3, 4, 5, 6].map(d => [1, 2, 3].includes(d)
      ? { business_id: 'b1', day_of_week: d, open_time: '09:00:00', close_time: '17:00:00', is_closed: false }
      : { business_id: 'b1', day_of_week: d, open_time: null, close_time: null, is_closed: true })
  })
  it('week 21–27 Dec: Wednesday only, inside 9–5, at their own rates; closed days stay closed', async () => {
    const r = await generate({ week_starting: '2026-12-21' })
    expect((rosters()[0].shifts as Row[]).map(s => [s.staff_name, s.start_time, s.end_time, s.cost_cents])).toEqual([
      ['Aashi Gupta', '2026-12-23T09:00:00', '2026-12-23T17:00:00', 26250],
      ['Chahat Kansal', '2026-12-23T09:00:00', '2026-12-23T17:00:00', 26250],
    ])
    expect(r.body).toMatchObject({ total_hours: 15, total_cost_cents: 52500, unknown_cost_shifts: 0 })
    expect(r.body.days.map((d: Row) => d.status)).toEqual(['past', 'past', 'open', 'closed', 'closed', 'closed', 'closed'])
    expect(r.body.reasoning).toContain('Mon 21 Dec and Tue 22 Dec have already started or finished, so nothing new was added there.')
    expect(r.body.reasoning).toContain("Nothing on Thu 24 Dec, Fri 25 Dec, Sat 26 Dec and Sun 27 Dec: your opening hours say you're closed.")
    expect(r.body.reasoning).toContain('no recent sales')
    expect(r.body.reasoning + r.body.warnings.join(' ')).not.toMatch(/sales pattern|based on your last|reopened|closures/i)
    expect(r.body.holidays).toEqual([])
  })
  it('sales on a closed day, a big forecast and an "open" public holiday still cannot open it', async () => {
    h.tables.pos_sales = ['2026-12-10', '2026-12-17'].flatMap(d => Array.from({ length: 9 }, () => ({ business_id: 'b1', status: 'completed', created_at: d + 'T01:00:00Z', total_amount: 900 })))
    const r = await generate({ week_starting: '2026-12-21', open_holidays: ['2026-12-25', '2026-12-26'], forecast: [{ date: '2026-12-24', predicted_revenue: 9000 }] })
    expect(new Set((rosters()[0].shifts as Row[]).map(s => String(s.start_time).slice(0, 10)))).toEqual(new Set(['2026-12-23']))
    expect(r.body.basis).toBe('opening_hours')
  })
  it('no hours saved: asks, saves nothing', async () => {
    h.tables.business_hours = []
    const r = await generate({ week_starting: '2026-12-28' })
    expect(rosters()).toEqual([])
    expect(r.body.reasoning).toContain('I need your opening hours')
    expect(r.body.warnings.join(' ')).toContain('Are you open?')
  })
  it('an open public holiday, once the owner says so, shows what it costs', async () => {
    h.tables.business_hours[5] = { business_id: 'b1', day_of_week: 5, open_time: '09:00', close_time: '17:00', is_closed: false }
    const ask = await generate({ week_starting: '2026-12-21' })
    expect(ask.body.holidays).toEqual([{ date: '2026-12-25', name: 'Christmas Day', rostered: false }])
    const r = await generate({ week_starting: '2026-12-21', open_holidays: ['2026-12-25'], replace: true })
    const day = (rosters()[0].shifts as Row[]).filter(s => String(s.start_time).startsWith('2026-12-25'))
    expect(day.map(s => s.cost_cents)).toEqual([52500, 52500]) // casual: 250/125 of $35 × 7.5 h each
    expect(r.body.warnings).toContain('Opening on Christmas Day costs $1050.00 in wages for 15 hours, at public holiday rates.')
  })
  it('the card before the button says the same thing Generate then does', async () => {
    h.tables.staff_leave = [{ business_id: 'b1', staff_id: 'aashi', start_date: '2026-12-23', end_date: '2026-12-23', leave_type: 'annual', status: 'approved' }]
    h.tables.staff_availability = [{ business_id: 'b1', staff_member_id: 'chahat', day_of_week: 3, specific_date: null, unavailable_from: '15:00:00', unavailable_until: '17:00:00' }]
    const { GET } = await import('@/app/api/aria/roster/inputs/route')
    const res = await (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://x/y?week_start=2026-12-21'))
    const { inputs } = await res.json()
    const r = await generate({ week_starting: '2026-12-21' })
    expect(inputs.days.map((d: Row) => d.status)).toEqual(r.body.days.map((d: Row) => d.status))
    expect(inputs.days[2]).toMatchObject({ weekday: 'Wednesday', open: '09:00', close: '17:00' })
    expect(inputs.days[4]).toMatchObject({ status: 'closed', holiday: 'Christmas Day' })
    expect(inputs.staff).toEqual([{ name: 'Aashi Gupta', limits: [] }, { name: 'Chahat Kansal', limits: ['Wednesday 15:00–17:00'] }])
    expect(inputs.leave).toEqual([{ name: 'Aashi Gupta', from: '2026-12-23', to: '2026-12-23', status: 'approved' }])
    expect(inputs.sales_weekdays).toEqual([])
    expect((rosters()[0].shifts as Row[]).map(s => [s.staff_name, s.start_time, s.end_time])).toEqual([['Chahat Kansal', '2026-12-23T09:00:00', '2026-12-23T15:00:00']])
  })
})

describe('two outlets', () => {
  it('a week with a row at each outlet still loads, saves and publishes', async () => {
    h.tables.pos_outlets.push({ id: 'second', business_id: 'b1', name: 'Second' })
    for (const outlet_id of ['main', 'second']) rosters().push({ id: 'o-' + outlet_id, business_id: 'b1', outlet_id, week_start: '2027-01-04', shifts: [HOURLY], status: 'draft', published: false })
    await generate({ week_starting: '2027-01-04', replace: true })
    const filled = rosters().filter(r => (r.shifts as Row[])[0].start_time)
    expect(filled).toHaveLength(1)
    const pub = await post(await import('@/app/api/staff/roster/publish/route'), { week_start: '2027-01-04', shifts: filled[0].shifts })
    expect(pub.status).toBe(200)
    expect(rosters().filter(r => r.published)).toHaveLength(1)
    expect(h.sms).toHaveLength(4) // the owner's publish, to a fake sender
  })
  it('publishing or saving a shift with no times is refused before anyone is told', async () => {
    const pub = await post(await import('@/app/api/staff/roster/publish/route'), { week_start: '2027-01-04', shifts: [HOURLY] })
    expect(pub.status).toBe(400)
    expect(h.sms).toEqual([])
    expect((await post(await import('@/app/api/staff/roster/route'), { week_start: '2027-01-04', shifts: [HOURLY] })).status).toBe(400)
    expect(rosters()).toEqual([])
  })
})

describe('staff and owner see it once it is published', () => {
  it('the portal shows this week all week, skips malformed rows, and never shows a draft', async () => {
    const { getOwnShifts } = await import('./portal')
    const mine = { id: 'm', staff_member_id: 'ana', staff_name: 'ana', start_time: '2026-12-24T09:00:00', end_time: '2026-12-24T17:00:00', break_minutes: 30 }
    rosters().push({ id: 'r', business_id: 'b1', outlet_id: 'main', week_start: '2026-12-21', shifts: [HOURLY, null, mine], status: 'draft', published: false })
    expect(await getOwnShifts('ana', 'b1')).toEqual([])
    rosters()[0].published = true
    expect(await getOwnShifts('ana', 'b1')).toMatchObject([{ shift_id: 'm', start_time: '2026-12-24T09:00:00', hours: 7.5 }])
  })
  it('the owner app counts them, and a no-show on a real roster is late (Melbourne and Perth clocks)', async () => {
    const { loadPhoneActions } = await import('@/lib/owner-app/phone-data')
    const at = (t: string) => ({ id: 'm', staff_member_id: 'ana', staff_name: 'ana T', start_time: `2026-12-23T${t}:00`, end_time: '2026-12-23T18:00:00' })
    rosters().push({ id: 'r', business_id: 'b1', outlet_id: 'main', week_start: '2026-12-21', shifts: [at('13:30')], status: 'published', published: true })
    const mel = await loadPhoneActions('b1', 'Test Café', new Date('2026-12-23T03:00:00Z')) // 14:00 Melbourne
    expect(mel.rostered_today).toBe(1)
    expect(mel.late_staff).toMatchObject([{ staff_member_id: 'ana', minutes_late: 30 }])
    tz = 'Australia/Perth'
    rosters()[0].shifts = [at('10:30')]
    const per = await loadPhoneActions('b1', 'Test Café', new Date('2026-12-23T03:00:00Z')) // 11:00 Perth
    expect(per.late_staff).toMatchObject([{ minutes_late: 30 }])
  })
})

describe('the nightly schedule agent', () => {
  const run = async () => {
    const { ScheduleAgent } = await import('@/lib/agents/schedule-agent')
    return new ScheduleAgent(db as never).run('b1')
  }
  it('drafts next Monday\'s week once, in the shape everything reads, and never publishes', async () => {
    const first = await run()
    expect(first.errors).toEqual([])
    expect(first.decisions).toHaveLength(1)
    expect(rosters()).toHaveLength(1)
    expect(rosters()[0]).toMatchObject({ week_start: '2026-12-28', status: 'draft', published: false })
    expect((rosters()[0].shifts as Row[]).every(s => s.staff_member_id && String(s.start_time).includes('T'))).toBe(true)
    const before = JSON.stringify(rosters())
    expect((await run()).decisions).toEqual([])
    expect(JSON.stringify(rosters())).toBe(before)
  })
  it('approving publishes a readable roster and refuses an hourly one', async () => {
    const { publishStoredWeek } = await import('./roster-store')
    rosters().push({ id: 'old', business_id: 'b1', outlet_id: 'main', week_start: '2026-12-22', shifts: [HOURLY], status: 'draft', published: false })
    expect(await publishStoredWeek(db as never, 'b1', '2026-12-22', 'main', tz)).toMatchObject({ ok: false })
    expect(rosters()[0].published).toBe(false)
    await run()
    expect(await publishStoredWeek(db as never, 'b1', '2026-12-28', 'main', tz)).toMatchObject({ ok: true })
    expect(rosters().find(r => r.week_start === '2026-12-28')).toMatchObject({ status: 'published', published: true })
  })
})

describe('Auto-schedule this week', () => {
  it('previews the week on screen with the same scheduler, saves nothing, and has no made-up revenue', async () => {
    const r = await post(await import('@/app/api/aria/staff-schedule/route'), { business_id: 'b1', week_start: '2027-01-04' })
    expect(r.status).toBe(200)
    expect(r.body.shifts).toHaveLength(12)
    expect(r.body.suggested_shifts[0]).toMatchObject({ shift_date: '2027-01-04', start_time: '09:00', end_time: '17:00' })
    expect(r.body.forecast.every((f: Row) => f.predicted_revenue === null)).toBe(true)
    expect(rosters()).toEqual([])
    const saved = await post(await import('@/app/api/staff/roster/route'), { week_start: '2027-01-04', shifts: r.body.shifts, status: 'draft', replace: false })
    expect(saved.status).toBe(200)
    expect((rosters()[0].shifts as Row[]).map(s => s.id)).toEqual(r.body.shifts.map((s: Row) => s.id))
    expect((await post(await import('@/app/api/staff/roster/route'), { week_start: '2027-01-04', shifts: [], replace: false })).status).toBe(409)
  })
  it('a hand-added 9 am shift is stored as the venue\'s 9 am', async () => {
    await post(await import('@/app/api/pos/staff-shifts/route'), { staff_name: 'ana T', shift_date: '2027-01-04', start_time: '09:00', end_time: '17:00' })
    expect(h.tables.staff_shifts[0]).toMatchObject({ start_time: '2027-01-03T22:00:00.000Z', end_time: '2027-01-04T06:00:00.000Z' })
    const r = await post(await import('@/app/api/aria/staff-schedule/route'), { business_id: 'b1', week_start: '2027-01-04' })
    expect(r.body.suggested_shifts.filter((s: Row) => s.shift_date === '2027-01-04')).toHaveLength(1)
  })
})
