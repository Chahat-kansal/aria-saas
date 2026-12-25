import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { nextConsent } from './next-consent'
const seen = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>> }))
const client = vi.hoisted(() => ({ from: (t: string) => { const q: any = {}; let ins = false; for (const k of ['select', 'eq', 'ilike', 'is', 'limit', 'update']) q[k] = () => q
  q.insert = (r: Record<string, unknown>) => { ins = true; if (t === 'pos_customers') seen.rows.push(r); return q }
  const ans = async () => ({ data: ins ? { id: 'c1' } : t === 'pos_loyalty_config' ? { public_enrol_enabled: true } : null, error: null })
  q.single = ans; q.maybeSingle = ans; q.then = (f: any, r: any) => ans().then(f, r); return q } }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: client }))
vi.mock('@/lib/supabase-fresh', () => ({ createClient: () => client }))
vi.mock('@/lib/aria/resolve-business', () => ({ resolveBusinessId: async () => 'b1' }))
vi.mock('@/lib/security/rate-limit', () => ({ rateLimit: async () => ({ allowed: true }), clientIp: () => 'x', tooManyRequests: () => null }))
vi.mock('@/lib/security/turnstile', () => ({ requireTurnstile: async () => null }))
vi.mock('@/lib/aria/customer-pii', () => ({ encryptCustomerPII: () => ({}), decryptCustomerPII: (r: unknown) => r }))
vi.mock('@/lib/loyalty/link-identity', () => ({ linkLoyaltyIdentity: async () => ({ reason: 'linked' }) }))
const { POST } = await import('@/app/api/public/loyalty/[business_id]/enrol/route')
const { linkOrCreateMembership } = await import('./membership')
const join = (extra: object) => POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ name: 'Jo', phone: '0400000000', email: 'jo@x.au', ...extra }) }), { params: { business_id: 'b1' } })
beforeEach(() => { seen.rows = [] })
describe('CONSENT-2 joining rewards is not agreeing to marketing', () => {
  it('no tick, or an old page that sends no answer: every channel is off and nothing is stamped', async () => {
    for (const x of [{}, { offers_ok: false }, { offers_ok: 'yes' }]) await join(x)
    expect(seen.rows).toHaveLength(3)
    for (const r of seen.rows) expect(r).toMatchObject({ marketing_consent: false, sms_consent: false, email_consent: false, consent_captured_at: null, consent_source: null })
  })
  it('a tick turns it on, with when and where', async () => {
    await join({ offers_ok: true })
    expect(seen.rows[0]).toMatchObject({ marketing_consent: true, sms_consent: true, email_consent: true, consent_source: 'online' })
    expect(seen.rows[0].consent_captured_at).toBeTruthy()
  })
  it('a membership made by signing in or ordering starts with marketing off', async () => {
    await linkOrCreateMembership('i1', 'b1', { email: 'jo@x.au', phone: '0400000000' }, 'Jo')
    expect(seen.rows[0]).toMatchObject({ marketing_consent: false, sms_consent: false, email_consent: false })
  })
  it('the box starts empty and the page no longer says joining means agreeing', () => {
    const s = readFileSync('src/app/loyalty/[business_id]/page.tsx', 'utf8')
    expect(s).toContain('[offersOk, setOffersOk] = useState(false)'); expect(s).not.toContain('By joining you agree')
  })
  it('switching on one way of sending later really turns offers on, and offers off stops both', () => {
    expect(nextConsent({}, 'sms_consent')).toEqual({ marketing_consent: true, sms_consent: true, email_consent: false })
    expect(nextConsent({ marketing_consent: true, sms_consent: true }, 'sms_consent')).toEqual({ marketing_consent: false, sms_consent: false, email_consent: false })
    expect(nextConsent({ marketing_consent: true, sms_consent: true, email_consent: true }, 'marketing_consent')).toEqual({ marketing_consent: false, sms_consent: false, email_consent: false })
    expect(readFileSync('src/app/api/public/cx/[slug]/me/route.ts', 'utf8')).toMatch(/patch\.email_consent === true\) Object\.assign\(patch, \{ marketing_consent: true/)
  })
})
