export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadExtras } from '@/lib/loyalty/extras-settings'
import { loadJoinReport } from '@/lib/loyalty/join-credit-store'

// STEAL-1 P1 — new members by who signed them up, as plain counts. Off = nothing is worked out at all.
async function _GET(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const extras = await loadExtras(businessId)
  if (!extras.join_credit.enabled) return NextResponse.json({ enabled: false, report: null })
  const asked = Number(new URL(req.url).searchParams.get('days'))
  const days = [30, 90, 365].includes(asked) ? asked : 90
  const { data: biz, error } = await supabaseAdmin.from('businesses').select('timezone').eq('id', businessId).maybeSingle()
  if (error) throw new Error(error.message)
  return NextResponse.json({ enabled: true, days, report: await loadJoinReport(businessId, days, biz?.timezone as string | null) })
}

export const GET = withBusinessContext('loyalty/join-credit', _GET)
