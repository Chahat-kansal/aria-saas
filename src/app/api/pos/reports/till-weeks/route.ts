export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
/** MS-WATCH (M129, M130) — what has changed at the till over weeks. For the owner, and a manager the owner lets see reports. Reads only. */
import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { maySeeReports, resolveMembership } from '@/lib/access/membership'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { readTillWeeks } from '@/lib/pos/till-weeks-run'

async function _GET(_req: Request, _c: unknown, { businessId, userId }: BusinessContext) {
  if (!maySeeReports(await resolveMembership(userId, businessId))) return NextResponse.json({ error: 'Only the owner, or a manager they allow, can see this.' }, { status: 403 })
  try { return NextResponse.json(await readTillWeeks(supabaseAdmin, businessId, await resolveBusinessTimezone(businessId))) }
  catch (e) { console.error('[till-weeks]', (e as Error).message); return NextResponse.json({ error: 'The sales could not be read just now. This does not mean nothing has changed.' }, { status: 500 }) }
}
export const GET = withBusinessContext('pos/reports/till-weeks', _GET)
