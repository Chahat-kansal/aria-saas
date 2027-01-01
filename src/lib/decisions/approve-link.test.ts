import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'
import { makeTestDb, type TestDb } from '@/lib/aria/proactive/test-db'

const h = vi.hoisted(() => ({ db: null as unknown as TestDb, sms: [] as string[], email: [] as string[] }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t), auth: { admin: { getUserById: async () => ({ data: { user: { email: 'o@sip.test' } } }) } } } }))
vi.mock('@/lib/moat/recordEvent', () => ({ recordEvent: async () => undefined }))
vi.mock('@/lib/owner-app/decisions', () => ({ auditDecisionAction: async () => undefined }))
vi.mock('@/lib/push/notifyOwner', () => ({ notifyOwner: async () => ({ status: 'sent' }) }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async (_: string, t: string) => { h.sms.push(t); return { ok: true } }, normalisePhone: (p: string) => p }))
vi.mock('@/lib/external-apis', () => ({ sendEmail: async (m: { html: string }) => { h.email.push(m.html); return true } }))
vi.mock('@/lib/whatsapp', () => ({ sendWhatsApp: async () => ({ ok: true, status: 'sent' }), whatsappConfigured: () => false }))
import { approveFrom, lookAt, makeApproveToken } from './approve-link'
import { sendApproveLinks } from './send-links'
import { needsSignIn } from './link-rule'
import { normalisePrefs } from '@/lib/aria/proactive/channels'

const ID = '22222222-2222-4222-8222-222222222222', NOW = new Date('2027-01-02T01:00:00Z') // noon in Melbourne
const row = (o: Record<string, unknown> = {}) => ({ id: ID, business_id: 'b1', status: 'pending', domain: 'supply', kind: 'purchase_order', action_type: null, title: 'Order milk from Riverina', description: 'Two crates', amount_cents: 84000, requires_stepup: false, expires_at: null, action_data: { rows: [{ name: 'Milk 2L', qty: 24 }] }, created_at: '2027-01-02T00:00:00Z', ...o })
const seed = (o: Record<string, unknown> = {}, config: Record<string, unknown> = { approve_links: { on: true } }) => { h.db = makeTestDb({ aria_autopilot_actions: [row(o)], businesses: [{ id: 'b1', user_id: 'u1', name: 'Sip', slug: 'sip', timezone: 'Australia/Melbourne' }], agent_settings: [{ business_id: 'b1', agent_type: 'owner_channels', config }], owner_notifications: [] }, { owner_notifications: [['subject_type', 'subject_id', 'reason']] }); return h.db.tables.aria_autopilot_actions[0] }
beforeEach(() => { process.env.MANAGER_TOKEN_SECRET = 'test-secret'; h.sms.length = h.email.length = 0 })

describe('M188 — approve from a link', () => {
  it('opening it shows exactly what will happen and changes nothing; the press approves, once', async () => {
    const r = seed(), t = makeApproveToken(row(), NOW)
    expect(await lookAt(t, NOW)).toEqual({ state: 'waiting', shop: 'Sip', title: 'Order milk from Riverina', detail: 'Two crates', amount_cents: 84000, lines: ['Milk 2L, 24'], on_yes: 'Approving records your yes. You still do it yourself.' })
    expect(r.status).toBe('pending')
    expect(await approveFrom(t, NOW)).toBe('approved')
    expect([r.status, r.resolved_by, r.outcome_note]).toEqual(['approved', 'u1', 'Approved from a link'])
    expect(await approveFrom(t, NOW)).toBe('answered')
  })
  it('two hours, one decision, and only what the owner was told', async () => {
    const r = seed(), t = makeApproveToken(row(), NOW), later = (min: number) => new Date(NOW.getTime() + min * 60_000)
    expect(await approveFrom(t, later(121))).toBe('over')
    for (const change of [{ amount_cents: 840000 }, { title: 'Order milk from Someone Else' }, { action_data: { rows: [] } }]) { seed(change); expect(await approveFrom(t, NOW), JSON.stringify(change)).toBe('over') }
    seed(); const raw = Buffer.from(t, 'base64url'); raw[18] ^= 1; expect(await approveFrom(raw.toString('base64url'), NOW)).toBe('over')
    expect(await approveFrom('x'.repeat(70), NOW)).toBe('over')
    expect(r.status).toBe('pending')
  })
  it('off until the owner turns it on, and turning it off stops links already sent', async () => {
    expect(normalisePrefs({}).approve_links.on).toBe(false)
    const t = makeApproveToken(row(), NOW), r = seed({}, {}); expect(await approveFrom(t, NOW)).toBe('over'); expect(r.status).toBe('pending')
  })
  it.each([{ domain: 'money' }, { requires_stepup: true }, { kind: 'supplier_bank_change' }, { kind: 'pay_run' }, { kind: 'price_adjustment' }, { kind: 'connector_write' }, { kind: 'refund_owed' }, { action_data: { hypothesis_id: 'x' } }, { description: 'New BSB 063-000' }, { domain: null }])('asks for sign-in: %j', async o => {
    const r = seed(o); expect(needsSignIn(r)).toBe(true); expect(await approveFrom(makeApproveToken(r, NOW), NOW)).toBe('sign_in'); expect(r.status).toBe('pending')
  })
  it('one text with one link for one thing, never twice, never for money, never at night', async () => {
    Object.assign(process.env, { CLICKSEND_USERNAME: 'x', CLICKSEND_API_KEY: 'x', NEXT_PUBLIC_APP_URL: 'https://a.test' })
    const config = { approve_links: { on: true }, sms: { on: true, phone: '+61400000000', verified_at: '2026-01-01' } }
    seed({}, config); h.db.tables.aria_autopilot_actions.push(row({ id: ID.replace(/2/g, '3'), domain: 'money' }))
    expect((await sendApproveLinks('b1', new Date('2027-01-02T13:00:00Z'))).size).toBe(0) // midnight
    expect([...(await sendApproveLinks('b1', NOW))]).toEqual([ID])
    await sendApproveLinks('b1', NOW)
    expect(h.sms).toHaveLength(1); expect(h.email).toHaveLength(0)
    expect(h.sms[0]).toMatch(/^Aria: Order milk from Riverina \(\$840\.00\)\. See it and approve, for 2 hours: https:\/\/a\.test\/approve#[\w-]{70}$/)
    expect(await approveFrom(h.sms[0].split('#')[1], NOW)).toBe('approved')
    seed({}, { ...config, approve_links: { on: false } }); h.sms.length = 0
    await sendApproveLinks('b1', NOW); expect(h.sms).toHaveLength(0)
  })
  it('the page and the route: nothing happens without a press', () => {
    const route = readFileSync('src/app/api/public/approve-link/route.ts', 'utf8'), page = readFileSync('src/app/approve/ApproveLink.tsx', 'utf8')
    expect(route).not.toMatch(/export const GET/); expect(route).toContain('p.data.press === true ?')
    expect(page.match(/ask\(\w+, true\)/g)).toHaveLength(1); expect(page).toContain('onClick={() => void press()}')
    expect(page).toContain("window.location.hash.slice(1)") // after the #, so it is never in a request for the page
  })
})
