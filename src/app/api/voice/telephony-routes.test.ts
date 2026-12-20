import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { plivoV3Signature } from '@/lib/voice/telephony/plivo'

// VOICE-1 PHASE 4 — phone line and outbound calls.
// MUTATION CHECKS (run, see RUN-VOICE-1.md): (a) remove the signature check in the answer route →
// "refuses an unsigned request" goes red; (b) drop `.is('executed_at', null)` from the claim →
// "two SIMULTANEOUS taps dial once" goes red (a sequential double tap is ALSO stopped by the status
// re-read, so it could not show this — recorded as a mutation-check finding); (c) remove BOTH the
// status check and the claim's status filter → "pending never dials" goes red (either alone holds).

type Row = Record<string, unknown>
const db: { actions: Row[]; widget: Row[]; businesses: Row[]; ai: Row[]; conv: Row[] } = { actions: [], widget: [], businesses: [], ai: [], conv: [] }
const tableOf = (t: string): Row[] => t === 'aria_autopilot_actions' ? db.actions : t === 'widget_configs' ? db.widget : t === 'businesses' ? db.businesses : t === 'widget_conversations' ? db.conv : db.ai

function q(table: string) {
  const filters: Array<(r: Row) => boolean> = []
  let patch: Row | null = null
  let insertRow: Row | null = null
  const run = () => {
    const rows = tableOf(table)
    if (insertRow) { rows.push(insertRow); return { data: insertRow, error: null } }
    const hit = rows.filter(r => filters.every(f => f(r)))
    if (patch) { for (const r of hit) Object.assign(r, patch); return { data: hit[0] ?? null, error: null } }
    return { data: hit, error: null }
  }
  const api: Record<string, unknown> = {
    select: () => api,
    eq: (k: string, v: unknown) => { filters.push(r => r[k] === v); return api },
    is: (k: string, v: unknown) => { filters.push(r => (r[k] ?? null) === v); return api },
    in: (k: string, vs: unknown[]) => { filters.push(r => vs.includes(r[k])); return api },
    order: () => api,
    limit: () => api,
    update: (p: Row) => { patch = p; return api },
    insert: (r: Row) => { insertRow = r; return Promise.resolve(run()) },
    // A COPY, like a real database read — returning the live object would let a later write leak
    // into an earlier read and hide a race (it did, on the first run of mutation check (b)).
    maybeSingle: () => { const r = run(); const row = Array.isArray(r.data) ? r.data[0] ?? null : r.data; return Promise.resolve({ data: row ? { ...(row as Row) } : null, error: null }) },
    then: (a: (v: unknown) => unknown) => Promise.resolve(run()).then(a),
  }
  return api
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => q(t) } }))
vi.mock('@/lib/rate-limit', () => ({ limit: async () => ({ ok: true, remaining: 9, reset: 0, retryAfter: 0 }) }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: {}, userId: 'u1', businessId: BID }),
}))
const createDecision = vi.fn(async (p: Row) => { const id = '00000000-0000-4000-8000-00000000000' + (db.actions.length + 1); db.actions.push({ id, business_id: p.business_id, kind: p.kind, status: 'pending', executed_at: null, action_data: p.payload, requires_stepup: p.requires_stepup }); return id })
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: (p: Row) => createDecision(p) }))
const widgetPOST = vi.fn(async (_r: Request) => new Response(JSON.stringify({ reply: 'We open at 7am.', conversation_id: '11111111-1111-4111-8111-111111111111' }), { status: 200 }))
vi.mock('@/app/api/public/widget/chat/route', () => ({ POST: (r: Request) => widgetPOST(r) }))

const BID = 'ff5055a0-c351-4ada-817a-1804961035f3'
const ENV = { PLIVO_AUTH_ID: 'MAID', PLIVO_AUTH_TOKEN: 'TOK', PLIVO_NUMBER_MAP: JSON.stringify({ '+61390000000': BID }), PLIVO_FROM_NUMBER: '+61390000000', NEXT_PUBLIC_APP_URL: '' }
const saved: Record<string, string | undefined> = {}
beforeEach(() => {
  db.actions = []; db.widget = []; db.businesses = [{ id: BID, name: 'Sip Café' }]; db.ai = []; db.conv = []
  createDecision.mockClear(); widgetPOST.mockClear()
  for (const [k, v] of Object.entries(ENV)) { saved[k] = process.env[k]; if (v) process.env[k] = v; else delete process.env[k] }
})
afterEach(() => { for (const k of Object.keys(ENV)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] } vi.unstubAllGlobals() })

