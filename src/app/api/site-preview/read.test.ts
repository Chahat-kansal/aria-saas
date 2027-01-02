/** MS-GROW 6 — V16: the site is read only through the guarded fetch, only when asked, and only on its own pages. Nothing is saved. */
import { readFileSync } from 'fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ pages: {} as Record<string, string | { to: string }>, ip: {} as Record<string, string>, got: [] as string[], user: 'u1' as string | null }))
vi.mock('node:dns/promises', () => ({ lookup: async (n: string) => [{ address: h.ip[n] ?? '203.0.113.9' }] }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: h.user ? { id: h.user } : null }, error: null }) } }) }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
import { fullWeek } from '@/lib/onboarding/full-week'
import { validateHoursPayload } from '@/lib/trading-hours'
import { POST } from './route'
let n = 0
const ask = async (url: string, read?: boolean) => (await (await POST(new Request('http://t', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url, ...(read ? { read } : {}) }) }))).json()) as { ok: boolean; error?: string; facts?: { name: string | null; hours: unknown[]; items: unknown[]; missing: string[] } }
beforeEach(() => {
  h.got = []; h.ip = {}; h.user = 'u' + ++n
  vi.stubGlobal('fetch', async (u: string) => { h.got.push(u); const p = h.pages[u]; return p === undefined ? new Response('no', { status: 404 }) : typeof p === 'object' ? new Response(null, { status: 302, headers: { location: p.to } }) : new Response(p, { headers: { 'content-type': 'text/html' } }) })
})
describe('reading the owner’s site', () => {
  it('the page, then its own menu page for what is missing', async () => {
    h.pages = { 'https://a.test/': '<meta property="og:site_name" content="Sip"><a href="/menu">Menu</a><a href="https://evil.test/menu">Menu</a><p>Mon - Fri 7am - 3pm</p>', 'https://a.test/menu': '<li>Toastie $9</li>' }
    const d = await ask('a.test', true); expect(d.facts).toMatchObject({ name: 'Sip', items: [{ name: 'Toastie', price: '9.00' }] }); expect(d.facts!.hours).toHaveLength(5); expect(d.facts!.missing).toEqual(['a phone number', 'the address']); expect(h.got).toEqual(['https://a.test/', 'https://a.test/menu'])
  })
  it('an old preview is unchanged: one page, no facts', async () => { h.pages = { 'https://b.test/': '<title>B</title><a href="/menu">Menu</a>' }; const d = await ask('b.test'); expect(d.ok).toBe(true); expect(d).not.toHaveProperty('facts'); expect(h.got).toHaveLength(1) })
  it('a private address is refused, at the start, through a redirect, and on the second page', async () => {
    h.ip = { 'c.test': '10.0.0.4', 'inside.test': '169.254.169.254' }; expect((await ask('c.test', true)).error).toBe('site_blocked'); h.pages = { 'https://d.test/': { to: 'http://inside.test/x' } }; expect((await ask('d.test', true)).error).toBe('site_blocked'); expect(h.got).toEqual(['https://d.test/'])
    h.pages = { 'https://e.test/': '<a href="/menu">Menu</a>', 'https://e.test/menu': { to: 'http://inside.test/' } }; expect((await ask('e.test', true)).ok).toBe(true); expect(h.got).not.toContain('http://inside.test/')
  })
  it('a second page that leaves the site is not used', async () => { h.pages = { 'https://f.test/': '<a href="/menu">Menu</a>', 'https://f.test/menu': { to: 'https://other.test/' }, 'https://other.test/': '<li>Cake $5</li>' }; expect((await ask('f.test', true)).facts!.items).toEqual([]) })
  it('only for somebody signed in', async () => { h.user = null; expect((await ask('a.test', true)).ok).toBe(false); expect(h.got).toEqual([]) })
  it('saves nothing and asks no model', () => { for (const f of ['src/app/api/site-preview/route.ts', 'src/lib/onboarding/read-site.ts']) expect(readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')).not.toMatch(/supabaseAdmin|\.insert\(|\.update\(|anthropic|callModel/i) })
  it('confirmed hours are a whole week the setup step accepts', () => { const v = validateHoursPayload(fullWeek([{ day_of_week: 1, is_closed: false, open: '07:00', close: '15:00' }])); expect(v.ok && v.rows.filter(r => !r.is_closed)).toHaveLength(1); expect(validateHoursPayload([]).ok).toBe(false); expect(validateHoursPayload(undefined).ok).toBe(false) })
})
