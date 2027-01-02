/** M80-2 — "Powered by Aria" goes only when the plan allows it and the owner asked. MUTATION CHECKS: docs/aria/RUN-MS-STOCKBOOK.md. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, owner: true }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t) } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withBusinessContext: (_n: string, f: (r: Request, p: unknown, c: unknown) => unknown) => (r: Request) => f(r, undefined, { supabase: h.db.client, businessId: 'b1', userId: h.owner ? 'u1' : 'u2' }) }))
import { GET, PUT } from '@/app/api/brand/mark/route'
import { GET as open } from '@/app/api/public/powered-by/route'
import { readSeller } from '@/lib/pos/seller'
import { thermalReceipt } from '@/lib/pos/thermal-receipt'
import { showsMark } from './powered-by'

const biz = () => h.db.tables.businesses[0], set = (hide: boolean) => (PUT as unknown as (r: Request) => Promise<Response>)(new Request('https://x.test', { method: 'PUT', body: JSON.stringify({ hide }), headers: { 'Content-Type': 'application/json' } }))
const pub = async (of: string) => (await (await open(new Request('https://x.test/?of=' + of))).json()).shown
beforeEach(() => {
  h.owner = true; vi.spyOn(console, 'error').mockImplementation(() => {})
  h.db = memoryDb({ businesses: [{ id: 'b1', user_id: 'u1', slug: 'shop', name: 'Shop', plan: 'pro', subscription_status: 'active', stripe_subscription_id: 'sub', plan_override_by: null, trial_ends_at: null }], agent_settings: [], business_subscriptions: [], pos_settings: [] })
})

describe('our name on the shop’s receipts and pages', () => {
  it('is there until the owner hides it, then gone everywhere, and back when asked', async () => {
    expect([await showsMark('b1'), await pub('shop')]).toEqual([true, true]); expect((await readSeller(h.db.client as never, 'b1'))!.powered_by).toBeUndefined()
    expect(await (await set(true)).json()).toEqual({ allowed: true, hide: true, shown: false })
    const s = await readSeller(h.db.client as never, 'b1'); expect(s!.powered_by).toBe(false); expect(await pub('shop')).toBe(false)
    expect(thermalReceipt({ total_amount: 5, cartSnapshot: [], payment_method: 'cash' }, s, 'Shop').poweredBy).toBe(false)
    await set(false); expect(await showsMark('b1')).toBe(true)
  })
  it('a plan that does not allow it: refused, and a shop that moves down shows it again with its choice kept', async () => {
    await set(true); biz().plan = 'starter'; expect(await showsMark('b1')).toBe(true); expect(await (await (GET as unknown as (r: Request) => Promise<Response>)(new Request('https://x.test'))).json()).toEqual({ allowed: false, hide: true, shown: true })
    expect((await set(true)).status).toBe(403); expect((await set(false)).status).toBe(200); biz().plan = 'growth'; expect((await set(true)).status).toBe(403)
  })
  it('only the owner can change it; anything that cannot be read shows it', async () => {
    h.owner = false; expect((await set(true)).status).toBe(403); h.owner = true; await set(true)
    h.db.failNext['agent_settings.select'] = 'down'; expect(await showsMark('b1')).toBe(true); expect(await pub('nobody')).toBe(true); expect(await pub('')).toBe(true)
  })
  it('no customer page or receipt says it without asking', () => {
    const files = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [p] : [] })
    const bare = files('src').filter(f => /Powered by Aria/.test(readFileSync(f, 'utf8')) && !/PoweredBy|poweredBy|powered_by|ourMark/.test(readFileSync(f, 'utf8')))
    // Aria's own pages for a member of several shops, the owner's own previews, editors and prints, and the setting itself.
    expect(bare.sort()).toEqual(['src/app/api/brand/mark/route.ts', 'src/app/dashboard/in-store/page.tsx', 'src/app/dashboard/website-chat/page.tsx', 'src/app/loyalty/page.tsx', 'src/app/loyalty/set-pin/page.tsx', 'src/app/loyalty/wallet/page.tsx', 'src/app/pos/(fullscreen)/menu/MenuBuilderClient.tsx', 'src/app/pos/settings/receipt-templates/page.tsx', 'src/app/pos/settings/receipts/[id]/page.tsx', 'src/app/api/public/powered-by/route.ts', 'src/components/brand/MarkSetting.tsx', 'src/components/pos/ZReportView.tsx', 'src/lib/billing/plans.ts', 'src/lib/brand/powered-by.ts', 'src/lib/reports/weekly-html.ts'].sort())
  })
})
