import { describe, it, expect, vi, beforeEach } from 'vitest'

// INBOX-1 P4 — automations: validation, matching, schedules, and the execution rules that do not bend
// (proposal unless the owner enabled sending for THAT automation; customer-event messages are marketing).

const appended: Array<Record<string, unknown>> = []
const sent: Array<{ category: string }> = []
vi.mock('./store', () => ({
  appendMessages: async (_b: string, _t: string, m: Array<Record<string, unknown>>) => { appended.push(...m); return {} },
  getThread: async () => ({ id: 't1', visitor_id: 'sms:+61412345678', messages: [] }),
  findOrCreateThread: async () => ({ row: { id: 't9' }, created: true }),
  loadSettings: async () => ({ assignees: [] }),
  loadDoc: async () => ({ config: null, updatedAt: null }),
  mutateDoc: async () => ({ doc: {} }),
  patchThreadState: async (_b: string, _t: string, fn: (s: { tags: string[] }) => unknown) => fn({ tags: [] }),
}))
vi.mock('./channels', () => ({ sendOnChannel: async (a: { category: string }) => { sent.push(a); return { status: 'sent', error: null } }, pingInbox: async () => {} }))
vi.mock('./copilot', () => ({ draftReply: async () => ({ ok: true, text: 'draft text' }) }))
vi.mock('./deals', () => ({ createDeal: async (_b: string, d: { title: string }) => ({ ...d, id: 'd1' }) }))
vi.mock('./service', () => ({ businessName: async () => 'Sip Café' }))
vi.mock('./ingest', () => ({ eligiblePool: async () => [] }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ is: () => ({ limit: () => ({ maybeSingle: async () => ({ data: { name: 'Jess Lee', phone: '0412345678', email: null }, error: null }) }) }) }) }) }) }) } }))

import { validateFlow, matchesConversation, scheduleDue, fillTemplate, type Flow, type FlowContext } from './flows'
import { executeSteps } from './flow-runner'

const ctx = (o: Partial<FlowContext> = {}): FlowContext => ({ threadId: 't1', channel: 'sms', text: 'can you do catering for 30?', customerId: null, name: 'Jess', tags: [], category: 'transactional', ...o })
const flow = (o: Partial<Flow>): Flow => ({ id: 'f1', name: 'F', enabled: true, auto_send: false, trigger: { type: 'keyword', keywords: ['catering'] }, steps: [], updated_at: '', ...o })

beforeEach(() => { appended.length = 0; sent.length = 0 })

