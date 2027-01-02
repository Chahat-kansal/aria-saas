// SHOP-WALL (M81) — someone removed from a shop's team cannot open it any more. The test that calls every route is `npm run check:walls`.
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ active: true, open: 'shop-b' as string | null, role: 'manager', permissions: {} as Record<string, unknown> }))
/** Honours every filter, so a check that forgets is_active finds the switched-off row. */
function from(table: string) {
  const rows: Record<string, unknown>[] = { businesses: [{ id: 'shop-b', user_id: 'owner-b', is_active: true }, { id: 'shop-a', user_id: 'owner-a', is_active: true }], pos_users: [{ id: 'p1', business_id: 'shop-b', auth_user_id: 'manager', role: db.role, permissions: db.permissions, is_active: db.active }], user_active_business: ['manager', 'owner-a', 'owner-b'].map(user_id => ({ user_id, business_id: db.open })) }[table] ?? []
  let hit = rows
  const q: any = { select: () => q, order: () => q, limit: () => q, eq: (k: string, v: unknown) => { hit = hit.filter(r => r[k] === v); return q }, in: (k: string, v: unknown[]) => { hit = hit.filter(r => v.includes(r[k])); return q }, or: (s: string) => { hit = hit.filter(r => s.split(',').some(p => { const [k, , v] = p.split('.'); return r[k] === v })); return q }, maybeSingle: async () => ({ data: hit[0] ?? null, error: null }) }
  return q
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from } }))
import { getBid, userCanUseBusiness } from './get-bid'
import { verifyBusinessAccess } from './verify-business-access'
import { askerRole } from '@/lib/aria/permissions'
import { reportsDenied, resolveMembership } from '@/lib/access/membership'

beforeEach(() => { db.active = true; db.open = 'shop-b'; db.role = 'manager'; db.permissions = {} })
const sb = { from } as never

describe('who may open a shop', () => {
  it('a manager on the team may', async () => {
    expect(await userCanUseBusiness('manager', 'shop-b')).toBe(true); expect(await verifyBusinessAccess('manager', 'shop-b')).toBeNull(); expect(await askerRole('shop-b', 'manager')).toBe('manager'); expect(await getBid(sb, 'manager')).toBe('shop-b')
  })
  it('a manager who was removed may not, even with the shop still open in their browser', async () => {
    db.active = false
    expect(await userCanUseBusiness('manager', 'shop-b')).toBe(false); expect((await verifyBusinessAccess('manager', 'shop-b'))?.status).toBe(403); expect(await askerRole('shop-b', 'manager')).toBeNull(); expect(await getBid(sb, 'manager')).toBeNull()
  })
  it('another shop\'s owner gets their own shop, whatever the browser says is open', async () => {
    expect(await getBid(sb, 'owner-a')).toBe('shop-a'); expect(await getBid(sb, 'owner-b')).toBe('shop-b'); expect((await verifyBusinessAccess('owner-a', 'shop-b'))?.status).toBe(403)
  })
})

describe('what each role may open (ROLE-WALL, M91)', () => {
  it.each(['cashier', 'supervisor', 'staff', 'barista lead'])('a manager changed to %s keeps their login and loses the owner pages', async role => {
    db.role = role
    expect(await userCanUseBusiness('manager', 'shop-b')).toBe(false); expect((await verifyBusinessAccess('manager', 'shop-b'))?.status).toBe(403); expect(await getBid(sb, 'manager')).toBeNull(); expect(await resolveMembership('manager', 'shop-b')).toBeNull()
  })
  it('sales and profit: the owner always, a manager only when the owner lets them', async () => {
    expect(await reportsDenied('owner-b', 'shop-b')).toBeNull(); expect((await reportsDenied('manager', 'shop-b'))?.status).toBe(403)
    db.permissions = { can_view_reports: true }; expect(await reportsDenied('manager', 'shop-b')).toBeNull()
    db.role = 'cashier'; expect((await reportsDenied('manager', 'shop-b'))?.status).toBe(403); expect((await reportsDenied('owner-a', 'shop-b'))?.status).toBe(403)
  })
  it('every page of sales or profit asks', () => {
    for (const f of ['finance/overview', 'finance/generate', 'aria/profit-analysis', 'pos/reports/commission', 'pos/reports/cashier', 'aria/theft-detection', 'loyalty/revenue-forecast', 'aria/weekly-report', 'canopy/reports', 'agents/clv', 'agents/flash-revenue']) expect(readFileSync(`src/app/api/${f}/route.ts`, 'utf8'), f).toContain('if (denied) return denied')
  })
})

describe('no page takes the open shop on trust', () => {
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path.join(d, e.name)] : [])
  const read = walk('src').map(f => ({ f: f.split(path.sep).join('/'), s: readFileSync(f, 'utf8').replace(/^\s*(\/\/|\*).*$/gm, '') })).filter(x => /from\(\s*'user_active_business'\s*\)/.test(x.s))
  it('a file that holds the server key checks the person may use that shop', () => {
    expect(read.length).toBeGreaterThan(50)
    // middleware reads it with the person's own key, for the plan label only.
    expect(read.filter(x => x.f !== 'src/middleware.ts' && x.s.includes('supabaseAdmin') && !/userCanUseBusiness|verifyBusinessAccess|resolveMembership/.test(x.s)).map(x => x.f)).toEqual([])
  })
})
