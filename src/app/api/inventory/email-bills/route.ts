export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
/** MS-MONEY (V6) — supplier bills that came by email, waiting for a person. Opening one never changes stock: that is the review screen's own Confirm. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { resolveMembership } from '@/lib/access/membership'
import { billFile, openBill, settleBill, waitingBills } from '@/lib/inventory/email-bills-store'

const Query = z.object({ business_id: z.string().optional() }).passthrough()
const Body = z.object({ business_id: z.string(), id: z.string().uuid(), action: z.enum(['open', 'file', 'done', 'set_aside']) })
async function door(id: string | null | undefined) {
  const c = await ownerRouteContext(id); if (!c.ok) return c
  // The bill scan is the owner's, so this list is too.
  return (await resolveMembership(c.userId, c.businessId))?.is_owner ? c : { ok: false as const, res: NextResponse.json({ error: 'Only the owner can see supplier bills.' }, { status: 403 }) }
}
async function _GET(req: Request) {
  const q = validateQuery(req, Query); if ('error' in q) return q.error
  const c = await door(q.params.get('business_id')); if (!c.ok) return c.res
  return NextResponse.json({ bills: (await waitingBills(c.businessId)).map(({ id, state, at, from, subject, file, supplier, number, date, total, flags, why_unread }) => ({ id, state, at, from, subject, file, supplier, number, date, total, flags, why_unread })) })
}
async function _POST(req: Request) {
  const parsed = await validateBody(req, Body); if ('error' in parsed) return parsed.error
  const { business_id, id, action } = parsed.data, c = await door(business_id); if (!c.ok) return c.res
  const gone = () => NextResponse.json({ error: 'That bill is no longer on the list.' }, { status: 404 })
  if (action === 'file') { const url = await billFile(c.businessId, id); return url ? NextResponse.json({ url }) : gone() }
  if (action === 'open') {
    const b = await openBill(c.businessId, id); if (!b) return gone()
    if (b.state !== 'waiting' || !b.lines.length) return NextResponse.json({ error: b.state === 'reading' ? 'Aria is still reading this one. Try again in a minute.' : b.why_unread ?? 'Aria could not read this file.' }, { status: 409 })
    return NextResponse.json({ extracted_lines: b.lines, supplier_name: b.supplier, invoice_date: b.date, invoice_total_aud: b.total, line_count: b.lines.length, bill_check: b.check, flags: b.flags, email_bill_id: b.id, ...(b.scan_id ? { scan_id: b.scan_id } : {}), from: b.from })
  }
  return (await settleBill(c.businessId, id, action)) ? NextResponse.json({ ok: true }) : gone()
}
export const GET = withErrorCapture('inventory/email-bills', _GET)
export const POST = withErrorCapture('inventory/email-bills', _POST)
