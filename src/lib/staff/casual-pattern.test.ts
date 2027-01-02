import { readFileSync } from 'node:fs'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
import { addDaysYmd } from '@/lib/date-au'

// MB12 — counts only, and words that send the owner to somebody who may decide.
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, user: 'owner' as string | null }))
const client = { from: (t: string) => h.db.from(t), auth: { getUser: async () => ({ data: { user: h.user ? { id: h.user } : null } }) } }
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: client }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => client }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
const { regularCasuals, readRegularCasuals, markLooked, SAYS, WEEKS } = await import('./casual-pattern')
const { proposalChecks, storedWeekStops } = await import('./roster-check-load')

const MON = '2027-01-04', NOW = new Date('2027-01-06T01:00:00Z')
/** One shift a week for `n` weeks back, on the weekday `dow(i)` (Monday = 0). */
const weekly = (id: string, n: number, dow: (i: number) => number) => Array.from({ length: n }, (_, i) => ({ staff_member_id: id, start_time: addDaysYmd(MON, -7 * (i + 1) + dow(i)) + 'T09:00:00' }))
const P = (id: string, start_date: string | null = '2025-01-01') => ({ id, name: id, start_date })
const S = (id: string, staff: string, day: string, from: string, to: string) => ({ id, staff_member_id: staff, staff_name: staff, start_time: `${day}T${from}:00`, end_time: `${day}T${to}:00`, break_minutes: 0, role: null })

describe('whose weeks look the same', () => {
  it('the same day nearly every week is said, with the counts', () => {
    const [r] = regularCasuals([P('Priya')], [...weekly('Priya', 24, () => 0), ...weekly('Priya', 22, () => 2)], MON)
    expect(r.text).toBe('On the roster in 24 of the last 26 weeks: Monday in 24 and Wednesday in 22.')
  })
  it('not: days that move about, too few weeks, started less than six months ago, somebody else’s shifts, this week', () => {
    expect(regularCasuals([P('a')], weekly('a', 26, i => i % 7), MON)).toEqual([])
    expect(regularCasuals([P('a')], weekly('a', 19, () => 0), MON)).toEqual([])
    expect(regularCasuals([P('a', '2026-08-01')], weekly('a', 26, () => 0), MON)).toEqual([])
    expect(regularCasuals([P('a')], weekly('b', 26, () => 0), MON)).toEqual([])
    expect(regularCasuals([P('a')], [...weekly('a', 19, () => 0), { staff_member_id: 'a', start_time: MON + 'T09:00:00' }], MON)).toEqual([])
  })
  it('the words never decide: they say what was counted and who to ask', () => {
    expect(SAYS).toContain('Check with Fair Work or your adviser'); expect(SAYS).toMatch(/do not by themselves mean/)
    const all = readFileSync(__dirname + '/../../components/staff/CasualPattern.tsx', 'utf8') + SAYS + regularCasuals([P('a')], weekly('a', 26, () => 0), MON)[0].text
    expect(all).not.toMatch(/\b(must (offer|convert|make)|should be permanent|is (now )?permanent|entitled to|you owe)\b/i)
  })
})

describe('through the database', () => {
  const shifts = (w: string) => [S('x' + w, 'c1', w, '09:00', '15:00')]
  beforeEach(() => {
    h.user = 'owner'
    h.db = schemaDb({
      businesses: [{ id: 'a', user_id: 'owner', is_active: true, timezone: 'Australia/Melbourne', industry: 'cafe', state: 'VIC' }], user_active_business: [], pos_users: [], agent_settings: [], staff_shifts: [], staff_leave: [], staff_certifications: [], pos_outlets: [{ id: 'o1', business_id: 'a', is_active: true, is_default: true, name: 'Shop' }],
      staff_members: [{ id: 'c1', business_id: 'a', first_name: 'Cam', last_name: 'Lee', employment_type: 'casual', status: 'active', start_date: '2025-02-01' }, { id: 'p1', business_id: 'a', first_name: 'Pat', last_name: 'Part', employment_type: 'part_time', status: 'active', start_date: '2025-02-01' }, { id: 'z1', business_id: 'b', first_name: 'Other', last_name: 'Shop', employment_type: 'casual', status: 'active', start_date: '2025-02-01' }],
      pos_rosters: Array.from({ length: WEEKS }, (_, i) => { const w = addDaysYmd(MON, -7 * (i + 1)); return { business_id: 'a', outlet_id: 'o1', week_start: w, published: true, status: 'published', shifts: shifts(w) } }),
    } as never)
  })
  it('only this shop’s casuals; "I have looked at this" quiets one person for six months', async () => {
    expect((await readRegularCasuals('a', NOW)).map(r => r.name)).toEqual(['Cam Lee'])
    await markLooked('a', 'c1', NOW); expect(await readRegularCasuals('a', NOW)).toEqual([])
    h.db.tables.agent_settings[0].config = { looked: { c1: '2026-06-01' } }; expect(await readRegularCasuals('a', NOW)).toHaveLength(1)
  })
  it('a draft nobody saw does not count', async () => { for (const r of h.db.tables.pos_rosters) { r.published = false; r.status = 'draft' } expect(await readRegularCasuals('a', NOW)).toEqual([]) })
  it('the owner only', async () => {
    const { GET } = await import('@/app/api/staff/casual-pattern/route') as unknown as { GET: () => Promise<Response> }
    h.user = 'someone'; expect((await GET()).status).toBeGreaterThanOrEqual(400); h.user = null; expect((await GET()).status).toBe(401)
  })

  const week = '2027-01-11', short = [S('1', 'p1', '2027-01-11', '14:00', '23:00'), S('2', 'p1', '2027-01-12', '06:00', '12:00')]
  it('a roster Aria puts forward is checked against the award, and says what it does not check', async () => {
    const r = await proposalChecks('a', week, short, null)
    expect(r.found.join(' ')).toMatch(/7 hours off/); expect(r.line).toMatch(/^Checked against your award: \d+ things? to look at\./)
    h.db.fail['staff_members:select'] = 'down'
    expect((await proposalChecks('a', week, short, null)).line).toContain('could not be checked against your award')
  })
  it('a yes on a card cannot publish what the owner said must never go out', async () => {
    h.db.tables.pos_rosters.push({ id: 'n', business_id: 'a', outlet_id: 'o1', week_start: week, published: false, status: 'draft', shifts: short })
    expect(await storedWeekStops('a', week, 'o1', 'Australia/Melbourne')).toEqual([])
    h.db.tables.agent_settings = [{ business_id: 'a', agent_type: 'team_rules', config: { block_rest: true } }]
    expect((await storedWeekStops('a', week, 'o1', 'Australia/Melbourne'))[0]).toMatch(/7 hours off/)
  })
  it('every place that puts a roster forward checks it, and both yes routes ask for the stops first', () => {
    const src = (p: string) => readFileSync(__dirname + '/../../' + p, 'utf8')
    expect(src('lib/agents/schedule-agent.ts')).toContain('await proposalChecks('); expect(src('lib/aria/skills/runners.ts').match(/await proposalChecks\(/g)).toHaveLength(2)
    for (const p of ['lib/pos/agent-executor.ts', 'app/api/pos/agents/[type]/route.ts']) { const c = src(p); expect(c.indexOf('await storedWeekStops(')).toBeGreaterThan(0); expect(c.indexOf('await storedWeekStops(')).toBeLessThan(c.indexOf('await publishStoredWeek(')) }
  })
})
