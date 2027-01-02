export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120
/** M93h / V10 — the trading record: read it, share it with an end date, see what is shared, stop one. The owner only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { requireOwner, resolveMembership } from '@/lib/access/membership'
import { loadLenderPack } from '@/lib/money/lender-pack'
import { toRecord } from '@/lib/money/trading-record'
import { LINK_DAYS, listRecords, makeRecord, stopRecord } from '@/lib/money/trading-record-store'
import { publicOrigin } from '@/lib/public/site-url'

const Months = z.coerce.number().int().min(3).max(24)
async function owner(id: string | null | undefined): Promise<{ ok: true; businessId: string } | { ok: false; res: NextResponse }> {
  const c = await ownerRouteContext(id ?? null)
  if (!c.ok) return { ok: false, res: c.res as NextResponse }
  const no = requireOwner(await resolveMembership(c.userId, c.businessId))
  return no ? { ok: false, res: no } : { ok: true, businessId: c.businessId }
}
async function _GET(req: Request) {
  const q = validateQuery(req, z.object({ business_id: z.string().optional(), months: Months.optional() }))
  if ('error' in q) return q.error
  const o = await owner(q.params.get('business_id'))
  if (!o.ok) return o.res
  const [pack, shared] = await Promise.all([loadLenderPack(o.businessId, Number(q.params.get('months') ?? 24)), listRecords(o.businessId)])
  return NextResponse.json({ record: toRecord(pack), shared })
}
async function _POST(req: Request) {
  const b = await validateBody(req, z.object({ business_id: z.string().optional(), months: Months, days: z.number().refine(n => (LINK_DAYS as readonly number[]).includes(n)) }))
  if ('error' in b) return b.error
  const o = await owner(b.data.business_id)
  if (!o.ok) return o.res
  const m = await makeRecord(o.businessId, b.data.months, b.data.days)
  return NextResponse.json({ id: m.id, record: m.record, code: m.code, expires_at: m.expires_at, url: `${publicOrigin()}/record/${o.businessId}/${m.token}`, shared: await listRecords(o.businessId) })
}
async function _DELETE(req: Request) {
  const b = await validateBody(req, z.object({ business_id: z.string().optional(), id: z.string() }))
  if ('error' in b) return b.error
  const o = await owner(b.data.business_id)
  if (!o.ok) return o.res
  if (!(await stopRecord(o.businessId, b.data.id))) return NextResponse.json({ error: 'That link was not found.' }, { status: 404 })
  return NextResponse.json({ shared: await listRecords(o.businessId) })
}
export const GET = withErrorCapture('money/trading-record', _GET)
export const POST = withErrorCapture('money/trading-record', _POST)
export const DELETE = withErrorCapture('money/trading-record', _DELETE)
