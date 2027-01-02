/**
 * POS-1 — how a sale's tender is stored.
 *
 * pos_sales.payment_method accepts only cash, card, eftpos, split, gift_card and other. The till also
 * takes "Direct deposit" and "Store credit": those two were refused by the database every time, so a sale
 * paid that way was never saved. They are stored as 'other', with the real name in payment_subtype.
 * The tender line (pos_sale_payments.method) keeps the real name: it has no such limit.
 */
const STORED = new Set(['cash', 'card', 'eftpos', 'split', 'gift_card', 'other'])

export function saleMethod(method: string | null | undefined): { payment_method: string; payment_subtype?: string } {
  const m = method || 'cash'
  return STORED.has(m) ? { payment_method: m } : { payment_method: 'other', payment_subtype: m }
}

/** The tender's real name, whichever column holds it. */
export const tenderOf = (s: { payment_method?: string | null; payment_subtype?: string | null }): string =>
  s.payment_method === 'other' && s.payment_subtype ? s.payment_subtype : s.payment_method || 'cash'

const LABELS: Record<string, string> = {
  cash: 'Cash', card: 'Card', eftpos: 'EFTPOS', split: 'Split', gift_card: 'Gift card', direct_deposit: 'Direct deposit',
  preload: 'Store credit', store_credit: 'Credit note', other: 'Other', online: 'Online', layby: 'Layby', account: 'On account', booking_deposit: 'Booking deposit',
}
export const tenderLabel = (m: string | null | undefined): string => LABELS[m || 'cash'] ?? String(m).replace(/_/g, ' ')

/** A credit note is typed into the same box as a gift card. Gift-card codes are groups of four: XXXX-XXXX-…, never SC-. */
export const isCreditNoteCode = (code: string | null | undefined): boolean => /^SC-/i.test(String(code ?? '').trim())

/** MS-BOOK (M198) — a booking deposit is typed or picked in the same box: BD-XXXXXXXX. */
export const isDepositCode = (code: string | null | undefined): boolean => /^BD-/i.test(String(code ?? '').trim())
/** Which balance a code in that box is paid from. */
export const codeTender = (code: string | null | undefined): 'store_credit' | 'booking_deposit' | 'gift_card' => isCreditNoteCode(code) ? 'store_credit' : isDepositCode(code) ? 'booking_deposit' : 'gift_card'
