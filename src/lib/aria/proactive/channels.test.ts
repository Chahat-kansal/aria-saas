import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeTestDb, type TestDb } from './test-db'

const h = vi.hoisted(() => ({
  db: null as unknown as TestDb,
  push: [] as unknown[], sms: [] as Array<[string, string]>, email: [] as unknown[], wa: [] as unknown[],
  pushStatus: 'sent' as string,
}))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t), auth: { admin: { getUserById: async () => ({ data: { user: { email: 'owner@sip.test' } } }) } } } }))
vi.mock('@/lib/push/notifyOwner', () => ({ notifyOwner: async (p: unknown) => { h.push.push(p); return { status: h.pushStatus } } }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async (to: string, body: string) => { h.sms.push([to, body]); return { ok: true } }, normalisePhone: (p: string) => (/^\+?\d{9,12}$/.test(p.replace(/\s/g, '')) ? '+61' + p.replace(/\D/g, '').replace(/^0|^61/, '') : null) }))
vi.mock('@/lib/external-apis', () => ({ sendEmail: async (p: unknown) => { h.email.push(p); return true } }))
vi.mock('@/lib/whatsapp', () => ({ sendWhatsApp: async (...a: unknown[]) => { h.wa.push(a); return { ok: true, status: 'sent' } }, whatsappConfigured: () => false }))

const { deliverToOwner, inQuietHours, normalisePrefs, hashCode, finishPhoneVerify } = await import('./channels')

const B = 'biz-1'
const MEL = 'Australia/Melbourne'
const DAY = new Date('2026-12-21T01:00:00Z')   // 12pm Melbourne
const NIGHT = new Date('2026-12-21T13:00:00Z') // 12am Melbourne

function seed(config: Record<string, unknown>) {
  h.db = makeTestDb({
    businesses: [{ id: B, timezone: MEL, email: 'shop@sip.test', user_id: 'u1', name: 'Sip' }],
    agent_settings: [{ business_id: B, agent_type: 'owner_channels', enabled: false, config }],
    owner_notifications: [],
  }, { owner_notifications: [['subject_type', 'subject_id', 'reason']] })
}
const args = (over: Record<string, unknown> = {}) => ({
  businessId: B, kind: 'nudge' as const, subjectKey: 'dec-1', subjectType: 'decision' as const, reason: 'decision_waiting' as const,
  title: 'Bidfood order', body: 'Bidfood order ($120.00)', short: 'Aria: Bidfood order ($120.00).', url: '/owner/sip/decisions', ...over,
})
const verified = { on: true, phone: '+61400000000', verified_at: '2026-12-20T00:00:00Z' }

beforeEach(() => { h.push.length = 0; h.sms.length = 0; h.email.length = 0; h.wa.length = 0; h.pushStatus = 'sent' })

describe('PARITY-12 P3 · QUIET HOURS (venue clock)', () => {
  it('9pm–7am crosses midnight; noon is not quiet, midnight is', () => {
    expect(inQuietHours({ start: 21, end: 7 }, MEL, DAY)).toBe(false)
    expect(inQuietHours({ start: 21, end: 7 }, MEL, NIGHT)).toBe(true)
    expect(inQuietHours({ start: 13, end: 15 }, MEL, new Date('2026-12-21T03:30:00Z'))).toBe(true) // 2:30pm
    expect(inQuietHours({ start: 0, end: 0 }, MEL, NIGHT)).toBe(false)
  })
  it('inside quiet hours NOTHING is sent and NOTHING is claimed — the next tick delivers it', async () => {
    seed({ sms: verified })
    const r = await deliverToOwner(args(), { now: NIGHT })
    expect(r.held_quiet).toBe(true)
    expect([h.push.length, h.sms.length, h.email.length]).toEqual([0, 0, 0])
    expect(h.db.tables.owner_notifications).toHaveLength(0)
  })
})

describe('PARITY-12 P3 · per-channel opt-in', () => {
  it('a verified SMS number gets the nudge, with a one-time approve code; the code is stored HASHED', async () => {
    seed({ sms: verified })
    const r = await deliverToOwner(args({ approvableDecisionId: 'dec-1' }), { now: DAY })
    expect(h.sms).toHaveLength(1)
    expect(h.sms[0][1]).toMatch(/Reply YES \d{4} to approve or NO \d{4} to decline/)
    const stored = normalisePrefs(h.db.tables.agent_settings[0].config)
    expect(stored.codes).toHaveLength(1)
    expect(stored.codes[0].h).toBe(hashCode(B, r.code!))
    expect(JSON.stringify(h.db.tables.agent_settings[0].config)).not.toContain('"' + r.code + '"')
  })
  it('an UNVERIFIED number gets nothing, even if switched on', async () => {
    seed({ sms: { on: true, phone: '+61400000000', verified_at: null } })
    await deliverToOwner(args({ approvableDecisionId: 'dec-1' }), { now: DAY })
    expect(h.sms).toHaveLength(0)
  })
  it('the kind switched off sends nothing', async () => {
    seed({ nudges: { on: false }, sms: verified })
    await deliverToOwner(args(), { now: DAY })
    expect([h.push.length, h.sms.length]).toEqual([0, 0])
  })
  it('push off: no push is sent, but the ledger is claimed so SMS goes ONCE; a second call is deduped', async () => {
    seed({ push: { on: false }, sms: verified })
    await deliverToOwner(args(), { now: DAY })
    const again = await deliverToOwner(args(), { now: DAY })
    expect(h.push).toHaveLength(0)
    expect(h.sms).toHaveLength(1)
    expect(again.deduped).toBe(true)
  })
  it('push already sent for this message (deduped) → no other channel sends either', async () => {
    seed({ sms: verified })
    h.pushStatus = 'deduped'
    const r = await deliverToOwner(args(), { now: DAY })
    expect(r.deduped).toBe(true)
    expect(h.sms).toHaveLength(0)
  })
  it('a brief goes by email to the owner\'s sign-in address', async () => {
    seed({})
    await deliverToOwner(args({ kind: 'brief', subjectType: 'job', reason: 'job_done', subjectKey: 'k-brief' }), { now: DAY })
    expect(h.email).toHaveLength(1)
    expect(JSON.stringify(h.email[0])).toContain('owner@sip.test')
  })
})

describe('PARITY-12 P3 · linking a phone', () => {
  it('a wrong code fails and counts; the right code links the number', async () => {
    seed({ pending_verify: { ch: 'sms', phone: '+61411111111', h: hashCode(B, '123456'), exp: '2099-01-01T00:00:00Z', tries: 0 } })
    expect((await finishPhoneVerify(B, '000000')).ok).toBe(false)
    expect(normalisePrefs(h.db.tables.agent_settings[0].config).pending_verify?.tries).toBe(1)
    expect((await finishPhoneVerify(B, '123456')).ok).toBe(true)
    expect(normalisePrefs(h.db.tables.agent_settings[0].config).sms).toMatchObject({ on: true, phone: '+61411111111' })
  })
})
