import { describe, it, expect, vi, beforeEach } from 'vitest'
// M196 — levels, their rewards, the leaderboard and its weekly rewards. Points are worth money, so each is given once, to the right person.
const h = vi.hoisted(() => ({ t: {} as Record<string, Array<Record<string, unknown>>>, fail: '', given: [] as Array<[string, number]>, awardFails: false }))
const UNIQUE: Record<string, string[]> = { community_level_awards: ['business_id', 'loyalty_identity_id', 'level'], community_leaderboard_awards: ['business_id', 'loyalty_identity_id', 'period_start'] }
function from(table: string) {
  const keep: Array<(r: Record<string, unknown>) => boolean> = []; let op = '', row: Record<string, unknown> = {}, a = 0, b = 1e9
  const rows = () => (h.t[table] ??= [])
  const run = () => {
    if (table === h.fail) return { data: null, error: { message: 'down', code: 'X' } }
    if (op === 'insert') { const u = UNIQUE[table]; if (u && rows().some(r => u.every(k => r[k] === row[k]))) return { data: null, error: { message: 'dup', code: '23505' } }; rows().push({ id: 'i' + rows().length, ...row }); return { data: null, error: null } }
    const hit = rows().filter(r => keep.every(k => k(r)))
    if (op === 'update') { for (const r of hit) Object.assign(r, row); return { data: null, error: null } }
    return { data: hit.slice(a, b + 1), error: null }
  }
  const q: Record<string, unknown> = { select: () => q, order: () => q, limit: () => q, range: (x: number, y: number) => { a = x; b = y; return q }, eq: (c: string, v: unknown) => { keep.push(r => r[c] === v); return q }, in: (c: string, v: unknown[]) => { keep.push(r => v.includes(r[c])); return q },
    not: (c: string) => { keep.push(r => r[c] != null); return q }, gt: (c: string, v: number) => { keep.push(r => Number(r[c]) > v); return q }, gte: (c: string, v: string) => { keep.push(r => String(r[c]) >= v); return q },
    insert: (r: Record<string, unknown>) => { op = 'insert'; row = r; return q }, update: (r: Record<string, unknown>) => { op = 'update'; row = r; return q },
    maybeSingle: async () => { const r = run(); return { ...r, data: (r.data as unknown[] | null)?.[0] ?? null } }, then: (f: (r: unknown) => unknown) => Promise.resolve(f(run())) }
  return q
}
const db = { from } as never
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => from(t) } }))
vi.mock('@/lib/loyalty/award-ledger', () => ({ awardPointsViaLedger: async (c: string, _b: string, p: number) => { if (h.awardFails) throw new Error('ledger down'); h.given.push([c, p]) } }))
const { pointsToLevel, validateLevelThresholds, getLevelThresholds } = await import('./levels')
const { processLevelAwards } = await import('./level-awards')
const { processLeaderboardAwards } = await import('./leaderboard-awards')
const { computeLeaderboardSnapshot, attachRankMovement } = await import('./leaderboard')

const now = () => new Date().toISOString()
const person = (i: number, x: object = {}) => ({ id: 'l' + i, business_id: 'b1', member_id: 'm' + i, customer_id: 'c' + i, loyalty_identity_id: 'p' + i, linked_at: '2026-01-0' + i, community_members: { nickname: null }, pos_customers: { name: 'Ann Lee' + i, leaderboard_opt_out: false }, ...x })
const earned = (c: string, n: number) => ({ id: 'e' + c + n, business_id: 'b1', customer_id: c, points_delta: n, created_at: now() })
const visit = (c: string, x: object = {}) => ({ id: 'v' + Math.random(), business_id: 'b1', customer_id: c, status: 'completed', created_at: now(), ...x })
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.fail = ''; h.given = []; h.awardFails = false
  h.t = { community_member_loyalty_links: [person(1), person(2)], pos_loyalty_transactions: [earned('c1', 120), earned('c2', 10)], loyalty_reward_rules: [{ id: 'r1', points_value: 50 }, { id: 'r2', points_value: 20 }],
    community_level_config: [{ business_id: 'b1', level: 1, name: 'New', min_points: 0, perk_reward_rule_id: null }, { business_id: 'b1', level: 2, name: 'Mate', min_points: 50, perk_reward_rule_id: 'r1' }],
    community_leaderboard_config: [{ business_id: 'b1', rank1_reward_rule_id: 'r1', rank2_reward_rule_id: 'r2', rank3_reward_rule_id: null }] }
})

