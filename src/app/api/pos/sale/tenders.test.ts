/** POS-1 — what /api/pos/sale does with refunds posted the old way, and with a bill paid by more than one tender. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { state, reset, jsonReq, call } from '@/app/api/pos/lr5-fake-db'
const createSale = vi.fn(async (..._a: unknown[]) => ({ sale: { id: 's1' }, error: null, status: 200, voided: false }))
vi.mock('@/lib/pos/create-sale', () => ({ createSale: (...a: unknown[]) => createSale(...a) }))
vi.mock('@/lib/supabase-server', async () => ({ createServerSupabaseClient: (await import('@/app/api/pos/lr5-fake-db')).fakeDb }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, h: unknown) => h, setSentryContext: () => {} }))
import { POST } from './route'
const post = (over: object) => call(POST, jsonReq('http://x/api/pos/sale', 'POST', { items: [{ product_id: 'p1', quantity: 1, unit_price: 20, line_total: 20 }], subtotal: 20, total_amount: 20, payment_method: 'card', ...over }))
const sent = () => createSale.mock.calls[0][1] as Record<string, unknown>
beforeEach(() => { reset(); createSale.mockClear(); state.tables.user_active_business = [{ user_id: 'u1', business_id: 'b1' }] })
describe('POST /api/pos/sale', () => {
  it('a refund posted the old way is refused in words, not voided quietly', async () => {
    for (const bad of [{ total_amount: -5 }, { original_sale_id: 'x' }, { items: [{ quantity: -1, unit_price: 5 }] }]) {
      const r = await post(bad); expect(r.status).toBe(400); expect((await r.json()).error).toContain('NOT recorded')
    }
    expect(createSale).not.toHaveBeenCalled()
  })
  it('gift card for part, cash for the rest', async () => {
    expect((await post({ payment_method: 'split', gift_card_code: 'AA', split_payments: [{ method: 'gift_card', amount: 12 }, { method: 'cash', amount: 8 }] })).status).toBe(200)
    expect(sent()).toMatchObject({ giftCard: { code: 'AA', amount: 12 }, splitPayments: [{ method: 'gift_card', amount: 12 }, { method: 'cash', amount: 8 }] })
  })
  it('payments that do not add up to the bill, or a card without a code, are refused', async () => {
    expect((await post({ payment_method: 'split', split_payments: [{ method: 'cash', amount: 5 }] })).status).toBe(400)
    expect((await post({ payment_method: 'gift_card' })).status).toBe(400)
  })
  it('a credit note in the gift-card box is spent as one; the deposit reference arrives', async () => {
    await post({ payment_method: 'gift_card', gift_card_code: 'SC-1' }); expect(sent()).toMatchObject({ paymentMethod: 'store_credit', giftCard: { code: 'SC-1', amount: 20 } })
    createSale.mockClear(); await post({ payment_method: 'direct_deposit', direct_deposit_ref: 'R9' }); expect(sent()).toMatchObject({ directDepositRef: 'R9', giftCard: null })
  })
})
