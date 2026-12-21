import { describe, it, expect } from 'vitest'
import { threadKey, parseThreadKey, parseEmailAddress, nextRoundRobin, autoReplyGate, normaliseSettings, newThreadState, customerVisible, wantsHuman, whatsappWindowOpen, pruneStateDoc } from './pure'
import type { InboxMessage } from './types'

// INBOX-1 P1/P2 — the inbox's pure rules.

describe('thread keys', () => {
  it('round-trips each channel; web ids are left alone', () => {
    expect(parseThreadKey(threadKey('sms', '+61412345678'))).toEqual({ channel: 'sms', address: '+61412345678' })
    expect(parseThreadKey(threadKey('email', 'Jess@X.com '))).toEqual({ channel: 'email', address: 'jess@x.com' })
    expect(parseThreadKey(threadKey('whatsapp', '+61412345678'))).toEqual({ channel: 'whatsapp', address: '+61412345678' })
    expect(parseThreadKey('k3j2h4')).toEqual({ channel: 'web', address: null })
  })
  it('parses a display-name email', () => {
    expect(parseEmailAddress('"Jess Smith" <Jess@Example.com>')).toEqual({ email: 'jess@example.com', name: 'Jess Smith' })
    expect(parseEmailAddress('a@b.co')).toEqual({ email: 'a@b.co', name: null })
  })
})

describe('round-robin rotates — never "first member every time"', () => {
  const staff = ['c', 'a', 'b']
  it('A → B → C → A', () => {
    let last: string | null = null
    const seen: string[] = []
    for (let i = 0; i < 5; i++) { last = nextRoundRobin(staff, last); seen.push(last as string) }
    expect(seen).toEqual(['a', 'b', 'c', 'a', 'b'])
  })
  it('a departed staff member does not restart the rotation at the top', () => {
    expect(nextRoundRobin(['a', 'c'], 'b')).toBe('c')
  })
  it('nobody eligible → unassigned', () => { expect(nextRoundRobin([], 'a')).toBeNull() })
})

describe('the auto-reply gate', () => {
  const now = new Date('2026-12-21T00:00:00Z')
  const on = normaliseSettings({ auto_reply: { sms: true } })
  const base = { settings: on, channel: 'sms' as const, state: newThreadState(now), flowClaimed: false, accountSentLastHour: 0, text: 'are you open?' }
  it('every channel is OFF by default', () => {
    const off = normaliseSettings(null)
    expect(off.auto_reply).toEqual({ web: false, sms: false, email: false, whatsapp: false })
    expect(autoReplyGate({ ...base, settings: off })).toEqual({ allow: false, reason: 'channel_off' })
  })
  it('a truthy non-boolean does not switch a channel on', () => {
    expect(normaliseSettings({ auto_reply: { sms: 'yes' } }).auto_reply.sms).toBe(false)
  })
  it('allows when every gate passes', () => { expect(autoReplyGate(base)).toEqual({ allow: true }) })
  it('the per-conversation cap holds (default 3)', () => {
    expect(on.reply_cap).toBe(3)
    expect(autoReplyGate({ ...base, state: { ...base.state, auto_count: 2 } })).toEqual({ allow: true })
    expect(autoReplyGate({ ...base, state: { ...base.state, auto_count: 3 } })).toEqual({ allow: false, reason: 'cap_reached' })
  })
  it('the account rate holds', () => {
    expect(autoReplyGate({ ...base, accountSentLastHour: on.account_rate_per_hour })).toEqual({ allow: false, reason: 'account_rate' })
  })
  it('a person in charge, a closed thread, or an automation that claimed it → no auto-reply', () => {
    expect(autoReplyGate({ ...base, state: { ...base.state, mode: 'human' } }).allow).toBe(false)
    expect(autoReplyGate({ ...base, state: { ...base.state, status: 'closed' } }).allow).toBe(false)
    expect(autoReplyGate({ ...base, flowClaimed: true })).toEqual({ allow: false, reason: 'flow_claimed' })
  })
})

describe('what a customer can see', () => {
  const t = '2026-12-21T00:00:00Z'
  const msgs: InboxMessage[] = [
    { role: 'user', content: 'hi', timestamp: t },
    { role: 'note', content: 'VIP — be nice', timestamp: t },
    { role: 'assistant', content: 'draft', timestamp: t, status: 'proposed' },
    { role: 'assistant', content: 'Hello!', timestamp: t, status: 'sent' },
  ]
  it('never an internal note, never an unsent draft', () => {
    expect(customerVisible(msgs).map(m => m.content)).toEqual(['hi', 'Hello!'])
  })
})

describe('handoff + WhatsApp window + pruning', () => {
  it('asking for a person is recognised; a menu question is not', () => {
    expect(wantsHuman('can I talk to someone please')).toBe(true)
    expect(wantsHuman('I want a refund')).toBe(true)
    expect(wantsHuman('do you have oat milk')).toBe(false)
  })
  it('WhatsApp free reply only within 24h of the customer’s last message', () => {
    const m: InboxMessage[] = [{ role: 'user', content: 'x', timestamp: '2026-12-20T00:00:00Z' }]
    expect(whatsappWindowOpen(m, new Date('2026-12-20T23:00:00Z'))).toBe(true)
    expect(whatsappWindowOpen(m, new Date('2026-12-21T01:00:00Z'))).toBe(false)
  })
  it('closed threads older than 90 days leave the state doc; open ones stay', () => {
    const now = new Date('2026-12-21T00:00:00Z')
    const old = { ...newThreadState(new Date('2026-08-01T00:00:00Z')) }
    const doc = pruneStateDoc({ v: 1, rr_last: null, threads: { a: { ...old, status: 'closed' }, b: { ...old, status: 'open' } } }, now)
    expect(Object.keys(doc.threads)).toEqual(['b'])
  })
})
