import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * POS-1 — the money taken for a gift card. It is MONEY HELD, not revenue: the sale is counted when the card
 * is spent. So no pos_sales row is written (that would count it twice); the card's own ledger says how it was
 * paid, and cash also goes in the drawer's list, which the register count reads. Before this, cash taken for
 * a card made the drawer look over, and nothing said how a card was paid for.
 */
export const PAID_BY = ['cash', 'card', 'none'] as const
export type PaidBy = (typeof PAID_BY)[number]
const WORDS: Record<PaidBy, string> = { cash: 'Paid by cash', card: 'Paid by card', none: 'No payment taken' }

export const readPaidBy = (v: unknown): PaidBy | null => PAID_BY.find(p => p === v) ?? null
/** The ledger has no column for it, so it leads the note, in words the owner can read. */
export const paidNote = (paidBy: PaidBy | null, note: string | null) => [paidBy ? WORDS[paidBy] : null, note?.trim() || null].filter(Boolean).join('. ') || null
export const paidFromNote = (note: string | null | undefined): PaidBy | null => PAID_BY.find(p => (note ?? '').startsWith(WORDS[p])) ?? null

/** Returns an error message when it is not recorded; then nothing was. The caller must not hand over the card. */
export async function recordGiftCardMoney(db: SupabaseClient, p: {
  businessId: string; cardId: string; code: string; type: 'issue' | 'topup'; amount: number; balanceAfter: number
  paidBy: PaidBy | null; staffName: string | null; note: string | null
}): Promise<string | null> {
  const { data: row, error } = await db.from('gift_card_transactions').insert({
    gift_card_id: p.cardId, business_id: p.businessId, type: p.type, amount: p.amount, balance_after: p.balanceAfter,
    staff_name: p.staffName, note: paidNote(p.paidBy, p.note),
  }).select('id').single()
  if (error) return error.message
  if (p.paidBy !== 'cash') return null
  const { error: cashErr } = await db.from('pos_cash_movements').insert({
    business_id: p.businessId, type: 'cash_in', amount: p.amount, note: `Gift card ${p.type === 'issue' ? 'sold' : 'topped up'}, ending ${p.code.slice(-4)}`,
  })
  if (!cashErr) return null
  const { error: undo } = await db.from('gift_card_transactions').delete().eq('id', (row as { id: string }).id).eq('business_id', p.businessId)
  if (undo) console.error('[gift-card-money] ledger row left behind:', undo.message)
  return cashErr.message
}
