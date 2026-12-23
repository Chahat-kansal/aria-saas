import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-3 item 6 — a new starter's paperwork from a private link: who can open it, what a signature keeps, what it refuses.
 * MUTATION CHECK (RUN-TEAM-3.md): dropping the version check in packFromToken, and the bank guard, each turned a test red.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => BID }))
vi.mock('@/lib/security/rate-limit', () => ({ clientIp: () => '203.0.113.9', rateLimit: async () => ({ allowed: true, retryAfter: 0, remaining: 9 }), tooManyRequests: () => new Response(null, { status: 429 }) }))

import { files, reset, rowsOf, state } from './team3-fake-db'
import { addMonths, casualChoice, casualStatementDue, fillTemplate, STARTER_TEMPLATES, TAG_WORDS } from './onboarding'
import { makeLink, readLink } from './private-link'
import { GET as ownerGet, POST as ownerPost, PUT as ownerPut } from '@/app/api/staff/onboarding/route'
import { GET as ownerSigned } from '@/app/api/staff/onboarding/signed/route'
import { GET as joinGet, POST as joinPost } from '@/app/api/public/join/[token]/route'
import { GET as joinSigned } from '@/app/api/public/join/[token]/signed/route'

const BID = '11111111-1111-4111-8111-111111111111', SAM = '22222222-2222-4222-8222-222222222222'
const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(300, 7)]).toString('base64')
type J = Record<string, any>
const own = async (b: J) => { const r = await ownerPost(new Request('http://t', { method: 'POST', body: JSON.stringify(b) })); return { status: r.status, j: await r.json() as J } }
const view = async () => await (await ownerGet(new Request('http://t'))).json() as J
const tok = (link: string) => link.split('/join/')[1]
const at = (token: string) => ({ params: { token } })
const look = async (token: string) => { const r = await joinGet(new Request('http://t'), at(token)); return { status: r.status, j: await r.json() as J } }
const step = async (token: string, b: J) => { const r = await joinPost(new Request('http://t', { method: 'POST', body: JSON.stringify(b), headers: { 'user-agent': 'Phone' } }), at(token)); return { status: r.status, j: await r.json() as J } }
const sam = () => rowsOf('staff_members')[0]
const start = async () => { const r = await own({ action: 'start', staff_member_id: SAM, template_ids: ['casual'] }); expect(r.j.error).toBeUndefined(); return { token: tok(r.j.link), id: r.j.pack_id as string } }

beforeEach(() => {
  process.env.MANAGER_TOKEN_SECRET = 'test-secret-team3'
  vi.useFakeTimers({ now: new Date('2026-12-24T01:00:00Z'), toFake: ['Date'] })
  reset({
    businesses: [{ id: BID, user_id: 'u-owner', name: 'Sip', trading_name: 'Sip Cafe', legal_name: 'Sip Pty Ltd', abn: '51824753556' }],
    staff_members: [{ id: SAM, business_id: BID, first_name: 'Sam', last_name: 'Ortiz', position: 'Barista', employment_type: 'casual', status: 'active', start_date: '2026-12-28', end_date: null, pay_rate_cents: 3200, bank_account_number: null, bank_account: null, custom_fields: { hr: { permissions: ['run_pay'] } }, updated_at: 'x' }],
  })
})

describe('the private link', () => {
  it('cannot be altered, reused for something else, or read without the secret', () => {
    const t = makeLink('join', BID, SAM, 3)
    expect(readLink('join', t)).toEqual({ businessId: BID, id: SAM, version: 3 })
    expect(readLink('applicant', t)).toBeNull()
    expect(readLink('join', (t[0] === 'A' ? 'B' : 'A') + t.slice(1))).toBeNull()
    expect(readLink('join', t.slice(0, -1))).toBeNull()
    process.env.MANAGER_TOKEN_SECRET = 'another'; expect(readLink('join', t)).toBeNull()
  })
  it('stops working when the owner stops it, makes a new one, or it runs out', async () => {
    const { token, id } = await start()
    expect((await look(token)).status).toBe(200)
    const again = await own({ action: 'new_link', pack_id: id })
    expect((await look(token)).status).toBe(404)
    const t2 = tok(again.j.link); expect((await look(t2)).status).toBe(200)
    vi.setSystemTime(new Date('2027-01-20T01:00:00Z')); expect((await look(t2)).status).toBe(404)
    vi.setSystemTime(new Date('2026-12-24T02:00:00Z')); await own({ action: 'stop', pack_id: id }); expect((await look(t2)).status).toBe(404)
    expect((await step(t2, { step: 'tax', how: 'online' })).status).toBe(404)
  })
  it('stops working when the person leaves', async () => { const { token } = await start(); sam().status = 'terminated'; expect((await look(token)).status).toBe(404) })
})

