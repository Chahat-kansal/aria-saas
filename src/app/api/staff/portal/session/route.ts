export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/**
 * TEAM-8 S3 — GET: may this phone still be signed in? The staff app asks every minute it is open and leaves when the answer is no. A yes or no about
 * the caller only. Someone with no staff record, or who owns a business, gets 'none': the staff app never signs an owner out of their own business.
 * DELETE: "Sign out of all my phones".
 */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { signedOut, signOutEverywhere } from '@/lib/staff/app-access'
import { resolvePortalIdentity } from '@/lib/staff/portal'

async function _GET() {
  const db = createServerSupabaseClient(), { data: { user }, error: who } = await db.auth.getUser()
  if (!user && who?.name === 'AuthRetryableFetchError') return NextResponse.json({ error: 'Could not be checked just now.' }, { status: 500 })
  if (!user) return NextResponse.json({ state: 'signed_out' })
  const [own, mine] = await Promise.all([
    supabaseAdmin.from('businesses').select('id').eq('user_id', user.id).limit(1),
    supabaseAdmin.from('staff_members').select('id,status,portal_enabled,custom_fields').eq('user_id', user.id).limit(20),
  ])
  if (own.error || mine.error) return NextResponse.json({ error: 'Could not be checked just now.' }, { status: 500 })
  const rows = (mine.data ?? []) as Array<{ status: string | null; portal_enabled: boolean | null; custom_fields: unknown }>
  if (own.data?.length || !rows.length) return NextResponse.json({ state: 'none' })
  for (const r of rows) if (r.status === 'active' && r.portal_enabled && !(await signedOut(r.custom_fields, () => db))) return NextResponse.json({ state: 'ok' })
  return NextResponse.json({ state: 'off' })
}
async function _DELETE() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const err = await signOutEverywhere(me.business_id, me.staff_member_id)
  if (err) return NextResponse.json({ error: err }, { status: 500 })
  // Supabase ends every session of this login as well. The mark above already keeps the staff app shut, so a failure here is logged and not hidden from the log.
  const { error } = await createServerSupabaseClient().auth.signOut({ scope: 'global' })
  if (error) console.error('[portal/session] the sign-in service did not end the sessions:', error.message)
  return NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/portal/session', _GET)
export const DELETE = withErrorCapture('staff/portal/session', _DELETE)
