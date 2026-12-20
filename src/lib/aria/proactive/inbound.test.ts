import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeTestDb, type TestDb } from './test-db'

const h = vi.hoisted(() => ({ db: null as unknown as TestDb, asked: [] as unknown[] }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t), auth: { admin: { getUserById: async () => ({ data: { user: { email: 'owner@sip.test' } } }) } } } }))
vi.mock('@/lib/phone', () => ({ normalisePhone: (p: string) => { const d = (p ?? '').replace(/\D/g, ''); return d.length >= 9 ? '+61' + d.replace(/^0|^61/, '') : null } }))
vi.mock('@/lib/moat/recordEvent', () => ({ recordEvent: async () => undefined }))
vi.mock('@/lib/owner-app/decisions', () => ({ auditDecisionAction: async () => undefined }))
vi.mock('@/lib/rate-limit', () => ({ limit: async () => ({ ok: true, remaining: 1, reset: 0, retryAfter: 0 }) }))
vi.mock('./ask-text', () => ({ askAriaText: async (a: unknown) => { h.asked.push(a); return { text: 'You took $1,234.00 today.', conversationId: 'conv-1', hadExtras: false, proposedAction: false, status: 200 } } }))
vi.mock('@/lib/push/notifyOwner', () => ({ notifyOwner: async () => ({ status: 'sent' }) }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => ({ ok: true }), normalisePhone: (p: string) => p }))
vi.mock('@/lib/external-apis', () => ({ sendEmail: async () => true }))
vi.mock('@/lib/whatsapp', () => ({ sendWhatsApp: async () => ({ ok: true, status: 'sent' }), whatsappConfigured: () => false }))

const { handleOwnerMessage, senderMatches } = await import('./inbound')
const { hashCode, normalisePrefs } = await import('./channels')

const B = 'biz-1'
const OWNER_PHONE = '+61400111222'
function seed(extra: { config?: Record<string, unknown>; actions?: Array<Record<string, unknown>>; second?: boolean } = {}) {
  const config = { sms: { on: true, phone: OWNER_PHONE, verified_at: '2026-12-20T00:00:00Z' }, owner_email: 'owner@sip.test', codes: [], ...extra.config }
  h.db = makeTestDb({
    agent_settings: [
      { business_id: B, agent_type: 'owner_channels', enabled: false, config },
      ...(extra.second ? [{ business_id: 'biz-2', agent_type: 'owner_channels', enabled: false, config }] : []),
    ],
    businesses: [{ id: B, user_id: 'u1', slug: 'sip' }, { id: 'biz-2', user_id: 'u2', slug: 'two' }],
    aria_autopilot_actions: extra.actions ?? [],
  })
}
const code = (ref: string, c = '4821') => ({ h: hashCode(B, c), kind: 'decision', ref, exp: '2099-01-01T00:00:00Z', ch: 'sms' })
const pending = (over: Record<string, unknown> = {}) => ({ id: 'dec-1', business_id: B, status: 'pending', domain: 'supply', requires_stepup: false, title: 'Bidfood order', created_at: '2026-12-21T00:00:00Z', amount_cents: 12_000, ...over })

beforeEach(() => { h.asked.length = 0 })

