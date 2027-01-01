/**
 * M99 — what the shop can show a bank about one disputed card payment: the order, the receipt, the times, the hand-over, the messages and any refund, on one page
 * the owner checks and sends to Stripe. Aria sends nothing. What is not on record is listed as missing, never filled in. Left out on purpose: the card, the
 * customer's phone and email, their other orders, and the address unless it was a delivery. Server only; the caller has checked this is the owner.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { handOvers } from '@/lib/licence/age-store'
import type { HandOver } from '@/lib/licence/age'
import { dollars } from '@/lib/money/made'
import { DISPUTE_KIND } from './card-alerts'
import { loadShop } from './shop-stripe'

export interface PackRow { label: string; /** null = Aria has no record of it. */ value: string | null }
export interface PackPart { title: string; rows: PackRow[]; lines?: Array<{ name: string; qty: number; amount: string | null }>; messages?: Array<{ at: string; how: string; text: string }> }
export interface Pack { title: string; about: string; /** What the bank said and by when, as on the card. */ says: string | null; shop: string; abn: string | null; made: string; parts: PackPart[]; missing: string[] }

type Row = Record<string, unknown>
type Read = { data: unknown; error: { message: string } | null }
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const cash = (v: unknown): string | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : dollars(Number(v)))

export interface PackFacts {
  tz: string; now: Date; shop: { name: string; abn: string | null }; card: { title: string; says: string | null; about: string }
  order?: Row | null; sale?: Row | null; hand?: HandOver | null; parcel?: Row | null
  invoice?: Row | null; booking?: Row | null
  texts?: Row[]; emails?: Row[]
  refund?: { state: string; cents: number; outside?: number; at: string } | null
}

