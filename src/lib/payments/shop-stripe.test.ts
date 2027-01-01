// MS-MONEY (M93d) — whose Stripe account a card payment goes to, and back from. A pretend Stripe: nothing here reaches the real one.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'

type Row = Record<string, unknown>
const h = vi.hoisted(() => ({ alerts: {} as Record<string, Record<string, unknown>>, db: null as unknown as MemoryDb, docs: {} as Record<string, unknown>, calls: [] as Array<[string, unknown, unknown?]>, accounts: {} as Record<string, Record<string, unknown>>, pis: {} as Record<string, Record<string, unknown>>, fail: null as unknown, cards: [] as Array<Record<string, unknown>>, owner: true, kds: [] as string[], returned: [] as Array<Record<string, unknown>>, back: [] as Array<Record<string, unknown>>, limit: false, session: { identity_id: 'i1' } as unknown, n: 0 }))
const gone = (c = 'resource_missing') => Object.assign(new Error('gone'), { code: c, type: 'StripeInvalidRequestError' })
vi.mock('stripe', () => ({ default: class {
  accounts = { create: async (p: Row, o: Row) => { h.calls.push(['account', p, o]); if (h.fail) throw h.fail; const id = 'acct_' + ++h.n; h.accounts[id] = { id, metadata: p.metadata, charges_enabled: false, details_submitted: false, requirements: { currently_due: ['x'] } }; return h.accounts[id] }, retrieve: async (id: string) => { if (!h.accounts[id]) throw gone('account_invalid'); return h.accounts[id] } }
  accountLinks = { create: async (p: Row) => { h.calls.push(['link', p]); return { url: 'https://connect.stripe.com/setup/x' } } }
  oauth = { deauthorize: async (p: Row) => { h.calls.push(['deauthorize', p]); delete h.accounts[p.stripe_user_id as string]; return {} } }
  paymentIntents = {
    create: async (p: Row, o: Row) => { h.calls.push(['pay', p, o]); return { id: 'pi_new', client_secret: 's', status: 'requires_payment_method' } },
    retrieve: async (id: string, _p?: unknown, o?: { stripeAccount?: string }) => { const x = h.pis[(o?.stripeAccount ?? 'aria') + ':' + id]; if (!x) throw gone(); return x },
  }
  paymentMethods = { retrieve: async (...a: unknown[]) => { h.calls.push(['method', a[0], a[2]]); return { type: 'card', card: {} } } }
  checkout = { sessions: { create: async (p: Row, o: Row) => { h.calls.push(['checkout', p, o]); return { url: 'https://checkout.stripe.com/x' } } } }
  refunds = { create: async (p: Row, o: Row) => { h.calls.push(['refund', p, o]); if (h.fail) throw h.fail; if (!h.back.some(r => r.key === o.idempotencyKey)) h.back.push({ id: 're_a' + h.back.length, amount: p.amount, status: 'succeeded', metadata: p.metadata, key: o.idempotencyKey }); return { id: 're_1', status: 'succeeded' } }, list: async () => ({ data: h.back }) }
  charges = { retrieve: async (id: string) => { if (!h.pis['charge:' + id]) throw gone(); return h.pis['charge:' + id] } }
  disputes = { retrieve: async (id: string, _p?: unknown, o?: unknown) => { h.calls.push(['dispute', id, o]); if (!h.alerts[id]) throw gone(); return h.alerts[id] } }
  radar = { earlyFraudWarnings: { retrieve: async (id: string, _p?: unknown, o?: unknown) => { h.calls.push(['warning', id, o]); if (!h.alerts[id]) throw gone(); return h.alerts[id] } } }
  webhooks = { constructEvent: (b: string, sig: string, secret: string) => { if (sig !== 'signed-with-' + secret) throw new Error('bad signature'); return JSON.parse(b) } }
} }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Row) => h.db.client.rpc(f, a) } }))
vi.mock('@/lib/inbox/store', () => ({ loadDoc: async (b: string, t: string) => ({ config: h.docs[b + t] ?? null, updatedAt: null }), mutateDoc: async (b: string, t: string, n: (r: unknown) => unknown, f: (d: unknown) => { doc: unknown }) => { const r = f(n(h.docs[b + t] ?? null)); h.docs[b + t] = JSON.parse(JSON.stringify(r.doc)); return r } }))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: async (d: Row) => { h.cards.push(d); (h.db.tables.aria_autopilot_actions ??= []).push({ id: 'd' + h.cards.length, business_id: d.business_id, kind: d.kind, domain: d.domain, title: d.title, amount_cents: d.amount_cents, action_data: d.payload, status: 'pending', created_at: new Date().toISOString() }); return 'card' } }))
vi.mock('@/lib/online-orders/fireKdsForOrder', () => ({ fireKdsForOrder: async (id: string) => { h.kds.push(id) } }))
vi.mock('@/lib/pos/return-engine', () => ({ processReturn: async (_d: unknown, p: Row) => { const k = 'refund-' + p.idempotency_key; if (!h.db.tables.pos_sales.some(s => s.idempotency_key === k)) { h.returned.push(p); let back = 0; for (const s of h.db.tables.pos_sales) if (s.status === 'refunded') back += Number(s.total_amount); h.db.tables.pos_sales.push({ id: 'ret', business_id: p.business_id, original_sale_id: p.original_sale_id, status: 'refunded', total_amount: -25.5 - back, idempotency_key: k }) } return { ok: true, result: {} } } }))
vi.mock('@/lib/owner-app/owner-route', () => ({ ownerRouteContext: async (id: string) => ({ ok: true, userId: 'u', businessId: id }) }))
vi.mock('@/lib/access/membership', () => ({ resolveMembership: async () => ({ is_owner: h.owner, permissions: {}, role: 'owner' }), requireDecisionAction: () => null }))
vi.mock('@/lib/pos/refund-limits', () => ({ enforceRefundLimit: async () => (h.limit ? { ok: false, response: null } : { ok: true, approvedBy: null }) }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ ...(h.db.client as object), auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) } }) }))
vi.mock('@/lib/auth/verify-business-access', () => ({ verifyBusinessAccess: async () => null }))
vi.mock('@/lib/moat/recordEvent', () => ({ recordEvent: async () => {} }))
vi.mock('@/lib/community/resolveOwnerBusinessId', () => ({ resolveOwnerBusinessId: async () => A }))
vi.mock('@/lib/aria/resolve-business', () => ({ resolveBusinessId: async () => A }))
vi.mock('@/lib/cx/get-cx-session', () => ({ getCxSession: async () => h.session }))
vi.mock('@/lib/cx/app-settings', () => ({ loadApp: async () => ({ gifts: { on: true, amounts: [50] } }) }))
vi.mock('@/lib/loyalty/auth', () => ({ getLoyaltyMembership: async () => ({ customer_id: C }) }))
import { accountEnded, disconnect, findPayment, refreshConnection, shopAccount, startConnect, takesCards } from './shop-stripe'
import { onlinePayments, refundOnline } from './refund'
import { POST as connectHook } from '@/app/api/webhooks/stripe-connect/route'
import { POST as ariaHook } from '@/app/api/webhooks/stripe-orders/route'
import { POST as topUpHook } from '@/app/api/webhooks/stripe-preload/route'
import { GET as status, POST as act } from '@/app/api/payments/connect/route'
import { PATCH as orderPatch } from '@/app/api/pos/online-orders/[id]/route'
import { POST as decide } from '@/app/api/owner/decisions/route'
import { refundsOwed } from './owed'
import { POST as giftStart } from '@/app/api/public/cx/[slug]/gifts/route'
import { POST as giftConfirm } from '@/app/api/public/cx/[slug]/gifts/confirm/route'
import { POST as load } from '@/app/api/loyalty/preload/load/route'

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', C = '33333333-3333-4333-8333-333333333333', O = '44444444-4444-4444-8444-444444444444', now = new Date()
const T = () => h.db.tables, outlet = (b = A) => T().pos_outlets.find(o => o.business_id === b)!, on = (kind: string) => h.calls.filter(c => c[0] === kind)
const post = (body: unknown, sig = '') => new Request('http://x', { method: 'POST', headers: { 'stripe-signature': sig, 'content-type': 'application/json' }, body: JSON.stringify(body) })
const finish = (id: string) => Object.assign(h.accounts[id], { charges_enabled: true, details_submitted: true, requirements: { currently_due: [] } })
async function join(b = A) { await startConnect(b); const id = 'acct_' + h.n; finish(id); await refreshConnection(b); return id }
const payment = (o: Row = {}) => ({ id: 'pi_1', status: 'succeeded', currency: 'aud', amount_received: 2550, metadata: { kind: 'online_order', business_id: A, order_id: O }, ...o })
const arrived = (account: string | null, pi: Row, o: Row = {}) => ({ id: 'evt', type: 'payment_intent.succeeded', livemode: false, ...(account ? { account } : {}), data: { object: pi }, ...o })
const say = (e: Row, sig = 'signed-with-whsec_c') => connectHook(post(e, sig))
const order = () => T().pos_online_orders[0]
beforeEach(() => {
  Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_test_x', NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_test_x', STRIPE_CONNECT_WEBHOOK_SECRET: 'whsec_c', STRIPE_WEBHOOK_SECRET_ORDERS: 'whsec_o', STRIPE_WEBHOOK_SECRET_PRELOAD: 'whsec_p', MANAGER_TOKEN_SECRET: 'test-secret' }); delete process.env.STRIPE_CONNECT_CLIENT_ID
  Object.assign(h, { alerts: {}, docs: {}, calls: [], accounts: {}, pis: {}, fail: null, cards: [], owner: true, kds: [], returned: [], back: [], limit: false, n: 0 })
  h.db = memoryDb({
    pos_outlets: [{ id: 'oa', business_id: A, stripe_account_id: null, is_default: true }, { id: 'ob', business_id: B, stripe_account_id: null, is_default: true }],
    businesses: [{ id: A, timezone: 'Australia/Melbourne' }], pos_loyalty_config: [{ business_id: A, preload_enabled: true, preload_amounts: [50] }],
    pos_online_orders: [{ id: O, business_id: A, order_number: 'ONL-1', customer_name: 'Sam', total: 25.5, status: 'pending', paid_at: null, sale_id: 'sale', stripe_payment_intent_id: 'pi_1', stripe_payment_status: 'requires_payment_method' }],
    pos_sales: [{ id: 'sale', business_id: A, status: 'pending' }], pos_sale_items: [{ id: 'li', sale_id: 'sale', product_id: 'p', product_name: 'Bowl', quantity: 1, returned_quantity: 0, unit_price: 25.5 }],
    loyalty_preload_accounts: [{ business_id: A, customer_id: C, balance: 0 }], loyalty_preload_ledger: [],
  }, { pos_sales: [['business_id', 'idempotency_key']] }) // the live database's own rule
  // What the real functions do: once for each payment, once for each sale mark, never below zero.
  const led = (t: Record<string, Row[]>, r: Row) => t.loyalty_preload_ledger.push({ id: `55555555-5555-4555-8555-${String(t.loyalty_preload_ledger.length).padStart(12, '0')}`, business_id: A, customer_id: C, created_at: now.toISOString(), ...r })
  h.db.rpc.loyalty_preload_load = (a, t) => { const x = t.loyalty_preload_accounts[0]; if (!t.loyalty_preload_ledger.some(l => l.stripe_payment_intent_id === a.p_pi && l.entry_type === 'load')) { x.balance = Number(x.balance) + Number(a.p_amount) + Number(a.p_bonus); led(t, { entry_type: 'load', amount: a.p_amount, stripe_payment_intent_id: a.p_pi }); if (a.p_bonus) led(t, { entry_type: 'bonus', amount: a.p_bonus, stripe_payment_intent_id: a.p_pi }) } return x.balance }
  h.db.rpc.loyalty_preload_spend = (a, t) => { const x = t.loyalty_preload_accounts[0]; if (t.loyalty_preload_ledger.some(l => l.sale_id === a.p_sale)) return x.balance; if (Number(x.balance) < Number(a.p_amount)) throw new Error('insufficient preload balance'); x.balance = Number(x.balance) - Number(a.p_amount); led(t, { entry_type: 'spend', amount: -Number(a.p_amount), sale_id: a.p_sale }); return x.balance }
  h.db.rpc.loyalty_preload_refund = (a, t) => { const x = t.loyalty_preload_accounts[0]; if (!t.loyalty_preload_ledger.some(l => l.stripe_payment_intent_id === a.p_pi && l.entry_type === 'refund')) { x.balance = Number(x.balance) + Number(a.p_amount); led(t, { entry_type: 'refund', amount: a.p_amount, stripe_payment_intent_id: a.p_pi }) } return x.balance }
})

