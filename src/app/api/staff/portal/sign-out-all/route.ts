export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-8 S3 — "Sign out of all my phones": the signed-in person, every phone, this one too. Their calendar link stops as well. */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { signOutEverywhere } from '@/lib/staff/app-access'
import { resolvePortalIdentity } from '@/lib/staff/portal'

async function _POST() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const err = await signOutEverywhere(me.business_id, me.staff_member_id)
  if (err) return NextResponse.json({ error: err }, { status: 500 })
  // Supabase ends every session of this login as well. The mark above already keeps the staff app shut, so a failure here is logged and not hidden from the log.
  const { error } = await createServerSupabaseClient().auth.signOut({ scope: 'global' })
  if (error) console.error('[portal/session] the sign-in service did not end the sessions:', error.message)
  return NextResponse.json({ ok: true })
}
export const POST = withErrorCapture('staff/portal/sign-out-all', _POST)