/** Pure. */
export function buildPack(f: PackFacts): Pack {
  const when = (v: unknown): string | null => { const t = new Date(String(v ?? '')); return v && !Number.isNaN(t.getTime()) ? t.toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: f.tz }) : null }
  const day = (v: unknown): string | null => (v ? when(String(v).length === 10 ? v + 'T12:00:00Z' : v)?.replace(/,? (at )?\d{1,2}:\d{2}.*$/, '') ?? null : null)
  const parts: PackPart[] = [], o = f.order, missing: string[] = []
  if (o) {
    const delivered = o.fulfillment_type === 'delivery', items = Array.isArray(o.items) ? o.items as Row[] : []
    parts.push({ title: 'The order', rows: [
      { label: 'Order', value: str(o.order_number) }, { label: 'Name given', value: str(o.customer_name) },
      { label: 'How', value: o.fulfillment_type ? (delivered ? 'Delivery' : o.fulfillment_type === 'dine_in' ? 'Eating in' : 'Pick-up') : null },
      ...(delivered ? [{ label: 'Delivered to', value: str(o.delivery_address) }] : []),
      { label: 'Total', value: cash(o.total) },
    ], lines: items.map(i => { const qty = Number(i.quantity ?? i.qty ?? 1) || 1; return { name: str(i.product_name) ?? str(i.name) ?? 'Item', qty, amount: cash(i.line_total ?? (i.unit_price === undefined ? null : Number(i.unit_price) * qty)) } }) })
    if (!items.length) missing.push('What was ordered')
    parts.push({ title: 'When', rows: [
      { label: 'Ordered', value: when(o.created_at) }, { label: 'Paid', value: when(o.paid_at) }, { label: 'Accepted', value: when(o.accepted_at) },
      { label: 'Ready', value: when(o.ready_at) }, { label: delivered ? 'Handed over' : 'Picked up', value: when(o.picked_up_at) },
    ] })
    const p = f.parcel, h = f.hand
    if (delivered || p || h) parts.push({ title: 'Proof they got it', rows: [
      ...(delivered || p ? [{ label: 'Carrier', value: str(p?.carrier) }, { label: 'Tracking number', value: str(p?.tracking_number) }, { label: 'Carrier says', value: str(p?.carrier_status_detail) ?? str(p?.carrier_status) ?? str(p?.status) }, { label: 'Delivered', value: when(p?.delivered_at) }] : []),
      ...(h ? [{ label: 'ID at the hand-over', value: `${h.result === 'checked' ? 'Checked' : 'Refused' + (h.reason ? `: ${h.reason}` : '')}, ${when(h.at)}${h.by ? ` by ${h.by}` : ''}` }] : []),
    ] })
  }
  if (f.invoice) { const i = f.invoice; parts.push({ title: 'The invoice', rows: [{ label: 'Invoice', value: str(i.invoice_number) }, { label: 'Billed to', value: str(i.bill_to_name) }, { label: 'Dated', value: day(i.issue_date) }, { label: 'Total', value: cash(i.total) }, { label: 'Sent', value: when(i.sent_at) }, { label: 'Opened by them', value: when(i.viewed_at) }, { label: 'Accepted and signed', value: i.signed_at ? `${str(i.signed_by_name) ?? 'Signed'}, ${when(i.signed_at)}` : null }, { label: 'Paid', value: when(i.paid_at) }] }) }
  if (f.booking) { const b = f.booking; parts.push({ title: 'The booking', rows: [{ label: 'Name given', value: str(b.customer_name) }, { label: 'For', value: b.booking_date ? `${day(b.booking_date)}${b.booking_time ? ', ' + String(b.booking_time).slice(0, 5) : ''}` : null }, { label: 'People', value: b.party_size ? String(b.party_size) : null }, { label: 'Made', value: when(b.created_at) }, { label: 'Deposit', value: cash(b.deposit_amount) }, { label: 'How it ended', value: str(b.status)?.replace(/_/g, ' ') ?? null }, ...(b.cancelled_at ? [{ label: 'Cancelled', value: when(b.cancelled_at) }] : [])] }) }
  const s = f.sale
  if (o) parts.push({ title: 'The receipt', rows: [{ label: 'Receipt', value: str(s?.sale_number) }, { label: 'Date', value: when(s?.sale_completed_at ?? s?.created_at) }, { label: 'GST in the price', value: cash(s?.tax_amount) }, { label: 'Total', value: cash(s?.total_amount) }] })
  const messages = [
    ...(f.texts ?? []).map(m => ({ t: String(m.created_at), how: m.status === 'sent' ? 'Text' : 'Text, not delivered', text: str(m.body) ?? '' })),
    ...(f.emails ?? []).map(m => ({ t: String(m.created_at), how: m.status === 'sent' ? 'Email' : 'Email, not delivered', text: `Subject: ${str(m.subject) ?? 'not recorded'}` })),
  ].sort((a, b) => a.t.localeCompare(b.t)).map(m => ({ at: when(m.t) ?? 'Time not recorded', how: m.how, text: m.text }))
  parts.push({ title: 'Messages from the shop about it', rows: [], messages })
  if (!messages.length) missing.push('Any message to or from the customer about it')
  const r = f.refund, back = r ? r.cents + (r.outside ?? 0) : 0
  parts.push({ title: 'Refunds', rows: [{ label: 'Refunded', value: !r || !back ? 'None made through Aria' : r.state === 'done' ? `${dollars(back / 100)}, ${when(r.at)}` : `${dollars(back / 100)} was started, and Aria does not know if it went` }] })
  for (const p of parts) for (const x of p.rows) if (x.value === null) missing.push(`${p.title}: ${x.label.toLowerCase()}`)
  if (!o && !f.invoice && !f.booking) missing.unshift('What was bought: Aria keeps no more than the line above for this kind of payment')
  return { title: f.card.title, about: f.card.about, says: f.card.says, shop: f.shop.name, abn: f.shop.abn, made: when(f.now.toISOString())!, parts, missing }
}

