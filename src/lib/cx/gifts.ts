/**
 * CX-APP-2 — a customer buys a gift card on their phone and sends the link themselves (we message nobody).
 * The card exists only after Stripe itself says the payment succeeded, and one payment can only ever make one card:
 * the card's own id comes from the payment's id. Sold cards are money held, not revenue (gift-card-money.ts).
 */
import { createHash, randomInt } from 'node:crypto'
import type Stripe from 'stripe'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd, businessToday } from '@/lib/date-au'

export const GIFT_KIND = 'gift_card'
/** Australian Consumer Law: a gift card must last at least three years. An owner may give longer, never less. */
export const MIN_MONTHS = 36
/** Not "Paid by card": those words mean the shop's own card machine, and the till's end-of-day count adds them up. */
export const ONLINE_NOTE = 'Paid online'

export function idFrom(seed: string): string {
  const h = createHash('sha256').update(seed).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const giftCode = () => Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')).join('-')
export function giftExpiry(today: string, months: number | null | undefined): string {
  const m = Math.max(MIN_MONTHS, Math.round(Number(months) || 0)), [y, mo, d] = today.split('-').map(Number) as [number, number, number]
  const total = mo - 1 + m, ny = y + Math.floor(total / 12), nm = total % 12, last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate()
  // One day over, so the last day is a full one wherever the card is read.
  return addDaysYmd(`${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`, 1)
}

type Paid = Pick<Stripe.PaymentIntent, 'id' | 'status' | 'amount_received' | 'currency' | 'metadata'>
export type Issued = { ok: true; id: string } | { ok: false; error: string; retry: boolean }
/** Safe to call twice (the page and Stripe's own message both do): the second call finds the first one's card. */
export async function issueGift(pi: Paid): Promise<Issued> {
  const m = (pi.metadata ?? {}) as Record<string, string>
  if (m.kind !== GIFT_KIND || !m.business_id) return { ok: false, error: 'This is not a gift card payment.', retry: false }
  if (pi.status !== 'succeeded' || pi.currency !== 'aud' || !(pi.amount_received > 0)) return { ok: false, error: 'The payment has not gone through yet.', retry: false }
  // MS-MONEY (M93d) — exactly the amount asked for. Payments started before this do not say it.
  if (m.cents && Number(m.cents) !== pi.amount_received) { console.error('[gifts] paid amount does not match, no card made:', pi.id); return { ok: false, error: 'The amount paid does not match. Please ask the shop.', retry: false } }
  const id = idFrom('gift:' + pi.id), amount = pi.amount_received / 100
  const [biz, set] = await Promise.all([
    supabaseAdmin.from('businesses').select('timezone').eq('id', m.business_id).maybeSingle(),
    supabaseAdmin.from('gift_card_settings').select('expiry_months').eq('business_id', m.business_id).maybeSingle(),
  ])
  if (biz.error || set.error || !biz.data) { console.error('[gifts] shop unread:', (biz.error ?? set.error)?.message); return { ok: false, error: 'The card is being made. Please try again in a moment.', retry: true } }
  const now = new Date().toISOString()
  const { error } = await supabaseAdmin.from('pos_gift_cards').insert({
    id, business_id: m.business_id, code: giftCode(), balance: amount, initial_balance: amount, is_active: true, issued_at: now,
    recipient_name: m.recipient || null, personal_message: [m.message, m.from ? 'From ' + m.from : ''].filter(Boolean).join('\n') || null,
    expires_at: giftExpiry(businessToday(biz.data.timezone as string | null), set.data?.expiry_months as number | null),
  })
  if (error && error.code !== '23505') { console.error('[gifts] card not saved for', pi.id, error.message); return { ok: false, error: 'You have paid, and the card is still being made. Please try again in a moment.', retry: true } }
  const { error: ledgerErr } = await supabaseAdmin.from('gift_card_transactions').insert({
    id: idFrom('gift-ledger:' + pi.id), business_id: m.business_id, gift_card_id: id, type: 'issue', amount, balance_after: amount, note: ONLINE_NOTE + '. ' + pi.id,
  })
  if (ledgerErr && ledgerErr.code !== '23505') { console.error('[gifts] ledger row not saved for', pi.id, ledgerErr.message); return { ok: false, error: 'You have paid, and the card is still being made. Please try again in a moment.', retry: true } }
  return { ok: true, id }
}
