import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { businessToday } from '@/lib/date-au'

/**
 * POS-1 — the one place a gift card's balance moves because of a sale.
 *
 * ONCE: the history row is written first. A unique index (gift_card_txn_redeem_per_sale) allows one
 * 'redeem' row per card and sale, so the same sale sent twice cannot take the money twice.
 * NEVER SHORT, NEVER TWICE BY TWO TILLS: the balance is changed only if it still holds the value that
 * was just read. The till that loses the race reads again, and is refused if the rest is not enough.
 */
export interface GiftCardRow {
  id: string; code: string | null; balance: number | string | null; is_active: boolean | null
  expires_at: string | null; voided_at?: string | null; redeemed_amount?: number | string | null
}
export const GIFT_CARD_COLUMNS = 'id, code, balance, is_active, expires_at, voided_at, redeemed_amount'

const money = (n: number) => 'A$' + n.toFixed(2)
const cents = (n: unknown) => Math.round((Number(n) || 0) * 100)
export const cleanCode = (code: unknown) => String(code ?? '').toUpperCase().trim()

/** Why this card cannot be used, or null. A card is good through the whole of its expiry day. */
export function giftCardProblem(card: GiftCardRow | null, today: string = businessToday()): string | null {
  if (!card) return 'Gift card not found'
  if (card.voided_at || card.is_active === false) return 'Gift card has been cancelled'
  if (card.expires_at && String(card.expires_at).slice(0, 10) < today) return 'Gift card has expired'
  if (cents(card.balance) <= 0) return 'Gift card has no remaining balance'
  return null
}

/** `status`: 402 = refused, a person has to look (the till keeps the sale and says why); 409 and 500 = try again. */
export type GiftCardResult = { ok: true; already: boolean; balance: number } | { ok: false; status: 402 | 409 | 500; error: string }

export async function findGiftCard(db: SupabaseClient, businessId: string, code: string): Promise<{ card: GiftCardRow | null; error: string | null }> {
  // Codes are not unique in the database, so two rows are possible: the oldest is the one that answers.
  const { data, error } = await db.from('pos_gift_cards').select(GIFT_CARD_COLUMNS)
    .eq('business_id', businessId).eq('code', cleanCode(code)).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return { card: (data as GiftCardRow | null) ?? null, error: error?.message ?? null }
}

/** Before a sale is written: can this card pay `amount`? */
export function cannotPay(card: GiftCardRow | null, amount: number): string | null {
  const no = giftCardProblem(card)
  if (no) return no
  return cents(card!.balance) < cents(amount) ? `Gift card has only ${money(cents(card!.balance) / 100)} left; this needs ${money(amount)}.` : null
}

const STILL_WRITING_MS = 60_000

export async function chargeGiftCard(db: SupabaseClient, p: { businessId: string; card: GiftCardRow; saleId: string; amount: number; staff?: string | null }): Promise<GiftCardResult> {
  const amount = cents(p.amount) / 100
  if (amount <= 0) return { ok: true, already: false, balance: Number(p.card.balance) || 0 }
  const read = () => db.from('pos_gift_cards').select(GIFT_CARD_COLUMNS).eq('id', p.card.id).eq('business_id', p.businessId).maybeSingle()
  const move = (from: number, to: number, redeemed: number, held: unknown) => db.from('pos_gift_cards')
    .update({ balance: to, redeemed_amount: (cents(redeemed) + cents(from) - cents(to)) / 100, last_used_at: new Date().toISOString() })
    .eq('id', p.card.id).eq('business_id', p.businessId).eq('balance', held).select('id')

  for (let i = 0; i < 5; i++) {
    const { data: now, error: readErr } = await read()
    if (readErr) return { ok: false, status: 500, error: readErr.message }
    const card = now as GiftCardRow | null

    const { data: prior, error: priorErr } = await db.from('gift_card_transactions').select('id, amount, balance_after, created_at')
      .eq('gift_card_id', p.card.id).eq('sale_id', p.saleId).eq('type', 'redeem').limit(1).maybeSingle()
    if (priorErr) return { ok: false, status: 500, error: priorErr.message }
    if (prior) return finishEarlier(db, p.businessId, card, prior as LedgerRow, move)

    const no = cannotPay(card, amount)
    if (no) return { ok: false, status: 402, error: no }
    const held = card!.balance, from = cents(held) / 100, to = (cents(held) - cents(amount)) / 100
    const { data: row, error: rowErr } = await db.from('gift_card_transactions').insert({
      gift_card_id: p.card.id, business_id: p.businessId, sale_id: p.saleId, type: 'redeem', amount, balance_after: to,
      staff_name: p.staff ?? null, created_at: new Date().toISOString(),
    }).select('id').single()
    if (rowErr?.code === '23505') return { ok: false, status: 409, error: 'This sale is still being saved.' }
    if (rowErr || !row) return { ok: false, status: 500, error: rowErr?.message ?? 'The gift card history could not be written.' }

    const { data: moved, error: moveErr } = await move(from, to, Number(card!.redeemed_amount) || 0, held)
    if (!moveErr && moved?.length) return { ok: true, already: false, balance: to }
    // Another till used the card in between: this row says something that did not happen.
    const { error: undoErr } = await db.from('gift_card_transactions').delete().eq('id', (row as { id: string }).id)
    if (moveErr || undoErr) return { ok: false, status: 500, error: (moveErr ?? undoErr)!.message }
  }
  return { ok: false, status: 409, error: 'The gift card is being used on another till. Trying again.' }
}