describe('starting paperwork', () => {
  it('refuses a document with a gap in it, and says which', async () => {
    sam().pay_rate_cents = null; rowsOf('businesses')[0].abn = null
    const r = await own({ action: 'start', staff_member_id: SAM, template_ids: ['casual'] })
    expect(r.status).toBe(400); expect(r.j.error).toMatch(/ABN, pay rate are not filled in/)
    expect(Object.keys((await view()).packs)).toHaveLength(0)
  })
  it('gives one live link at a time', async () => { await start(); expect((await own({ action: 'start', staff_member_id: SAM, template_ids: [] })).status).toBe(409) })
  it('every starting document uses only tags Aria can fill', () => { for (const t of STARTER_TEMPLATES) expect(fillTemplate(t.body, {}).missing.filter(m => !TAG_WORDS[m])).toEqual([]) })
  it('keeps {{link}} in the message', async () => { expect((await ownerPut(new Request('http://t', { method: 'PUT', body: JSON.stringify({ message: 'hi' }) }))).status).toBe(400) })
})

describe('what the starter does', () => {
  const details = { step: 'details', date_of_birth: '2004-03-02', mobile: '0400000000', email: 'sam@example.com', emergency_name: 'Jo', emergency_phone: '0400000001' }
  it('saves every step to that person only, and never sends it back', async () => {
    const { token } = await start()
    expect((await step(token, details)).status).toBe(200)
    expect((await step(token, { step: 'bank', account_name: 'S Ortiz', bsb: '063-000', account_number: '1234 5678' })).status).toBe(200)
    await step(token, { step: 'tax', how: 'online' })
    await step(token, { step: 'super', choice: 'own', fund_name: 'Hostplus', member_number: 'HP-99177342' })
    expect(sam()).toMatchObject({ date_of_birth: '2004-03-02', bank_bsb: '063000', bank_account_number: '12345678', custom_fields: { hr: { permissions: ['run_pay'], super_fund: { name: 'Hostplus', member_number: 'HP-99177342' } } } })
    const s = JSON.stringify((await look(token)).j)
    for (const secret of ['12345678', '063000', '2004-03-02', 'sam@example.com', '0400000001', 'HP-99177342']) expect(s).not.toContain(secret)
    expect(s).toContain('"bank_last3":"678"')
  })
  it('never overwrites a bank account that is on file', async () => {
    const { token } = await start(); sam().bank_account_number = '99998888'
    const r = await step(token, { step: 'bank', account_name: 'Thief', bsb: '063000', account_number: '11112222' })
    expect(r.status).toBe(409); expect(sam()).toMatchObject({ bank_account_number: '99998888' }); expect(sam().bank_bsb).toBeUndefined()
  })
  it('stores no tax file number: the step takes a choice and nothing else, and no code here writes the column', async () => {
    const { token } = await start()
    await step(token, { step: 'tax', how: 'paper', tax_file_number: '123456782' })
    expect(JSON.stringify(state.t)).not.toContain('123456782')
    const fs = await import('node:fs')
    for (const f of ['src/lib/staff/onboarding-store.ts', 'src/app/api/staff/onboarding/route.ts', 'src/app/api/public/join/[token]/route.ts']) expect(fs.readFileSync(f, 'utf8')).not.toMatch(/tax_file_number/)
  })
  it('dates the Fair Work statements the person says they have', async () => {
    const { token } = await start()
    expect((await look(token)).j.statements.map((x: J) => x.id)).toEqual(['fwis', 'ceis'])
    await step(token, { step: 'statement', id: 'fwis', have_it: false })
    expect((await view()).people[0].fwis).toBeNull()
    await step(token, { step: 'statement', id: 'fwis', have_it: true }); await step(token, { step: 'statement', id: 'ceis', have_it: true })
    expect((await view()).people[0]).toMatchObject({ fwis: '2026-12-24', ceis: '2026-12-24' })
    expect((await step(token, { step: 'statement', id: 'ftcis', have_it: true })).status).toBe(400)
  })
})

