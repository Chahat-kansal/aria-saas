import { allRows } from '@/lib/pos/read-all'
import { noted } from '@/lib/db/saved'
import { isStockTracked } from '@/lib/products/availability'
import { SupabaseClient } from '@supabase/supabase-js'
import { resolveOutletId, adjustOutletStock } from '@/lib/inventory/outlet-stock'
import { refundWorth, splitRefund, tendersOf, type RefundItemRow, type RefundSaleRow, type Tenders } from '@/lib/pos/refund-math'
import { saleMethod } from '@/lib/pos/tenders'
import { creditGiftCard } from '@/lib/pos/gift-card'
import { moveCreditNote } from '@/lib/pos/credit-note'
import { refundPreload } from '@/lib/loyalty/preload'
import { giveBackDeposit } from '@/lib/bookings/deposit-store'
import { creditSale } from '@/lib/accounts/ledger'
import { reverseEarnOnSale } from '@/lib/loyalty/reverseEarnOnSale'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { recordSaleMovements, RETURN_MOVEMENT_TYPE, type SaleMovementLine } from '@/lib/inventory/record-sale-movement'

export const REASON_CODES = [
  'changed_mind','faulty_defective','wrong_item','damaged_in_transit',
  'not_as_described','expired','duplicate_purchase','other',
] as const
export type ReasonCode = typeof REASON_CODES[number]

export const REASON_LABELS: Record<ReasonCode, string> = {
  changed_mind: 'Changed mind',
  faulty_defective: 'Faulty / defective',
  wrong_item: 'Wrong item sent',
  damaged_in_transit: 'Damaged in transit',
  not_as_described: 'Not as described',
  expired: 'Expired / out of date',
  duplicate_purchase: 'Duplicate purchase',
  other: 'Other',
}

export const REFUND_METHODS = ['original_payment','store_credit','cash','card','exchange'] as const
export type RefundMethod = typeof REFUND_METHODS[number]

export const CONDITIONS = ['new','good','damaged','quarantine','dispose'] as const
export type Condition = typeof CONDITIONS[number]

export const CONDITION_RESTOCKS: Record<Condition, boolean> = {
  new: true, good: true, damaged: false, quarantine: false, dispose: false,
}

export interface ReturnLineInput {
  original_item_id: string
  product_id: string | null
  product_name: string
  quantity: number
  unit_price: number
  condition: Condition
  restock: boolean
}

export interface ProcessReturnInput {
  business_id: string
  original_sale_id: string
  /** Null when no person did it here: a refund made inside Stripe. */
  performed_by_user_id: string | null
  pos_user_id: string | null
  manager_approved_by: string | null
  reason_code: ReasonCode
  reason_note: string | null
  refund_method: RefundMethod
  lines: ReturnLineInput[]
  customer_id: string | null
  exchange_cart?: { product_id: string; product_name: string; qty: number; unit_price: number }[]
  /** POS-1 — one per press of the refund button. The same key again answers with the refund already made. */
  idempotency_key?: string | null
  /** POS-1 — the owner's refund limit, asked with the amount worked out here, never the till's figure. */
  approve?: (amount: number) => Promise<{ ok: true; approvedBy: string | null } | { ok: false; response: Response }>
}

export interface ProcessReturnResult {
  return_id: string
  return_number: string
  total_refund: number
  refund_method: RefundMethod
  store_credit_id: string | null
  store_credit_code: string | null
  exchange_sale_id: string | null
  return_sale_id: string | null
  /** POS-1 — where the money went, in dollars per tender (cash is what left the drawer). */
  tenders?: Tenders
  /** Something a person still has to do by hand. */
  warnings?: string[]
}

function generateCreditCode(): string {
  return 'SC-' + Math.random().toString(36).slice(2, 8).toUpperCase()
}

function generateReturnNumber(count: number): string {
  return 'RET-' + String(count + 1).padStart(4, '0')
}

export type ProcessReturnOutcome = { ok: true; result: ProcessReturnResult } | { ok: false; error: string; status?: number; response?: Response }

