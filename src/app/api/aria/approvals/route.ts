export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { listApprovals } from '@/lib/aria/approvals'

/** GAPS-1 (K11) — GET → everything waiting on the owner, from both queues. Reads only. */
async function _GET(_req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  try { return NextResponse.json({ business_id: businessId, ...(await listApprovals(businessId)) }) }
  catch (e) {
    console.error('[aria/approvals] read failed:', (e as Error).message)
    return NextResponse.json({ error: 'What’s waiting on you could not be read just now. This is not an empty list.' }, { status: 500 })
  }
}
export const GET = withBusinessContext('aria/approvals', _GET)
