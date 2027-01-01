/** MS-BOOK (M198) — a booking deposit: agreed to, paid once and exactly, off the bill once, and back to the card only when it should be. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, cards: [] as Array<Record<string, unknown>>, mails: [] as unknown[], made: [] as Array<[Record<string, unknown>, string]>, sent: [] as Array<[number, string]>, refuse: '' as string, connected: true, page: 'open', back: [] as Array<{ id: string; cents: number; live: boolean; aria: boolean }> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))
vi.mock('@/lib/aria/brain', () => ({ logActivity: async () => {}, ariaObserve: async () => {} }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => 'o1', adjustOutletStock: async () => 3 }))
vi.mock('@/lib/inventory/record-sale-movement', () => ({ recordSaleMovements: async () => {}, VOID_MOVEMENT_TYPE: 'void' }))
vi.mock('@/lib/loyalty/reverseEarnOnSale', () => ({ reverseEarnOnSale: async () => {} }))
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: async (d: Record<string, unknown>) => { h.cards.push(d); h.db.tables.aria_autopilot_actions.push({ id: 'c' + h.cards.length, business_id: d.business_id, kind: d.kind, action_data: d.payload }); return 'card' } }))
vi.mock('@/lib/booking/guest-email', () => ({ sendConfirmationEmail: async (m: unknown) => { h.mails.push(m); return true }, sendCancellationEmail: async () => true }))
vi.mock('stripe', () => ({ default: class { checkout = { sessions: { create: async (p: Record<string, unknown>, o: { stripeAccount: string }) => { h.made.push([p, o.stripeAccount]); if (h.refuse === 'page') throw new Error('no'); return { id: 'cs_00000001', url: 'https://checkout.stripe.com/x' } }, retrieve: async () => ({ status: h.page, url: 'https://checkout.stripe.com/x' }), expire: async () => { h.page = 'expired' } } } } }))
vi.mock('@/lib/payments/shop-stripe', async o => ({ ...(await o<object>()), shopAccount: async () => (h.connected ? { ok: true, account: 'acct_shop' } : { ok: false, why: 'Your Stripe account is not connected' }), refundsOf: async () => h.back, findPayment: async (_b: string, id: string) => ({ pi: { id }, account: 'acct_shop' }), sendBack: async (_f: unknown, cents: number, key: string) => { if (h.refuse) throw Object.assign(new Error('x'), { type: h.refuse }); h.sent.push([cents, key]) } }))
import { createSale } from '@/lib/pos/create-sale'
import { tendersOf } from '@/lib/pos/refund-math'
import { voidSale } from '@/lib/pos/void-sale'
import { askFor, calledOff, depositFor, depositsOwed, giveUp, guestView, mayMove, payAgain, readBackDeposit, refundDeposit, settleDeposit } from './deposit-pay'
import { changeDeposits, codeFor, findDeposit, heldOn, holdEnded, keptDeposits, loadDeposits, spendDeposit } from './deposit-store'
import { depositCents, HOLD_MIN, normaliseDeposits, ruleWords } from './deposit-rules'
import { noShowDates } from './no-show'

const B = '11111111-1111-4111-8111-111111111111', K = '22222222-2222-4222-8222-222222222222', now = new Date('2027-01-01T01:00:00Z')
const row = () => h.db.tables.bookings[0], dep = async () => (await loadDeposits(B)).deposits[K], code = codeFor(K)
const pi = (o: Record<string, unknown> = {}) => ({ id: 'pi_1', status: 'succeeded', currency: 'aud', amount_received: 8000, metadata: { kind: 'booking_deposit', business_id: B, booking_id: K }, ...o }) as never
const ask = () => askFor(B, { id: K, token: 'tok-12345678', name: 'Sip' }, { cents: 8000, rule: 'the words', refund_hours: 24 }, now), paid = async () => { await ask(); expect(await settleDeposit(pi(), now)).toBe('paid') }
const pay = (n: number, total: number, off: number, rest = total - off) => createSale(h.db.client as never, { businessId: B, userId: 'u', paymentMethod: rest > 0 ? 'split' : 'booking_deposit', splitPayments: [{ method: 'booking_deposit', amount: off, reference: code }, ...(rest > 0 ? [{ method: 'card', amount: rest }] : [])], splitCard: rest, splitCash: 0, giftCard: { code, amount: off }, subtotal: total, totalAmount: total, taxAmount: 1, idempotencyKey: 'sale-' + n, items: [{ product_id: 'custom-1', product_name: 'Lunch', quantity: 1, unit_price: total, line_total: total }] } as never)
beforeEach(async () => {
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'; Object.assign(h, { cards: [], mails: [], made: [], sent: [], refuse: '', connected: true, page: 'open', back: [] })
  h.db = memoryDb({ agent_settings: [], aria_autopilot_actions: [], pos_sales: [], pos_sale_items: [], pos_sale_payments: [], pos_products: [], pos_cash_sessions: [], pos_customer_transactions: [], businesses: [{ id: B, name: 'Sip' }],
    bookings: [{ id: K, business_id: B, status: 'confirmed', booking_token: 'tok-12345678', booking_date: '2027-01-10', booking_time: '19:00:00', party_size: 8, customer_name: 'Kim', customer_email: 'kim@x.test', customer_phone: null, source: 'public_form', created_at: now.toISOString(), deposit_amount: null, deposit_paid: false, stripe_payment_intent_id: null, cancellation_reason: null, businesses: { name: 'Sip', slug: 'sip', booking_link_slug: 'sip', timezone: 'Australia/Melbourne' } }] }, { pos_sales: [['business_id', 'idempotency_key']] })
  await changeDeposits(B, d => ({ doc: normaliseDeposits({ ...d, mode: 'groups', per_person_cents: 1000, over: 6, refund_hours: 24 }) }))
})

describe('asking', () => {
  it('only for groups over the number, and never without the shop’s own Stripe', async () => {
    expect(await depositFor(B, 6, 'Sip')).toBeNull(); expect(await depositFor(B, 7, 'Sip')).toMatchObject({ cents: 7000 }); h.connected = false; expect(await depositFor(B, 7, 'Sip')).toBeNull()
    expect(depositCents({ mode: 'everyone', per_person_cents: 500, over: 6 }, 2)).toBe(1000); expect(depositCents({ mode: 'off', per_person_cents: 500, over: 6 }, 9)).toBe(0)
  })
  it('the words say how much, when it goes back and when it does not', () => { const w = ruleWords(7000, 48, 'Sip'); for (const x of ['A$70.00', 'off your bill', 'at least 2 days before', 'Sip keeps it', 'If Sip cancels']) expect(w).toContain(x) })
  it('the booking waits, the page is on the shop’s own account, and a page that will not open gives the table back', async () => {
    expect(await ask()).toEqual({ url: 'https://checkout.stripe.com/x' }); expect(row()).toMatchObject({ status: 'pending', deposit_amount: 80, deposit_paid: false }); expect(h.made[0][1]).toBe('acct_shop'); expect(h.made[0][0]).toMatchObject({ line_items: [{ price_data: { unit_amount: 8000 } }] }); expect(h.mails).toEqual([])
    h.refuse = 'page'; h.db.tables.agent_settings = []; expect(await ask()).toMatchObject({ status: 502 }); expect(row()).toMatchObject({ status: 'cancelled', cancellation_reason: 'deposit_not_paid' })
  })
  it('an unpaid booking holds its table for a while and no longer', async () => {
    await ask(); const b = row() as never; expect(holdEnded(b, now.getTime() + 31 * 60_000)).toBe(false); expect(holdEnded(b, now.getTime() + 33 * 60_000)).toBe(true); expect(holdEnded({ ...(row() as object), deposit_paid: true } as never, now.getTime() + 9e9)).toBe(false)
    expect(await payAgain('tok-12345678', now)).toHaveProperty('url'); expect(await payAgain('tok-12345678', new Date(now.getTime() + 33 * 60_000))).toMatchObject({ status: 409 })
  })
})
describe('Stripe says it was paid', () => {
  it('confirms the booking once and sends one email', async () => {
    await paid(); expect(row()).toMatchObject({ status: 'confirmed', deposit_paid: true, payment_amount: 80, stripe_payment_intent_id: 'pi_1' }); expect(await settleDeposit(pi(), now)).toBe('already'); expect(h.mails).toHaveLength(1); expect(h.cards).toEqual([])
  })
  it('a cent out, another currency, or a second payment confirms nothing and asks the owner once each', async () => {
    await ask(); expect(await settleDeposit(pi({ amount_received: 7999 }), now)).toBe('check'); expect(await settleDeposit(pi({ amount_received: 7999 }), now)).toBe('check'); expect(await settleDeposit(pi({ id: 'pi_2', currency: 'usd' }), now)).toBe('check'); expect(row().status).toBe('pending'); expect(h.cards).toHaveLength(2)
    await settleDeposit(pi(), now); expect(await settleDeposit(pi({ id: 'pi_3' }), now)).toBe('check'); expect((await dep()).pi).toBe('pi_1')
  })
  it('money that arrives after the table went is owed back, and the booking stays off', async () => { await ask(); row().status = 'cancelled'; await settleDeposit(pi(), now); expect(row().status).toBe('cancelled'); expect(await depositsOwed(B)).toEqual([{ id: K, name: 'Kim', cents: 8000 }]); expect(h.mails).toEqual([]) })
  it('a save that fails is thrown, so Stripe sends it again, and then it is right', async () => { await ask(); h.db.failNext['bookings.update'] = 'down'; await expect(settleDeposit(pi(), now)).rejects.toThrow('down'); expect(await settleDeposit(pi(), now)).toBe('paid') })
})
describe('on the bill', () => {
  it('comes off once; the sale is the whole bill, counted once', async () => {
    await paid(); expect(await heldOn(B, '2027-01-10')).toMatchObject([{ code, name: 'Kim', left_cents: 8000 }]); const a = await pay(1, 200, 80); await pay(1, 200, 80); expect(a.error).toBeNull()
    expect(h.db.tables.pos_sales).toMatchObject([{ total_amount: 200, gift_card_code: code, gift_card_amount: 80 }]); expect(tendersOf(h.db.tables.pos_sales[0] as never, [])).toEqual({ booking_deposit: 80, card: 120 }); expect(await findDeposit(B, code)).toEqual({ why: 'This deposit has already been used.' })
    expect(await pay(2, 50, 50)).toMatchObject({ sale: null, status: 402 })
  })
  it('a smaller bill leaves the rest on it; unpaid, cancelled and unknown ones are refused', async () => {
    await paid(); await pay(1, 50, 50); expect(await findDeposit(B, code)).toEqual({ id: K, left: 3000 }); expect(await pay(2, 90, 40)).toMatchObject({ status: 402, error: 'This deposit has only A$30.00 left.' })
    row().status = 'cancelled'; expect(await pay(3, 30, 30)).toMatchObject({ status: 402 }); expect(await findDeposit(B, 'BD-NOPE')).toHaveProperty('why')
  })
  it('the same sale sent twice at once takes it once; two sales at once cannot both have it', async () => {
    await paid(); const gap = () => new Promise(r => setTimeout(r, 5)); await gap(); await Promise.all([spendDeposit(B, code, 's1', 3000), spendDeposit(B, code, 's1', 3000)]); expect(await findDeposit(B, code)).toHaveProperty('left', 5000)
    await gap(); const r = await Promise.all([spendDeposit(B, code, 's2', 3000), spendDeposit(B, code, 's3', 3000)]); expect(r.filter(x => x.ok)).toHaveLength(1)
  })
  it('a voided sale puts it back once', async () => { await paid(); const s = (await pay(1, 200, 80)).sale!; await voidSale(h.db.client as never, { businessId: B, sale: s as never, userId: 'u', reason: null, writtenBy: 't' }); expect(await findDeposit(B, code)).toEqual({ id: K, left: 8000 }) })
})
describe('back to the card', () => {
  const early = new Date('2027-01-05T00:00:00Z'), late = new Date('2027-01-10T00:00:00Z')
  it('cancelled in time: waits for a person, and a press sends it once', async () => {
    await paid(); row().status = 'cancelled'; expect(await calledOff(B, K, 'guest', early)).toContain('has been asked to send it'); expect(h.sent).toEqual([]); expect(await depositsOwed(B)).toHaveLength(1)
    expect(await refundDeposit(B, K, early)).toEqual({ ok: true, cents: 8000 }); expect(await refundDeposit(B, K, early)).toMatchObject({ ok: false }); expect(h.sent).toHaveLength(1); expect(await depositsOwed(B)).toEqual([])
  })
  it('by itself only when the owner said so, and only in time', async () => {
    await paid(); await changeDeposits(B, d => ({ doc: { ...d, auto_refund: true } })); expect(await calledOff(B, K, 'guest', late)).toContain('is kept'); expect(h.sent).toEqual([]); expect(await calledOff(B, K, 'guest', early)).toContain('on its way back'); expect(h.sent[0][0]).toBe(8000)
  })
  it('the shop cancels late: still the guest’s', async () => { await paid(); await calledOff(B, K, 'shop', late); expect(await depositsOwed(B)).toHaveLength(1); expect(h.sent).toEqual([]) })
  it('the guest is told what cancelling means before pressing, and cannot move the booking to get round it', async () => {
    await paid(); const b = row() as never; expect((await guestView(b, early.getTime()))?.if_cancelled).toContain('goes back to your card'); expect((await guestView(b, late.getTime()))?.if_cancelled).toContain('keeps your A$80.00'); expect(await mayMove(B, K, early.getTime())).toBe(true); expect(await mayMove(B, K, late.getTime())).toBe(false)
  })
  it('Stripe says no: still on the deposit. Stripe does not answer: kept off the till, and the same refund is tried again', async () => {
    await paid(); h.refuse = 'StripeInvalidRequestError'; expect(await refundDeposit(B, K, early)).toMatchObject({ status: 409 }); expect(await findDeposit(B, code)).toHaveProperty('left', 8000)
    h.refuse = 'StripeConnectionError'; expect(await refundDeposit(B, K, early)).toMatchObject({ status: 502 }); expect(await findDeposit(B, code)).toHaveProperty('why'); h.refuse = ''; await refundDeposit(B, K, late); expect(h.sent).toEqual([[8000, `pi_1:${Math.floor(early.getTime() / 1000)}`]])
  })
})
describe('a guest who gives up, and the page', () => {
  it('Stripe’s page is open 30 minutes, and closes before the table is given away', async () => { await ask(); const ends = Number((h.made[0][0] as { expires_at: number }).expires_at) * 1000; expect(ends - now.getTime()).toBeGreaterThan(30 * 60_000); expect(ends - now.getTime()).toBeLessThan(HOLD_MIN * 60_000) })
  it('the page is closed, then the table is free at once; not when it was just paid', async () => {
    await ask(); h.page = 'complete'; expect(await giveUp('tok-12345678')).toMatchObject({ status: 409 }); expect(row().status).toBe('pending'); h.page = 'open'; expect(await giveUp('tok-12345678')).toEqual({ ok: true }); expect(h.page).toBe('expired'); expect(row()).toMatchObject({ status: 'cancelled' }); expect(await payAgain('tok-12345678', now)).toMatchObject({ status: 409 })
  })
  it('a confirmed booking is not given up this way', async () => { await paid(); expect(await giveUp('tok-12345678')).toMatchObject({ status: 409 }); expect(row().status).toBe('confirmed') })
})
describe('refunded inside Stripe', () => {
  it('part: that much can no longer come off a bill. All: nothing is left, and nothing is owed', async () => {
    await paid(); h.back = [{ id: 're1', cents: 3000, live: true, aria: false }]; expect(await readBackDeposit(B, K)).toBe('part'); await readBackDeposit(B, K); expect(await findDeposit(B, code)).toHaveProperty('left', 5000)
    row().status = 'cancelled'; await calledOff(B, K, 'shop', now); expect((await depositsOwed(B))[0].cents).toBe(5000); h.back.push({ id: 're2', cents: 5000, live: true, aria: false }); expect(await readBackDeposit(B, K)).toBe('done'); expect(await depositsOwed(B)).toEqual([]); expect(h.cards).toEqual([])
  })
  it('one of Aria’s that fails later is owed again; one still on its way is left alone', async () => {
    await paid(); h.back = [{ id: 're1', cents: 8000, live: true, aria: true }]; await refundDeposit(B, K, now); expect(await readBackDeposit(B, K)).toBe('part'); expect((await dep()).refund?.state).toBe('sent'); h.back[0].live = false; expect(await readBackDeposit(B, K)).toBe('owed'); expect(await depositsOwed(B)).toHaveLength(1)
  })
  it('after it came off a bill: the owner is told once', async () => { await paid(); await pay(1, 200, 80); h.back = [{ id: 're1', cents: 8000, live: true, aria: false }]; await readBackDeposit(B, K); await readBackDeposit(B, K); expect(h.cards).toHaveLength(1); expect(h.cards[0].subtitle).toContain('A$80.00 more than the guest paid') })
})
describe('kept deposits', () => {
  const day = () => keptDeposits(B, '2027-01-10T00:00:00Z', '2027-01-11T00:00:00Z'), off = (x: object) => Object.assign(row(), { status: 'cancelled', cancelled_at: '2027-01-10T09:00:00Z', ...x })
  it('a no-show and a late cancellation count, once, on the day; what is owed, used or sent back does not', async () => {
    await paid(); expect(await day()).toEqual([]); off({ cancellation_reason: 'no_show' }); expect(await day()).toMatchObject([{ cents: 8000, no_show: true }]); expect(await keptDeposits(B, '2027-01-11T00:00:00Z', '2027-01-12T00:00:00Z')).toEqual([])
    await calledOff(B, K, 'shop', now); expect(await day()).toEqual([]); await changeDeposits(B, d => ({ doc: { ...d, deposits: { ...d.deposits, [K]: { ...d.deposits[K], owed: false } } } })); expect(await day()).toHaveLength(1); await refundDeposit(B, K, now); expect(await day()).toEqual([])
  })
  it('an unpaid one that lapsed is not money', async () => { await ask(); off({}); expect(await day()).toEqual([]) })
})
describe('guests who did not come', () => {
  const b = (id: string, x: object) => ({ id, booking_date: '2026-12-0' + id, status: 'no_show', customer_phone: null, customer_email: null, ...x })
  it('the same mobile or email, as dates, never by name', () => {
    const all = [b('1', { customer_phone: '0400 000 001' }), b('2', { customer_email: 'KIM@x.test' }), b('3', { customer_phone: '0400000002' }), b('4', { customer_phone: '+61400000001', status: 'completed' }), b('5', { status: 'cancelled', cancellation_reason: 'no_show', customer_phone: '+61400000001' })]
    expect(noShowDates(all, { id: '9', customer_phone: '+61 400 000 001', customer_email: 'kim@x.test' })).toEqual(['2026-12-05', '2026-12-02', '2026-12-01']); expect(noShowDates(all, { id: '9' })).toEqual([])
  })
})