export async function processReturn(
  supabase: SupabaseClient,
  input: ProcessReturnInput,
): Promise<ProcessReturnOutcome> {
  const { business_id, original_sale_id, lines, reason_code, reason_note,
    customer_id, pos_user_id, performed_by_user_id, exchange_cart } = input
  // An exchange picked without the new items (the return window has no place for them) used to take the
  // goods back and give nothing. It now gives a code that pays for the new items on the till.
  const refund_method: RefundMethod = input.refund_method === 'exchange' && !exchange_cart?.length ? 'store_credit' : input.refund_method
  let manager_approved_by = input.manager_approved_by

  const key = input.idempotency_key ? 'refund-' + original_sale_id + '-' + String(input.idempotency_key).slice(0, 80) : null
  if (key) {
    const earlier = await earlierRefund(supabase, business_id, key)
    if (earlier) return earlier
  }

  // 1. Validate original sale
  const { data: origSale, error: origErr } = await supabase
    .from('pos_sales').select('id, total_amount, tax_amount, discount_amount, payment_method, payment_subtype, split_cash, split_card, gift_card_id, gift_card_code, gift_card_amount, customer_id, status, outlet_id, created_at')
    .eq('id', original_sale_id).eq('business_id', business_id).maybeSingle()
  if (origErr) return { ok: false, error: origErr.message, status: 500 }
  if (!origSale) return { ok: false, error: 'Original sale not found' }
  if (origSale.status === 'voided') return { ok: false, error: 'Cannot return a voided sale' }
  if (origSale.status !== 'completed') return { ok: false, error: 'Only a completed sale can be refunded' }

  // 1b. Sprint C depth: enforce return window per category
  try {
    const saleAgeDays = (Date.now() - new Date(origSale.created_at ?? 0).getTime()) / (86400 * 1000)
    const { data: saleItems } = await supabase
      .from('pos_sale_items')
      .select('product_id, pos_products(category_id)')
      .eq('sale_id', original_sale_id)
    const categoryIds = [...new Set((saleItems ?? []).map((si: any) => si.pos_products?.category_id).filter(Boolean))]
    const { data: policies } = await supabase.from('pos_return_policies')
      .select('*').eq('business_id', business_id)
    if (policies?.length) {
      const matched = policies.find((p: any) => p.category_id && categoryIds.includes(p.category_id))
                   ?? policies.find((p: any) => p.category_id == null)
      if (matched && saleAgeDays > (Number(matched.return_window_days) || 30)) {
        return { ok: false, error: `Return window expired (${Math.floor(saleAgeDays)} days since sale, policy is ${matched.return_window_days} days)` }
      }
    }
  } catch { /* non-fatal — don't block if policy table missing */ }

  // 2. The sale's own lines. Read by sale, never by the ids the till sent alone: an id from another
  // business's sale is simply not found here.
  const { data: saleLines, error: linesErr } = await supabase.from('pos_sale_items')
    .select('id, product_id, product_name, product_sku, quantity, returned_quantity, unit_price, discount_percent, line_total, tax_rate, tax_code_id')
    .eq('sale_id', original_sale_id)
  if (linesErr) return { ok: false, error: linesErr.message, status: 500 }
  const byId = new Map((saleLines ?? []).map((i: { id: string }) => [i.id, i as RefundItemRow & { product_id: string | null; product_name: string; tax_rate: number | null; tax_code_id: string | null }]))
  for (const line of lines) {
    const item = byId.get(line.original_item_id)
    if (!item) return { ok: false, error: `Item ${line.original_item_id} not found` }
    const available = (Number(item.quantity) || 0) - (Number(item.returned_quantity) || 0)
    if (line.quantity > available) {
      return { ok: false, error: `${line.product_name || item.product_name}: only ${available} unit(s) available to return` }
    }
  }

  // 3. What it is worth: the customer's own payment for these units, from the sale itself. The price the
  // till sends used to be trusted, and ignored discounts: a $20 item sold at half price gave back $20.
  const { data: earlierRows, error: earlierErr } = await allRows(supabase.from('pos_sales')
    .select('total_amount, payment_method, payment_subtype, split_cash, split_card, gift_card_amount, gift_card_code')
    .eq('business_id', business_id).eq('status', 'refunded').or(`original_sale_id.eq.${original_sale_id},parent_sale_id.eq.${original_sale_id}`).order('id'))
  if (earlierErr) return { ok: false, error: earlierErr.message, status: 500 }
  const already: Tenders = {}
  let refundedBefore = 0
  for (const r of (earlierRows ?? []) as RefundSaleRow[]) {
    refundedBefore += Math.abs(Number(r.total_amount) || 0)
    for (const [m, n] of Object.entries(tendersOf(r, []))) already[m] = (already[m] ?? 0) + n
  }
  const worth = refundWorth(origSale, (saleLines ?? []) as RefundItemRow[], lines.map(l => ({ id: l.original_item_id, quantity: l.quantity })), refundedBefore)
  const totalRefund = worth.total
  if (totalRefund <= 0 && Number(origSale.total_amount) > 0) return { ok: false, error: 'This sale has already been refunded in full' }
  if (input.approve && input.refund_method !== 'exchange') {
    const gate = await input.approve(totalRefund)
    if (!gate.ok) return { ok: false, error: 'refund_limit', response: gate.response }
    if (gate.approvedBy) manager_approved_by = gate.approvedBy
  }
  const { data: paidRows, error: paidErr } = await supabase.from('pos_sale_payments').select('method, amount, amount_cents').eq('sale_id', original_sale_id)
  if (paidErr) return { ok: false, error: paidErr.message, status: 500 }
  const paidBy = tendersOf(origSale, paidRows ?? [])
  // M103 — goods put on account were not paid for at the till, so no money or credit note is handed over for them: the refund comes off what the customer owes.
  if ((paidBy.account ?? 0) > 0 && !['original_payment', 'exchange'].includes(refund_method)) return { ok: false, error: 'This sale was put on the customer’s account. Choose “Original payment”: it comes off what they owe.', status: 409 }
  const tenders = refund_method === 'exchange' ? {} : splitRefund(totalRefund, paidBy, already, refund_method)
  const warnings: string[] = []

  // 4. Take the units first. claim_return_qty succeeds only while they are still there, so two presses, or
  // two tills, cannot give the same item back twice. (It used to run last, and its refusal was only logged.)
  const claimed: ReturnLineInput[] = []
  const release = async () => {
    for (const l of claimed) {
      const { error } = await supabase.rpc('claim_return_qty', { p_item_id: l.original_item_id, p_qty: -l.quantity })
      if (error) console.error('[return-engine] could not release a claimed line:', l.original_item_id, error.message)
    }
  }
  for (const line of lines) {
    const { data: got, error: claimErr } = await supabase.rpc('claim_return_qty', { p_item_id: line.original_item_id, p_qty: line.quantity })
    if (claimErr || got == null) {
      await release()
      return claimErr ? { ok: false, error: claimErr.message, status: 500 } : { ok: false, error: `${line.product_name}: already returned` }
    }
    claimed.push(line)
  }

  const { count } = await supabase.from('pos_returns').select('id', { count: 'exact', head: true }).eq('business_id', business_id)
  const returnNumber = generateReturnNumber(count ?? 0)

  let storeCreditId: string | null = null
  let storeCreditCode: string | null = null
  let exchangeSaleId: string | null = null
  let returnSaleId: string | null = null

  // 5. Create return sale (negative) for non-exchange refund methods. It carries the tender it went back
  // on and the open register session, which is what the end-of-day count reads.
  if (refund_method !== 'exchange') {
    const used = Object.keys(tenders)
    // Paid with a credit note: the money goes back on that same note. (Asking for a NEW note is refund_method.)
    const depositBack = refund_method === 'original_payment' ? tenders.booking_deposit ?? 0 : 0
    const noteBack = refund_method === 'original_payment' ? tenders.store_credit ?? 0 : 0
    const head = used.length > 1
      ? { payment_method: 'split', split_cash: -(tenders.cash ?? 0), split_card: -((tenders.card ?? 0) + (tenders.eftpos ?? 0)), ...(tenders.account ? { payment_subtype: 'account' } : {}) }
      : saleMethod(used[0] ?? 'card')
    const { data: openRows, error: openErr } = await supabase.from('pos_cash_sessions').select('id').eq('business_id', business_id).eq('status', 'open').order('opened_at', { ascending: false }).limit(1)
    if (openErr) console.error('[return-engine] open session unread:', openErr.message)
    const { data: returnSale, error: returnErr } = await supabase.from('pos_sales').insert({
      business_id,
      original_sale_id,
      sale_number: returnNumber,
      ...head,
      ...(tenders.gift_card ? { gift_card_id: origSale.gift_card_id, gift_card_amount: -tenders.gift_card } : {}),
      ...(noteBack ? { gift_card_code: origSale.gift_card_code, gift_card_amount: -noteBack } : {}),
      ...(depositBack ? { gift_card_code: origSale.gift_card_code, gift_card_amount: -depositBack } : {}),
      session_id: openRows?.[0]?.id ?? null,
      outlet_id: origSale.outlet_id ?? null,
      total_amount: -totalRefund,
      subtotal: -totalRefund,
      tax_amount: -worth.tax,
      discount_amount: 0,
      status: 'refunded',
      customer_id: customer_id ?? origSale.customer_id ?? null,
      notes: `Return ${returnNumber}: ${REASON_LABELS[reason_code]}${reason_note ? ' — ' + reason_note : ''}`,
      pos_user_id: pos_user_id ?? null,
      idempotency_key: key,
    }).select('id').single()
    if (returnErr || !returnSale) {
      await release()
      if (returnErr?.code === '23505' && key) return (await earlierRefund(supabase, business_id, key)) ?? { ok: false, error: 'This refund is still being saved. Wait a moment.', status: 409 }
      return { ok: false, error: returnErr?.message ?? 'The refund could not be recorded', status: 500 }
    }
    returnSaleId = returnSale.id as string

    const { error: itemsErr } = await supabase.from('pos_sale_items').insert(
      lines.map(l => {
        const item = byId.get(l.original_item_id)!
        return {
          sale_id: returnSaleId,
          product_id: item.product_id,
          product_name: item.product_name,
          quantity: -l.quantity,
          unit_price: item.unit_price,
          line_total: -(worth.perLine[l.original_item_id] ?? 0),
          tax_rate: item.tax_rate ?? 10,
          tax_code_id: item.tax_code_id ?? null,
          business_id,
        }
      })
    )
    if (itemsErr) {
      const { error: undoErr } = await supabase.from('pos_sales').update({ status: 'voided', void_reason: 'system:refund_items_failed', idempotency_key: null }).eq('id', returnSaleId)
      if (undoErr) console.error('[return-engine] could not undo a refund without items:', returnSaleId, undoErr.message)
      await release()
      return { ok: false, error: itemsErr.message, status: 500 }
    }

    // A gift card or store credit gets its money back by itself. Each is recorded against the refund, once.
    if (tenders.gift_card) {
      const back = origSale.gift_card_id
        ? await creditGiftCard(supabase, { businessId: business_id, cardId: String(origSale.gift_card_id), forId: returnSaleId, amount: tenders.gift_card, note: `Refund ${returnNumber}` })
        : { ok: false as const, error: 'the sale does not say which card' }
      if (!back.ok) warnings.push(`A$${tenders.gift_card.toFixed(2)} was NOT put back on the gift card (${back.error}). Top it up by hand.`)
    }
    if (noteBack) {
      const back = await moveCreditNote(supabase, { businessId: business_id, code: String(origSale.gift_card_code ?? ''), forId: returnSaleId, amount: -noteBack, note: `Refund ${returnNumber}` })
      if (!back.ok) warnings.push(`A$${noteBack.toFixed(2)} was NOT put back on credit note ${origSale.gift_card_code ?? ''} (${back.error}).`)
    }
    if (depositBack) {
      const back = await giveBackDeposit(business_id, String(origSale.gift_card_code ?? ''), original_sale_id, returnSaleId, Math.round(depositBack * 100)).catch((e: Error) => ({ ok: false as const, error: e.message }))
      warnings.push(back.ok ? `A$${depositBack.toFixed(2)} of this was a booking deposit, paid by card online. It is back on the booking: open Bookings to send it to their card.` : `A$${depositBack.toFixed(2)} was NOT put back on the booking deposit (${back.error}).`)
    }
    if (tenders.account) {
      try { await creditSale(business_id, { forId: returnSaleId, saleId: original_sale_id, customerId: origSale.customer_id ?? null, cents: Math.round(tenders.account * 100), why: `Refund ${returnNumber}`, user: null }) }
      catch (e) { warnings.push(`A$${tenders.account.toFixed(2)} was NOT taken off the customer's account (${(e as Error).message}). Add a credit note to it by hand.`) }
    }
    if (tenders.preload) {
      try {
        if (!origSale.customer_id) throw new Error('the sale has no customer')
        await refundPreload(business_id, String(origSale.customer_id), tenders.preload, 'pos-refund:' + returnSaleId, `Refund ${returnNumber}`)
      } catch (e) { warnings.push(`A$${tenders.preload.toFixed(2)} was NOT put back on the customer's store credit (${(e as Error).message}). Correct it by hand.`) }
    }
  }

  // 6. Store credit issuance
  if (refund_method === 'store_credit') {
    const code = generateCreditCode()
    const { data: credit, error: creditErr } = await supabase.from('pos_store_credits').insert({
      business_id,
      customer_id: customer_id ?? null,
      code,
      initial_amount: totalRefund,
      balance: totalRefund,
      reason: `Return ${returnNumber}: ${REASON_LABELS[reason_code]}`,
      issued_by_sale_id: returnSaleId,
    }).select('id').single()
    storeCreditId = credit?.id ?? null
    if (creditErr || !storeCreditId) warnings.push(`The A$${totalRefund.toFixed(2)} credit note was NOT made (${creditErr?.message ?? 'no answer'}). Give the customer their credit another way.`)
    else storeCreditCode = code
    if (storeCreditId) {
      const { error: txnErr } = await supabase.from('pos_store_credit_txns').insert({
        business_id, credit_id: storeCreditId,
        sale_id: returnSaleId,
        amount: totalRefund,
        type: 'issue',
        balance_after: totalRefund,
        note: `Issued for return ${returnNumber}`,
      })
      if (txnErr) console.error('[return-engine] credit note history not written:', txnErr.message)
    }
  }

  // 7. Exchange flow
  if (refund_method === 'exchange' && exchange_cart?.length) {
    const exchangeTotal = exchange_cart.reduce((s, i) => s + (Number(i.unit_price) || 0) * i.qty, 0)
    const netDifference = exchangeTotal - totalRefund
    const { data: exSale } = noted(await supabase.from('pos_sales').insert({
      business_id,
      original_sale_id,
      sale_number: returnNumber + '-EX',
      payment_method: netDifference > 0 ? (origSale.payment_method ?? 'card') : 'other',
      total_amount: netDifference,
      subtotal: netDifference,
      tax_amount: 0,
      discount_amount: 0,
      status: 'completed',
      customer_id: customer_id ?? null,
      notes: `Exchange for ${returnNumber}`,
      pos_user_id: pos_user_id ?? null,
    }).select('id').single(), 'pos_sales insert')
    exchangeSaleId = exSale?.id ?? null

    if (exchangeSaleId) {
      noted(await supabase.from('pos_sale_items').insert(
        exchange_cart.map(i => ({
          sale_id: exchangeSaleId,
          product_id: i.product_id,
          product_name: i.product_name,
          quantity: i.qty,
          unit_price: i.unit_price,
          line_total: (Number(i.unit_price) || 0) * i.qty,
          business_id,
        }))
      ), 'pos_sale_items insert')
    }
  }

  // 8. Insert pos_returns record
  const { data: returnRecord, error: recordErr } = await supabase.from('pos_returns').insert({
    business_id,
    original_sale_id,
    return_sale_id: returnSaleId,
    return_number: returnNumber,
    reason_code,
    reason_note,
    refund_method: input.refund_method,
    total_refund: totalRefund,
    store_credit_id: storeCreditId,
    exchange_sale_id: exchangeSaleId,
    processed_by: pos_user_id,
    manager_approved_by,
    status: 'completed',
  }).select('id').single()

  if (recordErr) console.error('[return-engine] pos_returns row not written:', recordErr.message)

  // 9. Insert pos_return_lines
  if (returnRecord) {
    const { error: rlErr } = await supabase.from('pos_return_lines').insert(
      lines.map(l => ({
        return_id: returnRecord.id,
        original_item_id: l.original_item_id,
        product_id: l.product_id,
        product_name: l.product_name,
        quantity: l.quantity,
        unit_price: l.unit_price,
        line_refund: worth.perLine[l.original_item_id] ?? 0,
        condition: l.condition,
        restock: l.restock && CONDITION_RESTOCKS[l.condition],
      }))
    )
    if (rlErr) console.error('[return-engine] pos_return_lines not written:', rlErr.message)
  }

  // 10. The whole sale came back: the points it earned go back too (a part return leaves them).
  if (worth.everything && refundedBefore === 0) {
    try { await reverseEarnOnSale({ businessId: business_id, saleId: original_sale_id, totalAmount: totalRefund }) }
    catch (e) { console.error('[return-engine] points not reversed:', (e as Error).message) }
  }

  // 11. Restore inventory — INV-DECREMENT-FIX: was routed through reverse_outlet_inventory, which
  // referenced pos_outlet_inventory.on_hand (real column: items_on_hand) and stock_movements
  // columns that don't exist; every call threw (caught here, non-fatal) and NEVER actually restored
  // stock — step 10's claim_return_qty correctly marked the items returned while items_on_hand
  // silently never moved. Rerouted onto the proven adjustOutletStock()/resolveOutletId() pair every
  // other reversal path now uses, plus a movement row so the restore isn't silent either.
  const returnOutletId = await resolveOutletId(supabase, business_id, origSale.outlet_id ?? null)
  const returnMovementLines: SaleMovementLine[] = []
  for (const l of lines) {
    // Which product it was comes from the sale, not from the till.
    const line = { ...l, product_id: byId.get(l.original_item_id)?.product_id ?? null }
    if (!line.product_id) continue
    if (!line.restock || !CONDITION_RESTOCKS[line.condition]) continue
    const { data: prod } = await supabase.from('pos_products')
      .select('track_stock, track_inventory').eq('id', line.product_id).maybeSingle()
    if (!prod || !isStockTracked(prod)) continue
    try {
      // The till reads pos_products.stock_quantity and refuses a sale on it, so it has to come back up too.
      const { error: cacheErr } = await supabaseAdmin.rpc('increment_numeric', { p_table: 'pos_products', p_id: line.product_id, p_column: 'stock_quantity', p_amount: Math.abs(Number(line.quantity)) })
      if (cacheErr) console.error('[return-engine] stock_quantity not restored:', line.product_id, cacheErr.message)
      const itemsOnHand = await adjustOutletStock(supabase, { businessId: business_id, outletId: returnOutletId, productId: line.product_id, delta: Math.abs(Number(line.quantity)) })
      returnMovementLines.push({ itemId: line.product_id, quantitySold: Math.abs(Number(line.quantity)), newStock: itemsOnHand })
    } catch (e) { console.error('[non-fatal]', e) }
  }
  if (returnMovementLines.length) {
    await recordSaleMovements(supabase, {
      businessId: business_id, saleId: returnSaleId ?? returnRecord?.id ?? null, saleNumber: returnNumber,
      lines: returnMovementLines, movementType: RETURN_MOVEMENT_TYPE, outletId: returnOutletId, writtenBy: 'lib/pos/return-engine',
    })
  }

  // 12. Audit log (Sprint-B-aware — falls back to direct insert if check-permission not yet shipped)
  try {
    const helper = await import('@/lib/pos/check-permission').catch(() => null) as any
    if (helper?.writeAuditLog) {
      await helper.writeAuditLog(supabase, {
        business_id,
        action: 'return',
        pos_user_id: pos_user_id ?? null,
        performed_by: performed_by_user_id,
        manager_approved_by: manager_approved_by ?? null,
        sale_id: original_sale_id,
        amount: totalRefund,
        reason_code,
        reason_note,
        metadata: { return_number: returnNumber, refund_method, lines: lines.length },
      })
    } else {
      await supabase.from('pos_audit_log').insert({
        business_id,
        action: 'return',
        sale_id: original_sale_id,
        performed_by: performed_by_user_id,
        manager_approved_by,
        amount: totalRefund,
        reason_code,
        reason_note,
      })
    }
  } catch (e) { console.error('[non-fatal]', e) }

  return {
    ok: true,
    result: {
      return_id: returnRecord?.id ?? '',
      return_number: returnNumber,
      total_refund: totalRefund,
      refund_method,
      store_credit_id: storeCreditId,
      store_credit_code: storeCreditCode,
      exchange_sale_id: exchangeSaleId,
      return_sale_id: returnSaleId,
      tenders,
      warnings,
    }
  }
}

