import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
import { reset, rowsOf, state } from './team3-fake-db'
import { GET, POST } from '@/app/api/staff/roster/dayline/route'

/**
 * TEAM-2 — what Day line is sent. The things that must never be in it: a phone number, the kind of leave, and pay for someone who may not see it.
 * MUTATION CHECKS: send `mobile` with the candidates; send leave_type instead of the word; drop the owner check on the call button; drop the
 * on-screen shifts from who-is-free; drop `pay`.
 */
const W = '2027-02-01', ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const [SAM, MIA, BEN] = [ID(1), ID(2), ID(3)]
const person = (id: string, first: string, more = {}) => ({ id, business_id: 'b1', user_id: 'u-' + first.toLowerCase(), first_name: first, last_name: 'Lee', preferred_name: null, status: 'active', portal_enabled: true, position: 'Barista', employment_type: 'casual', pay_rate_cents: 3200, mobile: '0400 111 222', custom_fields: {}, ...more })
const shift = (id: string, who: string, day: string, from: string, to: string) => ({ id, staff_member_id: who, staff_name: 'x', start_time: `${day}T${from}:00`, end_time: `${day}T${to}:00`, break_minutes: 0, role: 'Barista', hours: 0, cost_cents: 0 })
const get = async (q: string) => { const r = await (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://t/x?' + q)); return { status: r.status, text: await r.clone().text(), j: await r.json() } }
const post = async (body: unknown) => { const r = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://t/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })); return { status: r.status, text: await r.clone().text(), j: await r.json() } }
const who = (more = {}) => post({ action: 'who', date: '2027-02-03', from: 720, to: 840, role: null, outlet_id: null, shifts: [], ...more })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-30T00:00:00Z') })
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Test Cafe', industry: 'cafe', business_state: 'VIC', created_at: '2026-01-01T00:00:00Z' }],
    business_hours: [0, 1, 2, 3, 4, 5, 6].map(d => ({ business_id: 'b1', day_of_week: d, open_time: d ? '07:00:00' : null, close_time: d ? '15:00:00' : null, is_closed: !d })),
    pos_staffing_rules: [{ id: 'r1', business_id: 'b1', outlet_id: null, day_of_week: 3, hour_of_day: 12, min_staff: 3, required_role: 'Barista' }],
    staff_members: [person(SAM, 'Sam'), person(MIA, 'Mia', { custom_fields: { wants: { person: { min: 21, max: 29, shifts: 4, at: 'x' }, owner: { min: 10, max: 15, shifts: null, at: 'y' } } } }), person(BEN, 'Ben')],
    staff_leave: [{ id: 'l1', business_id: 'b1', staff_id: BEN, leave_type: 'sick', start_date: '2027-02-03', end_date: '2027-02-03', status: 'approved' }, { id: 'l2', business_id: 'b1', staff_id: SAM, leave_type: 'compassionate', start_date: '2027-02-05', end_date: '2027-02-05', status: 'pending' }],
    pos_rosters: [{ id: 'ro', business_id: 'b1', outlet_id: null, week_start: W, status: 'draft', published: false, shifts: [shift('s1', SAM, '2027-02-03', '09:00', '15:00')] }],
    staff_shifts: [{ id: 'o1', business_id: 'b1', staff_member_id: null, status: 'open', start_time: '2027-02-04T09:00:00+11:00', end_time: '2027-02-04T13:00:00+11:00', break_minutes: 0, role: 'Barista', staff_name: 'Open' }],
  })
})
const manager = (permissions: string[]) => { rowsOf('staff_members').find(m => m.id === MIA)!.custom_fields = { hr: { permissions } }; state.user = { id: 'u-mia' } }

describe('the week, for the owner', () => {
  it('says what each hour needs and where that came from; a closed day needs nothing', async () => {
    const { j } = await get('week_start=' + W), wed = j.needs[2]
    expect(wed.hours.find((h: { hour: number }) => h.hour === 12)).toEqual({ hour: 12, people: 3, role: 'Barista' }); expect(wed.hours.find((h: { hour: number }) => h.hour === 9).people).toBe(2)
    expect(wed.why).toContain('your cover rules'); expect(wed.why).toContain('usual minimum of 2'); expect(j.needs[6]).toMatchObject({ hours: null, closed: 'Your opening hours say you are closed.' })
  })
  it('a week that is over has no invented need', async () => { const { j } = await get('week_start=2027-01-18'); expect(j.needs.every((n: { hours: unknown }) => n.hours === null)).toBe(true) })
  it('the owner settled on fewer hours than she asked for: both are there', async () => { const mia = (await get('week_start=' + W)).j.people.find((p: { id: string }) => p.id === MIA); expect(mia.wants).toMatchObject({ min: 10, max: 15 }); expect(mia.they_said).toMatchObject({ min: 21, max: 29 }) })
  it('leave is a word, never a kind; the owner sees sick; no phone and no pay rate anywhere', async () => {
    const { j, text } = await get('week_start=' + W)
    expect(j.away).toEqual(expect.arrayContaining([{ staff_id: BEN, from: '2027-02-03', to: '2027-02-03', word: 'Away sick', asked: false }, { staff_id: SAM, from: '2027-02-05', to: '2027-02-05', word: 'On leave', asked: true }]))
    expect(text).not.toMatch(/compassionate|leave_type|"sick"|0400|mobile|pay_rate|3200/)
  })
  it('open shifts are there with their count of people who asked; this week is not repeated as "nearby"', async () => { const { j } = await get('week_start=' + W); expect(j.open).toMatchObject([{ id: 'o1', asked: 0 }]); expect(j.check.near.map((s: { id: string }) => s.id)).not.toContain('s1') })
  it('hands over one phone number at a time, only for this business', async () => {
    expect((await get('call=' + SAM)).j).toEqual({ phone: '0400111222' })
    rowsOf('staff_members').push(person(ID(9), 'Zed', { business_id: 'b2' })); expect((await get('call=' + ID(9))).j).toEqual({ phone: null })
  })
})

