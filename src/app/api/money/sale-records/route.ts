export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
/** M280 — the records a buyer asks for, and which are here. The owner only. */
import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { requireOwner, resolveMembership } from '@/lib/access/membership'
import { loadSaleRecords } from '@/lib/money/sale-records-store'
async function _GET(_req: Request, _c: unknown, { userId, businessId }: BusinessContext) {
  const no = requireOwner(await resolveMembership(userId, businessId)); if (no) return no
  return NextResponse.json(await loadSaleRecords(businessId))
}
export const GET = withBusinessContext('money/sale-records', _GET)
