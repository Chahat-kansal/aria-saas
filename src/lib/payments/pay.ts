/**
 * MS-MONEY (M100) — paying an invoice or a payment link by card. Stripe's own page takes the card. The money goes to the business's OWN connected Stripe account:
 * with none connected there is no pay button, because the money would land in Aria's account. An invoice becomes paid in one place only, settlePayment, which the
 * signed Stripe webhook calls; coming back from Stripe's page marks nothing. Server only.
 */
import { randomUUID } from 'node:crypto'
import Stripe from 'stripe'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { publicOrigin } from '@/lib/public/site-url'
import { makeLink, readLink } from '@/lib/staff/private-link'
import { createDecision } from '@/lib/decisions/createDecision'
import { dollars } from '@/lib/money/made'

export const INVOICE_KIND = 'invoice_payment', LINK_KIND = 'payment_link'
export const MIN_CENTS = 100, MAX_CENTS = 2_000_000
const HALF_HOUR = 1800, KEEP_PAID = 1000
export interface PayLink { id: string; what: string; cents: number; state: 'open' | 'paid' | 'off'; made_at: string; paid_at: string | null }
interface Session { id: string; cents: number; until: number }
interface Paid { ref: string; cents: number; at: string; state: 'started' | 'settled' | 'check' }
interface PayDoc { links: PayLink[]; sessions: Record<string, Session>; paid: Record<string, Paid> }
const obj = <T>(v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? { ...(v as Record<string, T>) } : {})
const normalise = (raw: unknown): PayDoc => { const r = (raw ?? {}) as { links?: unknown; sessions?: unknown; paid?: unknown }; return { links: Array.isArray(r.links) ? r.links as PayLink[] : [], sessions: obj<Session>(r.sessions), paid: obj<Paid>(r.paid) } }
const change = <R>(bid: string, fn: (d: PayDoc) => { doc: PayDoc; result?: R }) => mutateDoc<PayDoc, R>(bid, 'payment_links', normalise, fn)
const load = async (bid: string) => normalise((await loadDoc(bid, 'payment_links')).config)
const stripe = () => new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2024-06-20' })

export type Ready = { ok: true; account: string } | { ok: false; why: string }
/** Can this business be paid by card? Says what is missing, in the owner's words. */
export async function payReady(bid: string): Promise<Ready> {
  if (!process.env.STRIPE_SECRET_KEY) return { ok: false, why: 'Stripe is not connected to Aria yet, so nobody can pay by card.' }
  // Without the signed message from Stripe a payment could be taken and never recorded.
  if (!process.env.STRIPE_WEBHOOK_SECRET_ORDERS) return { ok: false, why: 'Stripe cannot tell Aria when a payment arrives yet, so card payment is off.' }
  const { data, error } = await supabaseAdmin.from('pos_outlets').select('stripe_account_id, is_default').eq('business_id', bid).not('stripe_account_id', 'is', null).order('is_default', { ascending: false }).limit(1)
  if (error) throw new Error('payout account read failed: ' + error.message)
  const account = (data as Array<{ stripe_account_id: string | null }> | null)?.[0]?.stripe_account_id
  return account ? { ok: true, account } : { ok: false, why: 'Your Stripe account is not connected, so customers cannot pay you by card. Bank transfer and cash still work.' }
}

export type Started = { url: string } | { error: string; status: number }
interface Ask { bid: string; ref: string; cents: number; name: string; back: string; metadata: Record<string, string> }
/** One open Stripe page for each thing being paid: a second tap gets the same page, and a changed amount closes the old one first. */
async function start(a: Ask, now: Date): Promise<Started> {
  const ready = await payReady(a.bid); if (!ready.ok) return { error: 'This business does not take card payments online yet. Please pay by bank transfer or cash.', status: 409 }
  if (!Number.isInteger(a.cents) || a.cents < MIN_CENTS || a.cents > MAX_CENTS) return { error: 'This amount cannot be paid by card online. Please contact the business.', status: 409 }
  const s = stripe(), secs = Math.floor(now.getTime() / 1000), had = (await load(a.bid)).sessions[a.ref]
  try {
    if (had && had.until > secs) {
      const page = await s.checkout.sessions.retrieve(had.id)
      if (page.status === 'complete') return { error: 'This has just been paid. It will show as paid in a minute.', status: 409 }
      if (page.status === 'open' && had.cents === a.cents && page.url) return { url: page.url }
      if (page.status === 'open') await s.checkout.sessions.expire(had.id)
    }
    // The same half hour asks Stripe for the same page, so two taps at once cannot make two.
    const slot = Math.floor(secs / HALF_HOUR), until = (slot + 2) * HALF_HOUR + 60
    const page = await s.checkout.sessions.create({
      mode: 'payment', payment_method_types: ['card'], client_reference_id: a.ref, expires_at: until,
      line_items: [{ quantity: 1, price_data: { currency: 'aud', unit_amount: a.cents, product_data: { name: a.name.slice(0, 200) } } }],
      // The page itself carries no metadata: the subscription webhook reads that and must see nothing of ours.
      payment_intent_data: { metadata: a.metadata, on_behalf_of: ready.account, transfer_data: { destination: ready.account } },
      success_url: a.back + (a.back.includes('?') ? '&' : '?') + 'card=sent', cancel_url: a.back,
    }, { idempotencyKey: `aria-pay:${a.ref}:${a.cents}:${slot}:${had?.id.slice(-8) ?? 'first'}` })
    if (!page.url) throw new Error('no page address')
    await change(a.bid, d => ({ doc: { ...d, sessions: { ...Object.fromEntries(Object.entries(d.sessions).filter(([, x]) => x.until > secs)), [a.ref]: { id: page.id, cents: a.cents, until } } } }))
    return { url: page.url }
  } catch (e) { console.error('[pay] could not start:', (e as Error).message); return { error: 'The payment could not start. Nothing was charged. Please try again.', status: 502 } }
}

