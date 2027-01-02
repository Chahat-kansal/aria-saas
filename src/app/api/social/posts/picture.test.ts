/** MS-GUEST — choosing a picture for a draft changes the picture only. MUTATION: point the picker back at social/approve, or set approval_status with the picture → red. */
import { readFileSync } from 'fs'
import { expect, it, vi } from 'vitest'
import { schemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as ReturnType<typeof schemaDb> }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ from: (t: string) => h.db.from(t), auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
import { PATCH } from './route'
const P = '11111111-1111-4111-8111-111111111111'
const pick = async (o: object, user_id = 'u') => { h.db = schemaDb({ social_posts: [{ id: P, business_id: P, platform: 'instagram', caption: 'x', status: 'draft', approval_status: 'pending', scheduled_for: '2027-02-01T00:00:00Z', image_url: null, businesses: { user_id }, ...o }] }); const r = await PATCH(new Request('http://t', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: P, image_url: 'https://x/p.jpg', image_credit: 'Ann' }) })); return { status: r.status, row: (h.db.tables.social_posts as Array<Record<string, unknown>>)[0] } }
it('a draft stays a draft waiting for approval, even one with a time on it', async () => { const r = await pick({}); expect(r.status).toBe(200); expect(r.row).toMatchObject({ image_url: 'https://x/p.jpg', image_credit: 'Ann', status: 'draft', approval_status: 'pending', scheduled_for: '2027-02-01T00:00:00Z' }) })
it('not on a post that went out, nor on somebody else’s', async () => { expect((await pick({ status: 'published' })).status).toBe(409); const r = await pick({}, 'other'); expect(r.status).toBe(403); expect(r.row.image_url).toBeNull() })
it('the Social page approves from its Approve button only', () => { const page = readFileSync('src/app/dashboard/social/page.tsx', 'utf8'); expect(page.match(/saveFetch\('\/api\/social\/approve'/g)).toHaveLength(1); expect(page).toMatch(/async function approve\([^]{0,700}saveFetch\('\/api\/social\/approve'/) })
