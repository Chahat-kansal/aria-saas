export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { ownerRoute } from '@/lib/staff/team-actor'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd, businessToday, toAESTStart } from '@/lib/date-au'
import { refusals } from '@/lib/licence/age-store'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const Query = z.object({ from: z.string().optional(), to: z.string().optional() }).passthrough()

/** M222 — refused 18+ sales between two days, for the owner to read or print. */
async function _GET(req: Request) {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const { data: biz, error } = await supabaseAdmin.from('businesses').select('name, timezone').eq('id', g.bid).maybeSingle()
  if (error) return NextResponse.json({ error: 'The list could not be read. Please try again.' }, { status: 500 })
  const tz = (biz?.timezone as string | null) ?? null, today = businessToday(tz)
  const to = DAY.test(qp.params.get('to') ?? '') ? qp.params.get('to')! : today
  const from = DAY.test(qp.params.get('from') ?? '') ? qp.params.get('from')! : addDaysYmd(today, -364)
  if (from > to) return NextResponse.json({ error: 'The first day is after the last one.' }, { status: 400 })
  try {
    return NextResponse.json({ shop: biz?.name ?? '', tz, from, to, ...(await refusals(g.bid, toAESTStart(from, tz), toAESTStart(addDaysYmd(to, 1), tz))) })
  } catch (e) { console.error('[refusals]', (e as Error).message); return NextResponse.json({ error: 'The list could not be read. Please try again.' }, { status: 500 }) }
}
export const GET = withErrorCapture('compliance/refusals', _GET)