describe('PARITY-12 P4 · AN UNVERIFIED SENDER GETS NOTHING', () => {
  it('an unknown number gets no reply and never reaches Ask', async () => {
    seed()
    const r = await handleOwnerMessage({ channel: 'sms', from: '+61499999999', text: 'What did I take today?' })
    expect(r).toEqual({ reply: null, handled: 'ignored' })
    expect(h.asked).toHaveLength(0)
  })
  it('the owner\'s number BEFORE it was verified gets nothing (a typed number is not proof)', async () => {
    seed({ config: { sms: { on: true, phone: OWNER_PHONE, verified_at: null } } })
    const r = await handleOwnerMessage({ channel: 'sms', from: OWNER_PHONE, text: 'What did I take today?' })
    expect(r.reply).toBeNull()
    expect(h.asked).toHaveLength(0)
  })
  it('an email from the owner\'s address that FAILED authentication gets nothing (From is forgeable)', async () => {
    seed()
    const r = await handleOwnerMessage({ channel: 'email', from: 'Owner <owner@sip.test>', text: 'Takings?', authenticated: false })
    expect(r.reply).toBeNull()
    expect(h.asked).toHaveLength(0)
  })
  it('a number linked to TWO businesses is ambiguous → nothing, never a guess', async () => {
    seed({ second: true })
    const r = await handleOwnerMessage({ channel: 'sms', from: OWNER_PHONE, text: 'Takings?' })
    expect(r).toEqual({ reply: null, handled: 'ambiguous' })
  })
  it('a guessed approval code from a stranger changes nothing', async () => {
    seed({ config: { codes: [code('dec-1')] }, actions: [pending()] })
    const r = await handleOwnerMessage({ channel: 'sms', from: '+61499999999', text: 'YES 4821' })
    expect(r.reply).toBeNull()
    expect(h.db.tables.aria_autopilot_actions[0].status).toBe('pending')
  })
})

describe('PARITY-12 P4 · the verified owner', () => {
  it('a question runs Ask (text lane) and the conversation is remembered for the next text', async () => {
    seed()
    const r = await handleOwnerMessage({ channel: 'sms', from: '0400 111 222', text: 'What did I take today?' })
    expect(r).toMatchObject({ handled: 'asked', reply: 'You took $1,234.00 today.' })
    expect(normalisePrefs(h.db.tables.agent_settings[0].config).threads.sms).toBe('conv-1')
  })
  it('an authenticated email from the sign-in address is answered', async () => {
    seed()
    const r = await handleOwnerMessage({ channel: 'email', from: 'Owner <OWNER@sip.test>', text: 'Takings?', authenticated: true })
    expect(r.handled).toBe('asked')
  })
  it('YES <code> approves the decision ONCE; the same code again is refused', async () => {
    seed({ config: { codes: [code('dec-1')] }, actions: [pending()] })
    const r = await handleOwnerMessage({ channel: 'sms', from: OWNER_PHONE, text: 'yes 4821' })
    expect(r.handled).toBe('approved')
    expect(h.db.tables.aria_autopilot_actions[0]).toMatchObject({ status: 'approved', resolved_by: 'u1' })
    const again = await handleOwnerMessage({ channel: 'sms', from: OWNER_PHONE, text: 'YES 4821' })
    expect(again.handled).toBe('code_rejected')
  })
  it('NO <code> declines', async () => {
    seed({ config: { codes: [code('dec-1', '1111')] }, actions: [pending()] })
    expect((await handleOwnerMessage({ channel: 'sms', from: OWNER_PHONE, text: 'No 1111' })).handled).toBe('declined')
    expect(h.db.tables.aria_autopilot_actions[0].status).toBe('rejected')
  })
  it('a MONEY decision cannot be approved by text (R1: needs a step-up)', async () => {
    seed({ config: { codes: [code('dec-1')] }, actions: [pending({ domain: 'money' })] })
    const r = await handleOwnerMessage({ channel: 'sms', from: OWNER_PHONE, text: 'YES 4821' })
    expect(r.handled).toBe('code_rejected')
    expect(h.db.tables.aria_autopilot_actions[0].status).toBe('pending')
  })
  it('a bare "yes" is never a confirmation, and never reaches Ask\'s confirm lane', async () => {
    seed({ config: { codes: [code('dec-1')] }, actions: [pending()] })
    const r = await handleOwnerMessage({ channel: 'sms', from: OWNER_PHONE, text: 'yes' })
    expect(r.handled).toBe('code_rejected')
    expect(h.asked).toHaveLength(0)
    expect(h.db.tables.aria_autopilot_actions[0].status).toBe('pending')
  })
  it('pure matcher: WhatsApp needs its own verified number', () => {
    const p = normalisePrefs({ sms: { on: true, phone: OWNER_PHONE, verified_at: 'x' } })
    expect(senderMatches('sms', OWNER_PHONE, p, null)).toBe(true)
    expect(senderMatches('whatsapp', OWNER_PHONE, p, null)).toBe(false)
  })
})