describe('a manager with the roster permission', () => {
  it('sees "On leave" for someone sick, no phone, and no cost', async () => {
    manager(['edit_roster'])
    const { j, text } = await get('week_start=' + W); expect(j).toMatchObject({ owner: false, pay: false }); expect(j.away.find((a: { staff_id: string }) => a.staff_id === BEN).word).toBe('On leave'); expect(text).not.toMatch(/sick/i)
    expect((await get('call=' + SAM)).status).toBe(403)
    const w = await who(); expect(w.j.people.length).toBeGreaterThan(0); expect(w.j.people.every((p: { cost_cents: unknown }) => p.cost_cents === null)).toBe(true); expect(w.text).not.toMatch(/0400|mobile|sick/)
    const s = shift('s1', SAM, '2027-02-03', '09:00', '15:00'); expect((await post({ action: 'cost', was: s, now: s })).j).toEqual({ was: null, now: null, hidden: true })
    expect((await post({ action: 'wants', staff_id: SAM, min: 5, max: 10, shifts: null })).status).toBe(403)
  })
  it('sees the cost when the owner lets them see pay', async () => { manager(['edit_roster', 'see_pay_rates']); expect((await who()).j.people.some((p: { cost_cents: number }) => p.cost_cents > 0)).toBe(true) })
})

describe('who could take a short stretch', () => {
  it('goes by the shifts on screen, not only the ones saved', async () => {
    const free = async (shifts: unknown[]) => (await who({ shifts })).j.people.filter((p: { busy: unknown }) => !p.busy).map((p: { id: string }) => p.id).sort()
    expect(await free([])).toEqual([SAM, MIA])   // Sam's saved shift was taken off on screen
    expect(await free([shift('s1', SAM, '2027-02-03', '09:00', '15:00')])).toEqual([MIA]); expect(await free([shift('n', MIA, '2027-02-03', '09:00', '15:00')])).toEqual([SAM])
  })
  it('is at least the shortest shift the award pays for, and says so; "exact" is left alone', async () => {
    const a = (await who({ from: 720, to: 780 })).j; expect(a.lengthened).toBe(true); expect(Date.parse(a.end) - Date.parse(a.start)).toBeGreaterThanOrEqual(2 * 3600_000); expect(a.end <= '2027-02-03T15:00:00').toBe(true)
    expect((await who({ from: 720, to: 780, exact: true })).j).toMatchObject({ start: '2027-02-03T12:00:00', end: '2027-02-03T13:00:00', lengthened: false })
  })
  it('no phone in the list; past what they want is marked and goes lower', async () => {
    const r = await who({ from: 420, to: 900, shifts: [shift('m', MIA, '2027-02-02', '07:00', '15:00')] }); expect(r.text).not.toMatch(/0400|mobile/)
    const free = r.j.people.filter((p: { busy: unknown }) => !p.busy); expect(free.map((p: { id: string }) => p.id)).toEqual([SAM, MIA]); expect(free[1].past_wants).toBe(true)
  })
  it('refuses a finish before the start', async () => { expect((await who({ from: 800, to: 700 })).status).toBe(400) })
})

describe('cost and hours wanted', () => {
  it('a longer shift costs more; no rate on file is unknown, never nought', async () => {
    const a = shift('s', SAM, '2027-02-03', '09:00', '12:00'), b = shift('s', SAM, '2027-02-03', '09:00', '13:00'), r = (await post({ action: 'cost', was: a, now: b })).j
    expect(r.was).toBeGreaterThan(0); expect(r.now).toBeGreaterThan(r.was)
    Object.assign(rowsOf('staff_members').find(m => m.id === SAM)!, { pay_rate_cents: null }); expect((await post({ action: 'cost', was: a, now: b })).j).toEqual({ was: null, now: null })
  })
  it("the owner's answer is saved beside hers, never over it", async () => {
    expect((await post({ action: 'wants', staff_id: MIA, min: 12, max: '', shifts: '2' })).status).toBe(200)
    expect(rowsOf('staff_members').find(m => m.id === MIA)!.custom_fields).toMatchObject({ wants: { person: { min: 21, max: 29 }, owner: { min: 12, max: null, shifts: 2 } } })
    expect((await post({ action: 'wants', staff_id: MIA, min: 30, max: 10, shifts: null })).status).toBe(400)
  })
})
