export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { logger } from '@/lib/observability/logger'
import { getPosUser, resolvePermissions, writeAuditLog } from '@/lib/pos/check-permission'
import { addToBill, BillRefused, closeUnpaid, fireHeld, joinBills, listBills, moveBill, partBill, payPart, renameBill, setQuantity, setTables } from '@/lib/pos/open-bills'

/** POS-2 — open tables and tabs. One route: GET lists the unpaid bills, POST does one thing to one bill. */
const id = z.string().uuid()
const text = z.string().max(300).nullish()
const Line = z.object({
  id, product_id: z.string().nullish(), product_name: z.string().min(1).max(300), product_sku: text,
  quantity: z.number().int().positive().max(999), unit_price: z.number().min(0).max(99999), discount_percent: z.number().min(0).max(100).nullish(),
  tax_rate: z.number().nullish(), tax_code_id: z.string().nullish(), modifiers: z.array(z.unknown()).nullish(), item_notes: z.string().max(1000).nullish(),
  variant_id: z.string().nullish(), variant_name: text, seat_number: z.number().int().min(1).max(99).nullish(), course: z.number().int().min(1).max(9).nullish(), hold: z.boolean().nullish(),
})
const Body = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add'), bill_id: id, send_id: id, table_id: id.nullish(), more_table_ids: z.array(id).max(30).nullish(), name: text, covers: z.number().int().min(1).max(500).nullish(), served_by: text, outlet_id: z.string().nullish(), customer_id: id.nullish(), note: z.string().max(1000).nullish(), lines: z.array(Line).max(200) }),
  z.object({ op: z.literal('fire'), bill_id: id, send_id: id, course: z.number().int().nullish(), line_ids: z.array(id).max(200).nullish() }),
  z.object({ op: z.literal('quantity'), bill_id: id, line_id: id, from: z.number().int(), to: z.number().int().min(0), reason: text, pos_user_id: z.string().nullish() }),
  z.object({ op: z.literal('move'), bill_id: id, table_id: id.nullish(), name: text }),
  z.object({ op: z.literal('tables'), bill_id: id, table_ids: z.array(id).min(1).max(30) }),
  z.object({ op: z.literal('join'), bill_id: id, into: id }),
  z.object({ op: z.literal('part'), bill_id: id, new_bill_id: id, name: text, table_id: id.nullish(), take: z.array(z.object({ line_id: id, from: z.number().int().positive(), quantity: z.number().int().positive(), new_line_id: id })).max(200) }),
  z.object({ op: z.literal('part_payment'), bill_id: id, payment_id: id, method: z.enum(['cash', 'card']), amount: z.number().positive().max(99999), tip: z.number().min(0).nullish(), session_id: z.string().nullish() }),
  z.object({ op: z.literal('close'), bill_id: id, reason: text, pos_user_id: z.string().nullish() }),
  z.object({ op: z.literal('given_back'), bill_id: id, amount: z.number().min(0), method: text, ref: text }),
  z.object({ op: z.literal('rename'), bill_id: id, name: text, covers: z.number().int().min(1).max(500).nullish() }),
])

async function _GET(_req: Request, _c: unknown, { businessId }: BusinessContext) {
  const bills = await listBills(businessId)
  return NextResponse.json({ business_id: businessId, bills })
}

async function _POST(req: Request, _c: unknown, { supabase, businessId, userId }: BusinessContext) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  // The till names who is on it. Without a name it is the owner's own login, as everywhere else on the till.
  const mayVoid = async (posUserId: string | null | undefined) => {
    if (!posUserId) return true
    const u = await getPosUser(supabase, posUserId, businessId)
    return u ? resolvePermissions(u).can_void === true : false
  }
  try {
    switch (b.op) {
      case 'add': return NextResponse.json(await addToBill(businessId, b))
      case 'fire': return NextResponse.json(await fireHeld(businessId, b.bill_id, b.send_id, b))
      case 'quantity': return NextResponse.json(await setQuantity(businessId, { ...b, user_id: userId, may_void: await mayVoid(b.pos_user_id) }))
      case 'move': return NextResponse.json(await moveBill(businessId, b.bill_id, b))
      case 'tables': return NextResponse.json(await setTables(businessId, b.bill_id, b.table_ids))
      case 'join': return NextResponse.json(await joinBills(businessId, b.bill_id, b.into))
      case 'part': return NextResponse.json(await partBill(businessId, b))
      case 'part_payment': return NextResponse.json(await payPart(businessId, b))
      case 'close': return NextResponse.json(await closeUnpaid(businessId, { ...b, user_id: userId, may_void: await mayVoid(b.pos_user_id) }))
      case 'given_back': {
        const ok = await writeAuditLog(supabase, { business_id: businessId, action: 'bill_payment_given_back', amount: b.amount, performed_by: userId, reason_note: 'Taken on two tills; the money went back to the customer', metadata: { bill_id: b.bill_id, method: b.method, ref: b.ref } })
        return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'This was not saved. Try again.' }, { status: 500 })
      }
      case 'rename': return NextResponse.json(await renameBill(businessId, b.bill_id, b))
    }
  } catch (e) {
    if (e instanceof BillRefused) return NextResponse.json({ error: e.message, code: e.code ?? null }, { status: e.status })
    logger.error('pos/open-bills failed', { businessId, op: b.op, error: (e as Error).message })
    return NextResponse.json({ error: 'This was not saved. Try again.' }, { status: 500 })
  }
}

export const GET = withBusinessContext('pos/open-bills', _GET)
export const POST = withBusinessContext('pos/open-bills', _POST)
