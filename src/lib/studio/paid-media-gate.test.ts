import { describe, it, expect, vi, beforeEach } from 'vitest'

// STUDIO-SPEND-GATE — the lock must hold on the routes that spend, not only in the helper.
// MUTATION CHECK: remove `if (denied) return denied` from either video route or the image route, or answer
// 200 again in the credits webhook, and the matching test goes red.

const B = 'ff5055a0-c351-4ada-817a-1804961035f3'
const h = vi.hoisted(() => ({
  flag: null as null | Record<string, unknown>, flagError: null as null | { message: string },
  hits: {} as Record<string, number>, limiterDown: false,
  creditError: null as null | { message: string }, writes: [] as { op: string; payload: any }[], admin: true,
}))
function table(name: string) {
  let op = 'select'
  const q: any = {}
  for (const m of ['select', 'eq', 'order', 'limit']) q[m] = () => q
  for (const w of ['insert', 'update']) q[w] = (payload: any) => { op = w; h.writes.push({ op: name + ':' + w, payload }); return q }
  const result = () => op !== 'select' ? { data: { id: 'x' }, error: null }
    : name === 'feature_flags' ? { data: h.flag, error: h.flagError }
    : { data: { id: B, name: 'Sip', business_id: B, industry: 'cafe' }, error: null }
  q.maybeSingle = async () => result(); q.single = async () => result()
  q.then = (ok: any) => ok(name === 'businesses' ? { data: [{ id: B, name: 'Sip' }], error: null } : result())
  return q
}
const db = vi.hoisted(() => ({ make: null as any }))
db.make = () => ({
  auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'a@aria.test' } } }) },
  from: table,
  rpc: async (fn: string, a: any) => {
    if (fn === 'credit_image_credits') return { data: 1, error: h.creditError }
    if (h.limiterDown) return { data: null, error: { message: 'down' } }
    h.hits[a.p_key] = (h.hits[a.p_key] ?? 0) + 1
    return { data: [{ allowed: h.hits[a.p_key] <= a.p_limit, current_count: h.hits[a.p_key], retry_after: 7200 }], error: null }
  },
})
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => db.make() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => db.make().from(t), rpc: (f: string, a: any) => db.make().rpc(f, a) } }))
vi.mock('@/lib/supabase-fresh', () => ({ createClient: () => db.make() }))
vi.mock('@/lib/admin', () => ({ getAdminClient: () => db.make(), isAdminEmail: () => h.admin, logAdminAction: async () => {} }))
vi.mock('@vercel/blob', () => ({ put: async () => ({ url: 'https://blob.test/x' }) }))
vi.mock('stripe', () => ({ default: class { webhooks = { constructEvent: (b: string) => JSON.parse(b) } } }))

