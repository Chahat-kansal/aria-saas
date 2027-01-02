import { describe, it, expect, vi, beforeEach } from 'vitest'

// PAID-MEDIA-LIMITS — the limit must hold on each route that spends.
// MUTATION CHECK: remove `if (limited) return limited` from any of the routes and its tests go red.
const h = vi.hoisted(() => {
  process.env.FAL_API_KEY = 'k'; process.env.OPENAI_API_KEY = 'k'; process.env.ELEVENLABS_API_KEY = 'k'
  const s = { hits: {} as Record<string, number>, down: false, writes: 0 }
  const from = () => {
    const q: any = {}
    for (const m of ['select', 'eq', 'update', 'is']) q[m] = () => q
    q.insert = () => { s.writes++; return q }
    q.single = q.maybeSingle = async () => ({ data: { id: 'b1', plan: 'pro', reels_enabled: true }, error: null })
    q.then = (ok: any) => ok({ data: null, error: null })
    return q
  }
  const rpc = async (_f: string, a: any) => {
    if (s.down) return { data: null, error: { message: 'down' } }
    s.hits[a.p_key] = (s.hits[a.p_key] ?? 0) + 1
    return { data: [{ allowed: s.hits[a.p_key] <= a.p_limit, current_count: s.hits[a.p_key], retry_after: 7200 }], error: null }
  }
  const storage = { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: () => ({ data: { publicUrl: 'https://x/a.mp3' } }) }) }
  return { s, db: { auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) }, from, rpc, storage } }
})
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => h.db }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: h.db }))
vi.mock('@/lib/supabase-fresh', () => ({ createClient: () => h.db }))

const paid = vi.fn(async () => new Response(JSON.stringify({ request_id: 'r', artifacts: [{ base64: 'aGk=' }], image: { url: 'u' }, data: [{ url: 'u' }] }), { status: 200 }))
beforeEach(() => { vi.stubEnv('OPENAI_API_KEY', 'k'); vi.stubEnv('HIGGSFIELD_API_KEY', 'k'); vi.stubEnv('STABILITY_AI_KEY', 'k'); h.s.hits = {}; h.s.down = false; h.s.writes = 0; paid.mockClear(); vi.stubGlobal('fetch', paid) })

const v2v = (op: string) => ({ business_id: 'b1', video_url: 'https://x/v.mp4', op, confirm: true })
const routes: [string, number, () => Promise<any>, object][] = [
  ['reel-restyle', 5, () => import('@/app/api/reels/v2v/route'), v2v('restyle')],
  ['reel-background', 10, () => import('@/app/api/reels/v2v/route'), v2v('bg-remove')],
  ['reel-cutout', 30, () => import('@/app/api/reels/composite/route'), { influencer_url: 'https://x/a.png', background_url: 'https://x/b.png' }],
  ['project-image', 30, () => import('@/app/api/image/route'), { prompt: 'latte' }],
  ['voiceover', 20, () => import('@/app/api/social/generate-voiceover/route'), { text: 'hello' }],
  ['social-reel', 5, () => import('@/app/api/social/generate-video/route'), { business_id: 'b1' }],
]
const call = async (load: () => Promise<any>, body: object): Promise<Response> =>
  (await load()).POST(new Request('http://aria.test/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))

describe.each(routes)('%s: %i a day', (tool, max, load, body) => {
  it('the last one allowed goes through, the next is refused and costs nothing', async () => {
    h.s.hits[`paid-media:${tool}:u1`] = max - 1
    expect((await call(load, body)).status).toBe(200)
    expect(paid).toHaveBeenCalledTimes(1)
    const writes = h.s.writes
    const res = await call(load, body)
    expect(res.status).toBe(429)
    expect((await res.json()).error).toMatch(new RegExp(`today's limit of ${max} .*in about 2 hours`))
    expect(paid).toHaveBeenCalledTimes(1)
    expect(h.s.writes).toBe(writes)
  })
  it('limiter down: refuses instead of spending', async () => {
    h.s.down = true
    expect((await call(load, body)).status).toBe(429)
    expect(paid).not.toHaveBeenCalled()
  })
})

it('asking what a restyle costs does not use one up', async () => {
  await call(routes[0][2], { ...v2v('restyle'), confirm: false })
  expect(h.s.hits).toEqual({})
  expect(paid).not.toHaveBeenCalled()
})

describe('social post images: 30 paid ones a day, then free photos', () => {
  const ask = () => call(() => import('@/app/api/social/generate-image/route'), { prompt: 'flat white' })
  it('over the limit the paid model is skipped and a photo still comes back', async () => {
    h.s.hits['paid-media:social-image:u1'] = 29
    expect((await (await ask()).json()).provider).toBe('stability_ai')
    expect(paid).toHaveBeenCalledTimes(1)
    const res = await ask()
    expect(res.status).toBe(200)
    expect((await res.json()).provider).toBe('unsplash_collection')
    expect(paid).toHaveBeenCalledTimes(1)
  })
  it('with no paid key nothing is counted', async () => {
    vi.stubEnv('STABILITY_AI_KEY', '')
    await ask()
    expect(h.s.hits).toEqual({})
  })
})
