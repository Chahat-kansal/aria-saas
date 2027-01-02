export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
/** MB11 — what each way of being paid cost in these dates. The owner only. ask_stripe=1 is the owner's press: it reads the shop's own Stripe statement. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { requireOwner, resolveMembership } from '@/lib/access/membership'
import { loadPaymentFees } from '@/lib/money/payment-fees-store'

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d => !isNaN(Date.parse(d + 'T12:00:00Z')))
async function _GET(req: Request, _c: unknown, { userId, businessId }: BusinessContext) {
  const no = requireOwner(await resolveMembership(userId, businessId)); if (no) return no
  const q = validateQuery(req, z.object({ from: day, to: day, ask_stripe: z.string().optional() }).passthrough())
  if ('error' in q) return q.error
  const from = q.params.get('from')!, to = q.params.get('to')!
  if (to < from || (Date.parse(to) - Date.parse(from)) / 86400_000 > 366) return NextResponse.json({ error: 'Pick dates in order, a year at most.' }, { status: 400 })
  try { return NextResponse.json(await loadPaymentFees(businessId, from, to, q.params.get('ask_stripe') === '1')) }
  catch (e) { console.error('[payment-fees]', (e as Error).message); return NextResponse.json({ error: 'Your payments could not be added up just now, so nothing is shown. Try again.' }, { status: 500 }) }
}
export const GET = withBusinessContext('money/payment-fees', _GET)
