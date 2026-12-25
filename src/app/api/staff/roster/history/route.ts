export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-5 — who changed a week's roster, and when. READ-ONLY. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadHistory } from '@/lib/staff/roster-history'
import { mondayOf } from '@/lib/staff/schedule-week'
import { checkSite } from '@/lib/staff/sites'
import { deny, routeGate } from '@/lib/staff/team-actor'

async function _GET(req: Request) {
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, z.object({ week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), outlet_id: z.string().optional() }).passthrough())
  if ('error' in qp) return qp.error
  const site = await checkSite(g.bid, qp.params.get('outlet_id'))
  if (site === undefined) return deny('That site is not one of yours.', 404)
  let q = supabaseAdmin.from('pos_rosters').select('id').eq('business_id', g.bid).eq('week_start', mondayOf(String(qp.params.get('week_start'))))
  if (site) q = q.eq('outlet_id', site)
  const { data, error } = await q
  if (error) throw new Error('pos_rosters read failed: ' + error.message)
  return NextResponse.json({ entries: await loadHistory(g.bid, ((data ?? []) as Array<{ id: string }>).map(r => r.id)) })
}
export const GET = withErrorCapture('staff/roster/history', _GET)
