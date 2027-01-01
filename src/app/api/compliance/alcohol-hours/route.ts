export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { ownerRoute } from '@/lib/staff/team-actor'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { isAlcohol, outsideHours, readAlcoholHours, type LicenceItem } from '@/lib/licence/alcohol'

const Body = z.object({ hours: z.unknown() }).passthrough()

/** M224 — the hours the licence lets this shop sell alcohol, and which of its items that covers. The owner only. */
async function _GET() {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const [{ data: biz, error }, items] = await Promise.all([
    supabaseAdmin.from('businesses').select('timezone, enterprise_policies').eq('id', g.bid).maybeSingle(),
    allRows(supabaseAdmin.from('pos_products').select('id, name, category, alcohol_percentage, is_age_restricted, age_restricted, pos_categories(name)').eq('business_id', g.bid).eq('is_active', true).is('deleted_at', null).order('name').order('id')),
  ])
  if (error || items.error) return NextResponse.json({ error: 'That could not be read. Please try again.' }, { status: 500 })
  const hours = readAlcoholHours(biz?.enterprise_policies)
  return NextResponse.json({ hours, now: outsideHours(hours, biz?.timezone as string | null), items: ((items.data ?? []) as unknown as LicenceItem[]).filter(isAlcohol).map(p => p.name) })
}

async function _PUT(req: Request) {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const wanted = parsed.data.hours
  const hours = wanted === null ? null : readAlcoholHours({ alcohol_hours: wanted })
  if (wanted !== null && !hours) return NextResponse.json({ error: 'Give each day an opening and a closing time, or say no alcohol that day.' }, { status: 400 })
  const { data: biz, error } = await supabaseAdmin.from('businesses').select('timezone, enterprise_policies').eq('id', g.bid).maybeSingle()
  if (error || !biz) return NextResponse.json({ error: 'That was not saved. Please try again.' }, { status: 500 })
  const { alcohol_hours: _old, ...rest } = (biz.enterprise_policies as Record<string, unknown> | null) ?? {}
  const { error: saveErr } = await supabaseAdmin.from('businesses').update({ enterprise_policies: hours ? { ...rest, alcohol_hours: hours } : rest }).eq('id', g.bid)
  if (saveErr) return NextResponse.json({ error: 'That was not saved. Please try again.' }, { status: 500 })
  return NextResponse.json({ hours, now: outsideHours(hours, biz.timezone as string | null) })
}
export const GET = withErrorCapture('compliance/alcohol-hours:get', _GET)
export const PUT = withErrorCapture('compliance/alcohol-hours:put', _PUT)
