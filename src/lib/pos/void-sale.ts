import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { isStockTracked } from '@/lib/products/availability'
import { resolveOutletId, adjustOutletStock } from '@/lib/inventory/outlet-stock'
import { recordSaleMovements, VOID_MOVEMENT_TYPE, type SaleMovementLine } from '@/lib/inventory/record-sale-movement'
import { reverseEarnOnSale } from '@/lib/loyalty/reverseEarnOnSale'
import { refundPreload } from '@/lib/loyalty/preload'
import { moveCreditNote } from '@/lib/pos/credit-note'
import { creditGiftCard } from '@/lib/pos/gift-card'
import { isOpen, NOT_HERE } from '@/lib/pos/open-bill-kind'
import { giveBackDeposit } from '@/lib/bookings/deposit-store'
import { creditSale } from '@/lib/accounts/ledger'
import { tendersOf, type RefundSaleRow } from '@/lib/pos/refund-math'

/**
 * POS-1 — what a void does, once, for the three routes that void a sale. Each had its own copy: one put
 * stock back before the sale was voided (so a failed void still moved stock), one never raised the count
 * the till reads, one raised it for items that are not counted, and none gave a gift card its money back.
 */
export type VoidResult = { ok: true; warnings: string[] } | { ok: false; status: number; error: string }

type VoidableSale = RefundSaleRow & { id: string; source?: string | null; status: string | null; sale_number?: string | null; outlet_id?: string | null; customer_id?: string | null; gift_card_id?: string | null }

