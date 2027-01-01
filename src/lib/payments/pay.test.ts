import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

type Row = Record<string, unknown>
const h = vi.hoisted(() => ({ t: {} as Record<string, Array<Record<string, unknown>>>, docs: {} as Record<string, unknown>, fail: '', stripe: [] as Array<[string, unknown, unknown?]>, pages: {} as Record<string, { status: string; url: string }>, cards: [] as Array<Record<string, unknown>>, n: 0 }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  let rows = [...(h.t[t] ?? [])], set: Row | null = null, one = false; const q: Record<string, unknown> = {}
  Object.assign(q, { select: () => q, order: () => q, limit: () => q, eq: (k: string, v: unknown) => { rows = rows.filter(r => r[k] === v); return q }, in: (k: string, v: unknown[]) => { rows = rows.filter(r => v.includes(r[k])); return q }, not: (k: string) => { rows = rows.filter(r => r[k] != null); return q },
    update: (v: Row) => { set = v; return q }, insert: (v: Row) => { (h.t[t] ??= []).push(v); return q }, maybeSingle: () => { one = true; return q },
    then: (ok: (x: unknown) => unknown) => { if (h.fail === t + (set ? ':update' : '')) return Promise.resolve({ data: null, error: { message: 'down' } }).then(ok); if (set) for (const r of rows) Object.assign(r, set); return Promise.resolve({ data: one ? rows[0] ?? null : rows, error: null }).then(ok) } })
  return q
} } }))
vi.mock('@/lib/inbox/store', () => ({ loadDoc: async (b: string, t: string) => ({ config: h.docs[b + t] ?? null, updatedAt: null }), mutateDoc: async (b: string, t: string, n: (r: unknown) => unknown, f: (d: unknown) => { doc: unknown; result?: unknown }) => { const r = f(n(h.docs[b + t] ?? null)); h.docs[b + t] = JSON.parse(JSON.stringify(r.doc)); return r } }))
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: async (d: Row) => { h.cards.push(d); return 'card' } }))
vi.mock('stripe', () => ({ default: class { checkout = { sessions: {
  create: async (p: Row, o: { idempotencyKey: string; stripeAccount: string }) => { h.stripe.push(['create', p, o.stripeAccount]); const id = 'cs_' + String(++h.n).padStart(8, '0'); h.pages[id] = { status: 'open', url: 'https://checkout.stripe.com/' + id }; return { id, ...h.pages[id] } },
  retrieve: async (id: string) => h.pages[id], expire: async (id: string) => { h.stripe.push(['expire', id]); h.pages[id].status = 'expired' },
} } } }))
vi.mock('./shop-stripe', async o => ({ ...(await o<object>()), shopAccount: async () => (h.t.pos_outlets[0] ? { ok: true, account: 'acct_1' } : { ok: false, why: 'Your Stripe account is not connected, so customers cannot pay you by card.' }) }))
import { makePayLink, payLinks, payReady, payUrl, settlePayment, startInvoicePayment, startLinkPayment, turnOffLink } from './pay'

const B = '11111111-1111-4111-8111-111111111111', I = '22222222-2222-4222-8222-222222222222', now = new Date('2027-01-01T01:00:00Z')
const inv = () => h.t.invoices[0]
const pi = (o: Row = {}) => ({ id: 'pi_1', status: 'succeeded', currency: 'aud', amount_received: 11050, metadata: { kind: 'invoice_payment', business_id: B, invoice_id: I }, ...o }) as never
beforeEach(() => {
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'; process.env.STRIPE_WEBHOOK_SECRET_ORDERS = 'whsec_x'; process.env.MANAGER_TOKEN_SECRET = 'test-secret'
  Object.assign(h, { docs: {}, fail: '', stripe: [], pages: {}, cards: [], n: 0, t: { invoices: [{ id: I, business_id: B, invoice_number: 'INV-7', status: 'overdue', total: 110.5, currency: 'AUD', signature_token: 'tok', paid_at: null }], pos_outlets: [{ business_id: B, stripe_account_id: 'acct_1', is_default: true }], businesses: [{ id: B, name: 'Sip' }], activity_log: [] } })
})

