export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { readAfterYes } from '@/lib/aria/ledger/after-yes-load'

/** V20 — GET → one line per yes of the last 90 days: before, after, or cannot tell. Reads only. */
export const GET = withBusinessContext('aria/after', async (_req, _ctx, { businessId }) => {
  try { return NextResponse.json(await readAfterYes(businessId)) } catch (e) {
    console.error('[aria/after] read failed:', (e as Error).message)
    return NextResponse.json({ error: 'What came of it could not be read just now. This is not an empty list.' }, { status: 500 })
  }
})