const OPEN = ['sent', 'overdue', 'pending_payment_confirm']
const cents = (dollarsIn: unknown) => Math.round(Number(dollarsIn) * 100)
/** The customer's own invoice, by the private link they were sent. */
export async function startInvoicePayment(id: string, token: string, now = new Date()): Promise<Started> {
  const { data, error } = await supabaseAdmin.from('invoices').select('id, business_id, invoice_number, status, total, currency, signature_token').eq('id', id).maybeSingle()
  if (error) throw new Error('invoice read failed: ' + error.message)
  const i = data as { id: string; business_id: string; invoice_number: string; status: string; total: number; currency: string | null; signature_token: string | null } | null
  if (!i || !i.signature_token || token !== i.signature_token) return { error: 'Not found', status: 404 }
  if (i.status === 'paid') return { error: 'This invoice is already paid.', status: 409 }
  if (!OPEN.includes(i.status) || (i.currency && i.currency.toUpperCase() !== 'AUD')) return { error: 'This invoice cannot be paid online. Please contact the business.', status: 409 }
  return start({ bid: i.business_id, ref: 'invoice:' + i.id, cents: cents(i.total), name: 'Invoice ' + i.invoice_number, back: `${publicOrigin()}/invoice/${i.id}?t=${encodeURIComponent(token)}`, metadata: { kind: INVOICE_KIND, business_id: i.business_id, invoice_id: i.id } }, now)
}

export const payUrl = (bid: string, id: string) => publicOrigin() + '/pay/' + makeLink('pay', bid, id, 1)
export async function makePayLink(bid: string, what: string, amount: number): Promise<PayLink | string> {
  const name = what.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 120), c = cents(amount)
  if (!name) return 'Say what the payment is for.'
  if (!Number.isFinite(amount) || c < MIN_CENTS || c > MAX_CENTS) return `Type an amount from ${dollars(MIN_CENTS / 100)} to ${dollars(MAX_CENTS / 100)}.`
  const ready = await payReady(bid); if (!ready.ok) return ready.why
  const link: PayLink = { id: randomUUID(), what: name, cents: c, state: 'open', made_at: new Date().toISOString(), paid_at: null }
  await change(bid, d => ({ doc: { ...d, links: [link, ...d.links].slice(0, 500) } })); return link
}
export const payLinks = async (bid: string) => (await load(bid)).links
/** Turned off: nobody can start paying, and a page somebody already has open is closed. */
export async function turnOffLink(bid: string, id: string): Promise<boolean> {
  const { result } = await change<{ found: boolean; page: string | null }>(bid, d => { const l = d.links.find(x => x.id === id && x.state === 'open'); return { doc: { ...d, links: d.links.map(x => (x === l ? { ...x, state: 'off' as const } : x)) }, result: { found: !!l, page: d.sessions['link:' + id]?.id ?? null } } })
  if (result?.page) await stripe().checkout.sessions.expire(result.page).catch((e: Error) => console.error('[pay] open page not closed:', e.message))
  return !!result?.found
}
export async function readPayLink(token: string): Promise<{ bid: string; business: string; link: PayLink } | null> {
  const t = readLink('pay', token); if (!t) return null
  const link = (await load(t.businessId)).links.find(l => l.id === t.id); if (!link) return null
  const { data, error } = await supabaseAdmin.from('businesses').select('name').eq('id', t.businessId).maybeSingle(); if (error) throw new Error('business read failed: ' + error.message)
  return { bid: t.businessId, business: (data as { name?: string } | null)?.name ?? 'This business', link }
}
export async function startLinkPayment(token: string, now = new Date()): Promise<Started> {
  const p = await readPayLink(token); if (!p) return { error: 'Not found', status: 404 }
  if (p.link.state !== 'open') return { error: p.link.state === 'paid' ? 'This has already been paid.' : 'This payment link is no longer in use. Please contact the business.', status: 409 }
  return start({ bid: p.bid, ref: 'link:' + p.link.id, cents: p.link.cents, name: p.link.what, back: publicOrigin() + '/pay/' + token, metadata: { kind: LINK_KIND, business_id: p.bid, link_id: p.link.id } }, now)
}

