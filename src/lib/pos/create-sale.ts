import { runLater } from '@/lib/db/run-later'
import { businessType, featureOn, readFeatureChoices } from '@/lib/industry/business-type'
import type { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { waitUntil } from '@vercel/functions'
import { computeSaleTax, type TaxableLine } from '@/lib/pos/tax-engine'
import { logger } from '@/lib/observability/logger'
import { recordSaleMovements, type SaleMovementLine } from '@/lib/inventory/record-sale-movement'
import { resolveOutletId, adjustOutletStock } from '@/lib/inventory/outlet-stock'
import { fractionsOn, takeIngredients } from '@/lib/inventory/recipe-stock'
import { fireKdsTickets } from '@/lib/pos/kds-fire'
import { isStockTracked } from '@/lib/products/availability'
import { cannotPay, chargeGiftCard, cleanCode, findGiftCard, type GiftCardRow } from '@/lib/pos/gift-card'
import { creditNoteProblem, findCreditNote, moveCreditNote } from '@/lib/pos/credit-note'
import { spendPreload } from '@/lib/loyalty/preload'
import { tendersOf, type RefundSaleRow } from '@/lib/pos/refund-math'
import { isCreditNoteCode, isDepositCode, saleMethod } from '@/lib/pos/tenders'
import { spendDeposit } from '@/lib/bookings/deposit-store'
import { cannotCharge, chargeSale } from '@/lib/accounts/ledger'
import { nameWithoutOptions, optionTexts } from '@/lib/pos/kitchen-text'
import { DAY_SKU, addUp, netLines } from '@/lib/pos/sale-lines'
import { backToBill, BillRefused, FINAL_LINE_NO, fireLines, idFrom, isUuid, keepTheRest, openBillOnTable, readBillToPay, turnIntoSale, type Settling } from '@/lib/pos/open-bills'

// POS-SALE-CONSOLIDATE-1 — the single place a sale is created, items are inserted, and every
// downstream effect fires. Extracted from pos/sale/route.ts (the primary, most complete, most
// battle-tested checkout path — REDEMPTION-VERIFY-1, INVENTORY-DECREMENT-FIX-1, and the full
// LOY-* hook set all landed there first this cycle) and additively extended with the extra
// capabilities pos/sales/route.ts needs (gift cards, an arbitrary split_payments array, direct
// deposit) so migrating that route to this service drops nothing. Both routes keep their own
// route-specific pre-processing (auth, REDEMPTION-VERIFY-1's discount capping, gift-card
// validation, tax computation) and call this with an already-decided item list and totals — this
// function owns sale+items+every downstream effect, not request parsing.

export interface CreateSaleItem {
  product_id: string
  product_name: string
  product_sku?: string | null
  quantity: number
  unit_price: number
  discount_percent?: number
  tax_rate?: number
  tax_code_id?: string | null
  line_total: number
  modifiers?: unknown[]
  item_notes?: string | null
  price_overridden?: boolean
  original_unit_price?: number | null
  price_override_reason?: string | null
  variant_id?: string | null
  variant_name?: string | null
  cost_price?: number | null
  seat_number?: number | null
  course?: number | null
  /** POS-2 — this line is already on the open bill being paid. */
  line_id?: string | null
}

export interface AppliedDiscountEntry {
  promotion_id: string
  promotion_name: string
  type: string
  amount_off: number
  code?: string
}

export interface CreateSaleParams {
  /**
   * FIX-ONLINE-PAY-1 A1 — the status the sale is CREATED in. Defaults to 'completed', so every
   * pre-existing caller behaves exactly as before. Online CARD orders pass 'pending': the sale row
   * must exist at placement (the accept flow, KDS gating and pos_sale_items all depend on it —
   * PLACE-ORDER-FIX-1) but it is not revenue until Stripe confirms.
   * Permitted by pos_sales_status_check, verified live:
   *   pending | draft | open | partial_paid | completed | voided | refunded
   */
  status?: string
  businessId: string
  userId: string
  items: CreateSaleItem[]
  customerId?: string | null
  paymentMethod?: string | null
  subtotal: number
  taxAmount?: number
  taxBreakdown?: unknown[]
  discountAmount?: number
  totalAmount: number
  cashTendered?: number | null
  changeGiven?: number | null
  notes?: string | null
  splitCash?: number | null
  splitCard?: number | null
  /** Additive — pos/sales' arbitrary-length split. When present, takes priority over splitCash/splitCard. */
  splitPayments?: Array<{ method: string; amount: number; /** This person's own tip. */ tip?: number; reference?: string | null; /** POS-2 — taken earlier, already on the open bill. */ prior?: boolean }> | null
  /**
   * POS-INTEGRITY-1 — additive. Gratuity in DOLLARS for this sale. Written to the tender line's
   * `tip_amount` and summed onto `pos_sales.tip_total`.
   * POS-2 — the till offers one when the owner has turned tips on (lib/pos/tips.ts).
   */
  tipAmount?: number | null
  outletId?: string | null
  registerId?: string | null
  servedBy?: string | null
  posUserId?: string | null
  ageVerified?: boolean
  tableId?: string | null
  /** A party over several tables: the others. */
  moreTableIds?: string[]
  orderType?: string | null
  tableLabel?: string | null
  appliedDiscounts?: AppliedDiscountEntry[]
  idempotencyKey?: string | null
  source?: string | null
  synced?: { fromOffline: true; queuedAt: string } | null
  /** POS-1 — the part of the bill this card pays. createSale checks the balance, takes it off once
   * (tied to the sale id) and refuses the sale with 402 when the card cannot pay it. */
  giftCard?: { id?: string | null; code?: string | null; amount?: number | null } | null
  directDepositRef?: string | null
  /** Explicit session override; else resolved from the business's open cash session. */
  sessionId?: string | null
  /** POS-1 — the session the till was on. Used if it is still open, so that two registers open at once
   * each keep their own sales (the lookup used to fail on two rows and record no session at all). */
  sessionHint?: string | null
  /** Additive — place-order's freeform pickup identity (no pos_customers row required to have
   * these on the sale row itself); every existing caller omits these and is unaffected. */
  customerName?: string | null
  customerPhone?: string | null
  pickupTime?: string | null
  /** Additive — online orders already have their own deliberately-gated KDS trigger
   * (fireKdsForOrder, fired only once the merchant accepts AND, for card payments, only once
   * Stripe confirms). Set true so createSale's own (ungated) KDS firing doesn't show the kitchen
   * an order that hasn't been accepted or paid for yet. Every other caller omits this and is
   * unaffected. */
  skipKds?: boolean
  /** POS-2 — these items are (all or part of) an open table or tab. Its own row becomes this sale. */
  openBill?: { id: string } | null
  /** POS-2 — a finished layby: the goods were put aside when it began, so today's shelf count does not refuse them. */
  setAside?: boolean
  /** M103 — paid 'account' over the limit: the manager who said yes at the till. */
  accountApprovedBy?: string | null
}

export interface CreateSaleResult {
  sale: Record<string, unknown> | null
  error: string | null
  status: number
  voided: boolean
  /** Which of the items (by position) had no GST in them. Absent on a replay of a sale already saved. */
  taxFreeLines?: number[]
}

/**
 * POS-INTEGRITY-1 — one tender line, written in DOLLARS and cents.
 *
 * `amount` is the authority; `amount_cents` is derived from it exactly once, here. Dollars are
 * NEVER re-derived from cents at runtime — the migration's backfill did that conversion once,
 * correctly, for the 62 legacy rows, and repeating it in application code is how the two columns
 * start disagreeing.
 */
export interface SalePaymentRow {
  sale_id: string
  business_id: string
  method: string
  amount: number
  amount_cents: number
  tip_amount: number
  reference?: string | null
  /** M56a — which payment of the sale this is, in the order it was rung up. The database refuses the same one twice. */
  line_no?: number
}

/**
 * The ONLY place a tender line is shaped. Extracted so the normal path and the idempotent-replay
 * repair path (see createSale) cannot drift into two definitions — this codebase's #1 failure
 * pattern is N copies of the same rule.
 *
 * Accepts either an arbitrary `splitPayments` array (pos/sales), the fixed splitCash/splitCard pair
 * (pos/sale), or neither — in which case the sale is a single tender for its payment_method.
 */
export function buildPaymentRows(
  params: Pick<CreateSaleParams, 'paymentMethod' | 'splitPayments' | 'splitCash' | 'splitCard' | 'totalAmount' | 'directDepositRef' | 'tipAmount'>,
  saleId: string,
  businessId: string,
): SalePaymentRow[] {
  const line = (method: string, amount: number, tip: number, reference?: string | null): SalePaymentRow => ({
    sale_id: saleId,
    business_id: businessId,
    method,
    amount: +Number(amount || 0).toFixed(2),
    amount_cents: Math.round(Number(amount || 0) * 100),
    tip_amount: +Number(tip || 0).toFixed(2),
    ...(reference !== undefined ? { reference } : {}),
  })

  const pm = params.paymentMethod ?? 'cash'
  const tip = Number(params.tipAmount) || 0

  if (params.splitPayments?.length) {
    // Tips given per person stay with that person's payment.
    if (params.splitPayments.some(sp => Number(sp.tip) > 0)) return params.splitPayments.map(sp => line(sp.method, sp.amount ?? 0, Number(sp.tip) || 0, ...(sp.reference ? [sp.reference] : [])))
    // A split's tip rides on the first line rather than being divided — splitting a tip across
    // tenders would invent an allocation nobody entered.
    return params.splitPayments.map((sp, i) => line(sp.method, sp.amount ?? 0, i === 0 ? tip : 0, ...(sp.reference ? [sp.reference] : [])))
  }

  if (pm === 'split') {
    const rows: SalePaymentRow[] = []
    if ((params.splitCash ?? 0) > 0) rows.push(line('cash', params.splitCash ?? 0, rows.length === 0 ? tip : 0))
    if ((params.splitCard ?? 0) > 0) rows.push(line('card', params.splitCard ?? 0, rows.length === 0 ? tip : 0))
    return rows
  }

  return [line(pm, params.totalAmount ?? 0, tip, params.directDepositRef ?? null)]
}

/**
 * M56a — the payments of an ordinary sale, numbered 1, 2, 3 in the order rung up. Numbered here, not on the till, so a sale a
 * till queued before this still goes in. A bill paid while offline is numbered like every bill's last payments: its replay looks for those.
 */
const numbered = (params: CreateSaleParams, saleId: string): SalePaymentRow[] =>
  buildPaymentRows(params, saleId, params.businessId).map((r, i) => ({ ...r, line_no: params.openBill ? FINAL_LINE_NO + i : i + 1 }))

/** M57 — on only once docs/aria/ddl-pack/34_sale_atomic.sql is in the database. */
export const saleInOneStep = (): boolean => process.env.ARIA_SALE_ATOMIC === 'on'

/** Builds the tax breakdown from real tax codes when the items (or their underlying products)
 * carry a tax_code_id; falls back to the caller-supplied flat tax_amount otherwise (unchanged from
 * pos/sale's existing behaviour).
 *
 * INTEL-COMPUTE-2 — previously ONLY looked at the line item's own tax_code_id, which the terminal
 * doesn't always attach per line (confirmed live: dozens of real historical pos_sale_items rows
 * have tax_code_id IS NULL) — every such sale fell straight through to createSale()'s flat-10%
 * fallback, with zero exemption awareness, and that flat figure was PERSISTED to pos_sales.tax_amount
 * (real money, not a display estimate). Now also falls back to the product's own configured
 * pos_products.tax_code_id before giving up — the same real tax-code system, just resolved one
 * level further, so a product actually configured as GST-free/WET/LCT gets taxed correctly even
 * when the terminal didn't stamp its tax_code_id onto this specific line. */
async function computeTax(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  businessId: string,
  outletId: string | null | undefined,
  customerId: string | null | undefined,
  items: CreateSaleItem[],
  taxAmount: number,
  productTaxCodeMap: Record<string, string | null | undefined>,
  discountAmount: number,
  gstFree: Set<string>,
): Promise<{ total: number; breakdown: unknown[]; /** same order as items: this line has no GST in it */ free: boolean[] }> {
  // POS-1 — tax is worked out on what each line was SOLD for: its own discount and its share of the
  // sale's discount come off first. It used to be the full shelf price, so a discounted sale reported
  // more GST than was collected.
  const net = netLines(items, discountAmount)
  const codeOf = (i: CreateSaleItem) => i.tax_code_id ?? productTaxCodeMap[i.product_id] ?? null
  // "GST exempt" on the product (the import and the editor set it) means 0, whatever rate the till sent.
  const rateOf = (i: CreateSaleItem) => (gstFree.has(i.product_id) ? 0 : i.tax_rate == null ? 10 : Number(i.tax_rate) || 0)
  // A line without a tax code is taxed at its own rate (10% inside the price, or 0 for GST-free).
  const uncoded = addUp(items, (i, n) => codeOf(i) ? 0 : net[n] - net[n] / (1 + rateOf(i) / 100))
  const byRate = items.map(i => rateOf(i) === 0)
  const flat = { total: +uncoded.toFixed(2), breakdown: [] as unknown[], free: byRate }
  const anyCode = items.some(codeOf)
  // Nothing special on this bill: the till's own figure stands, as before.
  if (!anyCode && items.every(i => rateOf(i) === 10) && taxAmount) return { total: taxAmount, breakdown: [], free: byRate }
  if (!anyCode) return flat
  try {
    const [taxCodesRes, outletOvRes, holidaysRes, customerRes] = await Promise.all([
      supabase.from('pos_tax_codes').select('*').eq('business_id', businessId).eq('is_active', true),
      outletId ? supabase.from('pos_outlet_tax_codes').select('*').eq('outlet_id', outletId).eq('is_active', true) : Promise.resolve({ data: [], error: null }),
      supabase.from('pos_tax_holidays').select('*').eq('business_id', businessId).eq('is_active', true),
      customerId ? supabase.from('pos_customers').select('id, tax_exempt, tax_exempt_type, tax_exempt_expires_at').eq('id', customerId).eq('business_id', businessId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    ])
    if (taxCodesRes.error) throw new Error(taxCodesRes.error.message)
    for (const r of [outletOvRes, holidaysRes, customerRes]) if (r.error) logger.error('createSale tax settings unread', { businessId, error: r.error.message })
    const known = new Set((taxCodesRes.data ?? []).map((c: { id: string }) => c.id))
    const taxLines: TaxableLine[] = items.map((i, n) => ({
      product_id: i.product_id,
      category_id: null,
      quantity: Number(i.quantity) || 0,
      unit_price: Number(i.unit_price) || 0,
      line_subtotal: net[n],
      discount_amount: 0,
      tax_code_id: codeOf(i),
      additional_tax_code_ids: [],
    }))
    const result = computeSaleTax(taxLines.filter(l => l.tax_code_id && known.has(l.tax_code_id)), taxCodesRes.data ?? [], (outletOvRes.data ?? []) as Parameters<typeof computeSaleTax>[2], (holidaysRes.data ?? []) as Parameters<typeof computeSaleTax>[3], customerRes.data ?? null, new Date())
    // A line whose code was switched off is treated like one without a code, not as tax-free.
    const lost = addUp(items, (i, n) => { const c = codeOf(i); return !c || known.has(c) ? 0 : net[n] - net[n] / (1 + rateOf(i) / 100) })
    // Asked of $100 of each line, so a line that was given away still says whether it is taxable.
    const free = items.map((i, n) => {
      const code = codeOf(i)
      if (!code || !known.has(code)) return byRate[n]
      return computeSaleTax([{ ...taxLines[n], line_subtotal: 100 }], taxCodesRes.data ?? [], (outletOvRes.data ?? []) as Parameters<typeof computeSaleTax>[2], (holidaysRes.data ?? []) as Parameters<typeof computeSaleTax>[3], customerRes.data ?? null, new Date()).total_tax === 0
    })
    return { total: +(result.total_tax + flat.total + lost).toFixed(2), breakdown: result.tax_breakdown, free }
  } catch (e) {
    logger.error('createSale tax codes unread — flat rate used', { businessId, error: (e as Error).message })
    const all = addUp(items, (i, n) => net[n] - net[n] / (1 + rateOf(i) / 100))
    return { total: +all.toFixed(2), breakdown: [], free: byRate }
  }
}

type Prepaid = { businessId: string; saleId: string; giftCard: GiftCardRow | null; noteCode: string | null; /** M198 — BD-… */ depositCode?: string | null; amount: number; customerId: string | null; onAccount: number; staff: string | null }
async function takePrepaid(supabase: ReturnType<typeof createServerSupabaseClient>, p: Prepaid): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (p.giftCard) return chargeGiftCard(supabase, { businessId: p.businessId, card: p.giftCard, saleId: p.saleId, amount: p.amount, staff: p.staff })
  if (p.noteCode) return moveCreditNote(supabase, { businessId: p.businessId, code: p.noteCode, forId: p.saleId, amount: p.amount, note: 'Spent on the till' })
  if (p.depositCode) return spendDeposit(p.businessId, p.depositCode, p.saleId, Math.round(p.amount * 100))
  if (p.onAccount > 0) {
    // Row-locked in the database and recorded against the sale, so a second call for this sale takes nothing.
    try { await spendPreload(p.businessId, String(p.customerId), p.onAccount, p.saleId) }
    catch (e) {
      const why = (e as Error).message
      return /insufficient|no preload account/i.test(why)
        ? { ok: false, status: 402, error: `The customer's store credit does not cover A$${p.onAccount.toFixed(2)}.` }
        : { ok: false, status: 500, error: why }
    }
  }
  return { ok: true }
}

/**
 * POS-2 — the lines of an open bill. Every step finds what an earlier try wrote, so it
 * can be run again after a crash (rows null: the replay).
 * Returns what went wrong, or null.
 */
async function writeBillLines(params: CreateSaleParams, sale: Record<string, unknown>, rows: Array<Record<string, unknown>> | null, bill?: Settling): Promise<string | null> {
  const saleId = String(sale.id)
  try {
    if (rows && bill?.before) {
      await keepTheRest(params.businessId, { id: saleId }, bill.before, params.items, 'parts')
      const { error } = await supabaseAdmin.from('pos_sale_items').upsert(rows.map(r => ({ id: globalThis.crypto.randomUUID(), ...r })), { onConflict: 'id' })
      if (error) return error.message
    } else {
      // A replay: the lines a first try did not write are still unpaid-looking (no business) or missing.
      const rowsNow = params.items.filter(i => isUuid(i.line_id)).map(i => ({ id: i.line_id, sale_id: saleId, business_id: params.businessId, product_id: catalogueId(i.product_id), product_name: i.product_name, quantity: i.quantity, unit_price: +Number(i.unit_price).toFixed(2), line_total: +Number(i.line_total).toFixed(2), discount_percent: i.discount_percent ?? 0 }))
      if (rowsNow.length > 0) { const { error } = await supabaseAdmin.from('pos_sale_items').upsert(rowsNow, { onConflict: 'id' }); if (error) return error.message }
      await keepTheRest(params.businessId, { id: saleId }, sale as never, params.items, 'lines')
    }
    return null
  } catch (e) { return (e as Error).message }
}
/** The bill's last payments, each once. Payments are only ever added: nothing here changes or removes one. */
async function writeBillPayments(params: CreateSaleParams, saleId: string): Promise<string | null> {
  try {
    const all = buildPaymentRows(params, saleId, params.businessId)
    const last = all.map((r, i) => ({ ...r, line_no: FINAL_LINE_NO + i })).filter((_, i) => !params.splitPayments?.[i]?.prior)
    const { data: had, error: hadErr } = await supabaseAdmin.from('pos_sale_payments').select('line_no').eq('sale_id', saleId).gte('line_no', FINAL_LINE_NO)
    if (hadErr) return hadErr.message
    const missing = last.filter(r => !(had ?? []).some((h: { line_no: number }) => h.line_no === r.line_no))
    if (missing.length > 0) { const { error } = await supabaseAdmin.from('pos_sale_payments').insert(missing); if (error) return error.message }
    return null
  } catch (e) { return (e as Error).message }
}

/** M103 — a sale paid "On account", or the part of a split one that is, goes on the customer's ledger, once for each sale. Returns what went wrong, or null. */
async function putOnAccount(params: CreateSaleParams, sale: Record<string, unknown>): Promise<string | null> {
  const onIt = sale.payment_subtype === 'account' && sale.customer_id ? tendersOf(sale as unknown as RefundSaleRow, []).account ?? 0 : 0; if (!(onIt > 0)) return null
  try {
    await chargeSale(params.businessId, { saleId: String(sale.id), customerId: String(sale.customer_id), cents: Math.round(onIt * 100), saleNumber: (sale.sale_number as string | null) ?? null, approvedBy: params.accountApprovedBy ?? null, late: !!params.synced, user: params.userId })
    return null
  } catch (e) { logger.error('createSale account charge not written', { businessId: params.businessId, saleId: String(sale.id), error: (e as Error).message }); return 'The sale is saved, but it is not on the customer’s account yet. Trying again.' }
}

/** TILL-FIX-1 P3 — a write this recent may still be running; the retry is told to come back, not to repair it. */
const STILL_WRITING_MS = 60_000
const stillWriting = (sale: { created_at?: string | null }) => {
  const at = sale.created_at ? new Date(sale.created_at).getTime() : NaN
  return Number.isFinite(at) && Date.now() - at < STILL_WRITING_MS
}
/** A line rung up with "+ Item" or "+ Note" on the till has no product behind it: its id is `custom-…`. */
const catalogueId = (id: string | null | undefined): string | null => (id && !id.startsWith('custom-') ? id : null)

export async function createSale(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  params: CreateSaleParams,
): Promise<CreateSaleResult> {
  // Every line of a bill has an id, so writing them twice writes them once.
  if (params.openBill) params = { ...params, items: (params.items ?? []).map((i, n) => isUuid(i.line_id) ? i : { ...i, line_id: idFrom('new', params.openBill!.id, params.idempotencyKey ?? '', String(n)) }) }
  const { businessId, items } = params
  if (!items?.length) return { sale: null, error: 'No items', status: 400, voided: false }

  // Idempotency: if the client supplied a key and we've already processed it, replay the existing sale.
  if (params.idempotencyKey) {
    const { data: found, error: foundErr } = await supabase.from('pos_sales')
      .select('*').eq('business_id', businessId).eq('idempotency_key', params.idempotencyKey).maybeSingle()
    // Not knowing whether it is already saved is not "no": the till keeps the sale and asks again.
    if (foundErr) return { sale: null, error: foundErr.message, status: 500, voided: false }
    let existing = found
    if (existing && !(existing.status === 'voided' && String(existing.notes ?? '').startsWith('system:'))) {
      // TILL-FIX-1 P3 — a first attempt that died before its items were written left a sale with
      // nothing in it. Answering "saved" with that would lose the sale. Too recent = it may still be
      // running: say so, the till asks again. Otherwise it is voided like any failed item write below,
      // and the sale is made afresh.
      const { count: existingItems, error: itemCountErr } = await supabase.from('pos_sale_items')
        .select('id', { count: 'exact', head: true }).eq('sale_id', String(existing.id))
      if (!itemCountErr && existingItems === 0) {
        if (stillWriting(existing)) return { sale: null, error: 'This sale is still being saved.', status: 409, voided: false }
        const { error: voidErr } = await supabase.from('pos_sales')
          .update({ status: 'voided', notes: 'system:items_insert_failed', idempotency_key: null }).eq('id', existing.id)
        if (voidErr) return { sale: null, error: voidErr.message, status: 500, voided: false }
        existing = null
      }
    } else if (existing) {
      // An attempt this function voided itself. It is not the sale: free the key and make the sale.
      const { error: keyErr } = await supabase.from('pos_sales').update({ idempotency_key: null }).eq('id', existing.id)
      if (keyErr) return { sale: null, error: keyErr.message, status: 500, voided: false }
      existing = null
    }
    if (existing && params.openBill && existing.status === 'completed') {
      // POS-2 — the bill became this sale. Whatever a first attempt did not get to is done now; what it did is left alone.
      let done = await writeBillLines(params, existing, null)
      const onCard = Number(existing.gift_card_amount) || 0, onAcct = existing.payment_subtype === 'preload' ? Number(existing.total_amount) || 0 : 0
      if (!done && (onCard > 0 || onAcct > 0)) { // once per sale, like the ordinary replay below
        const charged = await takePrepaid(supabase, {
          businessId, saleId: String(existing.id), amount: onCard, staff: existing.served_by ?? null, customerId: existing.customer_id ?? null, onAccount: onAcct,
          noteCode: onCard > 0 && isCreditNoteCode(existing.gift_card_code) ? String(existing.gift_card_code) : null,
          depositCode: onCard > 0 && isDepositCode(existing.gift_card_code) ? String(existing.gift_card_code) : null,
          giftCard: onCard > 0 && existing.gift_card_id ? { id: String(existing.gift_card_id), code: existing.gift_card_code ?? null, balance: null, is_active: null, expires_at: null } : null,
        })
        if (!charged.ok) return { sale: null, error: charged.error, status: charged.status, voided: false }
      }
      done ??= await writeBillPayments(params, String(existing.id))
      done ??= await putOnAccount(params, existing)
      return done ? { sale: null, error: done, status: 500, voided: false } : { sale: existing, error: null, status: 200, voided: false }
    }
    if (existing) {
      // POS-INTEGRITY-1 §2.4 — THE RETRY-PATH GUARD.
      //
      // Now that every sale carries a key, retries actually start FINDING the existing sale, which
      // opens a hole this early return did not previously have to think about: a first attempt that
      // died between the sale insert and the payment insert leaves a completed sale with no tender
      // lines, and replaying it used to return that sale as if it were whole.
      //
      //   sale exists, lines exist  -> return it, insert nothing   (the common case)
      //   sale exists, no lines     -> insert the lines only       (repair, below)
      //
      // Read-then-insert closes this for SEQUENTIAL retries, which is all traffic through one rail.
      // It does NOT close two genuinely simultaneous identical requests, where the loser of the
      // sale-insert race can read zero lines before the winner writes them. That needs a unique
      // index on (sale_id, line_no) — proposed, NOT applied, because DDL is not mine. Until then
      // this is the documented narrow gap, not an oversight.
      const { count: existingLines } = await supabase.from('pos_sale_payments')
        .select('id', { count: 'exact', head: true }).eq('sale_id', String(existing.id))

      if ((existingLines ?? 0) === 0) {
        if (stillWriting(existing)) return { sale: null, error: 'This sale is still being saved.', status: 409, voided: false }
        const repairRows = numbered(params, String(existing.id))
        if (repairRows.length) {
          const { error: repairErr } = await supabase.from('pos_sale_payments').insert(repairRows)
          // 23505: another try of this same sale wrote them a moment ago. They are there, which is what was wanted.
          if (repairErr && repairErr.code !== '23505') {
            logger.error('createSale replay payment repair failed', { businessId, saleId: existing.id, error: repairErr.message })
            return { sale: null, error: repairErr.message, status: 500, voided: false }
          }
          logger.info('createSale replay repaired missing payment lines', { businessId, saleId: existing.id, lines: repairRows.length })
        }
      }

      // The first attempt may have died after the sale was written and before its gift card was charged.
      // Already charged = the history has this sale, and nothing moves.
      const gift = Number(existing.gift_card_amount) || 0
      const onAcct = existing.payment_subtype === 'preload' ? Number(existing.total_amount) || 0 : 0
      if (existing.status === 'completed' && (gift > 0 || onAcct > 0)) {
        const charged = await takePrepaid(supabase, {
          businessId, saleId: String(existing.id), amount: gift, staff: existing.served_by ?? null, customerId: existing.customer_id ?? null, onAccount: onAcct,
          noteCode: gift > 0 && isCreditNoteCode(existing.gift_card_code) ? String(existing.gift_card_code) : null,
          depositCode: gift > 0 && isDepositCode(existing.gift_card_code) ? String(existing.gift_card_code) : null,
          giftCard: gift > 0 && existing.gift_card_id ? { id: String(existing.gift_card_id), code: existing.gift_card_code ?? null, balance: null, is_active: null, expires_at: null } : null,
        })
        if (!charged.ok) return { sale: null, error: charged.error, status: charged.status, voided: false }
      }

      const owing = existing.status === 'completed' ? await putOnAccount(params, existing) : null
      if (owing) return { sale: null, error: owing, status: 500, voided: false }
      logger.info('createSale idempotent replay', { businessId, saleId: existing.id, idempotencyKey: params.idempotencyKey })
      return { sale: existing, error: null, status: 200, voided: false }
    }
  }

  // POS-2 — an open table or tab. Refused before anything is written when it is already paid.
  let bill: Settling | null = null
  if (params.openBill) {
    try {
      bill = await readBillToPay(businessId, params.openBill, items, addUp(params.splitPayments ?? [], p => p.prior ? Number(p.amount) || 0 : 0))
    } catch (e) {
      return { sale: null, error: (e as Error).message, status: e instanceof BillRefused ? e.status : 500, voided: false }
    }
  }
  const served = new Set((bill?.existing ?? []).map(l => l.product_id))

  // TILL-FIX-1 P3 — one `custom-…` id in this list made the whole query fail, so every sale with a
  // "+ Item" line was refused. Those lines are stored by name and price, with no product.
  const productIds = items.map(i => catalogueId(i.product_id)).filter((id): id is string => id !== null)
  const { data: dbProducts } = productIds.length === 0 && items.length > 0
    ? { data: [] as Array<{ id: string; name: string; track_stock: boolean | null; track_inventory: boolean | null; stock_quantity: number | null; is_active: boolean | null; tax_code_id: string | null; gst_exempt: boolean | null }> }
    : await supabase.from('pos_products')
      .select('id, name, track_stock, track_inventory, stock_quantity, is_active, tax_code_id, gst_exempt').in('id', productIds).eq('business_id', businessId)
  if (!dbProducts) return { sale: null, error: 'Failed to fetch products', status: 500, voided: false }
  const productMap = Object.fromEntries(dbProducts.map(p => [p.id, p]))
  const productTaxCodeMap: Record<string, string | null | undefined> = Object.fromEntries(dbProducts.map(p => [p.id, p.tax_code_id]))
  for (const item of items) {
    if (!catalogueId(item.product_id)) continue
    const p = productMap[item.product_id]
    if (params.setAside || served.has(item.product_id)) continue // on the bill already: it has been eaten or drunk, so it is charged
    if (!p) return { sale: null, error: `Product not found: ${item.product_id}`, status: 400, voided: false }
    if (!p.is_active) return { sale: null, error: `Product inactive: ${p.name}`, status: 400, voided: false }
    if (isStockTracked(p) && p.stock_quantity != null && p.stock_quantity < item.quantity) {
      return { sale: null, error: `Insufficient stock for: ${p.name}`, status: 400, voided: false }
    }
  }

  const { count } = await supabase.from('pos_sales').select('id', { count: 'exact', head: true }).eq('business_id', businessId)
  const saleNumber = `POS-${String((count ?? 0) + 1).padStart(4, '0')}`

  const { total: computedTaxTotal, breakdown: computedTaxBreakdown, free: taxFree } = await computeTax(
    supabase, businessId, params.outletId, params.customerId, items, params.taxAmount ?? 0, productTaxCodeMap, Number(params.discountAmount) || 0, new Set(dbProducts.filter(p => p.gst_exempt).map(p => p.id)),
  )

  let sessionClosed = false
  let openSession: { id: string; register_id?: string | null } | null = params.sessionId ? { id: params.sessionId } : null
  if (!openSession) {
    const { data: open, error: openErr } = await supabase.from('pos_cash_sessions').select('id, register_id')
      .eq('business_id', businessId).eq('status', 'open').order('opened_at', { ascending: false }).limit(20)
    if (openErr) logger.error('createSale open session unread', { businessId, error: openErr.message })
    openSession = open?.find((s: { id: string }) => s.id === params.sessionHint) ?? null
    // M62 — sold with no signal, and its register was closed elsewhere before it arrived. The cash is in that drawer, so
    // the sale belongs to that register, not to whichever is open now. Its count is not touched: the till asks a person.
    if (!openSession && params.synced && params.sessionHint) {
      const { data: own, error: ownErr } = await supabase.from('pos_cash_sessions').select('id, register_id').eq('id', params.sessionHint).eq('business_id', businessId).maybeSingle()
      if (ownErr) logger.error('createSale own session unread', { businessId, error: ownErr.message })
      if (own) { openSession = own; sessionClosed = true }
    }
    if (!openSession) openSession = open?.[0] ?? null
  }

  let resolvedRegisterId: string | null = (typeof params.registerId === 'string' && params.registerId) ? params.registerId : null
  if (!resolvedRegisterId) resolvedRegisterId = openSession?.register_id ?? null
  if (!resolvedRegisterId && params.outletId) {
    const { data: firstReg } = await supabase.from('pos_registers').select('id').eq('outlet_id', params.outletId).eq('is_active', true).limit(1).maybeSingle()
    resolvedRegisterId = firstReg?.id ?? null
  }

  // POS-1 — a gift card is checked before anything is written. The charge itself comes after the sale and
  // its payment lines exist, tied to the sale id.
  let giftCard: GiftCardRow | null = null
  const giftAmount = Number(params.giftCard?.amount) || 0
  const noteCode = params.giftCard?.code && giftAmount > 0 && isCreditNoteCode(params.giftCard.code) ? cleanCode(params.giftCard.code) : null
  const depositCode = params.giftCard?.code && giftAmount > 0 && isDepositCode(params.giftCard.code) ? cleanCode(params.giftCard.code) : null
  if (noteCode) {
    const found = await findCreditNote(supabase, businessId, noteCode)
    if (found.error) return { sale: null, error: found.error, status: 500, voided: false }
    const no = creditNoteProblem(found.note, giftAmount)
    if (no) return { sale: null, error: no, status: 402, voided: false }
  } else if (depositCode) {
    const no = await spendDeposit(businessId, depositCode, null, Math.round(giftAmount * 100))
    if (!no.ok) return { sale: null, error: no.error, status: no.status, voided: false }
  } else if (params.giftCard?.code && giftAmount > 0) {
    const found = await findGiftCard(supabase, businessId, params.giftCard.code)
    if (found.error) return { sale: null, error: found.error, status: 500, voided: false }
    const no = cannotPay(found.card, giftAmount)
    if (no) return { sale: null, error: no, status: 402, voided: false }
    giftCard = found.card
  }

  // Store credit is the customer's own money: no customer, no store credit.
  const onAccount = params.paymentMethod === 'preload' ? Number(params.totalAmount) || 0 : 0
  if (onAccount > 0 && !params.customerId) return { sale: null, error: 'Store credit needs a customer on the sale.', status: 402, voided: false }

  const someOnAccount = params.paymentMethod === 'account' || !!params.splitPayments?.some(s => s.method === 'account')
  if (someOnAccount) {
    const no = await cannotCharge(businessId, params.customerId)
    if (no) return { sale: null, error: no, status: 400, voided: false }
  }

  const salePayload: Record<string, unknown> = {
    business_id: businessId,
    sale_number: saleNumber,
    customer_id: params.customerId || null,
    session_id: openSession?.id || null,
    ...saleMethod(params.paymentMethod),
    ...(someOnAccount ? { payment_subtype: 'account' } : {}),
    subtotal: +Number(params.subtotal ?? 0).toFixed(2),
    // POS-1 — computeTax() always answers now. Its 0 is a real 0 (GST-free, tax-exempt customer, a bill a
    // reward paid for); it used to be read as "unknown" and replaced with 10%.
    tax_amount: +computedTaxTotal.toFixed(2),
    tax_breakdown: computedTaxBreakdown,
    discount_amount: +Number(params.discountAmount ?? 0).toFixed(2),
    pos_user_id: params.posUserId ?? null,
    total_amount: +Number(params.totalAmount).toFixed(2),
    cash_tendered: params.cashTendered ?? null,
    change_given: params.changeGiven ?? null,
    split_cash: params.splitCash ?? null,
    split_card: params.splitCard ?? null,
    outlet_id: params.outletId ?? null,
    register_id: resolvedRegisterId,
    notes: params.notes ?? null,
    served_by: params.servedBy ?? null,
    age_verified: params.ageVerified ?? false,
    status: params.status ?? 'completed',
    idempotency_key: params.idempotencyKey ?? null,
  }
  if (params.source) salePayload.source = params.source
  // PLACE-ORDER-FIX-1 — order_type was already accepted as a param (used for the KDS tableLabel
  // fallback below) but never actually written onto the pos_sales row itself, silently dropping it
  // for every caller. pos/sale/route.ts has forwarded a real order_type here since before this
  // service existed; place-order's online-order marker depends on it too (column defaults to
  // 'takeaway' otherwise, per its DB default) — write it through.
  if (params.orderType) salePayload.order_type = params.orderType
  if (params.customerName) salePayload.customer_name = params.customerName
  if (params.customerPhone) salePayload.customer_phone = params.customerPhone
  if (params.pickupTime) salePayload.pickup_time = params.pickupTime
  if (params.synced) { salePayload.synced_from_offline = true; salePayload.offline_queued_at = params.synced.queuedAt }
  if (params.giftCard?.code) {
    salePayload.gift_card_code = cleanCode(params.giftCard.code)
    salePayload.gift_card_amount = giftAmount
    salePayload.gift_card_id = giftCard?.id ?? params.giftCard.id ?? null
  }
  if (params.directDepositRef) salePayload.direct_deposit_ref = params.directDepositRef
  // POS-2 — with the sale itself, so a sale that is retried half-way has its tips too.
  const tipSum = addUp(buildPaymentRows(params, '', businessId), r => r.tip_amount)
  if (tipSum > 0) salePayload.tip_total = +tipSum.toFixed(2)

  // A bill the server has not heard of yet (rung up and paid while offline) is an ordinary sale under the bill's id.
  if (params.openBill && !bill?.before && isUuid(params.openBill.id)) salePayload.id = params.openBill.id
  // POS-1 — a GST-free line used to be saved as 10%, so nothing later could tell which items were taxable.
  const itemRows = (saleId: string) => items.map((i, n) => ({
    ...(params.openBill && isUuid(i.line_id) ? { id: i.line_id } : {}),
    sale_id: saleId, business_id: businessId,
    product_id: catalogueId(i.product_id), product_name: i.product_name, product_sku: i.product_sku ?? null,
    quantity: i.quantity, unit_price: +Number(i.unit_price).toFixed(2),
    discount_percent: i.discount_percent ?? 0, tax_rate: taxFree[n] ? 0 : i.tax_rate ?? 10, tax_code_id: i.tax_code_id ?? null,
    line_total: +Number(i.line_total).toFixed(2), modifiers: i.modifiers ?? [], item_notes: i.item_notes ?? null,
    price_overridden: !!i.price_overridden,
    original_unit_price: i.original_unit_price != null ? (Number(i.original_unit_price) || 0) : null,
    price_override_reason: i.price_override_reason ?? null,
    price_override_by: i.price_overridden ? params.userId : null,
    price_override_at: i.price_overridden ? new Date().toISOString() : null,
    variant_id: i.variant_id ?? null, variant_name: i.variant_name ?? null,
    cost_price: i.cost_price ?? null,
    seat_number: i.seat_number ?? null, course: i.course ?? null,
  }))

  // M57 — sale, lines and payments in one database step: all of them or none, so there is nothing to void afterwards.
  // `already` = this key's sale is there (another request won): answered like the 23505 below.
  const together = saleInOneStep() && !bill?.before
  const oneStep = async (): Promise<{ data: any; error: { message: string; code?: string } | null }> => {
    const { data, error } = await supabaseAdmin.rpc('write_sale_together', { p_sale: salePayload, p_items: itemRows(''), p_payments: numbered(params, '') })
    if (error) return { data: null, error }
    const wrote = data as { sale?: Record<string, unknown>; already?: boolean } | null
    return wrote?.already ? { data: null, error: { message: 'This sale is already saved.', code: '23505' } } : { data: wrote?.sale ?? null, error: null }
  }
  const { data: sale, error: saleErr } = together ? await oneStep() : bill?.before
    ? await turnIntoSale(businessId, bill, salePayload) as { data: any; error: { message: string; code?: string } | null }
    : await supabase.from('pos_sales').insert(salePayload).select().single()
  if (saleErr?.code === '23505' && params.idempotencyKey) {
    // The same sale is being written by another request right now. The next try finds it.
    return { sale: null, error: 'This sale is still being saved.', status: 409, voided: false }
  }
  if (saleErr || !sale) {
    logger.error('createSale failed', { businessId, error: saleErr?.message })
    return { sale: null, error: saleErr?.message ?? 'Failed to create sale', status: 500, voided: false }
  }

  // promotion_id is a uuid here. A loyalty reward's id is not one ('loyalty-redeem-…') and used to fail
  // the whole insert, taking the real promotions with it. The points ledger records the reward.
  const promotionsUsed = (params.appliedDiscounts ?? []).filter(d => !String(d.promotion_id).startsWith('loyalty-redeem-'))
  if (promotionsUsed.length) {
    const redemptionRows = promotionsUsed.map(d => ({
      business_id: businessId, promotion_id: d.promotion_id, sale_id: sale.id,
      customer_id: params.customerId ?? null, pos_user_id: params.posUserId ?? null,
      amount_off: Number(d.amount_off) || 0, code_used: d.code ?? null,
      promotion_name: d.promotion_name, promotion_type: d.type, was_auto: !d.code,
    }))
    try { await supabase.from('pos_promotion_redemptions').insert(redemptionRows) }
    catch (e) { console.error('[createSale] promotion redemptions insert (non-fatal):', e) }
  }

  // POS-2 — a sale that cannot be finished is voided; an open bill goes back to being open.
  const undoSale = async (why: string) => bill?.before
    ? backToBill(businessId, bill, items.map(i => i.line_id).filter(isUuid))
    : supabase.from('pos_sales').update({ status: 'voided', notes: why, idempotency_key: null }).eq('id', sale.id)

  // POS-SALE-CONSOLIDATE-1 — a failed item-insert must void the whole sale, never leave a partial
  // one. pos/sale/route.ts already had this compensating void; pos/sales/route.ts did not (it just
  // returned an error and left the completed sale row orphaned with zero items). Every caller of
  // this shared service now gets the same guarantee.
  const saleItems = itemRows(sale.id)
  const billErr = bill?.before ? await writeBillLines(params, sale, saleItems, bill) : null
  const { error: itemsErr } = bill?.before ? { error: billErr ? { message: billErr } : null } : together ? { error: null } : await supabase.from('pos_sale_items').insert(saleItems)
  if (itemsErr) {
    const { error: voidErr } = await undoSale('system:items_insert_failed')
    if (voidErr) logger.error('createSale could not void a sale without items', { businessId, saleId: sale.id, error: voidErr.message })
    logger.error('createSale items insert failed — sale voided', { businessId, saleId: sale.id, error: itemsErr.message })
    return { sale: null, error: itemsErr.message, status: 500, voided: true }
  }

  // POS-INTEGRITY-1 §2.2 — THE PAYMENT INSERT IS NOW FATAL, matching the item insert above.
  //
  // This block used to swallow its error (console.error, then return 200). A completed sale that
  // cannot state how it was paid is the exact defect this sprint exists to remove: a loud failure
  // is recoverable — the till retries with the same idempotency key and the customer is re-rung in
  // seconds — while a silent 200 surfaces weeks later as drift nobody can reconstruct.
  //
  // ⚠️ THIS IS A STOPGAP, NOT THE ANSWER. There is still a window between the sale insert and this
  // one where a crash leaves a sale with no tender lines; the void below narrows it but cannot
  // close it. The real fix is sale + items + payments in a single Postgres function — POS-ATOMIC-1,
  // which is `together` above: with it on, this step has already happened.
  const paymentRows = numbered(params, sale.id)
  if (paymentRows.length && !bill?.before && !together) {
    const { error: paymentsErr } = await supabase.from('pos_sale_payments').insert(paymentRows)
    if (paymentsErr) {
      const { error: voidErr } = await supabase.from('pos_sales').update({ status: 'voided', notes: 'system:payments_insert_failed', idempotency_key: null }).eq('id', sale.id)
      if (voidErr) logger.error('createSale could not void a sale without payments', { businessId, saleId: sale.id, error: voidErr.message })
      logger.error('createSale payment insert failed — sale voided', { businessId, saleId: sale.id, error: paymentsErr.message })
      return { sale: null, error: paymentsErr.message, status: 500, voided: true }
    }
  }

  // The money itself. Every one of these takes it once per sale, or not at all: a balance that cannot pay
  // means the sale did not happen, and the till is told why.
  if (giftCard || noteCode || depositCode || onAccount > 0) {
    const charged = await takePrepaid(supabase, {
      businessId, saleId: String(sale.id), giftCard, noteCode, depositCode, amount: giftAmount, customerId: params.customerId ?? null, onAccount, staff: params.servedBy ?? null,
    })
    if (!charged.ok) {
      const { error: voidErr } = await undoSale('system:prepaid_not_charged')
      if (voidErr) logger.error('createSale could not void an unpaid sale', { businessId, saleId: sale.id, error: voidErr.message })
      logger.error('createSale prepaid balance not charged — sale voided', { businessId, saleId: sale.id, error: charged.error })
      return { sale: null, error: charged.error, status: charged.status, voided: true }
    }
  }

  if (bill?.before) {
    // After the gift card, so a card that cannot pay leaves no payment behind on a bill that is open again.
    const failed = await writeBillPayments(params, String(sale.id))
    if (failed) {
      // Nothing was written (one statement). With a card already charged the sale stands and the retry adds the payment.
      if (!giftCard && !noteCode && !depositCode && !onAccount) { const { error: e } = await undoSale('system:bill_payment_not_written'); if (e) logger.error('createSale could not reopen a bill', { businessId, saleId: sale.id, error: e.message }) }
      logger.error('createSale bill payment not written', { businessId, saleId: sale.id, error: failed })
      return { sale: null, error: failed, status: 500, voided: false }
    }
  }

  // Canonical stock decrement — pos_outlet_inventory.items_on_hand (awaited, logged on failure),
  // stock_quantity kept in parallel as a rollback cache. INVENTORY-DECREMENT-FIX-1's single source
  // of truth, now shared by every caller instead of two near-identical copies.
  const saleOutletId = await resolveOutletId(supabase, businessId, params.outletId ?? null)
  const movementLines: SaleMovementLine[] = []
  const stockOps: Array<Promise<void>> = []
  for (const i of items) {
    const p = productMap[i.product_id]
    if (!p || !isStockTracked(p)) continue
    stockOps.push((async () => {
      // SECURITY-P5 Tier 2 — supabaseAdmin (not the caller's session role) keeps this RPC callable
      // after EXECUTE is revoked from anon/authenticated at the DB level; businessId/i.product_id
      // here are already resolved from the caller's own authenticated session upstream.
      const { data: cacheStock, error: decErr } = await supabaseAdmin.rpc('decrement_stock_quantity', { p_product_id: i.product_id, p_amount: i.quantity })
      if (decErr) logger.error('createSale decrement_stock_quantity failed', { businessId, productId: i.product_id, error: decErr.message })
      const itemsOnHand = await adjustOutletStock(supabase, { businessId, outletId: saleOutletId, productId: i.product_id, delta: -i.quantity })
      movementLines.push({ itemId: i.product_id, quantitySold: i.quantity, newStock: itemsOnHand ?? cacheStock ?? 0 })
    })())
  }
  await Promise.all(stockOps)
  await recordSaleMovements(supabase, { businessId, saleId: sale.id, saleNumber, lines: movementLines, outletId: saleOutletId, writtenBy: 'lib/pos/create-sale' })

  // Session totals — atomic RPC (avoids the concurrent-sale race a plain read-then-update has).
  if (openSession?.id && !sessionClosed) {
    const pm = params.paymentMethod
    const cashAmt = pm === 'cash' ? params.totalAmount : pm === 'split' ? (params.splitCash ?? 0) : 0
    const cardAmt = pm === 'eftpos' || pm === 'card' ? params.totalAmount : pm === 'split' ? (params.splitCard ?? 0) : 0
    // SECURITY-P5 Tier 2 — supabaseAdmin keeps this RPC callable after EXECUTE is revoked from
    // anon/authenticated; openSession.id was resolved for this business's own session upstream.
    const { error: sessErr } = await supabaseAdmin.rpc('increment_session_totals', {
      p_session_id: openSession.id, p_cash_delta: cashAmt, p_card_delta: cardAmt, p_transaction_delta: 1,
    }).maybeSingle()
    if (sessErr) logger.error('createSale increment_session_totals failed', { businessId, sessionId: openSession.id, error: sessErr.message })
  }

  // Loyalty — base earn plus the full LOY-* hook set (challenges/referrals/reward-rules/tier-perks),
  // all additive and idempotent per (hook, sale). Every caller now gets the complete set instead of
  // pos/sales' base-earn-only subset.
  const customerId = params.customerId
  // FIX-ONLINE-PAY-1 A4 — never earn loyalty on a sale that is not yet money. 19 earn rows exist
  // today against orders nobody paid for. The earn is re-run at promotion time (the Stripe webhook
  // and order-track recovery); earnOnSale is idempotent — it early-returns when a ledger row already
  // exists for the sale (earnOnSale.ts:36-47, verified) — so running it there cannot double-award.
  const earnsNow = (params.status ?? 'completed') === 'completed'
  if (customerId && earnsNow) {
    const totalAmount = params.totalAmount
    waitUntil((async () => {
      try {
        const { earnOnSale } = await import('@/lib/loyalty/earnOnSale')
        const result = await earnOnSale({ businessId, customerId, saleId: sale.id, totalAmount: totalAmount ?? 0 })
        if (result.idempotent) logger.info('createSale loyalty earn idempotent replay', { businessId, saleId: sale.id })
      } catch (e) {
        logger.error('createSale loyalty earn failed', { businessId, saleId: sale.id, error: (e as Error).message })
        runLater(supabaseAdmin.from('activity_log').insert({
          business_id: businessId, action_type: 'loyalty_earn_error',
          description: '[createSale] earnOnSale failed: ' + (e as Error).message,
          metadata: { sale_id: sale.id, customer_id: customerId, error: (e as Error).message },
          created_at: new Date().toISOString(),
        }), 'activity_log')
      }
    })())
    waitUntil((async () => { try { const { evaluateChallenges } = await import('@/lib/loyalty/challenges'); await evaluateChallenges(customerId, businessId) } catch (e) { console.error('[createSale] challenge eval failed:', e) } })())
    waitUntil((async () => { try { const { evaluateReferrals } = await import('@/lib/loyalty/referrals'); await evaluateReferrals(customerId, businessId) } catch (e) { console.error('[createSale] referral eval failed:', e) } })())
    waitUntil((async () => { try { const { evaluateRewardRules } = await import('@/lib/loyalty/reward-rules'); await evaluateRewardRules(customerId, businessId, sale.id) } catch (e) { console.error('[createSale] reward-rule eval failed:', e) } })())
    waitUntil((async () => { try { const { applyTierEarnPerks } = await import('@/lib/loyalty/tiers'); await applyTierEarnPerks(customerId, businessId, sale.id) } catch (e) { console.error('[createSale] tier-perk eval failed:', e) } })())
  }

  // Cafe KDS (legacy pos_kds_orders) + recipe ingredient deduction — industry-gated, unchanged
  // behaviour from pos/sale's existing block (the RPC-based decrement is safer under concurrency
  // than pos/sales' old read-then-update copy of the same logic).
  const tableLabel = params.tableLabel ?? (params.tableId ? `Table ${params.tableId}` : (params.orderType === 'dine_in' ? 'Dine-in' : 'Takeaway'))
  waitUntil((async () => {
    try {
      const { data: biz, error: bizErr } = await supabase.from('businesses').select('industry, industry_subtype, enterprise_policies').eq('id', businessId).maybeSingle()
      if (bizErr) logger.error('createSale could not read the business type, kitchen step skipped', { businessId, error: bizErr.message })
      // POS-1 — a food venue by default, or any business whose owner switched the kitchen screen on.
      if (!featureOn(businessType(biz?.industry, biz?.industry_subtype), 'kitchen', readFeatureChoices(biz?.enterprise_policies))) return
      if (!params.skipKds && !bill?.before) {
        const { error: kdsErr } = await supabase.from('pos_kds_orders').insert({
          business_id: businessId, sale_id: sale.id, table_number: tableLabel,
          items: items.filter(i => i.product_sku !== DAY_SKU).map(i => {
            const options = optionTexts(i.modifiers)
            return { name: nameWithoutOptions(i.product_name, options), qty: i.quantity, modifiers: options, ...(i.item_notes ? { special_instructions: i.item_notes } : {}) }
          }),
          status: 'new', priority: 1, notes: params.notes ?? null, created_at: new Date().toISOString(),
        })
        if (kdsErr) logger.error('createSale kitchen order not written', { businessId, saleId: sale.id, error: kdsErr.message })
      }
      // M123 — once stock holds fractions: in the recipe's own units, one read for the whole sale. Off = the step below, unchanged.
      if (fractionsOn()) { await takeIngredients(businessId, String(sale.id), saleOutletId, items.filter(i => catalogueId(i.product_id))); return }
      for (const item of items) {
        if (!catalogueId(item.product_id)) continue
        const { data: recipe } = await supabase.from('recipes')
          .select('id, serves, recipe_ingredients(product_id, quantity)')
          .eq('business_id', businessId).eq('product_id', item.product_id).eq('is_active', true).maybeSingle()
        if (!recipe || !(recipe as { recipe_ingredients?: unknown[] }).recipe_ingredients?.length) continue
        for (const ing of (recipe as { recipe_ingredients: Array<{ product_id: string | null; quantity: number }> }).recipe_ingredients) {
          if (!ing.product_id) continue
          const deduct = (ing.quantity * item.quantity) / ((recipe as { serves?: number }).serves || 1)
          const { error: ingErr } = await supabase.rpc('decrement_stock_quantity', { p_product_id: ing.product_id, p_amount: deduct })
          if (ingErr) logger.error('createSale ingredient decrement failed', { businessId, productId: ing.product_id, error: ingErr.message })
        }
      }
    } catch (e) { console.error('[non-fatal]', e) }
  })())

  // KDS-FIX-1's station-KDS ticket creation (pos_kds_tickets) — the canonical, idempotent,
  // server-truth implementation. pos/sales/route.ts had its own inline copy of the exact pattern
  // this was built from; consolidated onto the one shared helper.
  waitUntil((async () => {
    try {
      if (params.skipKds) return
      // An open bill: the kitchen has most of it. Only what was never sent goes now.
      if (bill?.before) { await fireLines(businessId, { ...bill.before, id: String(sale.id) }, items.map(i => i.line_id).filter(isUuid), String(sale.id), null); return }
      const result = await fireKdsTickets(supabase, { business_id: businessId, outlet_id: params.outletId ?? null, sale_id: sale.id, table_label: tableLabel, order_note: params.notes ?? null })
      if (result.errors.length > 0) {
        logger.error('createSale fireKdsTickets failed', { businessId, saleId: sale.id, errors: result.errors })
        runLater(supabaseAdmin.from('activity_log').insert({
          business_id: businessId, action_type: 'kds_ticket_fire_error',
          description: '[createSale] fireKdsTickets failed: ' + result.errors.join('; '),
          metadata: { sale_id: sale.id, errors: result.errors }, created_at: new Date().toISOString(),
        }), 'activity_log')
      }
    } catch (e) { console.error('[non-fatal]', e) }
  })())

  // POS-1 — the table shows as seated, with this bill on it, until staff clear it on the Tables page.
  if (params.tableId && earnsNow && !bill?.before) {
    const now = new Date().toISOString()
    waitUntil((async () => {
      for (const tableId of new Set([params.tableId!, ...(params.moreTableIds ?? [])])) {
      // POS-2 — a table with an unpaid bill keeps it: this sale was rung up beside it.
      if (await openBillOnTable(businessId, tableId).catch(() => null)) continue
      const { error } = await supabase.from('pos_tables').update({ status: 'occupied', current_sale_id: sale.id, occupied_since: now, seated_at: now, updated_at: now })
        .eq('id', tableId).eq('business_id', businessId)
      if (error) logger.error('createSale table not marked seated', { businessId, tableId, error: error.message })
      }
    })())
  }

  // POS-2 — whatever was not paid stays open on the table. Last: a repeat of this sale does only this step again.
  if (bill?.before) {
    try { await keepTheRest(businessId, sale, bill.before, items, 'lines') }
    catch (e) { logger.error('createSale: the rest of a bill was not moved, the till will ask again', { businessId, saleId: sale.id, error: (e as Error).message }); return { sale: null, error: 'The bill is saved, but its unpaid items are not yet. Trying again.', status: 500, voided: false } }
  }

  // M103 — what the customer now owes. Last, like the step above: if it cannot be written the sale stands, the till asks again, and only this is done.
  const owing = await putOnAccount(params, sale)
  if (owing) return { sale: null, error: owing, status: 500, voided: false }

  // BRAIN-1 P1 — refresh the business snapshot AFTER the sale is written. waitUntil: the sale's
  // response never waits for it (the sale path is sacred). Debounced inside (30 s) and never throws;
  // the snapshot's read-time watermark check covers any sale this skips.
  waitUntil((async () => {
    try {
      const { refreshBusinessSnapshotAfterSale } = await import('@/lib/aria/snapshot/business-snapshot')
      await refreshBusinessSnapshotAfterSale(businessId)
    } catch (e) { console.error('[createSale] snapshot refresh failed (non-fatal):', e) }
  })())

  // Aria Brain — observe sale + low stock + activity log.
  const totalAmount = params.totalAmount
  const paymentMethod = params.paymentMethod
  import('@/lib/aria/brain').then(({ logActivity, ariaObserve }) => {
    logActivity(businessId, 'sale_completed',
      `Sale ${sale.sale_number ?? String(sale.id).slice(-6)} · A$${(totalAmount ?? 0).toFixed(2)} · ${paymentMethod ?? 'cash'}`,
      { sale_id: sale.id, total: totalAmount, method: paymentMethod },
    ).catch(() => {})
    ariaObserve({
      business_id: businessId, category: 'sales', event_type: 'sale_completed', triggered_by: 'sale',
      data: { sale_id: sale.id, total: totalAmount ?? 0, method: paymentMethod, item_count: items.length, hour: new Date().getHours() },
    }).catch(() => {})
    for (const item of items) {
      if (!catalogueId(item.product_id)) continue
      supabase.from('pos_products').select('name, stock_quantity, low_stock_threshold, track_stock, track_inventory').eq('id', item.product_id).maybeSingle()
        .then(({ data: p }) => {
          if (p && isStockTracked(p) && p.stock_quantity != null && p.low_stock_threshold != null && p.stock_quantity <= p.low_stock_threshold) {
            ariaObserve({
              business_id: businessId, category: 'inventory', event_type: 'low_stock_detected', triggered_by: 'sale',
              data: { product_name: p.name, current_stock: p.stock_quantity, reorder_level: p.low_stock_threshold },
            }).catch(() => {})
          }
        }, () => {})
    }
  }).catch(() => {})

  logger.info('createSale completed', { businessId, saleId: sale.id, total: totalAmount })
  return { sale, error: null, status: 200, voided: false, taxFreeLines: taxFree.flatMap((f, n) => f ? [n] : []) }
}
