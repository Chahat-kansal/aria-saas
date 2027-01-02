export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { readChecks } from '@/lib/ops/invariants'

/** M146 — last night's checks of this shop's records, for its owner. */
export const GET = withBusinessContext('system/data-checks', async (_req, _ctx, { businessId }) => NextResponse.json(await readChecks(businessId)))
