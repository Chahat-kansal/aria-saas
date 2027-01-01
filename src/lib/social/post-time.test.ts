import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'
import { nextShopHour, shopTime } from './post-time'
import { whyItCannotGo } from './can-post'
import { getBestSlotForPlatform } from './smart-scheduler'

// M180 — posts went out once a day at 09:00 UTC. Now every five minutes, at the time picked on the shop's clock, once each.
// Broken on purpose, each red: the publish route's `.in('status', waiting)` taken out (two sends); shopTime reading the time
// as UTC; the cron line taken out of vercel.json.
describe('a time on the shop\'s clock', () => {
  it('9 am in Perth, and in Melbourne in summer and winter', () => {
    expect(shopTime('2026-12-22', '09:00', 'Australia/Perth')).toBe('2026-12-22T01:00:00.000Z')
    expect(shopTime('2026-12-22', '09:00', 'Australia/Melbourne')).toBe('2026-12-21T22:00:00.000Z')
    expect(shopTime('2026-07-22', '9:00', null)).toBe('2026-07-21T23:00:00.000Z')
    expect(shopTime('2026-07-22', 'evening', null)).toBe('2026-07-21T23:00:00.000Z')
  })
  it('the next Thursday at 5 pm, counted from the shop\'s day', () => {
    // 27 Dec 2026, 8 am in Melbourne: still the 26th in UTC. The next Thursday is the 31st.
    expect(nextShopHour(17, 'Australia/Melbourne', [4], new Date('2026-12-26T21:00:00Z'))).toBe('2026-12-31T06:00:00.000Z')
  })
  it('a suggested slot is a whole shop hour in daylight saving too', () => {
    const at = getBestSlotForPlatform('facebook', 'cafe', new Date('2027-01-12T00:00:00Z'), [], 'Australia/Melbourne')
    const hm = new Date(at).toLocaleTimeString('en-GB', { timeZone: 'Australia/Melbourne', hour: '2-digit', minute: '2-digit' })
    const winter = getBestSlotForPlatform('facebook', 'cafe', new Date('2027-07-13T00:00:00Z'), [], 'Australia/Melbourne')
    expect(new Date(winter).toLocaleTimeString('en-GB', { timeZone: 'Australia/Melbourne', hour: '2-digit', minute: '2-digit' })).toBe(hm)
  })
  it('the publisher is run every five minutes', () => {
    const crons = JSON.parse(readFileSync('vercel.json', 'utf8')).crons as Array<{ path: string; schedule: string }>
    expect(crons.find(c => c.path === '/api/cron/publish-scheduled')?.schedule).toBe('*/5 * * * *')
  })
})

describe('what cannot go out says so', () => {
  const fb = { is_active: true, platform_page_id: 'pg' }
  it.each([
    [{ platform: 'facebook' }, null, /not connected/],
    [{ platform: 'facebook' }, { is_active: true }, /half connected/],
    [{ platform: 'facebook' }, { ...fb, token_expires_at: '2020-01-01T00:00:00Z' }, /has run out/],
    [{ platform: 'google_business' }, { is_active: true }, /cannot send to Google Business at a set time/],
    [{ platform: 'instagram' }, { is_active: true, instagram_account_id: 'ig' }, /needs a picture/],
    [{ platform: 'facebook', video_url: 'v' }, fb, /cannot send a video/],
  ])('%j', (post, conn, words) => { expect(whyItCannotGo(post, conn)).toMatch(words) })
  it('and one that can, does not', () => { expect(whyItCannotGo({ platform: 'facebook' }, fb)).toBeNull() })
})

// ── once each ──
const post: Record<string, any> = {}
const sent: string[] = []
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  const f: Array<(r: any) => boolean> = []; let patch: any = null
  const row = () => (t === 'social_posts' ? post : { platform: 'facebook', is_active: true, platform_page_id: 'pg', access_token: 'plain' })
  const run = () => { const hit = f.every(x => x(row())); if (hit && patch) Object.assign(row(), patch); return hit ? [{ ...row() }] : [] }
  const q: any = {
    select: () => q, eq: (k: string, v: unknown) => { f.push(r => r[k] === v || (t !== 'social_posts')); return q }, in: (k: string, v: unknown[]) => { f.push(r => v.includes(r[k])); return q },
    update: (p: any) => { patch = p; return q }, maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    then: (ok: any) => Promise.resolve({ data: run(), error: null }).then(ok),
  }
  return q
} } }))
describe('two runs at the same minute', () => {
  beforeEach(() => { sent.length = 0; process.env.CRON_SECRET = 's'; Object.assign(post, { id: 'p1', business_id: 'b1', platform: 'facebook', caption: 'hi', hashtags: [], image_url: null, video_url: null, status: 'scheduled', approval_status: 'approved' }) })
  it('send the post once', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) => { sent.push(u); await new Promise(r => setTimeout(r, 5)); return new Response(JSON.stringify({ id: 'fb1' })) }))
    const { POST } = await import('@/app/api/social/posts/[id]/publish/route')
    const go = () => (POST as any)(new Request('http://x', { method: 'POST', headers: { authorization: 'Bearer s' } }), { params: Promise.resolve({ id: 'p1' }) }) as Promise<Response>
    const codes = (await Promise.all([go(), go()])).map(r => r.status).sort()
    expect(sent).toHaveLength(1)
    expect(codes).toEqual([200, 409])
    expect(post.status).toBe('published')
    expect((await go()).status).toBe(409)
    vi.unstubAllGlobals()
  })
})
