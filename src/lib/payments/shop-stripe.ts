/**
 * MS-MONEY (M93d) — the one place that decides whose Stripe account a customer's card payment goes to: the shop's own, or nobody's. Aria never holds a shop's money,
 * so there is no falling back to Aria's account. Payments are direct charges: made on the shop's account, paid out by Stripe to the shop, refunded from there.
 * The account id is made by Stripe, asked for again from Stripe, and only then written to pos_outlets.stripe_account_id. It is never read from a request.
 * Payments taken before this, on Aria's account, are still found and refunded there (findPayment). Aria's own billing does not come through here. Server only.
 */
import { createHmac } from 'node:crypto'
import Stripe from 'stripe'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { publicOrigin } from '@/lib/public/site-url'

export interface Refunded { state: 'started' | 'done'; cents: number; take: number; n: number; at: string; /** Sent back from inside Stripe, not by Aria. */ outside?: number }
export interface ShopStripeDoc {
  /** The account Stripe made for this shop. It stays here while its set-up is unfinished; only a finished one reaches the outlet. */
  account: string | null
  /** Stripe's last word on whether it can take payments. */
  live: boolean
  /** Signed by us when Stripe confirmed it, because an owner's own login can write to the outlets table directly. */
  seal: string | null
  past: string[]
  refunds: Record<string, Refunded>
}
export const normaliseShop = (raw: unknown): ShopStripeDoc => {
  const r = (raw ?? {}) as Partial<ShopStripeDoc>
  return { account: typeof r.account === 'string' ? r.account : null, live: r.live === true, seal: typeof r.seal === 'string' ? r.seal : null, past: Array.isArray(r.past) ? r.past.filter(x => typeof x === 'string') : [], refunds: r.refunds && typeof r.refunds === 'object' ? { ...r.refunds } : {} }
}
export const loadShop = async (bid: string) => normaliseShop((await loadDoc(bid, 'shop_stripe')).config)
export const changeShop = <R>(bid: string, fn: (d: ShopStripeDoc) => { doc: ShopStripeDoc; result?: R }) => mutateDoc<ShopStripeDoc, R>(bid, 'shop_stripe', normaliseShop, fn)
export const stripe = () => new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2024-06-20' })

function seal(bid: string, account: string): string {
  const s = process.env.MANAGER_TOKEN_SECRET ?? process.env.CRON_SECRET; if (!s) throw new Error('MANAGER_TOKEN_SECRET (or CRON_SECRET) is not set')
  return createHmac('sha256', s).update(`shop-stripe:${bid}:${account}`).digest('hex')
}
/** What Aria itself still needs before any shop can be paid by card. */
export const connectOn = () => !!(process.env.STRIPE_SECRET_KEY && process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY && process.env.STRIPE_CONNECT_WEBHOOK_SECRET)
export const NOT_ON = 'Card payments for shops are not switched on in Aria yet, so you cannot connect Stripe today. This is for Aria to do, not you. Bank transfer and cash still work.'
export const NOT_CONNECTED = 'Your Stripe account is not connected, so customers cannot pay you by card. Connect it in Settings, Payments. Bank transfer and cash still work.'

async function outletAccount(bid: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin.from('pos_outlets').select('stripe_account_id, is_default').eq('business_id', bid).not('stripe_account_id', 'is', null).order('is_default', { ascending: false }).limit(1)
  if (error) throw new Error('payout account read failed: ' + error.message)
  return (data as Array<{ stripe_account_id: string | null }> | null)?.[0]?.stripe_account_id ?? null
}
export type Ready = { ok: true; account: string } | { ok: false; why: string }
/** Can this shop be paid by card, and into which account? No account means no card payment. */
export async function shopAccount(bid: string): Promise<Ready> {
  if (!connectOn()) return { ok: false, why: NOT_ON }
  const account = await outletAccount(bid); if (!account) return { ok: false, why: NOT_CONNECTED }
  const d = await loadShop(bid)
  if (d.account !== account || d.seal !== seal(bid, account)) { console.error('[shop-stripe] an account Stripe has not confirmed is on an outlet of', bid); return { ok: false, why: NOT_CONNECTED } }
  return d.live ? { ok: true, account } : { ok: false, why: 'Stripe needs more details from you before customers can pay by card. Open Settings, Payments to finish.' }
}
/** For a public page: may it offer card payment? If that cannot be read, it does not. */
export const takesCards = (bid: string): Promise<boolean> => shopAccount(bid).then(r => r.ok, e => { console.error('[shop-stripe]', (e as Error).message); return false })