describe('connecting', () => {
  it('not connected, then needs more, then connected: the outlet gets the account only when Stripe says it can take payments', async () => {
    expect((await refreshConnection(A)).state).toBe('none')
    expect(await startConnect(A)).toEqual({ url: 'https://connect.stripe.com/setup/x' })
    expect(on('account')[0][1]).toEqual({ country: 'AU', controller: { fees: { payer: 'account' }, losses: { payments: 'stripe' }, requirement_collection: 'stripe', stripe_dashboard: { type: 'full' } }, metadata: { business_id: A } })
    expect(on('link')[0][1]).toMatchObject({ account: 'acct_1', type: 'account_onboarding', return_url: expect.stringContaining('/pos/settings/payments?stripe=back'), refresh_url: expect.stringContaining('stripe=again') })
    expect(await refreshConnection(A)).toMatchObject({ state: 'more', needs: 1 }); expect(outlet().stripe_account_id).toBeNull(); expect(await takesCards(A)).toBe(false)
    await startConnect(A); expect(on('account')).toHaveLength(1) // carries on with the same account
    finish('acct_1'); expect((await refreshConnection(A)).state).toBe('connected'); expect(outlet().stripe_account_id).toBe('acct_1'); expect(await shopAccount(A)).toEqual({ ok: true, account: 'acct_1' }); expect(outlet(B).stripe_account_id).toBeNull()
  })
  it('an account id in the request is refused, and only the owner gets in', async () => {
    expect((await act(post({ business_id: A, action: 'start', account: 'acct_evil' }), undefined as never)).status).toBe(400); expect(h.calls).toEqual([])
    h.owner = false; expect((await act(post({ business_id: A, action: 'start' }), undefined as never)).status).toBe(403); expect((await status(new Request('http://x?business_id=' + A), undefined as never)).status).toBe(403); expect(h.calls).toEqual([])
  })
  it('an id somebody wrote on the outlet themselves takes no payments, nor does another shop’s account', async () => {
    outlet().stripe_account_id = 'acct_evil'; expect(await takesCards(A)).toBe(false)
    await join(); expect(await takesCards(A)).toBe(true); outlet().stripe_account_id = 'acct_evil'; expect(await takesCards(A)).toBe(false); expect((await refreshConnection(A)).state).toBe('connected'); expect(outlet().stripe_account_id).toBe('acct_1')
    const mine = await join(B); h.docs[A + 'shop_stripe'] = { account: mine }; expect((await refreshConnection(A)).state).toBe('none'); expect(await takesCards(A)).toBe(false); expect(await takesCards(B)).toBe(true)
  })
  it('says plainly when Connect is not switched on for Aria', async () => {
    h.fail = new Error("You can only create new accounts if you've signed up for Connect, which you can do at https://dashboard.stripe.com/connect."); expect(await startConnect(A)).toMatchObject({ status: 503, error: expect.stringContaining('not switched on in Aria') })
    h.fail = null; delete process.env.STRIPE_CONNECT_WEBHOOK_SECRET; expect(await refreshConnection(A)).toMatchObject({ state: 'off' }); expect(await startConnect(A)).toMatchObject({ status: 503 })
  })
  it('Stripe needs more later: card payment goes off until it is done', async () => {
    const id = await join(); h.accounts[id].charges_enabled = false
    expect((await say({ type: 'account.updated', account: id, data: { object: { metadata: { business_id: A } } } })).status).toBe(200); expect(await takesCards(A)).toBe(false)
    finish(id); await refreshConnection(A); expect(await takesCards(A)).toBe(true)
  })
  it('disconnect turns cards off, takes access away where it can, and an old payment can still be found', async () => {
    const id = await join(); h.pis[id + ':pi_1'] = payment(); expect(await disconnect(A)).toEqual({ revoked: false }); expect(outlet().stripe_account_id).toBeNull(); expect(await takesCards(A)).toBe(false); expect((await findPayment(A, 'pi_1'))?.account).toBe(id)
    await startConnect(A); expect(on('account')).toHaveLength(1); await refreshConnection(A); expect(await takesCards(A)).toBe(true) // the same account again
    process.env.STRIPE_CONNECT_CLIENT_ID = 'ca_x'; expect(await disconnect(A)).toEqual({ revoked: true }); expect(on('deauthorize')[0][1]).toEqual({ client_id: 'ca_x', stripe_user_id: id })
  })
  it('the shop leaves from Stripe’s side', async () => { const id = await join(); await say({ type: 'account.application.deauthorized', account: id, data: { object: {} } }); expect(outlet().stripe_account_id).toBeNull(); await accountEnded('acct_nobody') })
})