describe('levels', () => {
  it.each([[0, 1, 0], [99, 1, 0.99], [100, 2, 0], [1500, 5, 1], [-5, 1, 0]])('%s points is level %s', (p, level, progress) => { expect(pointsToLevel(p)).toMatchObject({ level, progress }) })
  it('steps have to go up', () => { expect(validateLevelThresholds([{ level: 2, min_points: 50 }, { level: 1, min_points: 50 }]).valid).toBe(false); expect(validateLevelThresholds([{ level: 1, min_points: 0 }, { level: 2, min_points: 1 }]).valid).toBe(true) })
  it('a failed read is not "the usual steps", unless the page asks for that', async () => {
    h.fail = 'community_level_config'
    await expect(getLevelThresholds(db, 'b1')).rejects.toThrow(/not read/); expect(await getLevelThresholds(db, 'b1', { orUsual: true })).toHaveLength(5)
  })
})
describe('level rewards', () => {
  it('given once, on the shop’s own steps, however often the job runs', async () => {
    expect(await processLevelAwards(db, 'b1')).toMatchObject({ errors: 0, queued: false }); await processLevelAwards(db, 'b1')
    expect(h.given).toEqual([['c1', 50]])
  })
  it('one person on two phones is one person', async () => { h.t.community_member_loyalty_links.push(person(3, { customer_id: 'c1', loyalty_identity_id: 'p1' })); await processLevelAwards(db, 'b1'); expect(h.given).toHaveLength(1) })
  it.each(['community_level_config', 'community_level_awards', 'pos_loyalty_transactions', 'community_member_loyalty_links'])('nothing is given when %s cannot be read', async t => { h.fail = t; await expect(processLevelAwards(db, 'b1')).rejects.toThrow(); expect(h.given).toEqual([]) })
  it('a reward that could not be paid is marked for a person to look at, and not tried again blindly', async () => {
    h.awardFails = true; expect(await processLevelAwards(db, 'b1')).toMatchObject({ errors: 1 })
    expect(h.t.community_level_awards.find(a => a.level === 2)!.issue_error).toMatch(/ledger down/)
  })
  it('a first run over 50 waits for the owner', async () => {
    h.t.community_member_loyalty_links = Array.from({ length: 60 }, (_, i) => person(1, { id: 'l' + i, customer_id: 'k' + i, loyalty_identity_id: 'q' + i }))
    expect(await processLevelAwards(db, 'b1')).toEqual({ issued: 0, queued: true, errors: 0 }); expect(h.given).toEqual([]); expect(h.t.community_backfill_review_queue).toHaveLength(1)
  })
})
describe('the leaderboard', () => {
  it('scores real visits only, hides who opted out, counts a person once, and uses the shop’s own levels', async () => {
    h.t.pos_sales = [visit('c2'), visit('c2'), visit('c1', { status: 'refunded' }), visit('c3'), visit('c1', { business_id: 'b2' })]
    h.t.community_member_loyalty_links.push(person(3, { pos_customers: { name: 'Hidden', leaderboard_opt_out: true } }), person(4, { customer_id: 'c2' }))
    const rows = await computeLeaderboardSnapshot(db, 'b1', '7d')
    expect(rows.map(r => [r.customer_id, r.rank, r.visits, r.level])).toEqual([['c2', 1, 2, 1], ['c1', 2, 0, 2]])
    expect(rows[0].display_name).toBe('Ann L.') // never the full name
  })
  it('a read that failed stops it, so nobody is ranked on half the facts', async () => { h.fail = 'pos_sales'; await expect(computeLeaderboardSnapshot(db, 'b1', '7d')).rejects.toThrow(/not read/) })
  it('movement is only said when there was a place before', () => {
    const r = (member_id: string, rank: number) => ({ member_id, rank }) as never
    expect(attachRankMovement([r('a', 1), r('b', 2)], [r('a', 3)]).map(x => x.rankMovement)).toEqual([2, null])
  })
})
describe('weekly rewards', () => {
  const row = (i: number, rank: number, score: number) => ({ member_id: 'm' + i, customer_id: 'c' + i, rank, score }) as never
  const week = (rows: never[]) => processLeaderboardAwards(db, 'b1', rows, '2027-01-04')
  it('first and second, once a week each', async () => { const rows = [row(1, 1, 30), row(2, 2, 10)]; expect(await week(rows)).toEqual({ issued: 2 }); expect(await week(rows)).toEqual({ issued: 0 }); expect(h.given).toEqual([['c1', 50], ['c2', 20]]) })
  it('in a week nobody came, nobody wins', async () => { expect(await week([row(1, 1, 0), row(2, 2, 0)])).toEqual({ issued: 0 }); expect(h.given).toEqual([]) })
  it('off until the owner picks a reward', async () => { h.t.community_leaderboard_config = []; expect(await week([row(1, 1, 30)])).toEqual({ issued: 0 }) })
  it('a reward that cannot be read does not use up the week', async () => { h.fail = 'loyalty_reward_rules'; await week([row(1, 1, 30)]); expect(h.t.community_leaderboard_awards ?? []).toEqual([]); h.fail = ''; await week([row(1, 1, 30)]); expect(h.given).toEqual([['c1', 50]]) })
})
