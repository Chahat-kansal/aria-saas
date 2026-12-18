// SCAM-FIX-1 P2 — "coached by a scammer" pause at the till.
//
// The scam: someone phones the shop pretending to be the owner, head office, the bank or the ATO and
// talks a staff member through buying gift cards (Apple, Google Play, Steam, prepaid Visa…) or
// refunding money to "a different card". The defence is a short pause with one question the staff
// member must answer before the till continues.
//
// LOCAL ONLY. Everything here is pure and synchronous — it runs on data already in the browser
// (the cart, the owner's threshold loaded at mount). No network call is awaited on the sale path;
// the acknowledgement is logged fire-and-forget (see logScamPause).

/** The words the staff member sees. Fixed by the founder's brief (19 Dec 2026). */
export const SCAM_PAUSE_QUESTION = 'Is someone on the phone telling you to do this? The owner never asks for this.'

/** Default when the owner has not set an amount. A warning, never a block — the owner can raise it. */
export const DEFAULT_GIFT_CARD_WARN_AMOUNT = 100

// Store gift cards and the third-party cards scammers ask for by name.
const GIFT_CARD_RE = new RegExp([
  'gift\\s*-?\\s*cards?', 'giftcards?', 'e-?gift', 'gift\\s*voucher',
  'itunes', 'app\\s*store\\s*(&|and)?\\s*itunes', 'apple\\s*(gift|card)', 'google\\s*play',
  'steam\\s*(card|wallet|gift)', 'prepaid\\s*(visa|master\\s*card|card|debit)', 'vanilla\\s*(visa|mastercard|gift|prepaid)',
  'paysafe\\s*card', 'razer\\s*gold', 'xbox\\s*(gift|card|live)', 'playstation\\s*(store|network|card|plus)', 'psn\\s*card',
  'nintendo\\s*e-?shop', 'netflix\\s*(gift|card)', 'amazon\\s*(gift|card)', 'ebay\\s*(gift|card)', 'ultimate\\s*gift',
  'neosurf', 'roblox\\s*(gift|card)', 'spotify\\s*(gift|card)', 'uber\\s*(gift|card)',
].join('|'), 'i')

export function isGiftCardItem(name: string | null | undefined, categoryName?: string | null): boolean {
  return GIFT_CARD_RE.test(String(name ?? '')) || GIFT_CARD_RE.test(String(categoryName ?? ''))
}

export interface PauseLine { name: string | null | undefined; categoryName?: string | null; lineTotal: number }

/** Dollar value of gift-card lines in the cart. */
export function giftCardTotal(lines: PauseLine[]): number {
  let t = 0
  for (const l of lines) if (isGiftCardItem(l.name, l.categoryName)) t += Math.max(0, Number(l.lineTotal) || 0)
  return Math.round(t * 100) / 100
}

export function readGiftCardWarnAmount(policies: unknown): number {
  const p = (policies && typeof policies === 'object' ? policies : {}) as Record<string, unknown>
  const v = p.gift_card_scam_warn_amount
  if (v === null || v === undefined || v === '') return DEFAULT_GIFT_CARD_WARN_AMOUNT
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_GIFT_CARD_WARN_AMOUNT
}

/**
 * Pause when gift cards in the cart exceed the owner's amount AND the staff member has not already
 * answered for at least this much (adding more gift cards after answering asks again).
 */
export function shouldPauseGiftCardSale(lines: PauseLine[], warnAmount: number, acknowledgedUpTo: number): boolean {
  const total = giftCardTotal(lines)
  if (total <= 0) return false
  if (total <= warnAmount + 0.005) return false
  return total > acknowledgedUpTo + 0.005
}

/**
 * Pause when a refund goes to a card the till cannot tie to the original sale: refund method 'card'
 * chosen instead of 'original_payment'. (The till does not record card numbers, so "a different
 * card" is exactly "not the original payment".)
 */
export function shouldPauseRefund(refundMethod: string | null | undefined): boolean {
  return refundMethod === 'card'
}

export type ScamPauseKind = 'gift_card_sale' | 'refund_to_other_card'
export type ScamPauseDecision = 'continued' | 'cancelled'

/**
 * Log the staff member's answer to the existing audit path (pos_audit_log via /api/pos/audit-log).
 * FIRE-AND-FORGET: never awaited by the caller, keepalive so it survives a page change, errors only
 * logged. The sale/refund never waits on it.
 */
export function logScamPause(entry: { kind: ScamPauseKind; decision: ScamPauseDecision; amount: number; pos_user_id?: string | null; sale_ref?: string | null }): void {
  try {
    void fetch('/api/pos/audit-log', {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
    }).catch(e => console.warn('[scam-pause] log failed (non-fatal):', e))
  } catch (e) { console.warn('[scam-pause] log failed (non-fatal):', e) }
}