function plivoReq(url: string, params: Record<string, string>, token = 'TOK') {
  const sig = plivoV3Signature(token, 'POST', url, params, 'nonce')
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-plivo-signature-v3': sig, 'x-plivo-signature-v3-nonce': 'nonce' },
    body: new URLSearchParams(params).toString(),
  })
}
type H = (r: Request, c?: unknown) => Promise<Response>

describe('inbound phone line', () => {
  it('inert without Plivo keys: 404, nothing spoken', async () => {
    delete process.env.PLIVO_AUTH_ID
    const answer = (await import('./plivo/answer/route')).POST as unknown as H
    expect((await answer(plivoReq('https://a.test/api/voice/plivo/answer', { To: '61390000000' }))).status).toBe(404)
  })
  it('refuses an unsigned or wrongly signed request (403)', async () => {
    const answer = (await import('./plivo/answer/route')).POST as unknown as H
    expect((await answer(plivoReq('https://a.test/api/voice/plivo/answer', { To: '61390000000' }, 'WRONG'))).status).toBe(403)
  })
  it('a mapped number is greeted by name and listened to; an unmapped one is told it is not set up', async () => {
    const answer = (await import('./plivo/answer/route')).POST as unknown as H
    const ok = await (await answer(plivoReq('https://a.test/api/voice/plivo/answer', { To: '61390000000', From: '61400111222' }))).text()
    expect(ok).toContain('Sip Café')
    expect(ok).toContain('inputType="speech"')
    expect(ok).toContain('action="https://a.test/api/voice/plivo/turn?n=1"')
    expect(ok).not.toMatch(/<Record/i)
    const no = await (await answer(plivoReq('https://a.test/api/voice/plivo/answer', { To: '61299999999' }))).text()
    expect(no).toContain('not set up')
    expect(no).toContain('<Hangup/>')
  })
  it('a caller sentence goes to the guarded website-chat brain, never with the raw caller number', async () => {
    db.widget = [{ business_id: BID, enabled: true, chat_token: 'tok-123', allowed_domain: null }]
    const turn = (await import('./plivo/turn/route')).POST as unknown as H
    const xml = await (await turn(plivoReq('https://a.test/api/voice/plivo/turn?n=1', { To: '61390000000', From: '61400111222', Speech: 'What time do you open?' }))).text()
    expect(widgetPOST).toHaveBeenCalledTimes(1)
    const sent = JSON.parse(await (widgetPOST.mock.calls[0][0] as Request).text())
    expect(sent).toMatchObject({ chat_token: 'tok-123', message: 'What time do you open?' })
    expect(sent.visitor_id).toMatch(/^phone:[0-9a-f]{16}$/)
    expect(JSON.stringify(sent)).not.toContain('61400111222')
    expect(xml).toContain('We open at 7am.')
    expect(xml).toContain('n=2&amp;c=11111111-1111-4111-8111-111111111111')
    expect(db.ai.some(r => r.cost_tag === 'voice:call')).toBe(true)
  })
  it('no website chat configured → says so and hangs up; the brain is not called', async () => {
    const turn = (await import('./plivo/turn/route')).POST as unknown as H
    const xml = await (await turn(plivoReq('https://a.test/api/voice/plivo/turn?n=1', { To: '61390000000', From: '1', Speech: 'hello' }))).text()
    expect(widgetPOST).not.toHaveBeenCalled()
    expect(xml).toContain('not set up')
  })
  it('turn limit and goodbye end the call without a model call', async () => {
    db.widget = [{ business_id: BID, enabled: true, chat_token: 't' }]
    const turn = (await import('./plivo/turn/route')).POST as unknown as H
    expect(await (await turn(plivoReq('https://a.test/api/voice/plivo/turn?n=13', { To: '61390000000', Speech: 'more' }))).text()).toContain('<Hangup/>')
    expect(await (await turn(plivoReq('https://a.test/api/voice/plivo/turn?n=2', { To: '61390000000', Speech: 'ok bye' }))).text()).toContain('Goodbye')
    expect(widgetPOST).not.toHaveBeenCalled()
  })
})