describe('starting a payment', () => {
  it('sends the exact amount to the business’s own account, and marks nothing', async () => {
    expect(await startInvoicePayment(I, 'tok', now)).toEqual({ url: 'https://checkout.stripe.com/cs_00000001' })
    const p = h.stripe[0][1] as Record<string, never>
    expect(p).toMatchObject({ mode: 'payment', line_items: [{ price_data: { currency: 'aud', unit_amount: 11050 } }], payment_intent_data: { metadata: { invoice_id: I } } })
    expect(h.stripe[0][2]).toBe('acct_1'); expect(JSON.stringify(p)).not.toContain('transfer_data') // made on the shop's account, never through Aria's
    expect(p.metadata).toBeUndefined() // the subscription webhook reads page metadata
    expect(inv().status).toBe('overdue')
  })
  it('a second tap gets the same page; a changed amount closes the old one', async () => {
    const a = await startInvoicePayment(I, 'tok', now); expect(await startInvoicePayment(I, 'tok', now)).toEqual(a); expect(h.stripe).toHaveLength(1)
    inv().total = 90; await startInvoicePayment(I, 'tok', now); expect(h.stripe.map(s => s[0])).toEqual(['create', 'expire', 'create'])
  })
  it('a wrong link, a paid or cancelled invoice, and a page just paid all refuse', async () => {
    expect(await startInvoicePayment(I, 'nope', now)).toMatchObject({ status: 404 })
    await startInvoicePayment(I, 'tok', now); h.pages.cs_00000001.status = 'complete'; expect(await startInvoicePayment(I, 'tok', now)).toMatchObject({ status: 409 })
    for (const s of ['paid', 'void', 'draft']) { inv().status = s; expect(await startInvoicePayment(I, 'tok', now)).toMatchObject({ status: 409 }) }
  })
  it('says plainly when Stripe is not connected, and never uses Aria’s account instead', async () => {
    h.t.pos_outlets = []; const r = await payReady(B); expect(r.ok || r.why).toContain('Your Stripe account is not connected')
    expect(await startInvoicePayment(I, 'tok', now)).toMatchObject({ status: 409 }); expect(await makePayLink(B, 'Cake', 50)).toContain('not connected'); expect(h.stripe).toEqual([])
  })
})
describe('Stripe says it was paid', () => {
  it('marks the invoice paid once, however often the message comes', async () => {
    expect(await settlePayment(pi(), now)).toBe('paid'); expect(inv()).toMatchObject({ status: 'paid', paid_at: now.toISOString() })
    expect(await settlePayment(pi())).toBe('already'); expect(h.t.activity_log).toHaveLength(1); expect(h.cards).toEqual([])
  })
  it('a wrong amount or currency marks nothing and tells the owner', async () => {
    expect(await settlePayment(pi({ amount_received: 11049 }))).toBe('check'); expect(await settlePayment(pi({ id: 'pi_2', currency: 'usd' }))).toBe('check')
    expect(inv().status).toBe('overdue'); expect(h.cards).toHaveLength(2); expect(h.cards[0].subtitle).toContain('has not been marked as paid')
  })
  it('a second payment for a paid invoice is a card to refund it, told once', async () => {
    await settlePayment(pi()); expect(await settlePayment(pi({ id: 'pi_2' }))).toBe('check'); expect(await settlePayment(pi({ id: 'pi_2' }))).toBe('already'); expect(h.cards).toHaveLength(1)
  })
  it('a failed save throws so Stripe sends it again, and the second try finishes', async () => {
    h.fail = 'invoices:update'; await expect(settlePayment(pi(), now)).rejects.toThrow(); expect(inv().status).toBe('overdue')
    h.fail = ''; expect(await settlePayment(pi(), new Date())).toBe('paid'); expect(inv().paid_at).toBe(now.toISOString())
  })
  it('marked paid in cash between the two tries: still told', async () => {
    h.fail = 'invoices:update'; await expect(settlePayment(pi(), now)).rejects.toThrow(); h.fail = ''; Object.assign(inv(), { status: 'paid', paid_at: '2027-01-01T02:00:00Z' })
    expect(await settlePayment(pi())).toBe('check'); expect(h.cards).toHaveLength(1)
  })
  it('a payment that has not succeeded, or is somebody else’s, is ignored', async () => { expect(await settlePayment(pi({ status: 'processing' }))).toBe('ignored'); expect(await settlePayment(pi({ metadata: { kind: 'online_order' } }))).toBe('ignored') })
})
it('a payment link: made, paid once, and dead when turned off', async () => {
  const l = await makePayLink(B, 'Cake deposit', 50); if (typeof l === 'string') throw new Error(l)
  const token = payUrl(B, l.id).split('/pay/')[1]; expect(await startLinkPayment(token, now)).toHaveProperty('url'); expect(await startLinkPayment(token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A'))).toMatchObject({ status: 404 })
  const paid = pi({ id: 'pi_9', amount_received: 5000, metadata: { kind: 'payment_link', business_id: B, link_id: l.id } })
  expect(await settlePayment(paid)).toBe('paid'); expect(await settlePayment(paid)).toBe('already'); expect((await payLinks(B))[0].state).toBe('paid'); expect(await startLinkPayment(token)).toMatchObject({ status: 409 })
  const two = await makePayLink(B, 'Other', 20); if (typeof two === 'string') throw new Error(two)
  await startLinkPayment(payUrl(B, two.id).split('/pay/')[1]); expect(await turnOffLink(B, two.id)).toBe(true); expect(h.stripe.at(-1)?.[0]).toBe('expire')
  expect(await makePayLink(B, 'Free', 0)).toContain('Type an amount'); expect(await makePayLink(B, ' ', 5)).toContain('what the payment is for')
})
it('only the signed webhook can settle, after the signature is checked', () => {
  for (const d of ['stripe-orders', 'stripe-connect']) { const s = readFileSync(`src/app/api/webhooks/${d}/route.ts`, 'utf8'); expect(s.indexOf('constructEvent(')).toBeGreaterThan(0); expect(s.indexOf('constructEvent(')).toBeLessThan(s.indexOf('paymentArrived(event)')) }
  for (const f of ['src/app/api/invoices/public/[id]/pay/route.ts', 'src/app/api/public/pay/route.ts', 'src/app/pay/[token]/page.tsx', 'src/app/api/payments/links/route.ts']) expect(readFileSync(f, 'utf8')).not.toContain('settlePayment')
})