interface LedgerRow { id: string; amount: number | string; balance_after: number | string; created_at: string }

/** The history already has this sale. Either the balance moved too, or the server died in between and it still has to. */
async function finishEarlier(
  db: SupabaseClient, businessId: string, card: GiftCardRow | null, prior: LedgerRow,
  move: (from: number, to: number, redeemed: number, held: unknown) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
): Promise<GiftCardResult> {
  const before = (cents(prior.amount) + cents(prior.balance_after)) / 100
  const done: GiftCardResult = { ok: true, already: true, balance: Number(card?.balance) || 0 }
  if (!card || cents(card.balance) !== cents(before)) return done
  const { data: last, error } = await db.from('gift_card_transactions').select('id, created_at')
    .eq('gift_card_id', card.id).eq('business_id', businessId).order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (error) return { ok: false, status: 500, error: error.message }
  if ((last as { id?: string } | null)?.id !== prior.id) return done
  if (Date.now() - new Date(prior.created_at).getTime() < STILL_WRITING_MS) return { ok: false, status: 409, error: 'This sale is still being saved.' }
  const { data: moved, error: moveErr } = await move(before, Number(prior.balance_after), Number(card.redeemed_amount) || 0, card.balance)
  if (moveErr) return { ok: false, status: 500, error: moveErr.message }
  return moved?.length ? { ok: true, already: true, balance: Number(prior.balance_after) } : done
}

function rowId(what: string): string {
  const h = createHash('sha256').update(what).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/**
 * Put money back on the card. `forId` is what it is for: the refund's own sale id, or the voided sale's.
 * The history row's id is derived from it, so giving the same thing back twice does nothing.
 */
export async function creditGiftCard(db: SupabaseClient, p: { businessId: string; cardId: string; forId: string; amount: number; note: string; staff?: string | null }): Promise<GiftCardResult> {
  const amount = cents(p.amount) / 100
  if (amount <= 0) return { ok: true, already: false, balance: 0 }
  const id = rowId('gift-card-back:' + p.cardId + ':' + p.forId)
  for (let i = 0; i < 5; i++) {
    const { data, error } = await db.from('pos_gift_cards').select(GIFT_CARD_COLUMNS).eq('id', p.cardId).eq('business_id', p.businessId).maybeSingle()
    if (error) return { ok: false, status: 500, error: error.message }
    const card = data as GiftCardRow | null
    if (!card) return { ok: false, status: 402, error: 'The gift card no longer exists.' }
    const to = (cents(card.balance) + cents(amount)) / 100
    const { error: rowErr } = await db.from('gift_card_transactions').insert({
      id, gift_card_id: card.id, business_id: p.businessId, sale_id: p.forId, type: 'refund', amount, balance_after: to,
      staff_name: p.staff ?? null, note: p.note, created_at: new Date().toISOString(),
    })
    if (rowErr?.code === '23505') return { ok: true, already: true, balance: Number(card.balance) || 0 }
    if (rowErr) return { ok: false, status: 500, error: rowErr.message }
    // redeem_gift_card switches a card off when it empties it: money coming back switches that one on again.
    // One the owner cancelled (there is still money on it, or voided_at is set) stays off.
    let q = db.from('pos_gift_cards').update({
      balance: to, redeemed_amount: Math.max(0, cents(card.redeemed_amount) - cents(amount)) / 100, ...(card.voided_at || cents(card.balance) > 0 ? {} : { is_active: true }),
    }).eq('id', card.id).eq('business_id', p.businessId)
    q = card.balance == null ? q.is('balance', null) : q.eq('balance', card.balance)
    const { data: moved, error: moveErr } = await q.select('id')
    if (!moveErr && moved?.length) return { ok: true, already: false, balance: to }
    const { error: undoErr } = await db.from('gift_card_transactions').delete().eq('id', id)
    if (moveErr || undoErr) return { ok: false, status: 500, error: (moveErr ?? undoErr)!.message }
  }
  return { ok: false, status: 409, error: 'The gift card is being used on another till. Try again.' }
}
