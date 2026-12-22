// EXTERNAL-1 — the chat on another website: which sites may use it, and does the emitted script really run.
import { beforeEach, describe, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ cfg: null as Record<string, unknown> | null, website: null as string | null }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  const q: Record<string, unknown> = {}
  for (const k of ['select', 'eq', 'limit', 'order']) q[k] = () => q
  q.maybeSingle = async () => ({ data: t === 'businesses' ? { website: h.website } : h.cfg, error: null })
  return q
} } }))
import { domainList, gateFor, normaliseDomain, originAllowed, widgetPreflight } from './origin'
import { appointmentProblem } from './appointment'
import { GET as embed } from '@/app/api/public/widget/embed/[api_key]/route'

beforeEach(() => { h.website = null; h.cfg = { business_id: 'b', allowed_domain: 'mycafe.com.au', enabled: true, chat_token: 'tok', bot_name: "Mia's", greeting: 'Hi', primary_color: '#111111' } })

it('normalises what an owner types and refuses what is not one website', () => {
  expect(normaliseDomain('https://www.MyCafe.com.au/menu?x=1')).toBe('mycafe.com.au')
  for (const bad of ['', 'localhost', 'com.au', 'wixsite.com', '*.mycafe.com.au', 'my cafe', 'https://']) expect(normaliseDomain(bad)).toBeNull()
  expect(domainList('a.com, www.b.com.au\nhttps://a.com')).toEqual(['a.com', 'b.com.au'])
})

it('exact site or its sub-sites, never "contains"', () => {
  const d = ['mycafe.com.au']
  for (const ok of ['https://mycafe.com.au', 'https://www.mycafe.com.au', 'https://shop.mycafe.com.au', 'https://www.ariaos.site']) expect(originAllowed(ok, d)).toBe(true)
  for (const no of ['https://mycafe.com.au.evil.io', 'https://evilmycafe.com.au', 'https://evil.io/mycafe.com.au', 'null', '', 'file://mycafe.com.au']) expect(originAllowed(no, d)).toBe(false)
})

describe('gateFor', () => {
  it('names the one site that asked, never *', async () => {
    const g = await gateFor({ business_id: 'b', allowed_domain: 'mycafe.com.au' }, 'https://www.mycafe.com.au', 'POST')
    expect(g).toMatchObject({ ok: true, cors: { 'Access-Control-Allow-Origin': 'https://www.mycafe.com.au', Vary: 'Origin' } })
    const no = await gateFor({ business_id: 'b', allowed_domain: 'mycafe.com.au' }, 'https://other.com', 'POST')
    expect(no.ok).toBe(false); expect(no.cors['Access-Control-Allow-Origin']).toBeUndefined()
  })
  it('falls back to the website saved on the business; with neither, only our own site', async () => {
    h.website = 'https://www.globalliquor.com.au'
    expect((await gateFor({ business_id: 'b', allowed_domain: null }, 'https://globalliquor.com.au', 'POST')).ok).toBe(true)
    h.website = null
    expect((await gateFor({ business_id: 'b', allowed_domain: null }, 'https://globalliquor.com.au', 'POST')).ok).toBe(false)
    expect((await gateFor({ business_id: 'b', allowed_domain: null }, null, 'POST')).ok).toBe(true) // the phone line, server side
  })
})

it('answers the browser preflight per widget', async () => {
  expect((await widgetPreflight('tok', 'https://mycafe.com.au', 'POST')).status).toBe(204)
  expect((await widgetPreflight('tok', 'https://evil.io', 'POST')).status).toBe(403)
  h.cfg = null
  expect((await widgetPreflight('bad', 'https://mycafe.com.au', 'POST')).status).toBe(403)
})

describe('the script the website loads', () => {
  const run = async (hostname: string) => {
    const js = await (await embed(new Request('http://x'), { params: { api_key: 'k' } })).text()
    const made: string[] = []
    const el = (): Record<string, unknown> => ({ style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {}, addEventListener() {}, focus() {} })
    const warn = vi.fn()
    new Function('window', 'document', 'location', 'localStorage', 'console', 'setInterval', 'setTimeout', js)(
      { crypto: undefined, console: { warn } }, { createElement: (t: string) => { made.push(t); return el() }, head: { appendChild() {} }, body: { appendChild() {} }, getElementById: () => el() },
      { hostname }, { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } }, { warn }, () => 0, () => 0)
    return { js, made, warn }
  }
  it('runs on the venue site, even with storage blocked, and posts to www', async () => {
    const r = await run('www.mycafe.com.au')
    expect(r.made).toContain('button')
    expect(r.js).toContain('var BASE_URL = "https://www.ariaos.site"')
  })
  it('shows no bubble anywhere else and says why in the console', async () => {
    const r = await run('evil.io')
    expect(r.made).toEqual([]); expect(r.warn).toHaveBeenCalledOnce()
  })
})

it('a date from the chat model is checked before it becomes a booking', () => {
  const at = new Date('2026-12-23T01:00:00Z') // Wed noon
  const o = { leadDays: 14, timezone: 'Australia/Melbourne', at, hours: [{ day_of_week: 4, is_closed: true, open_time: null, close_time: null }, { day_of_week: 3, is_closed: false, open_time: '09:00:00', close_time: '17:00:00' }] }
  expect(appointmentProblem({ ...o, date: '2026-12-23', time: '15:00' })).toBeNull()
  expect(appointmentProblem({ ...o, date: '2026-12-23', time: '10:00' })).toMatch(/already passed/)
  expect(appointmentProblem({ ...o, date: '2026-12-24', time: '10:00' })).toMatch(/closed on Thursdays/)
  expect(appointmentProblem({ ...o, date: '2026-12-30', time: '19:00' })).toMatch(/open 9:00 am to 5:00 pm/)
  expect(appointmentProblem({ ...o, date: '2027-03-01', time: '10:00' })).toMatch(/14 days ahead/)
  for (const bad of [undefined, 'Friday', '2026-02-31']) expect(appointmentProblem({ ...o, date: bad, time: '10:00' })).toMatch(/need a day/)
})
