export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — what the signed-in person may do for the team. The staff app reads this to decide whether to show "Manage". */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { OWNER_ONLY, resolveTeamActor } from '@/lib/staff/team-actor'
import { PERMISSIONS, PERMISSION_WORDS } from '@/lib/staff/person-hr'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { venueMonday, venueToday } from '@/lib/staff/schedule-week'

async function _GET() {
  const a = await resolveTeamActor()
  if (!a) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (a === 'not_owner') return NextResponse.json({ error: OWNER_ONLY }, { status: 403 })
  if (a === 'no_business') return NextResponse.json({ error: 'No business' }, { status: 400 })
  const can = a.kind === 'owner' ? [...PERMISSIONS] : [...a.permissions]
  // Names for the roster's "who" list, only for someone who may edit it. No pay, no contact details.
  let team: Array<{ id: string; name: string; position: string | null }> = []
  if (can.includes('edit_roster')) {
    const { data, error } = await supabaseAdmin.from('staff_members').select('id,first_name,last_name,position').eq('business_id', a.businessId).in('status', ['active', 'probation']).order('first_name')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    team = ((data ?? []) as Array<{ id: string; first_name: string; last_name: string; position: string | null }>).map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name}`.trim(), position: p.position }))
  }
  const timezone = await resolveBusinessTimezone(a.businessId)
  return NextResponse.json({ kind: a.kind, name: a.name, staff_member_id: a.staffId, permissions: can.map(p => ({ id: p, label: PERMISSION_WORDS[p] })), team, this_week: venueMonday(timezone), today: venueToday(timezone) })
}

export const GET = withErrorCapture('staff/manage', _GET)
