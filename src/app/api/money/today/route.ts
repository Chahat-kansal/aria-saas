export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** MS-MONEY — Made today, for the dashboard card, the Cash flow page and the phone. Owner and managers read it; only the owner types the two figures. No model. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { resolveMembership } from '@/lib/access/membership'
import { loadMoney, loadPhoneMoney, saveTyped } from '@/lib/money/load'

const Query = z.object({ business_id: z.string().optional(), full: z.string().optional() }).passthrough()
const Body = z.object({ business_id: z.string(), /** Dollars in the bank. null clears it. */ cash: z.number().finite().min(-100_000_000).max(100_000_000).nullable().optional(), card_fee_pct: z.number().min(0).max(10).nullable().optional() })

async function _GET(req: Request) {
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const c = await ownerRouteContext(q.params.get('business_id'))
  if (!c.ok) return c.res
  const who = await resolveMembership(c.userId, c.businessId)
  if (!who) return NextResponse.json({ error: 'Only the owner or a manager can see this.' }, { status: 403 })
  const view = q.params.get('full') ? await loadPhoneMoney(c.businessId) : await loadMoney(c.businessId)
  return NextResponse.json({ ...view, can_edit: who.is_owner })
}
async function _POST(req: Request) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const { business_id, cash, card_fee_pct } = parsed.data
  const c = await ownerRouteContext(business_id)
  if (!c.ok) return c.res
  if (!(await resolveMembership(c.userId, c.businessId))?.is_owner) return NextResponse.json({ error: 'Only the owner can change this.' }, { status: 403 })
  return NextResponse.json({ ok: true, ...(await saveTyped(c.businessId, { cash, card_fee_pct })) })
}
export const GET = withErrorCapture('money/today', _GET)
export const POST = withErrorCapture('money/today', _POST)
