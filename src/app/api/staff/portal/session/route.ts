export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/**
 * TEAM-8 S3 — GET: may this phone still be signed in? The staff app asks every minute it is open and leaves when the answer is no. A yes or no about
 * the caller only. Someone with no staff record, or who owns a business, gets 'none': the staff app never signs an owner out of their own business.
 * DELETE: the same as POST ../sign-out-all.
 */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { signedOut } from '@/lib/staff/app-access'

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
export const GET = withErrorCapture('staff/portal/session', _GET)
// The first version of the button called this address; a page opened before the change still does.
export { POST as DELETE } from '../sign-out-all/route'