export async function voidSale(db: SupabaseClient, p: { businessId: string; sale: VoidableSale; userId: string; reason: string | null; writtenBy: string }): Promise<VoidResult> {
  const { businessId, sale } = p
  if (sale.status === 'voided') return { ok: false, status: 400, error: 'already_voided' }
  if (isOpen(sale)) return { ok: false, status: 409, error: NOT_HERE }
  if (sale.status === 'refunded') return { ok: false, status: 400, error: 'A refund cannot be voided.' }
  const { data: refunds, error: refundsErr } = await db.from('pos_sales').select('id').eq('business_id', businessId).eq('status', 'refunded')
    .or(`original_sale_id.eq.${sale.id},parent_sale_id.eq.${sale.id}`).limit(1)
  if (refundsErr) return { ok: false, status: 500, error: refundsErr.message }
  if (refunds?.length) return { ok: false, status: 409, error: 'Part of this sale was already refunded. Refund the rest instead of voiding it.' }

  const was = sale.status
  // The sale is voided first, and only by one request: whoever changes the status does the rest.
  const { data: mine, error: voidErr } = await db.from('pos_sales').update({
    status: 'voided', void_reason: p.reason, last_edited_at: new Date().toISOString(), last_edited_by: p.userId,
  }).eq('id', sale.id).eq('business_id', businessId).eq('status', sale.status ?? 'completed').select('id')
  if (voidErr) return { ok: false, status: 500, error: voidErr.message }
  if (mine && mine.length === 0) return { ok: false, status: 409, error: 'This sale was changed by someone else just now. Open it again.' }

  // A held or open bill moved no stock, points or money: there is nothing more to undo. An online card order that
  // is not paid yet ('pending') did take its stock when it was placed.
  if (was !== 'completed' && was !== 'pending') return { ok: true, warnings: [] }
  const warnings: string[] = []

  const { data: items, error: itemsErr } = await db.from('pos_sale_items').select('product_id, quantity').eq('sale_id', sale.id)
  if (itemsErr) warnings.push('The stock was NOT put back: ' + itemsErr.message)
  const ids = [...new Set((items ?? []).map((i: { product_id: string | null }) => i.product_id).filter(Boolean))] as string[]
  const { data: products, error: prodErr } = ids.length
    ? await db.from('pos_products').select('id, track_stock, track_inventory').in('id', ids).eq('business_id', businessId)
    : { data: [], error: null }
  if (prodErr) warnings.push('The stock was NOT put back: ' + prodErr.message)
  const counted = new Set((products ?? []).filter(isStockTracked).map((x: { id: string }) => x.id))
  const outletId = await resolveOutletId(db, businessId, sale.outlet_id ?? null)
  const lines: SaleMovementLine[] = []
  for (const i of (items ?? []) as Array<{ product_id: string | null; quantity: number }>) {
    if (!i.product_id || !counted.has(i.product_id)) continue
    const qty = Math.abs(Number(i.quantity)) || 0
    const { error } = await supabaseAdmin.rpc('increment_numeric', { p_table: 'pos_products', p_id: i.product_id, p_column: 'stock_quantity', p_amount: qty })
    if (error) console.error('[void-sale] stock_quantity not restored:', i.product_id, error.message)
    lines.push({ itemId: i.product_id, quantitySold: qty, newStock: await adjustOutletStock(db, { businessId, outletId, productId: i.product_id, delta: qty }) })
  }
  await recordSaleMovements(db, { businessId, saleId: sale.id, saleNumber: sale.sale_number ?? null, lines, movementType: VOID_MOVEMENT_TYPE, outletId, writtenBy: p.writtenBy })
  if (was === 'pending') return { ok: true, warnings }

  try { await reverseEarnOnSale({ businessId, saleId: sale.id, totalAmount: Number(sale.total_amount ?? 0) }) }
  catch (e) { console.error('[void-sale] points not reversed:', (e as Error).message) }

  const { data: paid, error: paidErr } = await db.from('pos_sale_payments').select('method, amount, amount_cents').eq('sale_id', sale.id)
  if (paidErr) console.error('[void-sale] payment lines unread:', paidErr.message)
  const tenders = tendersOf(sale, paid ?? [])
  if (tenders.gift_card) {
    const back = sale.gift_card_id
      ? await creditGiftCard(db, { businessId, cardId: sale.gift_card_id, forId: sale.id, amount: tenders.gift_card, note: 'Sale voided' })
      : { ok: false as const, error: 'the sale does not say which card' }
    if (!back.ok) warnings.push(`A$${tenders.gift_card.toFixed(2)} was NOT put back on the gift card (${back.error}). Top it up by hand.`)
  }
  if (tenders.store_credit) {
    const back = await moveCreditNote(db, { businessId, code: String(sale.gift_card_code ?? ''), forId: sale.id, amount: -tenders.store_credit, note: 'Sale voided' })
    if (!back.ok) warnings.push(`A$${tenders.store_credit.toFixed(2)} was NOT put back on credit note ${sale.gift_card_code ?? ''} (${back.error}).`)
  }
  if (tenders.preload) {
    try {
      if (!sale.customer_id) throw new Error('the sale has no customer')
      await refundPreload(businessId, sale.customer_id, tenders.preload, 'pos-void:' + sale.id, 'Sale voided')
    } catch (e) { warnings.push(`A$${tenders.preload.toFixed(2)} was NOT put back on the customer's store credit (${(e as Error).message}). Correct it by hand.`) }
  }
  if (tenders.booking_deposit) {
    const back = await giveBackDeposit(businessId, String(sale.gift_card_code ?? ''), sale.id, sale.id, Math.round(tenders.booking_deposit * 100)).catch((e: Error) => ({ ok: false as const, error: e.message }))
    if (!back.ok) warnings.push(`A$${tenders.booking_deposit.toFixed(2)} was NOT put back on the booking deposit (${back.error}).`)
  }
  if (tenders.account) {
    try { await creditSale(businessId, { forId: sale.id, saleId: sale.id, customerId: sale.customer_id ?? null, cents: Math.round(tenders.account * 100), why: `Sale ${sale.sale_number ?? ''} voided`, user: p.userId }) }
    catch (e) { warnings.push(`A$${tenders.account.toFixed(2)} was NOT taken off the customer's account (${(e as Error).message}). Add a credit note to it by hand.`) }
  }
  return { ok: true, warnings }
}
