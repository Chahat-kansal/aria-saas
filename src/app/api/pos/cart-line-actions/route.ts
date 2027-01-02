export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { waitUntil } from '@vercel/functions'
import { writeAuditLog } from '@/lib/pos/check-permission'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, zNumeric } from '@/lib/api/validate'

// M21 — a cashier price override on one cart line. The handler keeps its own messages.
const CartLineActionBody = z.object({
  product_id: zId.nullish(),
  product_name: z.string().nullish(),
  original_unit_price: zNumeric.nullish(),
  new_unit_price: zNumeric.nullish(),
  reason: z.unknown(),
}).passthrough()

async function _POST(req: Request, _context: unknown, { supabase, userId, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, CartLineActionBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data

  // Resolve pos_user + check permission
  const { data: posUser, error: posUserErr } = await supabase.from('pos_users').select('id, role, permissions').eq('business_id', bid).eq('is_active', true).eq('auth_user_id', userId).maybeSingle()
  if (posUserErr) console.error('[pos/cart-line-actions] staff record unread, so refused:', posUserErr.message)
  const canOverride = !!(posUser?.permissions as Record<string, unknown> | null)?.can_override_price
  if (!canOverride) return NextResponse.json({ error: 'Permission denied: can_override_price required' }, { status: 403 })

  const origPrice = Number(body.original_unit_price) || 0
  const newPrice = Number(body.new_unit_price) || 0
  const delta = newPrice - origPrice
  const deltaPct = origPrice > 0 ? (Math.abs(delta) / origPrice) * 100 : 0

  // Log audit trail — FIX-SAFETY-1 P4: through the canonical admin writer. The user-session insert
  // that was here was always rejected (pos_audit_log has no insert policy) and its error was never
  // read — the try/catch could not see it, because supabase-js returns { error } rather than throwing.
  // writeAuditLog logs a failed write and stays non-fatal: an audit failure never blocks the cart.
  await writeAuditLog(supabase, {
    business_id: bid,
    action: 'price_override',
    performed_by: userId,
    pos_user_id: posUser?.id ?? null,
    sale_id: null,
    amount: newPrice,
    reason_note: String(body.reason ?? '').slice(0, 500),
    reason_code: 'price_override',
    metadata: { original_unit_price: origPrice, product_id: body.product_id ?? null, product_name: body.product_name ?? null },
  })

  // Fire ariaObserve — non-fatal, and OFF the request path (FIX-SAFETY-1 P2).
  // ariaObserve awaits a model call (ai-router ariaInsight) and then createDecision. This route runs
  // mid-sale, on a cart line, and the sale path never awaits a network AI call (CLAUDE.md: "the sale
  // path is sacred"). The observation still happens, unchanged — after the response, via waitUntil,
  // the same pattern create-sale.ts uses for every post-sale job.
  waitUntil((async () => { try {
    const { ariaObserve } = await import('@/lib/aria/brain')
    await ariaObserve({
      business_id: bid,
      category: 'pricing',
      event_type: 'price_override',
      data: {
        product_id: body.product_id,
        product_name: body.product_name,
        original_unit_price: origPrice,
        new_unit_price: newPrice,
        delta_pct: +deltaPct.toFixed(2),
        reason: body.reason,
        pos_user_role: posUser?.role,
      },
      triggered_by: userId,
    })
  } catch (e) { console.error('[non-fatal]', e) } })())

  return NextResponse.json({ ok: true })
}

export const POST = withBusinessContext('pos/cart-line-actions', _POST)
