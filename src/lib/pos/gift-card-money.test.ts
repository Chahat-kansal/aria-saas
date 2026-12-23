/** POS-1 — money taken for a gift card: in the drawer and in the card's history, never in the sales. */
import { beforeEach, describe, expect, it } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
import { paidFromNote, paidNote, readPaidBy, recordGiftCardMoney, type PaidBy } from './gift-card-money'
import { readTillMoney } from './till-money'

let db: MemoryDb
const sell = (paidBy: PaidBy | null, amount = 50) => recordGiftCardMoney(db.client as never, { businessId: 'b1', cardId: 'g1', code: 'AB12-CD34', type: 'issue', amount, balanceAfter: amount, paidBy, staffName: null, note: 'Issued to Sam' })
const till = () => readTillMoney(db.client as never, 'b1', { id: 's1', opened_at: '2020-01-01T00:00:00Z', opening_float: 100 })
beforeEach(() => { db = memoryDb({ gift_card_transactions: [], pos_cash_movements: [], pos_sales: [], pos_sale_payments: [] }) })
const stampAll = () => { for (const t of ['gift_card_transactions', 'pos_cash_movements']) for (const r of db.tables[t]) r.created_at ??= '2026-01-01T00:00:00Z' }

describe('selling a gift card', () => {
  it('for cash: the drawer expects it, and it is not takings', async () => {
    expect(await sell('cash')).toBeNull(); stampAll()
    expect(db.tables.pos_cash_movements).toMatchObject([{ business_id: 'b1', type: 'cash_in', amount: 50, note: 'Gift card sold, ending CD34' }])
    expect(await till()).toMatchObject({ expectedCash: 150, takings: 0, cashMoved: 50, giftCardsByCard: 0 }); expect(db.tables.pos_sales).toEqual([])
  })
  it('by card: the drawer does not change, and the card machine\'s extra is explained', async () => {
    await sell('card', 80); await sell('none', 20); stampAll(); expect(await till()).toMatchObject({ expectedCash: 100, takings: 0, giftCardsByCard: 80 })
  })
  it('says in words how it was paid, and an old row says nothing', () => {
    expect(paidNote('card', 'Issued to Sam')).toBe('Paid by card. Issued to Sam'); expect(paidFromNote('Paid by card. Issued to Sam')).toBe('card')
    expect(paidFromNote('Issued to Sam')).toBeNull(); expect(paidNote(null, null)).toBeNull(); expect(readPaidBy('cheque')).toBeNull()
  })
})