export interface Connection { state: 'off' | 'none' | 'more' | 'connected'; says: string; needs: number }
const code = (e: unknown) => (e as { code?: string })?.code ?? ''
const gone = (e: unknown) => ['account_invalid', 'resource_missing'].includes(code(e)) || (e as { type?: string })?.type === 'StripePermissionError'
async function putOnOutlets(bid: string, account: string | null): Promise<number> {
  const { data, error } = await supabaseAdmin.from('pos_outlets').update({ stripe_account_id: account }).eq('business_id', bid).select('id')
  if (error) throw new Error('payout account not saved: ' + error.message)
  return (data ?? []).length
}
/** The shop's link to this account is over: no more card payments. It is remembered, so a payment made there can still be found. */
async function forget(bid: string, account: string): Promise<void> {
  if ((await outletAccount(bid)) === account) await putOnOutlets(bid, null)
  await changeShop(bid, d => ({ doc: { ...d, ...(d.account === account ? { account: null, live: false, seal: null } : {}), past: [...new Set([...d.past, account])].slice(-10) } }))
}
/** Ask Stripe how the shop's account stands and save the answer. This is the only thing that ever connects a shop. */
export async function refreshConnection(bid: string): Promise<Connection> {
  if (!connectOn()) return { state: 'off', says: NOT_ON, needs: 0 }
  const none: Connection = { state: 'none', says: 'Customers cannot pay you by card online yet.', needs: 0 }
  const account = (await loadShop(bid)).account; if (!account) return none
  let a: Stripe.Account
  try { a = await stripe().accounts.retrieve(account) } catch (e) { if (!gone(e)) throw e; await forget(bid, account); return none }
  // The account says which shop it was made for. Another shop's account is never accepted.
  if (a.id !== account || a.metadata?.business_id !== bid) { await forget(bid, account); return none }
  const live = a.charges_enabled === true && a.details_submitted === true
  if (live && (await putOnOutlets(bid, account)) === 0) return { state: 'more', says: 'Stripe is ready, but your shop has no location saved in Aria. Add one under Settings, Outlets, then come back here.', needs: 0 }
  await changeShop(bid, d => ({ doc: d.account === account ? { ...d, live, ...(live ? { seal: seal(bid, account) } : {}) } : d }))
  const needs = a.requirements?.currently_due?.length ?? 0
  if (!live) return { state: 'more', says: 'Stripe needs more details before customers can pay you by card.', needs }
  return { state: 'connected', says: 'Connected. Card payments go straight to your own Stripe account, and Stripe pays your bank.', needs }
}
/** Stripe's own set-up page for this shop. The address works once and for a few minutes, so it is made when it is asked for and never kept or sent. */
export async function startConnect(bid: string, now = new Date()): Promise<{ url: string } | { error: string; status: number }> {
  if (!connectOn()) return { error: NOT_ON, status: 503 }
  const s = stripe(), back = publicOrigin() + '/pos/settings/payments?stripe='
  try {
    const d = await loadShop(bid)
    let account = d.account
    // Connected before and Aria can still see that account: carry on with it, so the shop does not end up with two.
    const last = d.past.at(-1)
    if (!account && last && await s.accounts.retrieve(last).then(a => a.metadata?.business_id === bid, e => { if (gone(e)) return false; throw e })) account = (await changeShop<string>(bid, x => ({ doc: { ...x, account: x.account ?? last }, result: x.account ?? last }))).result!
    if (!account) {
      // Stripe's "standard" account, said the way Stripe now asks for it: the shop has its own full Stripe login, pays Stripe's fees itself, and Stripe carries the risk and the ID checks.
      const made = await s.accounts.create({ country: 'AU', controller: { fees: { payer: 'account' }, losses: { payments: 'stripe' }, requirement_collection: 'stripe', stripe_dashboard: { type: 'full' } }, metadata: { business_id: bid } },
        { idempotencyKey: `aria-connect:${bid}:${d.past.length}:${Math.floor(now.getTime() / 600_000)}` })
      account = (await changeShop<string>(bid, x => (x.account ? { doc: x, result: x.account } : { doc: { ...x, account: made.id, live: false, seal: null }, result: made.id }))).result!
    }
    const link = await s.accountLinks.create({ account, type: 'account_onboarding', return_url: back + 'back', refresh_url: back + 'again' })
    return { url: link.url }
  } catch (e) {
    console.error('[shop-stripe] set-up did not start:', (e as Error).message)
    if (/signed up for connect|platform.?profile/i.test((e as Error).message)) return { error: NOT_ON, status: 503 }
    return { error: 'Stripe did not answer, so nothing was changed. Please try again.', status: 502 }
  }
}
/** Card payment goes off first. Then Aria's access is taken away at Stripe where that is possible; where it is not, the owner is told how. */
export async function disconnect(bid: string): Promise<{ revoked: boolean }> {
  const account = (await loadShop(bid)).account ?? await outletAccount(bid); if (!account) return { revoked: true }
  await forget(bid, account)
  const client = process.env.STRIPE_CONNECT_CLIENT_ID; if (!client || !process.env.STRIPE_SECRET_KEY) return { revoked: false }
  return stripe().oauth.deauthorize({ client_id: client, stripe_user_id: account }).then(() => ({ revoked: true }), e => { console.error('[shop-stripe] access not taken away at Stripe:', (e as Error).message); return { revoked: false } })
}
/** Stripe says the shop, or Stripe itself, ended the link. */
export async function accountEnded(account: string): Promise<void> {
  const { data, error } = await supabaseAdmin.from('pos_outlets').select('business_id').eq('stripe_account_id', account)
  if (error) throw new Error('payout account read failed: ' + error.message)
  for (const bid of new Set(((data ?? []) as Array<{ business_id: string | null }>).map(r => r.business_id))) if (bid) await forget(bid, account)
}

