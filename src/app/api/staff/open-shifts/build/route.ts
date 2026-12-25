export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-7 — the open shifts Aria's build of a week leaves: this makes the list exactly what is sent, and answers with what was there before, so undoing the build puts it back. Owner only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { setBuildOpenings } from '@/lib/staff/build-openings'
import { checkSite } from '@/lib/staff/sites'
import { ownerRoute } from '@/lib/staff/team-actor'

const HM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), YMD = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const Body = z.object({ week_start: YMD, outlet_id: z.string().nullish(), openings: z.array(z.object({ date: YMD, start: HM, end: HM, break_minutes: z.number().int().min(0).max(180), area_id: z.string().max(40).nullable() })).max(300) })
async function _POST(req: Request) {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, site = await checkSite(g.bid, b.outlet_id)
  if (site === undefined) return NextResponse.json({ error: 'That site is not one of yours.' }, { status: 404 })
  try { return NextResponse.json(await setBuildOpenings(g.bid, site, b.week_start, b.openings)) } catch (e) {
    console.error('[open-shifts/build]', e instanceof Error ? e.message : String(e))
    return NextResponse.json({ error: 'The open shifts could not be changed. Please try again.' }, { status: 500 })
  }
}
export const POST = withErrorCapture('staff/open-shifts/build', _POST)