describe('outbound calls are approval-gated', () => {
  const placeUrl = (id: string) => new Request('https://a.test/api/voice/calls/' + id + '/place', { method: 'POST' })
  it('propose creates a PENDING step-up decision and dials nothing', async () => {
    const fetchSpy = vi.fn(); vi.stubGlobal('fetch', fetchSpy)
    const calls = (await import('./calls/route')).POST as unknown as H
    const res = await calls(new Request('https://a.test/api/voice/calls', { method: 'POST', body: JSON.stringify({ to: '0400 111 222', script: 'Hi, your order is ready.', purpose: 'Order ready' }) }))
    expect(await res.json()).toMatchObject({ status: 'pending' })
    expect(createDecision).toHaveBeenCalledWith(expect.objectContaining({ kind: 'voice_outbound_call', requires_stepup: true, payload: { to: '61400111222', script: 'Hi, your order is ready.', purpose: 'Order ready' } }))
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('a pending (unapproved) call never dials', async () => {
    const fetchSpy = vi.fn(); vi.stubGlobal('fetch', fetchSpy)
    db.actions.push({ id: '22222222-2222-4222-8222-222222222222', business_id: BID, kind: 'voice_outbound_call', status: 'pending', executed_at: null, action_data: { to: '61400111222', script: 'x' } })
    const place = (await import('./calls/[id]/place/route')).POST as unknown as H
    const r = await place(placeUrl('22222222-2222-4222-8222-222222222222'), { params: { id: '22222222-2222-4222-8222-222222222222' } })
    expect(r.status).toBe(409)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('an approved call dials once; a double tap dials once', async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ request_uuid: 'req-9' }), { status: 201 })); vi.stubGlobal('fetch', fetchSpy)
    const id = '33333333-3333-4333-8333-333333333333'
    db.actions.push({ id, business_id: BID, kind: 'voice_outbound_call', status: 'approved', executed_at: null, action_data: { to: '61400111222', script: 'Your order is ready.' } })
    const place = (await import('./calls/[id]/place/route')).POST as unknown as H
    const first = await place(placeUrl(id), { params: { id } })
    expect(await first.json()).toEqual({ placed: true, request_id: 'req-9' })
    const second = await place(placeUrl(id), { params: { id } })
    expect(second.status).toBe(409)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(db.actions[0].status).toBe('executed')
    const body = JSON.parse(String((fetchSpy.mock.calls[0] as unknown as [string, RequestInit])[1].body))
    expect(body.answer_url).toBe('https://a.test/api/voice/plivo/outbound-answer?d=' + id)
  })
  it('two SIMULTANEOUS taps dial once — the atomic claim, not the pre-read, is what stops the second', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>(r => { release = r })
    const fetchSpy = vi.fn(async () => { await gate; return new Response(JSON.stringify({ request_uuid: 'req-c' }), { status: 201 }) })
    vi.stubGlobal('fetch', fetchSpy)
    const id = '77777777-7777-4777-8777-777777777777'
    db.actions.push({ id, business_id: BID, kind: 'voice_outbound_call', status: 'approved', executed_at: null, action_data: { to: '61400111222', script: 'x' } })
    const place = (await import('./calls/[id]/place/route')).POST as unknown as H
    const both = Promise.all([place(placeUrl(id), { params: { id } }), place(placeUrl(id), { params: { id } })])
    await new Promise(r => setTimeout(r, 10)); release()
    const statuses = (await both).map(r => r.status).sort()
    expect(statuses).toEqual([200, 409])
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })
  it('a failed dial releases the claim so it can be retried, and says why', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'insufficient credit' }), { status: 402 })))
    const id = '44444444-4444-4444-8444-444444444444'
    db.actions.push({ id, business_id: BID, kind: 'voice_outbound_call', status: 'approved', executed_at: null, action_data: { to: '61400111222', script: 'x' } })
    const place = (await import('./calls/[id]/place/route')).POST as unknown as H
    const r = await place(placeUrl(id), { params: { id } })
    expect(r.status).toBe(502)
    expect(db.actions[0].executed_at).toBeNull()
    expect(String(db.actions[0].outcome_note)).toMatch(/insufficient credit/)
  })
  it('another business’s decision is not found', async () => {
    const id = '55555555-5555-4555-8555-555555555555'
    db.actions.push({ id, business_id: 'someone-else', kind: 'voice_outbound_call', status: 'approved', executed_at: null, action_data: { to: '61400111222', script: 'x' } })
    const place = (await import('./calls/[id]/place/route')).POST as unknown as H
    expect((await place(placeUrl(id), { params: { id } })).status).toBe(404)
  })
  it('the connected call speaks the owner’s approved script verbatim', async () => {
    const id = '66666666-6666-4666-8666-666666666666'
    db.actions.push({ id, business_id: BID, kind: 'voice_outbound_call', status: 'executed', executed_at: '2026-12-20T00:00:00Z', action_data: { to: '61400111222', script: 'Your order is ready for pickup.' } })
    const ans = (await import('./plivo/outbound-answer/route')).POST as unknown as H
    const xml = await (await ans(plivoReq('https://a.test/api/voice/plivo/outbound-answer?d=' + id, { To: '61400111222', From: '61390000000' }))).text()
    expect(xml).toContain('Your order is ready for pickup.')
    expect(xml).not.toMatch(/<Record/i)
  })
})