describe('signing', () => {
  const sign = async (token: string, over: J = {}) => { const d = (await look(token)).j.docs[0]; return step(token, { step: 'sign', doc_id: d.id, hash: d.hash, name: 'Sam Ortiz', signature: PNG, agreed: true, ...over }) }
  it('keeps the words, name, time, drawing and fingerprint, and both sides can open it', async () => {
    const { token, id } = await start(), before = (await look(token)).j.docs[0]
    expect(before.text).toContain('$32.00 an hour')
    expect((await sign(token)).status).toBe(200)
    expect(rowsOf('audit_logs').at(-1)).toMatchObject({ action: 'team.document_signed', metadata: { text_sha256: before.hash } })
    const p = (await view()).packs[0]
    expect(p.docs[0]).toMatchObject({ signed_name: 'Sam Ortiz', name_differs: false })
    for (const r of [await ownerSigned(new Request(`http://t?pack=${id}&doc=${before.id}`)), await joinSigned(new Request(`http://t?doc=${before.id}`), at(token))]) {
      const html = await r.text(); expect(r.status).toBe(200); expect(html).toContain('Sam Ortiz'); expect(html).toContain(before.hash); expect(html).toContain('24 December 2026'); expect(html).toContain('data:image/png')
    }
    expect((await sign(token)).status).toBe(409)
  })
  it('refuses without agreement, with words that changed, or a drawing that is not one', async () => {
    const { token } = await start()
    expect((await sign(token, { agreed: false })).status).toBe(400)
    expect((await sign(token, { hash: 'a'.repeat(64) })).status).toBe(409)
    expect((await sign(token, { signature: 'data:image/png;base64,AAAA' })).status).toBe(400)
    expect((await sign(token, { signature: null })).status).toBe(200)
  })
  it('signs nothing when the copy cannot be stored', async () => { const { token } = await start(); state.fail = t => (t === 'storage' ? 'down' : null); expect((await sign(token)).status).toBe(500); state.fail = null; expect((await look(token)).j.docs[0].signed_at).toBeNull() })
  it('will not show a copy that was altered', async () => {
    const { token, id } = await start(), d = (await look(token)).j.docs[0]; await sign(token)
    const [k, v] = [...files][0]; files.set(k, new TextEncoder().encode(new TextDecoder().decode(v).replace('$32.00', '$22.00')))
    expect((await ownerSigned(new Request(`http://t?pack=${id}&doc=${d.id}`))).status).toBe(409)
  })
  it('text in a document cannot run as code in the copy', async () => {
    rowsOf('staff_members')[0].position = '<script>alert(1)</script>'
    const { token, id } = await start(), d = (await look(token)).j.docs[0]; await sign(token)
    expect(await (await ownerSigned(new Request(`http://t?pack=${id}&doc=${d.id}`))).text()).not.toContain('<script>')
  })
})

describe('what only the owner can tick', () => {
  it('records the right-to-work date and no visa detail; the tax form sets the threshold', async () => {
    const { id } = await start()
    expect((await own({ action: 'work_rights', pack_id: id, on: '2026-12-25' })).status).toBe(400)
    await own({ action: 'work_rights', pack_id: id, on: '2026-12-24' }); await own({ action: 'tax_seen', pack_id: id, on: '2026-12-24', tax_free_threshold: false })
    expect(sam()).toMatchObject({ right_to_work_verified: true, right_to_work_verified_date: '2026-12-24', tax_free_threshold: false })
    expect(Object.keys(sam()).filter(k => /visa|passport/.test(k))).toEqual([])
    expect((await view()).packs[0].owner_steps.slice(0, 2).every((s: J) => s.done)).toBe(true)
  })
  it('a tick that cannot be recorded in the log is not saved', async () => { const { id } = await start(); state.fail = t => (t === 'audit_logs' ? 'down' : null); expect((await own({ action: 'work_rights', pack_id: id, on: '2026-12-24' })).status).toBe(500); expect(sam().right_to_work_verified).toBeUndefined() })
})

describe('casuals', () => {
  it('works out when the casual statement is due again', () => {
    expect(casualStatementDue({ start_date: '2026-01-10', small: true, given: [] }, '2026-12-24')).toMatchObject({ due: '2026-01-10' })
    expect(casualStatementDue({ start_date: '2025-12-01', small: true, given: ['2025-12-01'] }, '2026-12-24')).toMatchObject({ due: '2026-12-01', next: null })
    expect(casualStatementDue({ start_date: '2026-05-01', small: false, given: ['2026-05-01'] }, '2026-12-24')).toMatchObject({ due: '2026-11-01', next: '2027-05-01' })
    expect(casualStatementDue({ start_date: '2026-05-01', small: false, given: ['2026-05-01', '2026-11-03'] }, '2026-12-24').due).toBeNull()
    expect(casualStatementDue({ start_date: '2026-05-01', small: null, given: ['2026-05-01'] }, '2026-12-24').unknown).toMatch(/fewer than 15/)
    expect(casualStatementDue({ start_date: null, small: true, given: [] }, '2026-12-24').unknown).toMatch(/start date/)
    expect(addMonths('2026-08-31', 6)).toBe('2027-02-28')
    expect(casualChoice({ start_date: '2026-01-10', small: true })).toBe('2027-01-10'); expect(casualChoice({ start_date: '2026-01-10', small: null })).toBeNull()
  })
  it('a request to go permanent has 21 days, one at a time, and needs reasons', async () => {
    expect((await own({ action: 'casual_ask', staff_member_id: SAM, on: '2026-12-20' })).status).toBe(200)
    expect((await own({ action: 'casual_ask', staff_member_id: SAM, on: '2026-12-21' })).status).toBe(409)
    const q = (await view()).people[0].casual.requests[0]; expect(q.answer_by).toBe('2027-01-10')
    expect((await own({ action: 'casual_answer', staff_member_id: SAM, request_id: q.id, on: '2026-12-24', answer: 'no', words: '' })).status).toBe(400)
    expect((await own({ action: 'casual_answer', staff_member_id: SAM, request_id: q.id, on: '2026-12-24', answer: 'yes', words: 'Part-time, 20 hours, from 4 January' })).status).toBe(200)
    expect(sam().employment_type).toBe('casual')
  })
})
