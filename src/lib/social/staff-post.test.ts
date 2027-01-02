/** MS-GUEST — M180c: staff draft, only the owner approves. M180e: words held to what the till and the item's record say. */
import { readFileSync } from 'fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, me: null as unknown, owner: false, reply: '' as unknown, ok: true, prompts: [] as Array<{ userPrompt: string; systemPrompt: string; maxTokens?: number }>, told: [] as string[], files: [] as string[] }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t), storage: { from: () => ({ upload: async (p: string) => { h.files.push(p); return { error: null } }, getPublicUrl: (p: string) => ({ data: { publicUrl: 'https://f.test/' + p } }) }) } } }))
vi.mock('@/lib/ai/gateway', () => ({ callModel: async (r: { userPrompt: string; systemPrompt: string }) => { h.prompts.push(r); return { ok: h.ok, data: { caption: h.reply } } } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/security/rate-limit', () => ({ rateLimit: async () => ({ allowed: true }) }))
vi.mock('@/lib/staff/notices-store', () => ({ noticeNow: async () => {} }))
vi.mock('@/lib/staff/chat', () => ({ ownerMember: async () => 'owner-member' }))
vi.mock('@/lib/staff/messages', () => ({ sendStaffMessage: async (m: { body: string }) => { h.told.push(m.body); return 'm' } }))
vi.mock('@/lib/staff/portal', () => ({ resolvePortalIdentity: async () => h.me }))
vi.mock('@/lib/staff/owner-only', () => ({ requireOwner: async () => (h.owner ? { ok: true, user_id: 'o', business_id: B } : { ok: false, status: 403, error: 'Owner only' }) }))
import * as route from '@/app/api/staff/portal/posts/route'
import { POST as CAPTION } from '@/app/api/social/caption/route'
import { holdCaption, soldFacts } from './caption'
import { draftedBy } from './drafted-by'

const B = '11111111-1111-4111-8111-111111111111', ANA = '22222222-2222-4222-8222-222222222222', BEN = '33333333-3333-4333-8333-333333333333', LATTE = '44444444-4444-4444-8444-444444444444', CAKE = '55555555-5555-4555-8555-555555555555'
const who = (id: string) => ({ business_id: B, staff_member_id: id, first_name: 'Ana', last_name: 'Lopez', preferred_name: null })
const posts = () => h.db.tables.social_posts as Array<Record<string, unknown>>
const send = async (o: Record<string, string> = {}, bytes = [0xff, 0xd8, 1]) => { const f = new FormData(); for (const [k, v] of Object.entries({ platform: 'instagram', caption: 'Come in for a toastie', ...o })) f.set(k, v); f.set('file', new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }), 'p.jpg'); const r = await route.POST(new Request('http://t', { method: 'POST', body: f })); return { status: r.status, j: await r.json() as { error?: string } } }
const ask = async (as: string) => { const r = await CAPTION(new Request('http://t', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ product_id: LATTE, as }) })); return { status: r.status, j: await r.json() as Record<string, unknown> } }
const sale = (n: number, product_id: string, quantity: number, days: number) => ({ id: 'i' + n, business_id: B, product_id, product_name: 'x', quantity, line_total: 1, unit_price: 1, created_at: new Date(Date.now() - days * 864e5).toISOString() })
beforeEach(() => { Object.assign(h, { me: who(ANA), owner: false, reply: '', ok: true, prompts: [], told: [], files: [] }); h.db = schemaDb({
  social_posts: [], businesses: [{ id: B, user_id: 'o', name: 'Sip' }], pos_products: [{ id: LATTE, business_id: B, name: 'Iced Latte', description: 'Milk over ice with our house blend.', category: 'Coffee', is_active: true, deleted_at: null }],
  pos_sale_items: [sale(1, LATTE, 30, 1), sale(2, LATTE, 12, 9), sale(3, CAKE, 8, 2)],
}) })