/** Was this account ever this shop's, by Aria's own record? A message about a payment from any other account is not believed. */
export async function isShopsAccount(bid: string, account: string): Promise<boolean> { const d = await loadShop(bid); return d.account === account || d.past.includes(account) }

export interface Found { pi: Stripe.PaymentIntent; account: string | null }
/** A payment of this shop's, wherever it was made: on its own account, or (before this) on Aria's. Null when neither has it, or it is another shop's. */
export async function findPayment(bid: string, id: string): Promise<Found | null> {
  const d = await loadShop(bid), s = stripe()
  for (const account of [...new Set([d.account, ...[...d.past].reverse()])].filter((a): a is string => !!a).concat('')) {
    try {
      const pi = account ? await s.paymentIntents.retrieve(id, {}, { stripeAccount: account }) : await s.paymentIntents.retrieve(id)
      return pi.metadata?.business_id === bid ? { pi, account: account || null } : null
    } catch (e) { if (!gone(e)) throw e }
  }
  return null
}
/** A shop's account also sends its practice payments to the live address. Those must never count as money. */
export const wrongMode = (live: boolean) => live === /^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY ?? '')
/** Every refund Stripe holds for a payment. `live` is false for one that failed or was called off. */
export async function refundsOf(f: Found): Promise<Array<{ id: string; cents: number; live: boolean; aria: boolean }>> {
  const list = { payment_intent: f.pi.id, limit: 100 }, l = f.account ? await stripe().refunds.list(list, { stripeAccount: f.account }) : await stripe().refunds.list(list)
  return l.data.map(r => ({ id: r.id, cents: r.amount, live: !['failed', 'canceled'].includes(r.status ?? ''), aria: r.metadata?.sent_by === 'aria' }))
}
/** Money back to the card, on the account that took it. The same key again is the same refund. */
export async function sendBack(f: Found, cents: number, key: string): Promise<void> {
  try {
    const r = await stripe().refunds.create({ payment_intent: f.pi.id, amount: cents, metadata: { sent_by: 'aria' } }, { idempotencyKey: 'aria-refund:' + key, ...(f.account ? { stripeAccount: f.account } : {}) })
    if (r.status === 'failed' || r.status === 'canceled') throw Object.assign(new Error('the refund failed at once'), { type: 'StripeInvalidRequestError' })
  } catch (e) { if (code(e) !== 'charge_already_refunded') throw e }
}