const paid = vi.fn(async () => new Response(JSON.stringify({ name: 'op/1' }), { status: 200 }))
const post = (url: string, body: unknown) => new Request('http://aria.test' + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const unlocked = (x = {}) => ({ is_globally_enabled: false, enabled_for_plans: [], enabled_for_business_ids: [B], disabled_for_business_ids: [], ...x })

beforeEach(() => {
  Object.assign(h, { flag: null, flagError: null, hits: {}, limiterDown: false, creditError: null, writes: [], admin: true })
  paid.mockClear(); vi.stubGlobal('fetch', paid)
  vi.stubEnv('GEMINI_API_KEY', 'k'); vi.stubEnv('STRIPE_SECRET_KEY', 'k')
})

describe('video is locked until an admin unlocks the business', () => {
  const routes = [
    ['studio/generate-video', () => import('@/app/api/studio/generate-video/route'), { prompt: 'latte' }],
    ['aria/studio/influencer-video', () => import('@/app/api/aria/studio/influencer-video/route'), { industry: 'cafe' }],
  ] as const
  for (const [name, load, body] of routes) {
    it(`${name}: no flag row → 403 and nothing is sent to the paid model`, async () => {
      const res = await (await load()).POST(post('/x', body))
      expect(res.status).toBe(403)
      expect((await res.json()).error).toBe('studio_video_locked')
      expect(paid).not.toHaveBeenCalled()
    })
  }
  it('a failed flag read stays locked', async () => {
    h.flag = unlocked(); h.flagError = { message: 'boom' }
    const { isStudioVideoUnlocked } = await import('./paid-media-gate')
    expect(await isStudioVideoUnlocked(B)).toBe(false)
  })
  it('a plan on the flag does not unlock anyone, and the off list wins', async () => {
    const { isStudioVideoUnlocked } = await import('./paid-media-gate')
    h.flag = unlocked({ enabled_for_business_ids: [], enabled_for_plans: ['starter', 'growth', 'pro'] })
    expect(await isStudioVideoUnlocked(B)).toBe(false)
    h.flag = unlocked({ is_globally_enabled: true, disabled_for_business_ids: [B] })
    expect(await isStudioVideoUnlocked(B)).toBe(false)
  })
  it('unlocked: five a day reach the model, the sixth does not', async () => {
    h.flag = unlocked()
    const { POST } = await import('@/app/api/studio/generate-video/route')
    for (let i = 0; i < 5; i++) expect((await POST(post('/x', { prompt: 'latte' }))).status).toBe(200)
    expect(paid).toHaveBeenCalledTimes(5)
    const res = await POST(post('/x', { prompt: 'latte' }))
    expect(res.status).toBe(429)
    expect((await res.json()).message).toContain('in about 2 hours')
    expect(paid).toHaveBeenCalledTimes(5)
  })
  it('the Video tab is told whether it is unlocked', async () => {
    const { GET } = await import('@/app/api/studio/generate-video/route')
    const ask = async () => (await GET(new Request('http://aria.test/x?access=1'))).json()
    expect(await ask()).toEqual({ unlocked: false })
    h.flag = unlocked()
    expect(await ask()).toEqual({ unlocked: true })
  })
})

describe('images have a daily limit', () => {
  it('over the limit → 429 with a sentence, and no paid call', async () => {
    h.hits[`studio-image:${B}`] = 30
    const { POST } = await import('@/app/api/aria/studio/route')
    const res = await POST(post('/x', { prompt: 'latte' }))
    expect(res.status).toBe(429)
    expect((await res.json()).error).toContain("today's limit of 30 AI images")
    expect(paid).not.toHaveBeenCalled()
  })
  it('limiter down → refuses instead of spending', async () => {
    h.limiterDown = true
    const { POST } = await import('@/app/api/aria/studio/route')
    expect((await POST(post('/x', { prompt: 'latte' }))).status).toBe(429)
    expect(paid).not.toHaveBeenCalled()
  })
  it('under the limit the image model is called', async () => {
    const { POST } = await import('@/app/api/aria/studio/route')
    await POST(post('/x', { prompt: 'latte' }))
    expect(paid).toHaveBeenCalled()
  })
})

describe('a paid credit pack is never dropped', () => {
  const event = { type: 'payment_intent.succeeded', data: { object: { id: 'pi_1', amount: 500, metadata: { business_id: B, credits: '10', pack: 'pack' } } } }
  it('credits not saved → 500, so Stripe sends it again', async () => {
    h.creditError = { message: 'db down' }
    const { POST } = await import('@/app/api/webhooks/stripe-image-credits/route')
    expect((await POST(post('/x', event))).status).toBe(500)
  })
  it('credits saved → 200', async () => {
    const { POST } = await import('@/app/api/webhooks/stripe-image-credits/route')
    expect((await POST(post('/x', event))).status).toBe(200)
  })
})

describe('admin unlock', () => {
  const call = async (unlockedNow: boolean) => (await import('@/app/api/admin/studio-unlock/route')).POST(post('/x', { business_id: B, unlocked: unlockedNow }))
  it('only an Aria admin can use it', async () => {
    h.admin = false
    expect((await call(true)).status).toBe(403)
    expect(h.writes).toEqual([])
  })
  it('the first unlock creates the flag with no plans on it', async () => {
    expect((await call(true)).status).toBe(200)
    expect(h.writes[0]).toMatchObject({ op: 'feature_flags:insert', payload: { flag_key: 'studio_paid_video', enabled_for_plans: [], is_globally_enabled: false, enabled_for_business_ids: [B] } })
  })
  it('locking removes the business, and names it in the off list when the flag is on for everyone', async () => {
    h.flag = unlocked()
    await call(false)
    expect(h.writes[0].payload).toMatchObject({ enabled_for_business_ids: [], disabled_for_business_ids: [] })
    h.flag = unlocked({ is_globally_enabled: true })
    await call(false)
    expect(h.writes[1].payload.disabled_for_business_ids).toEqual([B])
  })
})