/** The refund this key already made, answered as if it had just been made. Null = there is none. */
async function earlierRefund(supabase: SupabaseClient, business_id: string, key: string): Promise<ProcessReturnOutcome | null> {
  const { data: sale, error } = await supabase.from('pos_sales').select('id, sale_number, total_amount, payment_method, payment_subtype, split_cash, split_card, gift_card_amount, gift_card_code')
    .eq('business_id', business_id).eq('idempotency_key', key).maybeSingle()
  if (error) return { ok: false, error: error.message, status: 500 }
  if (!sale) return null
  const { data: ret, error: retErr } = await supabase.from('pos_returns').select('id, return_number, refund_method, store_credit_id').eq('return_sale_id', sale.id).maybeSingle()
  if (retErr) return { ok: false, error: retErr.message, status: 500 }
  let code: string | null = null
  if (ret?.store_credit_id) {
    const { data: note, error: noteErr } = await supabase.from('pos_store_credits').select('code').eq('id', ret.store_credit_id).maybeSingle()
    if (noteErr) return { ok: false, error: noteErr.message, status: 500 }
    code = (note?.code as string | undefined) ?? null
  }
  return { ok: true, result: {
    return_id: ret?.id ?? '', return_number: ret?.return_number ?? sale.sale_number ?? '', total_refund: Math.abs(Number(sale.total_amount) || 0),
    refund_method: (ret?.refund_method ?? 'original_payment') as RefundMethod, store_credit_id: ret?.store_credit_id ?? null, store_credit_code: code,
    exchange_sale_id: null, return_sale_id: sale.id, tenders: tendersOf(sale as RefundSaleRow, []), warnings: [],
  } }
}

