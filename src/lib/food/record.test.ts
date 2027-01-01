/** M33 — the food safety record. MUTATION CHECKS: docs/aria/RUN-MS-FOOD.md. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'

const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, actor: null as unknown }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
vi.mock('@/lib/staff/team-actor', () => ({ resolveTeamActor: async () => h.actor }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
import { GET, POST, PUT } from '@/app/api/food-record/route'
import { atSite, buildRecord, coolingDue, judge, missing, openCooling, type Check, type Entry, type ListVersion } from './record'
import { keepCheck, loadVersions, readEntries } from './record-server'
import { kept, readToday, sendKept, writeCheck } from './keep'

const TZ = 'Australia/Melbourne', u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
// 10 March 2027, 9 am in Melbourne (UTC+11).
const at = (hm: string, day = '2027-03-10') => new Date(`${day}T${hm}:00+11:00`).toISOString()
const LIST: ListVersion = { from: '2027-03-01', at: at('08:00', '2027-03-01'), by: 'Jo', places: [{ id: u(1), name: 'Fridge 1', side: 'cold', limit: 5, times: 2 }, { id: u(2), name: 'Bain-marie', side: 'hot', limit: 60, times: 1 }], tasks: [{ id: u(3), name: 'Sanitise bench', every: 'day' }, { id: u(4), name: 'Clean hood', every: 'week' }] }
const c = (o: Partial<Check>): Check => ({ id: u(50), kind: 'temp', at: at('09:00'), made_at: at('09:00'), on: u(1), name: 'Fridge 1', side: 'cold', limit: 5, reading: 4, ...o })
const e = (o: Partial<Entry>): Entry => ({ ...c(o), by: 'Sam', got_at: o.made_at ?? at('09:00'), source: 'record', ...o })
const WHO = { userId: u(90), staffId: u(91), name: 'Sam Lee' }, NOW = new Date(at('12:00'))

describe('in range or not', () => {
  it('cold at or under, hot at or over, reheating to 60 within two hours', () => {
    expect([4, 5, 5.1].map(r => judge(c({ reading: r }))!.ok)).toEqual([true, true, false]); expect([59.9, 60].map(r => judge(c({ side: 'hot', limit: 60, reading: r }))!.ok)).toEqual([false, true])
    expect([[65, 30], [59, 30], [65, 121]].map(([reading, minutes]) => judge(c({ kind: 'reheat', reading, minutes }))!.ok)).toEqual([true, false, false])
  })
  it('cooling: two hours to 21, then four more from when 21 was reached', () => {
    const start = e({ id: u(10), kind: 'cooling', step: 'start', batch: u(9), name: 'Soup', reading: null, at: at('09:00') }), mid = e({ id: u(11), kind: 'cooling', step: 'to21', batch: u(9), name: 'Soup', reading: 20, at: at('10:30') })
    expect(openCooling([start])[0]).toMatchObject({ next: 'to21', due: at('11:00') }); expect(coolingDue('to5', [start, mid])).toBe(at('14:30'))
    expect(judge(mid, [start])!.ok).toBe(true); expect(judge({ ...mid, at: at('11:01') }, [start])!.ok).toBe(false); expect(judge({ ...mid, reading: 22 }, [start])!.ok).toBe(false)
    expect(judge({ ...mid, id: u(12), step: 'to5', reading: 5, at: at('14:31') }, [start, mid])!.ok).toBe(false); expect(openCooling([start, mid, { ...mid, id: u(12), step: 'to5' }])).toEqual([])
  })
  it('out of range is not kept until what was done is written', () => { expect(missing(c({ reading: 9 }))).toContain('out of range'); expect(missing(c({ reading: 9, done: 'Moved it' }))).toBeNull(); expect(missing(c({ reading: null }))).toContain('temperature') })
})

describe('the record', () => {
  const build = (x: Entry[], from = '2027-03-10', to = from, v = [LIST]) => buildRecord(x, v, from, to, '2027-03-11', TZ)
  it('a day with nothing says what is missing; today is not called missing; before any list nothing can be', () => {
    expect(build([])[0].gaps).toEqual(['Fridge 1: no temperature written down', 'Bain-marie: no temperature written down', 'Sanitise bench: not written down as done'])
    expect(build([], '2027-03-11')[0].gaps).toEqual([]); expect(build([], '2027-02-20')[0]).toMatchObject({ listed: false, gaps: [] })
    expect(build([], '2027-03-14', '2027-03-14').length).toBe(0)
    expect(buildRecord([], [LIST], '2027-03-14', '2027-03-14', '2027-03-20', TZ)[0].gaps).toContain('Clean hood: not written down as done this week')
  })
  it('twice a day means twice; a reading from Close the day counts', () => { expect(build([e({})])[0].gaps[0]).toContain('1 temperature'); expect(build([e({}), e({ id: u(51), on: null, name: 'fridge 1', source: 'stock' })])[0].gaps.some(g => g.startsWith('Fridge 1'))).toBe(false) })
  it('a late one is marked, and one that reached Aria late too', () => {
    expect(build([e({ made_at: at('15:30'), got_at: at('15:30') })])[0].rows[0].late).toEqual(['Written down late, 6 h 30 min after']); expect(build([e({ got_at: at('11:00') })])[0].rows[0].late[0]).toContain('Reached Aria 2 h'); expect(build([e({ made_at: at('09:20'), got_at: at('09:20') })])[0].rows[0].late).toEqual([])
  })
  it('a change leaves the first entry on the page, struck out, with who and why', () => {
    const r = build([e({ reading: 8.1, done: 'x' }), e({ id: u(51), reading: 4.1, fixes: u(50), why: 'Typed wrong', by: 'Jo', made_at: at('10:00') })])[0].rows
    expect(r).toHaveLength(2); expect(r[0].replaced).toContain('Jo: Typed wrong'); expect(r[1].notes[0]).toContain('8.1°C written by Sam')
  })
  it('the list changed later: an old day is measured against the list it had', () => { expect(build([], '2027-03-10', '2027-03-10', [LIST, { ...LIST, from: '2027-03-11', places: [], tasks: [] }])[0].gaps.length).toBe(3) })
})

describe('kept', () => {
  beforeEach(() => {
    h.db = memoryDb({ businesses: [{ id: 'b1', name: 'Shop', owner_name: 'Jo Bell', user_id: u(80) }], agent_settings: [{ business_id: 'b1', agent_type: 'food_safety', config: { versions: [LIST] }, updated_at: '2027-03-01' }], pos_audit_log: [], pos_temperature_logs: [], pos_outlets: [{ id: 'o1', business_id: 'b1' }] })
    h.actor = { kind: 'manager', userId: WHO.userId, staffId: WHO.staffId, businessId: 'b1', name: WHO.name, permissions: [] }
  })
  it('a fridge reading is one reading in the stock app\'s own table and one line in the log, however often it is sent', async () => {
    for (let i = 0; i < 2; i++) expect(await keepCheck('b1', WHO, c({ name: 'Anything', limit: 99 }), false, null, NOW)).toBeNull()
    expect(h.db.tables.pos_temperature_logs).toHaveLength(1); expect(h.db.tables.pos_temperature_logs[0]).toMatchObject({ id: u(50), location: 'Fridge 1', threshold_c: 5, passed: true, logged_by_name: 'Sam Lee' })
    expect(h.db.tables.pos_audit_log).toHaveLength(1); expect((await readEntries('b1', '2027-03-10', '2027-03-10', TZ)).map(x => [x.name, x.by, x.source])).toEqual([['Fridge 1', 'Sam Lee', 'record']])
  })
  it('hot food never goes in the fridge table, where Close the day would call it too warm', async () => { await keepCheck('b1', WHO, c({ on: u(2), reading: 65 }), false, null, NOW); expect(h.db.tables.pos_temperature_logs).toEqual([]); expect(h.db.tables.pos_audit_log).toHaveLength(1) })
  it('the limit is the shop\'s, not the phone\'s: out of range is asked about, or shown as not answered when it came later', async () => {
    expect(await keepCheck('b1', WHO, c({ reading: 9, limit: 20 }), false, null, NOW)).toContain('Write what was done'); expect(h.db.tables.pos_audit_log).toEqual([])
    expect(await keepCheck('b1', WHO, c({ reading: 9, limit: 20 }), true, null, NOW)).toBeNull()
    expect(buildRecord(await readEntries('b1', '2027-03-10', '2027-03-10', TZ), [LIST], '2027-03-10', '2027-03-10', '2027-03-10', TZ)[0].gaps[0]).toContain('nothing written about what was done')
  })
  it('the name and the time it arrived come from the server; a time in the future is not believed', async () => {
    await keepCheck('b1', WHO, c({ at: at('18:00'), made_at: at('18:00') }), false, null, NOW); const [x] = await readEntries('b1', '2027-03-10', '2027-03-10', TZ); expect([x.at, x.made_at, x.got_at]).toEqual([NOW.toISOString(), NOW.toISOString(), NOW.toISOString()])
  })
  const post = (b: unknown, m = POST, method = 'POST') => m(new Request('http://x/api/food-record', { method, body: JSON.stringify(b) }))
  it('two shops: each has its own list, and its own fridge readings in the stock app', async () => {
    h.db.tables.pos_outlets = [{ id: u(20), business_id: 'b1', name: 'Main', is_active: true, is_default: true }, { id: u(21), business_id: 'b1', name: 'Stall', is_active: true, is_default: false }]
    const t = new Date().toISOString(), stall = { ...c({ id: u(60), on: u(61), site: u(21) }), at: t, made_at: t }
    expect((await post({ me: WHO.userId, check: { ...stall, site: u(22) } })).status).toBe(400); expect((await post({ me: WHO.userId, check: stall })).status).toBe(400) // the stall has no such fridge
    h.actor = { kind: 'owner', userId: u(80), staffId: null, businessId: 'b1', name: 'Owner', permissions: [] }
    expect((await post({ site: u(21), places: [{ ...LIST.places[0], id: u(61), name: 'Esky' }], tasks: [] }, PUT, 'PUT')).status).toBe(200)
    expect((await post({ me: u(80), check: stall })).status).toBe(201); expect(h.db.tables.pos_temperature_logs[0]).toMatchObject({ location: 'Esky', outlet_id: u(21) })
    const d = await (await GET(new Request('http://x/api/food-record'))).json(); expect(d.sites.map((s: { name: string }) => s.name)).toEqual(['Main', 'Stall'])
    expect(atSite(d.entries, u(20), u(20))).toEqual([]); expect(atSite(d.entries, u(21), u(20))).toHaveLength(1); expect(atSite(d.versions as ListVersion[], u(20), u(20))).toHaveLength(1)
  })
  it('only for the login it was written under; only the owner changes the list; the shared till login signs nothing', async () => {
    const check = { ...c({}), at: new Date().toISOString(), made_at: new Date().toISOString() }
    expect((await post({ me: u(77), check })).status).toBe(409); expect((await post({ me: WHO.userId, check })).status).toBe(201)
    expect((await post({ places: [], tasks: [] }, PUT, 'PUT')).status).toBe(403)
    h.actor = 'not_owner'; expect((await post({ me: WHO.userId, check })).status).toBe(403)
    h.actor = { kind: 'owner', userId: u(80), staffId: null, businessId: 'b1', name: 'Owner', permissions: [] }
    expect((await post({ places: [], tasks: [] }, PUT, 'PUT')).status).toBe(200); expect(await loadVersions('b1')).toHaveLength(2) // the old list is still there
    expect((await (await GET(new Request('http://x/api/food-record'))).json()).me).toEqual({ id: u(80), name: 'Jo Bell', owner: true })
  })
})

describe('no signal', () => {
  const box = new Map<string, string>()
  beforeEach(() => { box.clear(); vi.stubGlobal('localStorage', { get length() { return box.size }, key: (i: number) => [...box.keys()][i] ?? null, getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v) }, removeItem: (k: string) => { box.delete(k) } }) })
  it('is on the phone first, goes once, in order, and only for the person who wrote it', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('offline') })
    expect(await writeCheck({ me: 'a', by: 'A', check: c({}) })).toBe('kept'); await writeCheck({ me: 'b', by: 'B', check: c({ id: u(52) }) }); expect(kept()).toHaveLength(2); expect((await readToday()).old).toBe(true)
    const sent: string[] = []; vi.stubGlobal('fetch', async (_u: string, i: RequestInit) => { sent.push(JSON.parse(String(i.body)).check.id); return new Response('{}', { status: 201 }) })
    expect(await sendKept('a')).toBe(1); expect(sent).toEqual([u(50)]); expect(kept().map(k => k.me)).toEqual(['b'])
  })
  it('refused later: it stays, with the reason', async () => { vi.stubGlobal('fetch', async () => new Response('{}', { status: 503 })); await writeCheck({ me: 'a', by: 'A', check: c({}) }); vi.stubGlobal('fetch', async () => new Response('{"error":"No such place"}', { status: 400 })); await sendKept('a'); expect(kept()[0].refused).toBe('No such place') })
})
