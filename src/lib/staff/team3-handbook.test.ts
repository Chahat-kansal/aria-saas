import { beforeEach, describe, expect, it, vi } from 'vitest'
/** TEAM-3 parity rows 115, 116 and 117 — the handbook, who has read it, and papers asked for. MUTATION CHECK: see RUN-TEAM-3.md. */
const who = vi.hoisted(() => ({ me: null as null | { business_id: string; staff_member_id: string }, synced: 0 }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/staff/portal', () => ({ resolvePortalIdentity: async () => who.me }))
vi.mock('@/lib/staff/notices-store', () => ({ syncNotices: async () => { who.synced++ } }))

import { reset, rowsOf } from './team3-fake-db'
import { normaliseHandbook, todosFor } from './handbook'
import { loadHandbook } from './handbook-store'
import { loadStaffDocs } from './staff-docs'
import { GET, POST } from '@/app/api/staff/handbook/route'
import { GET as mine, POST as read } from '@/app/api/staff/portal/handbook/route'

type J = Record<string, any>
const SAM = 's1', MIA = 's2', post = async (f: (r: Request) => Promise<Response> | Response, b: J) => { const r = await f(new Request('http://t', { method: 'POST', body: JSON.stringify(b) })); return { status: r.status, j: await r.json() as J } }
const owner = async () => await (await (GET as () => Promise<Response>)()).json() as J, as = async (id: string) => { who.me = { business_id: 'b1', staff_member_id: id }; return await (await (mine as () => Promise<Response>)()).json() as J }
const page = (x: J = {}) => post(POST, { action: 'page', id: null, title: 'Opening', body: 'Lights, then the till.', must_read: true, on: true, again: false, ...x })
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-16T01:00:00Z'), toFake: ['Date'] }); who.me = null; who.synced = 0
  reset({ businesses: [{ id: 'b1', user_id: 'u-owner' }], agent_settings: [], staff_documents: [], training_certificates: [], staff_members: [{ id: SAM, business_id: 'b1', first_name: 'Sam', last_name: 'Ortiz', status: 'active' }, { id: MIA, business_id: 'b1', first_name: 'Mia', last_name: 'Chen', status: 'active' }, { id: 'zz', business_id: 'b2', first_name: 'Not', last_name: 'Ours', status: 'active' }] })
})

describe('the handbook', () => {
  it('shows who has read this version, and a change that matters asks everyone again', async () => {
    await page(); const p = (await as(SAM)).pages[0]; expect(p).toMatchObject({ title: 'Opening', read_at: null, v: 1 })
    expect((await post(read, { id: p.id, v: 1 })).status).toBe(200); expect((await owner()).pages[0]).toMatchObject({ read: [{ name: 'Sam Ortiz' }], waiting: ['Mia Chen'] })
    await page({ id: p.id, body: 'Lights, then the till. ', again: true }); expect((await owner()).pages[0].read).toHaveLength(1)   // only a space: nothing changed
    await page({ id: p.id, body: 'Till, then the lights.', again: false }); expect((await owner()).pages[0].read).toHaveLength(1)
    await page({ id: p.id, body: 'Alarm, till, lights.', again: true }); expect((await owner()).pages[0]).toMatchObject({ v: 2, read: [], waiting: ['Mia Chen', 'Sam Ortiz'] })
    expect((await post(read, { id: p.id, v: 1 })).j.error).toMatch(/just changed/)
  })
  it('TEAM-2: leaves the owner off the list, says who has no login, keeps the old words, and refuses a gap', async () => {
    rowsOf('staff_members').push({ id: 'boss', business_id: 'b1', user_id: 'u-owner', first_name: 'Olive', last_name: 'Owner', status: 'active', portal_enabled: true }); Object.assign(rowsOf('staff_members')[0], { user_id: 'u-sam', portal_enabled: true })
    await page(); const p = (await as(SAM)).pages[0]; expect(p.hash).toMatch(/^[0-9a-f]{64}$/); expect(p.past).toBeUndefined()
    expect((await owner()).pages[0]).toMatchObject({ waiting: ['Mia Chen', 'Sam Ortiz'], no_login: ['Mia Chen'] })
    await page({ id: p.id, body: 'Alarm first.', again: true }); expect((await owner()).pages[0].past).toMatchObject([{ v: 1, body: 'Lights, then the till.' }]); expect((await owner()).drafts.map((x: J) => x.name)).toEqual(['House rules'])
    expect((await page({ title: 'House rules', body: 'How we work at {{business}}.' })).j.error).toMatch(/gap to fill in/)
  })
  it('hides a page that is off, and shows a person only their own reading', async () => {
    await page({ on: false }); expect((await as(SAM)).pages).toEqual([]); const id = (await owner()).pages[0].id; expect((await post(read, { id, v: 1 })).status).toBe(409)
    await page({ id, on: true }); await post(read, { id, v: 1 }); expect(JSON.stringify(await as(MIA))).not.toMatch(/Sam|s1/)
  })
  it('needs a login', async () => { who.me = null; expect((await (mine as () => Promise<Response>)()).status).toBe(401); expect((await post(read, { id: 'x', v: 1 })).status).toBe(401) })
})

describe('asking for a paper', () => {
  it('reaches that person only, and clears itself when they add it after being asked', async () => {
    rowsOf('staff_documents').push({ id: 'd0', business_id: 'b1', staff_id: SAM, document_type: 'rsa', document_name: 'RSA', uploaded_at: '2025-01-01T00:00:00Z', expiry_date: '2026-01-01' })
    expect((await post(POST, { action: 'ask', staff_ids: [SAM], type: 'rsa', name: '' })).status).toBe(200); expect(who.synced).toBe(1)
    expect((await as(SAM)).asks.map((a: J) => a.what)).toEqual(['RSA']); expect((await as(MIA)).asks).toEqual([])
    rowsOf('staff_documents').push({ id: 'd1', business_id: 'b1', staff_id: SAM, document_type: 'rsa', document_name: 'RSA', uploaded_at: '2026-12-16T02:00:00Z', expiry_date: null })
    expect((await as(SAM)).asks).toEqual([]); expect((await owner()).asks[0]).toMatchObject({ name: 'Sam Ortiz', brought: true })
  })
  it('refuses someone who is not on the team, and an unnamed paper', async () => {
    expect((await post(POST, { action: 'ask', staff_ids: ['zz'], type: 'rsa', name: '' })).status).toBe(404); expect((await post(POST, { action: 'ask', staff_ids: [SAM], type: 'other', name: '' })).status).toBe(400); expect(rowsOf('agent_settings')).toEqual([])
  })
})

describe('what goes in their notices', () => {
  it('each page once a version, each request once, and nothing old, read or brought', async () => {
    await page(); await page({ title: 'Nice to know', must_read: false }); await post(POST, { action: 'ask', staff_ids: [SAM], type: 'other', name: 'Barista certificate' })
    const h = await loadHandbook('b1'), docs = await loadStaffDocs('b1'), t = Date.now(); expect(todosFor(h, SAM, docs, t).map(x => x.body)).toEqual(['Please read “Opening” in the handbook.', 'Your manager asked for this: Barista certificate. Add it under Certificates.'])
    expect(todosFor(h, MIA, docs, t)).toHaveLength(1); expect(todosFor(h, SAM, docs, t + 15 * 86_400_000)).toEqual([]); expect(todosFor(normaliseHandbook(null), SAM, docs, t)).toEqual([])
  })
})