describe('taking money', () => {
  const gift = () => giftStart(post({ amount: 50 }), { params: { slug: 'sip' } } as never), top = () => load(post({ business_id: 'sip', amount: 50 }), undefined as never)
  it('no connected account: gift cards and top-ups say so, and Stripe is never asked', async () => {
    for (const r of [await gift(), await top()]) { expect(r.status).toBe(503); expect((await r.json()).error).toContain('not set up for this shop') }
    expect(h.calls).toEqual([])
  })
  it('connected: both are made on the shop’s own account', async () => {
    const id = await join(); const g = await gift(); expect(await g.json()).toMatchObject({ stripe_account: id }); expect(on('pay')[0][1]).toMatchObject({ amount: 5000, metadata: { cents: '5000' } }); expect(on('pay')[0][2]).toEqual({ stripeAccount: id })
    expect((await top()).status).toBe(200); expect(on('checkout')[0][2]).toEqual({ stripeAccount: id })
  })
  it('nothing that takes a customer’s money talks to Stripe except through the one helper', () => {
    for (const f of ['src/app/api/public/place-order/[business_id]/route.ts', 'src/app/api/public/cx/[slug]/gifts/route.ts', 'src/app/api/public/cx/[slug]/gifts/confirm/route.ts', 'src/app/api/loyalty/preload/load/route.ts', 'src/lib/payments/pay.ts', 'src/lib/payments/refund.ts', 'src/lib/payments/paid-event.ts']) { const s = readFileSync(f, 'utf8'); expect(s, f).not.toMatch(/new Stripe\(|transfer_data|application_fee/); expect(s, f).toContain('shop-stripe') }
  })
})

describe('Stripe says a payment arrived', () => {
  it('on the shop’s account, signed, exact: the order is paid once', async () => {
    const id = await join(), e = arrived(id, payment())
    expect((await say(e, 'forged')).status).toBe(400); expect(order().paid_at).toBeNull()
    expect((await say(e)).status).toBe(200); expect(order()).toMatchObject({ status: 'accepted', stripe_payment_status: 'succeeded' }); expect(T().pos_sales[0].status).toBe('completed')
    const at = order().paid_at; expect(await (await say(e)).json()).toMatchObject({ status: 'already_paid' }); expect(order().paid_at).toBe(at)
  })
  it('another shop’s account cannot pay for this shop’s order, gift card or top-up', async () => {
    await join(); const other = await join(B)
    for (const m of [{ kind: 'online_order', order_id: O }, { kind: 'gift_card' }, { kind: 'loyalty_preload', customer_id: C, amount: '25.5' }]) expect((await say(arrived(other, payment({ metadata: { business_id: A, ...m } })))).status).toBe(200)
    expect(order().paid_at).toBeNull(); expect(T().pos_gift_cards ?? []).toEqual([]); expect(T().loyalty_preload_ledger).toEqual([])
  })
  it('a practice payment never counts where the real money is', async () => {
    const id = await join(); process.env.STRIPE_SECRET_KEY = 'sk_live_x'; await say(arrived(id, payment())); expect(order().paid_at).toBeNull()
    await say(arrived(id, payment(), { livemode: true })); expect(order().paid_at).not.toBeNull()
  })
  it('a wrong amount, currency or payment marks nothing and tells the owner', async () => {
    const id = await join(); for (const o of [{ amount_received: 2549 }, { currency: 'usd' }, { id: 'pi_other' }]) await say(arrived(id, payment(o)))
    expect(order().paid_at).toBeNull(); expect(T().pos_sales[0].status).toBe('pending'); expect(h.cards).toHaveLength(3)
  })
  it('a payment made on Aria’s account before this is still confirmed there', async () => {
    expect((await ariaHook(post(arrived(null, payment()), 'signed-with-whsec_o'))).status).toBe(200); expect(order().paid_at).not.toBeNull()
    h.pis['aria:pi_9'] = payment({ id: 'pi_9', amount_received: 5000, metadata: { kind: 'gift_card', business_id: A, identity_id: 'i1' } })
    const r = await giftConfirm(post({ payment_intent: 'pi_9' }), { params: { slug: 'sip' } } as never); expect(r.status).toBe(200); expect(T().pos_gift_cards[0].balance).toBe(50)
  })
  it('a top-up is credited once, exactly, from either door, and a failed save is asked for again', async () => {
    const pi = payment({ id: 'pi_t', amount_received: 5000, metadata: { kind: 'loyalty_preload', business_id: A, customer_id: C, amount: '50', bonus: '5' } }), id = await join()
    h.db.rpc.loyalty_preload_load = (f => (a, t) => { if (h.fail) throw new Error('down'); return f(a, t) })(h.db.rpc.loyalty_preload_load)
    h.fail = 1; expect((await say(arrived(id, pi))).status).toBe(500); expect((await topUpHook(post(arrived(null, pi), 'signed-with-whsec_p'))).status).toBe(500); h.fail = null
    await say(arrived(id, pi)); await say(arrived(id, pi)); await topUpHook(post(arrived(null, pi), 'signed-with-whsec_p')); expect(T().loyalty_preload_accounts[0].balance).toBe(55)
    await say(arrived(id, { ...pi, id: 'pi_u', amount_received: 4000 })); expect(T().loyalty_preload_accounts[0].balance).toBe(55); expect(h.cards).toHaveLength(1)
  })
  it('a gift card of the wrong amount is not made', async () => { const id = await join(); await say(arrived(id, payment({ amount_received: 100, metadata: { kind: 'gift_card', business_id: A, cents: '5000' } }))); expect(T().pos_gift_cards ?? []).toEqual([]) })
})

describe('sending money back', () => {
  const paid = () => Object.assign(order(), { status: 'accepted', paid_at: now.toISOString(), stripe_payment_status: 'succeeded' })
  it('an order: from the shop’s account, the exact amount, once, and the sale follows', async () => {
    const id = await join(); paid(); h.pis[id + ':pi_1'] = payment()
    expect(await refundOnline(A, 'order', O, 'u')).toEqual({ ok: true, amount: 25.5, note: null })
    expect(on('refund')).toEqual([['refund', { payment_intent: 'pi_1', amount: 2550, metadata: { sent_by: 'aria' } }, { idempotencyKey: 'aria-refund:pi_1:1', stripeAccount: id }]]); expect(order().status).toBe('cancelled'); expect(h.returned[0]).toMatchObject({ original_sale_id: 'sale', idempotency_key: 'stripe-pi_1', lines: [{ quantity: 1, restock: true }] })
    expect(await refundOnline(A, 'order', O, 'u')).toMatchObject({ ok: false }); expect(on('refund')).toHaveLength(1); expect((await onlinePayments(A))[0]).toMatchObject({ kind: 'order', refunded: 25.5 })
  })
  it('a payment made on Aria’s account goes back from Aria’s account, connected since or not', async () => {
    await join(); paid(); h.pis['aria:pi_1'] = payment(); expect((await refundOnline(A, 'order', O, 'u')).ok).toBe(true); expect(on('refund')[0][2]).toEqual({ idempotencyKey: 'aria-refund:pi_1:1' })
  })
  it('never another shop’s payment', async () => { paid(); h.pis['aria:pi_1'] = payment({ metadata: { business_id: B } }); expect((await refundOnline(A, 'order', O, 'u')).ok).toBe(false); expect(await refundOnline(B, 'order', O, 'u')).toMatchObject({ status: 404 }); expect(on('refund')).toEqual([]) })
  it('no answer from Stripe: pressing again sends the same refund, not a second', async () => {
    const id = await join(); paid(); h.pis[id + ':pi_1'] = payment(); h.fail = new Error('timeout'); expect(await refundOnline(A, 'order', O, 'u')).toMatchObject({ ok: false, status: 502 }); expect(h.returned).toEqual([])
    h.fail = null; expect((await refundOnline(A, 'order', O, 'u')).ok).toBe(true); expect(new Set(on('refund').map(c => (c[2] as Row).idempotencyKey)).size).toBe(1)
  })
  const G = '66666666-6666-4666-8666-666666666666'
  const gift = async (balance: number) => { const id = await join(); h.pis[id + ':pi_g'] = payment({ id: 'pi_g', amount_received: 5000 }); T().pos_gift_cards = [{ id: 'g', business_id: A, balance, initial_balance: 50, is_active: true }]; T().gift_card_transactions = [{ id: G, business_id: A, gift_card_id: 'g', type: 'issue', amount: 50, note: 'Paid online. pi_g', created_at: now.toISOString() }] }
  it('a gift card: what is left, and the card is dead before the money moves', async () => {
    await gift(30); expect(await refundOnline(A, 'gift', G, 'u')).toMatchObject({ ok: true, amount: 30 }); expect(T().pos_gift_cards[0]).toMatchObject({ balance: 0, is_active: false }); expect(on('refund')[0][1]).toMatchObject({ amount: 3000 }); expect(await refundOnline(A, 'gift', G, 'u')).toMatchObject({ ok: false })
  })
  it('a gift card: Stripe refuses, so its money is put back; later it works', async () => {
    await gift(50); h.fail = Object.assign(new Error('Insufficient funds'), { type: 'StripeInvalidRequestError', code: 'balance_insufficient' }); expect(await refundOnline(A, 'gift', G, 'u')).toMatchObject({ ok: false, status: 409 }); expect(T().pos_gift_cards[0]).toMatchObject({ balance: 50, is_active: true })
    h.fail = null; expect((await refundOnline(A, 'gift', G, 'u')).ok).toBe(true); expect(T().pos_gift_cards[0].balance).toBe(0); expect(on('refund').map(c => (c[2] as Row).idempotencyKey)).toEqual(['aria-refund:pi_g:1', 'aria-refund:pi_g:2'])
  })
  it('a gift card with no answer from Stripe stays dead, and is taken only once', async () => {
    await gift(50); h.fail = new Error('timeout'); await refundOnline(A, 'gift', G, 'u'); expect(T().pos_gift_cards[0].balance).toBe(0); h.fail = null; expect(await refundOnline(A, 'gift', G, 'u')).toMatchObject({ ok: true, amount: 50 }); expect(T().gift_card_transactions).toHaveLength(2)
  })
  it('a top-up: their own unspent money goes back, the free bonus does not', async () => {
    const id = await join(), pi = payment({ id: 'pi_t', amount_received: 5000, metadata: { kind: 'loyalty_preload', business_id: A, customer_id: C, amount: '50', bonus: '5' } }); h.pis[id + ':pi_t'] = pi; await say(arrived(id, pi))
    T().loyalty_preload_accounts[0].balance = 45; const row = T().loyalty_preload_ledger[0].id as string
    h.fail = Object.assign(new Error('no'), { type: 'StripeInvalidRequestError' }); expect((await refundOnline(A, 'topup', row, 'u')).ok).toBe(false); expect(T().loyalty_preload_accounts[0].balance).toBe(45); h.fail = null
    expect(await refundOnline(A, 'topup', row, 'u')).toMatchObject({ ok: true, amount: 40 }); expect(T().loyalty_preload_accounts[0].balance).toBe(0); expect(on('refund').at(-1)![1]).toMatchObject({ amount: 4000 }); expect(await refundOnline(A, 'topup', row, 'u')).toMatchObject({ ok: false })
  })
})

describe('calling off an order that was paid', () => {
  const paid = async () => { const id = await join(); Object.assign(order(), { status: 'accepted', paid_at: now.toISOString(), stripe_payment_status: 'succeeded' }); Object.assign(T().pos_sales[0], { status: 'completed', total_amount: 25.5, tax_amount: 2.32 }); h.pis[id + ':pi_1'] = payment(); return id }
  const press = async (b: Row = {}) => { const r = await orderPatch(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ status: 'rejected', ...b }) }), { params: { id: O } } as never); return (await r.json()) as { ok: boolean; refund?: { state: string; cents: number; says: string } } }
  const waiting = () => (T().aria_autopilot_actions ?? []).filter(d => d.status === 'pending' && d.kind === 'refund_owed')
  const inStripe = (id: string, type: string, o: Row = {}) => say({ type, account: id, livemode: false, data: { object: { payment_intent: 'pi_1' } }, ...o })
  const minus = () => { let n = 0; for (const s of T().pos_sales) if (s.status === 'refunded') n += Number(s.total_amount); return n }

  it('one press rejects it and sends the money, and two presses at once send it once', async () => {
    await paid(); const [a] = await Promise.all([press({ refund: true }), press({ refund: true })]); expect(a).toMatchObject({ ok: true, refund: { state: 'refunded', cents: 2550 } })
    expect(order().status).toBe('rejected'); expect(h.back).toHaveLength(1); expect(h.returned).toHaveLength(1); expect(await refundsOwed(A)).toEqual([]); expect(waiting()).toEqual([])
    await press({ refund: true }); expect(h.back).toHaveLength(1)
  })
  it('without the refund words nothing is sent: it is owed, and the owner is told once', async () => {
    await paid(); expect((await press()).refund).toMatchObject({ state: 'owed', cents: 2550 }); await press(); expect(on('refund')).toEqual([]); expect(await refundsOwed(A)).toEqual([{ id: O, order_number: 'ONL-1', cents: 2550 }]); expect(waiting()).toHaveLength(1)
  })
  it('the refund fails: still rejected, still owed, until the owner sends it from the list', async () => {
    await paid(); h.fail = Object.assign(new Error('no'), { type: 'StripeInvalidRequestError' }); expect((await press({ refund: true })).refund?.state).toBe('owed'); expect(order().status).toBe('rejected'); expect(waiting()).toHaveLength(1)
    const answer = (action: string) => decide(post({ business_id: A, id: waiting()[0].id, action }), undefined as never)
    const still = h.fail; h.fail = null; expect((await answer('decline')).status).toBe(422); expect(h.back).toEqual([]); h.fail = still; expect((await answer('approve')).status).toBe(422); expect(waiting()).toHaveLength(1)
    h.fail = null; expect((await answer('approve')).status).toBe(200); expect(waiting()).toEqual([]); expect(await refundsOwed(A)).toEqual([]); expect(h.back).toHaveLength(1)
  })
  it('not the owner, or over the shop’s refund limit: nothing is sent, it is owed', async () => { await paid(); h.owner = false; expect((await press({ refund: true })).refund?.state).toBe('owed'); h.owner = true; h.limit = true; expect((await press({ refund: true })).refund?.says).toContain('refund limit'); expect(on('refund')).toEqual([]) })
  it('an order with no card money in it is just rejected', async () => { expect((await press({ refund: true })).refund).toBeUndefined(); expect(order().status).toBe('rejected'); expect(h.cards).toEqual([]) })
  it('paid after it was called off: it stays off, the kitchen hears nothing, and it is owed', async () => {
    const id = await join(); order().status = 'rejected'; await say(arrived(id, payment())); expect(order()).toMatchObject({ status: 'rejected', stripe_payment_status: 'succeeded' }); expect(h.kds).toEqual([]); expect(await refundsOwed(A)).toHaveLength(1); expect(waiting()).toHaveLength(1)
  })

  it('refunded inside Stripe: read back once, however many messages come, and nothing is left to send', async () => {
    const id = await paid(); await press(); h.back = [{ id: 're_x', amount: 2550, status: 'succeeded', metadata: {} }]
    expect((await connectHook(post({ type: 'refund.created', account: id, data: { object: { payment_intent: 'pi_1' } } }, 'forged'))).status).toBe(400); expect(minus()).toBe(0)
    for (const t of ['refund.created', 'charge.refunded', 'refund.updated', 'refund.created']) expect((await inStripe(id, t)).status).toBe(200)
    expect(minus()).toBe(-25.5); expect(waiting()).toEqual([]); expect(await refundsOwed(A)).toEqual([]); expect(await refundOnline(A, 'order', O, 'u')).toMatchObject({ ok: false }); expect(on('refund')).toEqual([]); expect((await onlinePayments(A))[0].refunded).toBe(25.5)
  })
  it('part refunded in Stripe, then rejected: only the rest is sent, and sales drop by the whole amount once', async () => {
    const id = await paid(); h.back = [{ id: 're_x', amount: 550, status: 'succeeded', metadata: {} }]; await Promise.all([inStripe(id, 'refund.created'), inStripe(id, 'charge.refunded')]); expect(minus()).toBe(-5.5); expect(order().status).toBe('accepted')
    expect((await press({ refund: true })).refund).toMatchObject({ state: 'refunded', cents: 2000 }); expect(on('refund')[0][1]).toMatchObject({ amount: 2000 }); await inStripe(id, 'refund.created'); expect(minus()).toBe(-25.5); expect((await onlinePayments(A))[0].refunded).toBe(25.5)
  })
  it('Aria’s own refund coming back as a message is not counted again', async () => { const id = await paid(); await press({ refund: true }); await inStripe(id, 'refund.created'); await inStripe(id, 'charge.refunded'); expect(minus()).toBe(-25.5); expect(T().pos_sales.filter(s => s.status === 'refunded')).toHaveLength(1) })
  it('the message about Aria’s refund beats Aria to it: it writes nothing, Aria does', async () => { const id = await paid(); h.back = [{ id: 're_a', amount: 2550, status: 'succeeded', metadata: { sent_by: 'aria' } }]; await inStripe(id, 'refund.created'); expect(minus()).toBe(0) })
  it('a refund that fails later is owed again', async () => { const id = await paid(); await press({ refund: true }); h.back[0].status = 'failed'; await inStripe(id, 'refund.failed'); expect(await refundsOwed(A)).toHaveLength(1); expect(waiting()).toHaveLength(1); expect((await refundOnline(A, 'order', O, 'u')).ok).toBe(true); expect(h.back.filter(r => r.status === 'succeeded')).toHaveLength(1); expect(minus()).toBe(-25.5) })
  it('another shop’s account, or a practice refund on the live site, changes nothing', async () => {
    await paid(); const other = await join(B); h.back = [{ id: 're_x', amount: 2550, status: 'succeeded', metadata: {} }]; await inStripe(other, 'refund.created'); expect(minus()).toBe(0)
    process.env.STRIPE_SECRET_KEY = 'sk_live_x'; await inStripe('acct_1', 'refund.created'); expect(minus()).toBe(0)
  })
  it('a payment on Aria’s account refunded there is read back through the older address', async () => { await paid(); h.pis = { 'aria:pi_1': payment() }; h.back = [{ id: 're_x', amount: 2550, status: 'succeeded', metadata: {} }]; expect((await ariaHook(post({ type: 'charge.refunded', livemode: false, data: { object: { payment_intent: 'pi_1' } } }, 'signed-with-whsec_o'))).status).toBe(200); expect(minus()).toBe(-25.5) })
})

