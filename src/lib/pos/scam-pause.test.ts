import { describe, it, expect } from 'vitest'
import { isGiftCardItem, giftCardTotal, shouldPauseGiftCardSale, shouldPauseRefund, readGiftCardWarnAmount, SCAM_PAUSE_QUESTION, DEFAULT_GIFT_CARD_WARN_AMOUNT } from './scam-pause'

// SCAM-FIX-1 P2 — "coached by a scammer" pause.
// MUTATION CHECKS (RUN-SCAM-FIX-1.md): (a) drop the threshold comparison → 'at or under the amount'
// goes red; (b) drop the acknowledgedUpTo comparison → 'answered once' goes red;
// (c) shouldPauseRefund always false → 'refund to card' goes red.

describe('isGiftCardItem', () => {
  it.each([
    ['Apple Gift Card $100'], ['Google Play 50'], ['Steam Wallet Card'], ['Prepaid Visa $250'],
    ['Store Gift Card'], ['eGift voucher'], ['iTunes'], ['PlayStation Store card'], ['Vanilla Visa 100'],
  ])('flags %s', (name) => { expect(isGiftCardItem(name)).toBe(true) })
  it.each([['Vanilla Latte'], ['Flat White'], ['Gin 700ml'], ['Card table'], ['Giftwrap ribbon']])('does not flag %s', (name) => {
    expect(isGiftCardItem(name)).toBe(false)
  })
  it('matches on category name too', () => { expect(isGiftCardItem('Apple $50', 'Gift Cards')).toBe(true) })
})

describe('shouldPauseGiftCardSale', () => {
  const lines = [
    { name: 'Google Play $100', lineTotal: 100 },
    { name: 'Google Play $100', lineTotal: 100 },
    { name: 'Flat White', lineTotal: 5 },
  ]
  it('counts only gift-card lines', () => { expect(giftCardTotal(lines)).toBe(200) })
  it('over the amount pauses', () => { expect(shouldPauseGiftCardSale(lines, 150, 0)).toBe(true) })
  it('at or under the amount does not pause', () => {
    expect(shouldPauseGiftCardSale(lines, 200, 0)).toBe(false)
    expect(shouldPauseGiftCardSale([{ name: 'Flat White', lineTotal: 500 }], 0, 0)).toBe(false)
  })
  it('answered once for this much → no second pause; adding more asks again', () => {
    expect(shouldPauseGiftCardSale(lines, 100, 200)).toBe(false)
    expect(shouldPauseGiftCardSale([...lines, { name: 'Steam card', lineTotal: 50 }], 100, 200)).toBe(true)
  })
})

describe('shouldPauseRefund', () => {
  it('refund to card (not the original payment) pauses', () => { expect(shouldPauseRefund('card')).toBe(true) })
  it('original payment, store credit, cash, exchange do not', () => {
    for (const m of ['original_payment', 'store_credit', 'cash', 'exchange', null]) expect(shouldPauseRefund(m)).toBe(false)
  })
})

describe('policy + wording', () => {
  it('owner amount read from enterprise_policies, default when unset', () => {
    expect(readGiftCardWarnAmount({})).toBe(DEFAULT_GIFT_CARD_WARN_AMOUNT)
    expect(readGiftCardWarnAmount({ gift_card_scam_warn_amount: 250 })).toBe(250)
    expect(readGiftCardWarnAmount({ gift_card_scam_warn_amount: 0 })).toBe(0)
    expect(readGiftCardWarnAmount({ gift_card_scam_warn_amount: 'junk' })).toBe(DEFAULT_GIFT_CARD_WARN_AMOUNT)
  })
  it('the staff question is the founder\'s wording', () => {
    expect(SCAM_PAUSE_QUESTION).toBe('Is someone on the phone telling you to do this? The owner never asks for this.')
  })
})
