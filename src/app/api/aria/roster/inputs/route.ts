export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { venueMonday } from '@/lib/staff/schedule-week'
import { describeRosterInputs, RosterDraftError } from '@/lib/staff/scheduler-load'

const RouteQuery = z.object({ week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).passthrough()

/** ROSTER-ONE — what "Generate roster" will use for a week (opening hours, people, leave, holidays, sales), read-only. */
async function _GET(req: Request, _context: unknown, { businessId }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const week = qp.params.get('week_start') ?? venueMonday(await resolveBusinessTimezone(businessId))
  try {
    return NextResponse.json({ inputs: await describeRosterInputs(businessId, week) })
  } catch (e) {
    // A week that is over, or no staff yet: the owner's to fix, so it is an answer, not a failure.
    if (e instanceof RosterDraftError) return NextResponse.json({ inputs: null, reason: e.message })
    throw e
  }
}

export const GET = withBusinessContext('aria/roster/inputs', _GET)