// MS-WATCH (M102b) — Stripe's fraud warnings and disputes.
describe('a fraud warning or a dispute', () => {
  const warn = (o: Row = {}) => ({ id: 'issfr_1', payment_intent: 'pi_1', actionable: true, fraud_type: 'made_with_stolen_card', ...o }), fight = (o: Row = {}) => ({ id: 'dp_1', payment_intent: 'pi_1', amount: 2550, currency: 'aud', reason: 'product_not_received', status: 'needs_response', evidence_details: { due_by: Date.parse('2027-01-12T12:59:00Z') / 1000 }, ...o })
  const alert = async (account: string | null, type: string, x: Row, o: Row = {}) => { h.alerts[x.id as string] = x; return (await say({ type, livemode: false, ...(account ? { account } : {}), data: { object: { id: x.id, payment_intent: x.payment_intent, status: 'whatever the message says' } }, ...o })).json() }
  const waiting = () => (T().aria_autopilot_actions ?? []).filter(a => a.status === 'pending').map(a => a.kind)
  it('a warning is raised once, says what can be done, and nothing is refunded', async () => {
    const id = await join(); expect(await alert(id, 'radar.early_fraud_warning.created', warn())).toMatchObject({ result: 'raised' }); expect(await alert(id, 'radar.early_fraud_warning.updated', warn())).toMatchObject({ result: 'known' })
    expect(h.cards).toHaveLength(1); expect(h.cards[0]).toMatchObject({ business_id: A, kind: 'card_fraud_warning', amount_cents: 2550, domain: 'money', priority: 'urgent' }); expect(h.cards[0].subtitle).toMatch(/order ONL-1 \(Sam\).*a stolen card.*not proof.*hold it.*no set date/); expect(on('refund')).toEqual([]); expect(on('warning')[0][2]).toEqual({ stripeAccount: id })
    await alert(id, 'radar.early_fraud_warning.updated', warn({ actionable: false })); expect(waiting()).toEqual([]) // refunded, or disputed since
  })
  it('a dispute says by when in the shop’s own time, replaces the warning, and closes when the bank decides', async () => {
    const id = await join(); await alert(id, 'radar.early_fraud_warning.created', warn()); await alert(id, 'charge.dispute.created', fight()); expect(waiting()).toEqual(['card_dispute'])
    expect(h.cards[1].subtitle).toMatch(/^Answer by Tuesday,? 12 January(,| at) 11:59\s?pm\. .*never got the order.*Do not refund it as well/); expect(on('refund')).toEqual([])
    await alert(id, 'charge.dispute.updated', fight({ status: 'under_review' })); expect(waiting()).toEqual([]); expect(h.cards).toHaveLength(2)
  })
  it('a bank’s question that becomes a full dispute is a new thing to be told', async () => {
    const id = await join(); await alert(id, 'charge.dispute.created', fight({ status: 'warning_needs_response', evidence_details: { due_by: null }, reason: 'never_heard_of_it' })); expect(h.cards[0].subtitle).toMatch(/^Stripe gives no date.*no clear reason.*No money has been taken/)
    await alert(id, 'charge.dispute.updated', fight()); expect(h.cards).toHaveLength(2); expect(waiting()).toEqual(['card_dispute'])
  })
  it('another shop’s account, a practice message and an unsigned message raise nothing; a failed look is asked for again', async () => {
    const id = await join(), other = await join(B); await alert(other, 'charge.dispute.created', fight()); await alert(id, 'charge.dispute.created', fight(), { livemode: true })
    expect((await say({ type: 'charge.dispute.created', account: id, livemode: false, data: { object: fight() } }, 'nobody')).status).toBe(400); expect(h.cards).toEqual([])
    h.alerts = {}; expect((await say({ type: 'charge.dispute.created', account: id, livemode: false, data: { object: fight() } })).status).toBe(500)
  })
  const other = (account: string, metadata: Row, o: Row = {}) => { h.pis[account + ':pi_2'] = { object: 'payment_intent', id: 'pi_2', amount_received: 5000, currency: 'aud', created: Date.parse('2027-01-03T02:00:00Z') / 1000, metadata, ...o } }, last = () => h.cards.at(-1)!
  it('an invoice, a payment link, a booking deposit, a gift card and a top-up: each says what it was for', async () => {
    const id = await join(); T().invoices = [{ id: 'i1', business_id: A, invoice_number: 'INV-7', bill_to_name: 'Kim' }]; T().bookings = [{ id: 'b1', business_id: A, customer_name: 'Lee', booking_date: '2027-02-05' }]; T().pos_customers = [{ id: C, business_id: A, name: 'Ana' }]; h.docs[A + 'payment_links'] = { links: [{ id: 'l1', what: 'Cake for Saturday', cents: 5000 }] }
    const say2 = async (m: Row) => { h.cards = []; T().aria_autopilot_actions = []; other(id, { business_id: A, ...m }); await alert(id, 'charge.dispute.created', fight({ payment_intent: 'pi_2', amount: 5000 })); const d = last(); await alert(id, 'radar.early_fraud_warning.created', warn({ payment_intent: 'pi_2' })); expect(last().title).toBe(String(d.title).replace('Card payment disputed', 'Possible stolen card')); return [d.title, d.amount_cents, /about (.*?): the customer/.exec(String(d.subtitle))![1], /refund it yourself (.*?), before/.exec(String(last().subtitle))![1]] }
    const inAria = 'in Settings, Payments (only what has not been spent goes back)'
    expect(await say2({ kind: 'invoice_payment', invoice_id: 'i1' })).toEqual(['Card payment disputed: $50.00 for invoice INV-7', 5000, 'invoice INV-7 (Kim)', 'in your Stripe account'])
    expect(await say2({ kind: 'payment_link', link_id: 'l1' })).toEqual(['Card payment disputed: $50.00 for payment link “Cake for Saturday”', 5000, 'payment link “Cake for Saturday”', 'in your Stripe account'])
    expect(await say2({ kind: 'booking_deposit', booking_id: 'b1' })).toEqual(['Card payment disputed: $50.00 for a booking deposit for 5 February', 5000, 'a booking deposit for 5 February (Lee)', 'in Bookings'])
    expect(await say2({ kind: 'gift_card', recipient: 'Mia' })).toEqual(['Card payment disputed: $50.00 for a gift card', 5000, 'a gift card (for Mia)', inAria])
    expect(await say2({ kind: 'loyalty_preload', customer_id: C })).toEqual(['Card payment disputed: $50.00 for a balance top-up', 5000, 'a balance top-up (Ana)', inAria])
    expect(await say2({ kind: 'invoice_payment', invoice_id: 'gone' })).toEqual(['Card payment disputed: a card payment of $50.00 on 3 January 2027', 5000, 'a card payment of $50.00 on 3 January 2027 (Aria cannot match it to anything, so look it up in Stripe)', 'in your Stripe account'])
  })
  it('one that fits nothing is still shown to the shop whose account it is; words naming another shop are not believed', async () => {
    const id = await join(); other(id, { business_id: B, kind: 'gift_card', recipient: 'Mia' }); await alert(id, 'charge.dispute.created', fight({ payment_intent: 'pi_2', amount: 5000 })); expect(last()).toMatchObject({ business_id: A, title: 'Card payment disputed: a card payment of $50.00 on 3 January 2027' })
    h.pis['charge:ch_1'] = { object: 'charge', id: 'ch_1', amount: 700, currency: 'usd', created: Date.parse('2027-01-03T02:00:00Z') / 1000, metadata: {} }; h.alerts.dp_2 = fight({ id: 'dp_2', payment_intent: null, amount: 700, currency: 'usd' }); await say({ type: 'charge.dispute.created', account: id, livemode: false, data: { object: { id: 'dp_2', payment_intent: null, charge: 'ch_1' } } })
    expect(last().title).toMatch(/USD\s7\.00 on 3 January 2027$/); expect(last().amount_cents ?? null).toBeNull() // never counted as Australian dollars
  })
  it('on Aria’s own account: a shop’s top-up is shown and says who can answer; Aria’s own billing is nobody’s', async () => {
    h.alerts.dp_1 = fight({ payment_intent: 'pi_2', amount: 5000 }); const go = () => ariaHook(post({ type: 'charge.dispute.created', livemode: false, data: { object: { id: 'dp_1', payment_intent: 'pi_2' } } }, 'signed-with-whsec_o'))
    other('aria', {}); await go(); expect(h.cards).toEqual([]); other('aria', { business_id: A, kind: 'loyalty_preload' }); await go(); expect(last().title).toBe('Card payment disputed: $50.00 for a balance top-up'); expect(last().subtitle).toMatch(/contact Aria now with what you have/); expect(last().subtitle).not.toMatch(/In your Stripe account/)
  })
  it('a payment on Aria’s account comes through the older address', async () => { h.alerts.dp_1 = fight(); await ariaHook(post({ type: 'charge.dispute.created', livemode: false, data: { object: { id: 'dp_1', payment_intent: 'pi_1' } } }, 'signed-with-whsec_o')); expect(waiting()).toEqual(['card_dispute']) })
})