export type Settled = 'paid' | 'already' | 'check' | 'ignored'
/**
 * Called by the signed webhook and nowhere else. The amount and currency must be exactly what is owed. Anything else, or money for something already paid or
 * cancelled, marks nothing and puts a card in front of the owner. Throws when a save fails, so Stripe sends it again; sending again is harmless.
 */
export async function settlePayment(pi: Pick<Stripe.PaymentIntent, 'id' | 'amount_received' | 'currency' | 'metadata' | 'status'>, now = new Date()): Promise<Settled> {
  const m = (pi.metadata ?? {}) as Record<string, string>, bid = m.business_id, isInvoice = m.kind === INVOICE_KIND, target = isInvoice ? m.invoice_id : m.link_id
  if (!bid || !target || pi.status !== 'succeeded' || (!isInvoice && m.kind !== LINK_KIND)) return 'ignored'
  const ref = (isInvoice ? 'invoice:' : 'link:') + target
  let at = now.toISOString()
  const { result: before } = await change<Paid | null>(bid, d => (d.paid[pi.id] ? { doc: d, result: d.paid[pi.id] } : { doc: { ...d, paid: { ...Object.fromEntries(Object.entries(d.paid).slice(-KEEP_PAID)), [pi.id]: { ref, cents: pi.amount_received, at, state: 'started' } } }, result: null }))
  if (before && before.state !== 'started') return 'already'
  // A second try keeps the first try's time, which is how it knows its own mark from somebody else's.
  if (before) at = before.at
  const mine = (paidAt: string | null | undefined) => !!before && !!paidAt && Date.parse(paidAt) === Date.parse(at)
  const finish = (state: 'settled' | 'check') => change(bid, d => ({ doc: { ...d, paid: { ...d.paid, [pi.id]: { ref, cents: pi.amount_received, at: d.paid[pi.id]?.at ?? at, state } } } }))
  const ask = async (title: string, why: string): Promise<Settled> => {
    const id = await createDecision({ business_id: bid, domain: 'money', kind: 'card_payment_check', title, subtitle: why, amount_cents: pi.amount_received, payload: { ref, payment: pi.id }, aria_reason: why, priority: 'urgent', category: 'payments' })
    if (!id) throw new Error('the owner could not be told about ' + pi.id)
    await finish('check'); return 'check'
  }
  const got = dollars(pi.amount_received / 100)
  if (isInvoice) {
    const { data, error } = await supabaseAdmin.from('invoices').select('id, invoice_number, status, total, paid_at').eq('id', target).eq('business_id', bid).maybeSingle()
    if (error) throw new Error('invoice read failed: ' + error.message)
    const i = data as { invoice_number: string; status: string; total: number; paid_at: string | null } | null
    if (!i) return ask(`${got} came in for an invoice Aria cannot find`, 'Look at the payment in Stripe.')
    if (pi.currency !== 'aud' || pi.amount_received !== cents(i.total)) return ask(`Invoice ${i.invoice_number}: the card payment does not match`, `${got} was paid and the invoice is for ${dollars(Number(i.total))}. It has not been marked as paid.`)
    if (i.status === 'paid' && mine(i.paid_at)) { await finish('settled'); return 'already' } // this same payment marked it, and the server stopped before saying so
    if (!OPEN.includes(i.status)) return ask(`Invoice ${i.invoice_number} was paid by card, but it was already ${i.status === 'paid' ? 'paid' : 'cancelled'}`, `${got} came in. You may need to refund it in Stripe.`)
    const { data: done, error: e } = await supabaseAdmin.from('invoices').update({ status: 'paid', paid_at: at, updated_at: at }).eq('id', target).eq('business_id', bid).in('status', OPEN).select('id')
    if (e) throw new Error('invoice not marked paid: ' + e.message)
    if (!(done ?? []).length) throw new Error('invoice changed while it was being paid') // read again on the next send
    const { error: logErr } = await supabaseAdmin.from('activity_log').insert({ business_id: bid, action_type: 'invoice_paid_card', description: `Invoice ${i.invoice_number} was paid by card: ${got}.`, metadata: { invoice_id: target, payment: pi.id }, created_at: at })
    if (logErr) console.error('[pay] activity not logged:', logErr.message)
  } else {
    const link = (await load(bid)).links.find(l => l.id === target)
    if (!link || pi.currency !== 'aud' || pi.amount_received !== link.cents) return ask(`${got} came in on a payment link and does not match it`, link ? `“${link.what}” is for ${dollars(link.cents / 100)}.` : 'The link is no longer on your list.')
    if (link.state === 'paid' && mine(link.paid_at)) { await finish('settled'); return 'already' }
    if (link.state === 'paid') return ask(`“${link.what}” was paid twice`, `Another ${got} came in. You may need to refund it in Stripe.`)
    await change(bid, d => ({ doc: { ...d, links: d.links.map(l => (l.id === target ? { ...l, state: 'paid' as const, paid_at: at } : l)) } }))
  }
  await finish('settled'); return 'paid'
}