describe('validation', () => {
  it('a step that does not fit the trigger is refused (no customer messages from a low-stock trigger)', () => {
    const v = validateFlow({ name: 'x', trigger: { type: 'low_stock' }, steps: [{ id: 'a', type: 'reply', text: 'hi' }] })
    expect(v.flow).toBeUndefined()
    expect(v.errors.join(' ')).toMatch(/can't follow/)
  })
  it('a webhook must be public https (SSRF guard)', () => {
    expect(validateFlow({ name: 'x', trigger: { type: 'message' }, steps: [{ id: 'a', type: 'webhook', url: 'http://example.com' }] }).flow).toBeUndefined()
    expect(validateFlow({ name: 'x', trigger: { type: 'message' }, steps: [{ id: 'a', type: 'webhook', url: 'https://127.0.0.1/x' }] }).flow).toBeUndefined()
    expect(validateFlow({ name: 'x', trigger: { type: 'message' }, steps: [{ id: 'a', type: 'webhook', url: 'https://hooks.example.com/x' }] }).flow).toBeDefined()
  })
  it('new automations start OFF with sending OFF unless explicitly set', () => {
    const v = validateFlow({ name: 'x', trigger: { type: 'message' }, steps: [{ id: 'a', type: 'draft' }] })
    expect(v.flow?.enabled).toBe(false)
    expect(v.flow?.auto_send).toBe(false)
  })
})

describe('matching + schedule', () => {
  it('keyword matches whole words only, on the right channel', () => {
    const f = flow({})
    expect(matchesConversation(f, { kind: 'message', channel: 'sms', text: 'Catering for Friday?' })).toBe(true)
    expect(matchesConversation(f, { kind: 'message', channel: 'sms', text: 'decatering' })).toBe(false)
    expect(matchesConversation({ ...f, trigger: { ...f.trigger, channel: 'email' } }, { kind: 'message', channel: 'sms', text: 'catering' })).toBe(false)
    expect(matchesConversation({ ...f, enabled: false }, { kind: 'message', channel: 'sms', text: 'catering' })).toBe(false)
  })
  it('a schedule fires once per venue day, at or after its hour', () => {
    const f = flow({ trigger: { type: 'schedule', weekdays: [1], hour: 9 } })
    expect(scheduleDue(f, { date: '2026-12-21', weekday: 1, minutes: 8 * 60 }, {})).toBe(false)
    expect(scheduleDue(f, { date: '2026-12-21', weekday: 1, minutes: 9 * 60 }, {})).toBe(true)
    expect(scheduleDue(f, { date: '2026-12-21', weekday: 1, minutes: 10 * 60 }, { 'schedule:f1': '2026-12-21' })).toBe(false)
  })
  it('templates fill {name} and {business} only', () => {
    expect(fillTemplate('Hi {name} from {business} — {price}', { name: 'Jess Lee', business: 'Sip' })).toBe('Hi Jess from Sip — {price}')
  })
})

describe('execution rules', () => {
  it('auto-send OFF → the reply is a DRAFT in the thread; nothing is sent', async () => {
    const r = await executeSteps('b', flow({ steps: [{ id: 's', type: 'reply', text: 'Hi {name}' }] }), ctx(), 0)
    expect(sent).toHaveLength(0)
    expect(appended[0]).toMatchObject({ status: 'proposed', content: 'Hi Jess', category: 'transactional' })
    expect(r.claimed).toBe(true)
  })
  it('a sale-triggered message is MARKETING — drafted and, when auto-sent, sent through the consent rail', async () => {
    const f = flow({ trigger: { type: 'sale' }, steps: [{ id: 's', type: 'reply', text: 'Thanks {name}' }] })
    await executeSteps('b', f, ctx({ threadId: null, channel: null, customerId: 'c1', category: 'marketing', name: null }), 0)
    expect(appended[0]).toMatchObject({ status: 'proposed', category: 'marketing' })
    appended.length = 0
    await executeSteps('b', { ...f, auto_send: true }, ctx({ threadId: null, channel: null, customerId: 'c1', category: 'marketing', name: null }), 0)
    expect(sent[0].category).toBe('marketing')
  })
  it('a webhook is NOT called while auto-send is off', async () => {
    const post = vi.fn(async () => true)
    const r = await executeSteps('b', flow({ steps: [{ id: 'w', type: 'webhook', url: 'https://hooks.example.com' }] }), ctx(), 0, { postWebhook: post })
    expect(post).not.toHaveBeenCalled()
    expect(r.did[0]).toMatch(/NOT called/)
  })
  it('wait stops and hands back a run to resume at the next step; a failed condition stops the flow', async () => {
    const now = new Date('2026-12-21T00:00:00Z')
    const w = await executeSteps('b', flow({ steps: [{ id: 'a', type: 'wait', minutes: 120 }, { id: 'b', type: 'draft' }] }), ctx(), 0, { now })
    expect(w.wait).toMatchObject({ next: 1, resume_at: '2026-12-21T02:00:00.000Z' })
    expect(appended).toHaveLength(0)
    const c = await executeSteps('b', flow({ steps: [{ id: 'a', type: 'condition', condition: { field: 'has_customer', value: true } }, { id: 'b', type: 'draft' }] }), ctx(), 0)
    expect(c.did[0]).toMatch(/stopped/)
    expect(appended).toHaveLength(0)
  })
})