describe('a post drafted by staff', () => {
  it('waits for the owner: a draft, pending, with who drafted it, and the owner is told in the app', async () => {
    expect((await send({ status: 'scheduled', approval_status: 'approved', scheduled_for: '2027-01-02T00:00:00Z' })).status).toBe(201)
    expect(posts()).toHaveLength(1); expect(posts()[0]).toMatchObject({ business_id: B, status: 'draft', approval_status: 'pending', caption: 'Come in for a toastie', image_url: 'https://f.test/' + h.files[0] })
    expect(posts()[0].scheduled_for ?? null).toBeNull(); expect(draftedBy(posts()[0].owner_request as string)).toEqual({ name: 'Ana L.', id: ANA }); expect(h.told).toHaveLength(1)
  })
  it('has no way to approve, schedule or publish', () => {
    expect(Object.keys(route).filter(k => /^[A-Z]+$/.test(k)).sort()).toEqual(['GET', 'POST'])
    for (const f of ['src/lib/social/staff-draft.ts', 'src/app/api/staff/portal/posts/route.ts', 'src/app/staff/portal/posts/page.tsx']) expect(readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/status: '(approved|scheduled|published)'|\/publish|social\/approve/)
  })
  it('needs a photo and words, and five waiting is the most', async () => {
    expect((await send({}, [1, 2, 3])).status).toBe(400); expect((await send({ caption: '  ' })).status).toBe(400); expect((await send({ platform: 'tiktok' })).status).toBe(400)
    for (let i = 0; i < 5; i++) expect((await send()).status).toBe(201)
    expect((await send()).status).toBe(409); expect(posts()).toHaveLength(5)
  })
  it('shows each person only their own, and not without a login', async () => {
    await send(); const list = async () => (await (await route.GET(new Request('http://t'))).json() as { drafts: unknown[] }).drafts
    expect(await list()).toMatchObject([{ state: 'waiting' }]); posts()[0].status = 'skipped'; expect(await list()).toMatchObject([{ state: 'not_used' }])
    h.me = who(BEN); expect(await list()).toEqual([]); h.me = null; expect((await route.GET(new Request('http://t'))).status).toBe(401); expect((await send()).status).toBe(401)
  })
})
describe('words tied to what it sold', () => {
  const item = { name: 'Iced Latte', description: 'Milk over ice with our house blend.' }, top = { sold: 30, before: 12, rank: 1 }, third = { sold: 5, before: 0, rank: 3 }, none = { sold: 0, before: 4, rank: null }
  const held = (t: string, f = top as Parameters<typeof holdCaption>[2], i = item) => holdCaption(t, i, f).text
  it('counts this week, the week before, and where it stands', () => {
    const rows = [{ product_id: 'a', quantity: 3, created_at: '2026-12-30T00:00:00Z' }, { product_id: 'a', quantity: 2, created_at: '2026-12-20T00:00:00Z' }, { product_id: 'b', quantity: 9, created_at: '2026-12-30T00:00:00Z' }], now = Date.parse('2027-01-01T00:00:00Z')
    expect(soldFacts(rows, 'a', now)).toEqual({ sold: 3, before: 2, rank: 2 }); expect(soldFacts(rows, 'c', now)).toEqual({ sold: 0, before: 0, rank: null })
  })
  it('drops a price, a number, an allergen or diet word, and a claim the record does not make', () => {
    for (const bad of ['Only $5 today.', 'Five hundred sold.', 'We sold 30 this week.', 'It is gluten free.', 'Great for vegans, it is vegan.', 'Made with fresh local milk.', 'The best in Melbourne.', 'A healthy pick.', 'Free upsize today.', 'Award winning coffee.']) expect(held('It is hot out. ' + bad), bad).toBe('It is hot out.')
    expect(held('Milk over ice with our house blend.')).toBe('Milk over ice with our house blend.')
    expect(held('Try our 7 Seeds Organic.', top, { name: '7 Seeds Organic', description: '' })).toBe('Try our 7 Seeds Organic.')
  })
  it('says it is popular only when it is', () => {
    expect(held('Our best seller. Come in.')).toBe('Our best seller. Come in.'); expect(held('Our best seller. Come in.', third)).toBe('Come in.')
    expect(held('A favourite here. Come in.', third)).toBe('A favourite here. Come in.'); expect(held('A favourite here. Come in.', none)).toBe('Come in.')
  })
  it('one small call; the owner sees the counts, staff do not; nothing is saved', async () => {
    h.reply = 'Iced latte weather. Our best seller for $6.'; h.owner = true
    expect(await ask('owner')).toMatchObject({ status: 200, j: { caption: 'Iced latte weather.', dropped: 1, facts: 'Iced Latte: 30 sold in the last 7 days, 12 in the 7 before. It sold more than anything else you sell.' } })
    expect(h.prompts).toHaveLength(1); expect(h.prompts[0].maxTokens).toBeLessThanOrEqual(220); expect(h.prompts[0].userPrompt).not.toMatch(/30|\$/)
    expect((await ask('staff')).j).not.toHaveProperty('facts'); expect(posts()).toEqual([])
    h.owner = false; expect((await ask('owner')).status).toBe(403)
  })
  it('says so when nothing was left, or no answer came', async () => {
    h.reply = 'The best for $5.'; expect((await ask('staff')).status).toBe(422); h.ok = false; expect((await ask('staff')).status).toBe(422)
  })
})
