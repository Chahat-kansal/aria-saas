import { describe, it, expect, vi, beforeEach } from 'vitest'

// INBOX-1 P2 — the owner-enabled auto-reply: off by default, cap respected (handoff at the cap),
// account rate respected, sends are transactional replies on the thread's own channel.

const sent: Array<{ text: string; category?: string }> = []
const patches: Array<Record<string, unknown>> = []
const appended: unknown[] = []
vi.mock('./store', () => ({
  getThread: async () => ({ id: 't1', visitor_id: 'sms:+61412345678', messages: [{ role: 'user', content: 'are you open today?', timestamp: '2026-12-21T00:00:00Z' }] }),
  appendMessages: async (_b: string, _t: string, m: unknown) => { appended.push(m); return {} },
  patchThreadState: async (_b: string, _t: string, fn: (s: Record<string, unknown>) => Record<string, unknown>) => { const p = fn({ auto_count: 0 }); patches.push(p); return p },
  loadSettings: async () => ({}),
  loadDoc: async () => ({ config: null, updatedAt: null }),
}))
vi.mock('./channels', () => ({
  sendOnChannel: async (a: { text: string; category?: string }) => { sent.push(a); return { status: 'sent', error: null } },
  pingInbox: async () => {},
}))
vi.mock('./copilot', () => ({ draftReply: async () => ({ ok: true, text: 'We are open 7–3 today!', dietary: false, facts: '' }) }))
vi.mock('./service', () => ({ businessName: async () => 'Sip', threadStateOf: async () => ({}) }))
vi.mock('@/lib/security/rate-limit', () => ({ rateLimit: async () => ({ allowed: true }) }))

import { maybeAutoReply } from './after-ingest'
import { normaliseSettings, newThreadState } from './pure'

const m = { businessId: 'b', channel: 'sms' as const, address: '+61412345678', text: 'are you open today?' }
const r = (auto_count = 0) => ({ threadId: 't1', created: false, duplicate: false, row: null, state: { ...newThreadState(new Date()), auto_count } })

beforeEach(() => { sent.length = 0; patches.length = 0; appended.length = 0 })

describe('auto-reply', () => {
  it('OFF by default → nothing sent', async () => {
    const out = await maybeAutoReply(r(), m, normaliseSettings(null), false)
    expect(out).toEqual({ sent: false, reason: 'channel_off' })
    expect(sent).toHaveLength(0)
  })
  it('owner turned SMS on → one transactional reply, auto_count goes up', async () => {
    const out = await maybeAutoReply(r(), m, normaliseSettings({ auto_reply: { sms: true } }), false, { hourlyAllowed: async () => true })
    expect(out.sent).toBe(true)
    expect(sent).toHaveLength(1)
    expect(sent[0].category).toBe('transactional')
    expect(patches.some(p => p.auto_count === 1)).toBe(true)
  })
  it('at the cap (3) → no send, handed to a person with a note', async () => {
    const out = await maybeAutoReply(r(3), m, normaliseSettings({ auto_reply: { sms: true } }), false, { hourlyAllowed: async () => true })
    expect(out).toEqual({ sent: false, reason: 'cap_reached' })
    expect(sent).toHaveLength(0)
    expect(patches.some(p => p.mode === 'human' && typeof p.handoff_note === 'string')).toBe(true)
  })
  it('business hourly rate used up → no send, handed over', async () => {
    const out = await maybeAutoReply(r(), m, normaliseSettings({ auto_reply: { sms: true } }), false, { hourlyAllowed: async () => false })
    expect(out.reason).toBe('account_rate')
    expect(sent).toHaveLength(0)
  })
  it('an automation claimed the message → the auto-reply stands down', async () => {
    const out = await maybeAutoReply(r(), m, normaliseSettings({ auto_reply: { sms: true } }), true, { hourlyAllowed: async () => true })
    expect(out.reason).toBe('flow_claimed')
    expect(sent).toHaveLength(0)
  })
})