/** Null: no such dispute card in this shop. Throws when something could not be read: a pack with a hole in it must not look finished. */
export async function loadPack(bid: string, cardId: string, now = new Date()): Promise<Pack | null> {
  const one = async (what: string, q: PromiseLike<Read>): Promise<Row | null> => { const r = await q; if (r.error) throw new Error(`${what} not read: ${r.error.message}`); return (r.data as Row | null) ?? null }
  const many = async (what: string, q: PromiseLike<Read>): Promise<Row[]> => { const r = await q; if (r.error) throw new Error(`${what} not read: ${r.error.message}`); return (r.data as Row[] | null) ?? [] }
  if (!/^[0-9a-f-]{36}$/i.test(cardId)) return null
  const card = await one('dispute', supabaseAdmin.from('aria_autopilot_actions').select('id, title, description, action_data').eq('id', cardId).eq('business_id', bid).eq('kind', DISPUTE_KIND).maybeSingle())
  if (!card) return null
  const d = (card.action_data ?? {}) as { payment?: string; about?: string; about_id?: string | null }, about = d.about ?? '', id = d.about_id ?? null
  const mine = (table: string, cols: string, key = id) => (key ? supabaseAdmin.from(table).select(cols).eq('id', key).eq('business_id', bid).maybeSingle() : Promise.resolve({ data: null, error: null }))
  const [tz, biz, order, invoice, booking, shopStripe] = await Promise.all([
    resolveBusinessTimezone(bid), one('shop', supabaseAdmin.from('businesses').select('name, abn').eq('id', bid).maybeSingle()),
    about.startsWith('order ') ? one('order', mine('pos_online_orders', 'id, order_number, customer_name, customer_phone, customer_email, fulfillment_type, delivery_address, total, items, created_at, paid_at, accepted_at, ready_at, picked_up_at, sale_id')) : null,
    about.startsWith('invoice ') ? one('invoice', mine('invoices', 'invoice_number, bill_to_name, bill_to_email, issue_date, total, sent_at, viewed_at, signed_at, signed_by_name, paid_at, created_at')) : null,
    about.startsWith('a booking') ? one('booking', mine('bookings', 'customer_name, customer_phone, customer_email, booking_date, booking_time, party_size, created_at, deposit_amount, status, cancelled_at')) : null,
    loadShop(bid),
  ])
  // Only a message that names this order or invoice: their other messages are not the bank's business.
  const ref = str(order?.order_number) ?? str(invoice?.invoice_number), word = ref?.replace(/[%_,()\\]/g, '') ?? ''
  const [sale, hands, parcels, texts, emails] = await Promise.all([
    order?.sale_id ? one('receipt', mine('pos_sales', 'sale_number, sale_completed_at, created_at, tax_amount, total_amount', String(order.sale_id))) : null,
    order ? handOvers(bid, [{ id: String(order.id), created_at: str(order.created_at), items: order.items }]) : null,
    word && order ? many('parcel', supabaseAdmin.from('deliveries').select('carrier, carrier_status, carrier_status_detail, status, tracking_number, delivered_at').eq('business_id', bid).eq('order_reference', word).order('created_at', { ascending: false }).limit(1)) : [],
    word ? many('texts', supabaseAdmin.from('sms_send_log').select('body, created_at, status').eq('business_id', bid).ilike('body', `%${word}%`).order('created_at').limit(50)) : [],
    word ? many('emails', supabaseAdmin.from('email_send_log').select('subject, created_at, status').eq('business_id', bid).ilike('subject', `%${word}%`).order('created_at').limit(50)) : [],
  ])
  if (hands?.error) throw new Error('hand-over not read: ' + hands.error)
  // "ORD-1" is also inside "ORD-10".
  const exact = new RegExp(`(^|[^A-Za-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9]|$)`)
  return buildPack({
    tz, now, shop: { name: str(biz?.name) ?? 'The shop', abn: str(biz?.abn) }, card: { title: String(card.title), says: str(card.description), about },
    order, sale, hand: order ? hands?.by.get(String(order.id)) ?? null : null, parcel: parcels[0] ?? null, invoice, booking,
    texts: texts.filter(t => exact.test(String(t.body))), emails: emails.filter(e => exact.test(String(e.subject))),
    refund: d.payment ? shopStripe.refunds[d.payment] ?? null : null,
  })
}