export async function detectReturnAbuse(
  supabase: SupabaseClient,
  business_id: string,
  customer_id: string | null,
): Promise<{ flag: boolean; reason: string | null }> {
  if (customer_id) {
    const since = new Date(Date.now() - 30 * 86400000).toISOString()
    const { data: customerSales } = await supabase
      .from('pos_sales').select('id')
      .eq('business_id', business_id).eq('customer_id', customer_id)
      .gte('created_at', since)
    const saleIds = (customerSales ?? []).map((s: { id: string }) => s.id)
    if (saleIds.length > 0) {
      const { count } = await supabase.from('pos_returns')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', business_id)
        .in('original_sale_id', saleIds)
      if ((count ?? 0) >= 3) {
        return { flag: true, reason: `Customer has ${count} returns in 30 days` }
      }
    }
  }
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString()
  const [{ count: salesCount }, { count: returnsCount }] = await Promise.all([
    supabase.from('pos_sales').select('id', { count: 'exact', head: true })
      .eq('business_id', business_id).gte('created_at', weekAgo)
      .not('status', 'in', '("voided","refunded")'),
    supabase.from('pos_returns').select('id', { count: 'exact', head: true })
      .eq('business_id', business_id).gte('created_at', weekAgo),
  ])
  const rate = (salesCount ?? 0) > 0 ? ((returnsCount ?? 0) / (salesCount as number)) * 100 : 0
  if (rate > 10 && (returnsCount ?? 0) >= 3) {
    return { flag: true, reason: `Return rate ${rate.toFixed(1)}% this week (${returnsCount}/${salesCount})` }
  }
  return { flag: false, reason: null }
}